import { uniqueKey } from "@handijitcom/data";
import type { ImportBatchStore } from "@handijitcom/data";

import { EngineError } from "../errors/engine-error";
import { isForeignKeyError, refusalOf } from "../ops/answers";
import type { Refusal } from "../ops/answers";
import { createOpCaller } from "../ops/create-op-caller";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import type {
  FieldMap,
  FilterValue,
  RecordDefinition,
  RecordSort,
  RecordTotals,
  RecordVersion,
  TextRef,
  RowOf,
} from "../../types/records";
import { draftRow } from "./draft-row";
import type { CheckedQuery } from "./record-schemas";
import { recordChannelNames, recordChannels } from "./record-channels";
import type { RecordAction } from "./record-channels";
import { createFoldIndex, importFold } from "./import-fold";
import {
  exportTooLong,
  MAX_EXPORT_ROWS,
  recordExportTable,
  recordImportCore,
} from "./record-import-core";
import type { RefFieldDef } from "./record-import-core";
import { checkRecordInput, refuseUnreadAnswers } from "./record-values";
import type { RecordAsks, StoredValue } from "./record-values";

/** A row as a service answers it: its id and version, its fields and whatever else it keeps. */
type RecordServiceRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};

/** A list request as a service reads it: the channel's query, defaults filled in, paged by offset. */
type RecordServiceQuery = {
  /** Trimmed; empty for none. */
  readonly search: string;
  readonly filters: Readonly<Record<string, FilterValue>>;
  readonly sort: RecordSort;
  readonly offset: number;
  readonly limit: number;
  /** 2.14: where the count may stop (`readPage`); a service that counts whole answers `total`. */
  readonly countLimit?: number;
};

/** A save as `checkRecordInput` read it. */
type RecordServiceSave = {
  /** Null for a new record. */
  readonly id: string | null;
  /** The version the record was read at; null for a new record. */
  readonly version: number | null;
  /** The given fields' values as kept (a new record's defaults filled in). */
  readonly values: Readonly<Record<string, StoredValue>>;
  /** The questions answered with yes; only to a service with `asks`, absent when none was. */
  readonly accept?: readonly string[];
};

/**
 * The service that owns a record's rows (a domain package's, or an engine's table with rules of
 * its own) as its channels need it. Live records only: the bin lists nothing, and a removal is
 * brought back by `restore` or, without it, by the undo. Each function throws a `ServiceError`
 * to refuse (its code is answered as it is).
 */
type RecordService = {
  readonly list: (query: RecordServiceQuery) => {
    readonly rows: readonly RecordServiceRow[];
    readonly total: number;
    /** 2.14: the count stopped at `countLimit`: there are more than `total`. */
    readonly isTotalCapped?: boolean;
  };
  /**
   * 2.32: the count and the sums of the definition's `list.totals` over every record the query
   * finds, in one read; needed by a definition with them.
   */
  readonly totals?: (
    query: Pick<RecordServiceQuery, "filters" | "search">
  ) => RecordTotals;
  /**
   * 2.23: the most rows `list` gives at once; an export reads that many at a time. Default 500.
   */
  readonly pageSize?: number;
  /** A live record, or null. */
  readonly get: (id: string) => RecordServiceRow | null;
  /**
   * 2.7: the ids of the live records whose `field` is `value`, by an index of the owner's own and
   * in the form it compares the field in; undefined for a field it has no such way to (the search
   * then finds it). An import asks this for its key, its duplicate hint and its references, a few
   * times for every row.
   */
  readonly find?: (
    field: string,
    value: string
  ) => readonly string[] | undefined;
  /**
   * 2.29: `save` may refuse with a question (`details.accept`, its sentence the question) and
   * reads `save.accept`. Without it a save that carries a yes is refused, never written without it.
   * 2.33: words instead of `true` (`{ insufficient_balance: "kasada yeterli para yok" }`) are what
   * an import says of all the rows that ask it.
   */
  readonly asks?: RecordAsks;
  /** Adds (`id` null) or changes the record; answers its id. `previous`: the stored record. */
  readonly save: (
    save: RecordServiceSave,
    previous: RecordServiceRow | null
  ) => string;
  /**
   * Removes the record under its version; answers the removed row, or nothing for the stored
   * row a version on with `deleted_at` now.
   */
  readonly remove: (
    item: RecordVersion,
    previous: RecordServiceRow
  ) => RecordServiceRow | void;
  /**
   * Takes back a record an import added, when `remove` would refuse it for what the import itself
   * wrote beside it (a customer's "Önceki borcu" is a movement of the account): undoes that too,
   * then removes the record. It still throws a `ServiceError` when the record has been used
   * since; the row is then skipped with that sentence. Default `remove`.
   */
  readonly undoInsert?: (
    item: RecordVersion,
    previous: RecordServiceRow
  ) => RecordServiceRow | void;
  /** Brings a removed record back; answers it. */
  readonly restore?: (item: RecordVersion) => RecordServiceRow;
};

/**
 * One step an import's undo takes back through the service (kept with its batch): a record it
 * added (removed again) or changed (its earlier values saved back), under the version the
 * import left it at.
 */
type RecordServiceImportStep = {
  /** The sheet's row number, which an undo's report names. */
  readonly id: number;
  readonly rowId: string;
  readonly op: "insert" | "update";
  readonly version: number;
  /** An update's earlier values of the fields it changed. */
  readonly previous?: Readonly<Record<string, StoredValue>>;
  /**
   * The values an update left those fields at: a field kept outside the record's row (an opening
   * balance) moves no version, so the undo compares these too before it writes.
   */
  readonly left?: Readonly<Record<string, StoredValue>>;
};

/** What an export and an import read of another record a reference field names. */
type RecordServiceRefs = (
  record: string
) => Pick<RecordService, "get" | "list" | "find"> | undefined;

/** The events a write raises in its transaction. */
type RecordServiceEvent = "saved" | "removed" | "restored";

/** Options of `serviceRecordOps`. */
type ServiceRecordOpsOptions = {
  /**
   * Runs a write in one transaction, as one undo step named `label`: the undo stack's `track`,
   * or `(label, work) => context.transaction(work)` without one.
   */
  track: <T>(label: string, work: () => T) => T;
  /**
   * Raises a write's event inside its transaction (`context.events.emit`), where a hook may
   * refuse the write by throwing.
   */
  emit?: (event: RecordServiceEvent, row: RecordServiceRow) => void;
  /** Whether a module is on in this program (`isModuleOn`); default every module. */
  isModuleOn?: (module: string) => boolean;
  /** A text as the user reads it: a term key resolved (default: the key itself). */
  text?: (ref: TextRef) => string;
  texts?: Partial<EngineKitTexts>;
  /**
   * A transaction that rolls back on a throw and nests (`context.transaction`): an import runs
   * in it, each row in a savepoint of its own. Needed by a definition with an import.
   */
  transaction?: <T>(work: () => T) => T;
  /** Where an import's batches are kept (`EngineWorld.serviceImports`): its commit and undo. */
  batches?: ImportBatchStore<RecordServiceImportStep>;
  /**
   * The services of the records a reference field names (`field.record`), for an export's
   * display texts and an import's lookups; none (or undefined for a record): a reference is
   * exported empty and an import finds nothing by it.
   */
  refs?: RecordServiceRefs;
  /** The company's time zone, for an exported instant. Default Europe/Istanbul. */
  timeZone?: string;
  /** The most rows an export writes; a longer one is refused, never cut. No limit by default. */
  maxRows?: number;
};

/** The actions a service's record serves. */
const SERVED: ReadonlySet<RecordAction> = new Set<RecordAction>([
  "list",
  "totals",
  "get",
  "save",
  "remove",
  "restore",
  "export",
  "import-preview",
  "import-commit",
  "import-undo",
]);

/** The actions that throw a refusal instead of answering it (a list, its totals, an export, a dry run). */
const THROWING: ReadonlySet<RecordAction> = new Set<RecordAction>([
  "list",
  "totals",
  "export",
  "import-preview",
  "import-undo",
]);

/** How many rows a lookup of an import reads at most. */
const LOOKUP_LIMIT = 50;

/** How many rows an export reads at a time of a service that does not say. */
const PAGE_SIZE = 500;

/** A row's value of a field, null when the row does not have it. */
const valueOf = (row: RecordServiceRow, field: string): StoredValue =>
  (Object.hasOwn(row, field) ? (row[field] ?? null) : null) as StoredValue;

const isSame = (one: StoredValue, other: StoredValue): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const offsetOf = (cursor: string | null): number => {
  const offset = Number(cursor ?? 0);
  return Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
};

/**
 * A record's operation table over the service that owns its rows (engine documents §4.1: the
 * definition is a bond that calls its owner's service face), for a record `createRecordRepository`
 * cannot keep (its table is not the engine's `<prefix><id>`). The channels are `recordChannels'`
 * (`<channel>:list`, `get`, `save`, `remove`, `restore`, and the `export` and the import
 * (`import-preview`, `import-commit`, `import-undo`) when the definition declares them), so
 * `recordChannelRules` guards them as it guards a repository's; each
 * input is read by its channel's schema first. As `recordOps`: a list, an export, a dry run and
 * an import's undo answer their result and throw a refusal; the other actions answer
 * `{ ok: true, … }` or the refusal (`refusalOf`: a data code such as `VERSION_CONFLICT` passes
 * as it is; a foreign key still pointing at the record is `CONFLICT`); a module turned off
 * refuses each as `ENGINE_MODULE_OFF`. A save and an import's row pass the definition's `rules`
 * before the service sees them. A write is one undo step and raises its event in its
 * transaction.
 *
 * The export and the import run engine-kit's own cell rules as a repository's do
 * (`recordExportTable`, `recordImportCore`): an export pages through `list` (a reference by its
 * record's display text, read through `refs`); an import finds a row's key and a reference by
 * the service's `find`, else its search (compared folded; a reference by one match only), writes each row by
 * `save` in a savepoint of `transaction` (raising `saved`), and keeps its undo in `batches`, an
 * undo going back through `undoInsert` (else `remove`) and `save` under the version the import
 * left, a record changed since skipped. A duplicate
 * hint finds its candidates by the same search (each hint field compared folded). A definition
 * with a bulk action or a print, or with an import and no `transaction`, is a `TypeError`.
 */
const serviceRecordOps = <F extends FieldMap>(
  definition: RecordDefinition<F>,
  service: RecordService,
  {
    track,
    emit,
    isModuleOn = () => true,
    text,
    texts,
    transaction,
    batches,
    refs,
    timeZone,
    maxRows = MAX_EXPORT_ROWS,
  }: ServiceRecordOpsOptions
): Readonly<Record<string, (input?: unknown) => unknown>> => {
  const record = definition as unknown as RecordDefinition;
  const names = recordChannelNames(record);
  for (const [action, channel] of Object.entries(names)) {
    if (!SERVED.has(action as RecordAction))
      throw new TypeError(
        `serviceRecordOps: "${record.id}" declares "${channel}"; a service's record serves list, totals, get, save, remove, restore, export and the import only`
      );
  }
  const { totals } = service;
  const summed = record.list.totals ?? [];
  if (names.totals !== undefined && totals === undefined)
    throw new TypeError(
      `serviceRecordOps: "${record.id}" declares \`list.totals\`; its service needs \`totals\``
    );
  if (names["import-preview"] !== undefined && transaction === undefined)
    throw new TypeError(
      `serviceRecordOps: "${record.id}" declares an import; it needs \`transaction\``
    );
  const sentences = textsWith(texts);
  // The record's name for one, as an undo step without a title writes it.
  const one =
    text === undefined ? record.terms.one : text({ term: record.terms.one });
  const titleOf = (values: Readonly<Record<string, unknown>>): string => {
    const title = Object.hasOwn(values, record.title)
      ? values[record.title]
      : null;
    if (title === null || title === undefined) return one;
    const field = record.fields[record.title];
    // A record named by the one it refers to is called by that one's name.
    return field?.kind === "ref"
      ? (refTexts(field, [String(title)]).get(String(title)) ?? one)
      : String(title);
  };
  const required = (id: string): RecordServiceRow => {
    const row = service.get(id);
    if (row === null)
      throw new EngineError(sentences.recordNotFound, "NOT_FOUND", {
        details: { reason: "recordNotFound" },
      });
    return row;
  };
  /** A save the definition's own `rules` pass, over the row as it will be. */
  const written = (
    save: RecordServiceSave,
    previous: RecordServiceRow | null
  ): string => {
    const issues =
      record.rules?.(
        (previous === null
          ? draftRow(record.fields, save.values)
          : { ...previous, ...save.values }) as RowOf,
        { isNew: previous === null, previous: previous as RowOf | null }
      ) ?? [];
    if (issues.length > 0)
      throw new EngineError(sentences.invalidInput, "INVALID", {
        fields: [...issues],
      });
    return service.save(save, previous);
  };
  const raise = (event: RecordServiceEvent, row: RecordServiceRow): void =>
    emit?.(event, row);
  /** Removes a record, or takes an import's insert back; answers the removed row as `remove` does. */
  const removed = (
    item: RecordVersion,
    previous: RecordServiceRow,
    isUndo = false
  ): RecordServiceRow => {
    const answer =
      isUndo && service.undoInsert !== undefined
        ? service.undoInsert(item, previous)
        : service.remove(item, previous);
    const row = answer ?? {
      ...previous,
      version: item.version + 1,
      deleted_at: new Date().toISOString(),
    };
    raise("removed", row);
    return row;
  };

  /** Every row an export's query finds, page by page; more than `maxRows` are refused. */
  const allRows = (query: CheckedQuery): RecordServiceRow[] => {
    const rows: RecordServiceRow[] = [];
    if (query.deleted === "only") return rows;
    let total = Infinity;
    while (rows.length < total) {
      const isFirst = rows.length === 0;
      const page = service.list({
        search: query.search.trim(),
        filters: query.filters,
        sort: query.sort,
        offset: rows.length,
        limit: service.pageSize ?? PAGE_SIZE,
        // Counted once: nothing is written between the pages.
        ...(isFirst ? {} : { countLimit: 1 }),
      });
      if (isFirst) {
        total = page.total;
        if (total > maxRows) throw exportTooLong(sentences, maxRows);
      }
      if (page.rows.length === 0) break;
      for (const row of page.rows) rows.push(row);
    }
    return rows;
  };

  /** The live rows whose `field` reads `value` (folded), among what a search finds. */
  const matching = (
    owner: Pick<RecordService, "list" | "find">,
    field: string,
    value: string
  ): readonly string[] => {
    const known = owner.find?.(field, value);
    if (known !== undefined) return known;
    const key = uniqueKey(value);
    return owner
      .list({
        search: value,
        filters: {},
        sort: { field, direction: "asc" },
        offset: 0,
        limit: LOOKUP_LIMIT,
      })
      .rows.filter((row) => {
        const shown = row[field];
        return (
          shown !== null &&
          shown !== undefined &&
          uniqueKey(String(shown)) === key
        );
      })
      .map((row) => row.id);
  };

  /** Every live record, a page at a time. */
  const everyRow = function* (): Generator<RecordServiceRow> {
    for (let offset = 0; ;) {
      const { rows, total } = service.list({
        search: "",
        filters: {},
        sort: record.list.defaultSort,
        offset,
        limit: PAGE_SIZE,
      });
      yield* rows;
      offset += rows.length;
      if (rows.length === 0 || offset >= total) return;
    }
  };
  /** Every live record by a field compared in the definition's own form. */
  const folded = createFoldIndex(record, function* (field) {
    for (const row of everyRow()) yield { id: row.id, value: row[field] };
  });
  const own = (field: string, value: unknown): readonly string[] =>
    importFold(record, field).isOwn
      ? folded.find(field, value)
      : matching(service, field, String(value));

  /** The display texts of the records a reference field names, by their service. */
  const refTexts = (
    field: RefFieldDef,
    ids: readonly string[]
  ): Map<string, string | null> => {
    const found = new Map<string, string | null>();
    const owner = refs?.(field.record);
    if (owner === undefined) return found;
    for (const id of new Set(ids)) {
      const row = owner.get(id);
      if (row === null) continue;
      const shown = row[field.display];
      found.set(
        id,
        shown === null || shown === undefined ? null : String(shown)
      );
    }
    return found;
  };

  const imports =
    names["import-preview"] === undefined
      ? null
      : recordImportCore<RecordServiceImportStep>({
          record,
          transaction: transaction as <T>(work: () => T) => T,
          ...(batches === undefined ? {} : { batches }),
          owner: `serviceRecordOps(${record.id})`,
          ...(text === undefined ? {} : { text }),
          ...(timeZone === undefined ? {} : { timeZone }),
          ...(texts === undefined ? {} : { texts }),
          refFinder: (field) => {
            const owner = refs?.(field.record);
            return (value) => {
              if (owner === undefined) return null;
              if (owner.get(value) !== null) return value;
              const hits = matching(owner, field.display, value);
              return hits.length === 1 ? (hits[0] as string) : null;
            };
          },
          onRun: folded.reset,
          existing: (key, value) => {
            const [found] = own(key, value);
            return found === undefined ? null : service.get(found);
          },
          ...(service.asks === undefined ? {} : { asks: service.asks }),
          duplicates: {
            find: own,
            get: (id) => service.get(id),
            known: (field, value) => service.find?.(field, value),
            all: everyRow,
          },
          write: (row, previous, values, accept) => {
            // Read whole: a list's row may leave out a field the undo has to put back.
            const before = previous === null ? null : required(previous.id);
            const id = written(
              {
                id: before?.id ?? null,
                version: before?.version ?? null,
                values,
                ...(accept === undefined ? {} : { accept }),
              },
              before
            );
            const saved = required(id);
            raise("saved", saved);
            if (before === null)
              return {
                id,
                step: {
                  id: row,
                  rowId: id,
                  op: "insert",
                  version: saved.version,
                },
              };
            const earlier: Record<string, StoredValue> = {};
            const left: Record<string, StoredValue> = {};
            for (const name of Object.keys(values)) {
              const was = valueOf(before, name);
              const now = valueOf(saved, name);
              if (isSame(was, now)) continue;
              earlier[name] = was;
              left[name] = now;
            }
            // A field kept outside the row (an opening balance) changes without a new version.
            if (
              saved.version === before.version &&
              Object.keys(earlier).length === 0
            )
              return { id, step: null };
            return {
              id,
              step: {
                id: row,
                rowId: id,
                op: "update",
                version: saved.version,
                previous: earlier,
                left,
              },
            };
          },
          takeBack: (step) => {
            const row = service.get(step.rowId);
            if (
              row === null ||
              row.version !== step.version ||
              Object.entries(step.left ?? {}).some(
                ([name, value]) => !isSame(valueOf(row, name), value)
              )
            )
              return {
                done: 0,
                skipped: [{ id: step.id, reason: sentences.importChanged }],
              };
            if (step.op === "insert")
              removed({ id: row.id, version: row.version }, row, true);
            else {
              service.save(
                {
                  id: row.id,
                  version: row.version,
                  values: step.previous as Readonly<
                    Record<string, StoredValue>
                  >,
                },
                row
              );
              raise("saved", required(row.id));
            }
            return { done: 1, skipped: [] };
          },
        });

  const work = {
    [names.list as string]: (query: CheckedQuery) => {
      if (query.deleted === "only")
        return { rows: [], nextCursor: null, total: 0 };
      const offset = offsetOf(query.cursor);
      const page = service.list({
        search: query.search.trim(),
        filters: query.filters,
        sort: query.sort,
        offset,
        limit: query.limit,
        ...(query.countLimit === undefined
          ? {}
          : { countLimit: query.countLimit }),
      });
      const next = offset + page.rows.length;
      const isCapped = page.isTotalCapped === true;
      return {
        rows: page.rows,
        // A capped count says nothing of the end: a full page may be followed by another. A service
        // built over another one may lose the flag; its count then stands at the limit.
        nextCursor: (
          isCapped || page.total === query.countLimit
            ? page.rows.length === query.limit
            : next < page.total
        )
          ? String(next)
          : null,
        total: page.total,
        ...(isCapped ? { isTotalCapped: true } : {}),
      };
    },
    ...(names.totals === undefined || totals === undefined
      ? {}
      : {
          [names.totals]: (query: CheckedQuery): RecordTotals =>
            // The bin lists nothing, so it comes to nothing.
            query.deleted === "only"
              ? {
                  count: 0,
                  sums: Object.fromEntries(summed.map((field) => [field, 0])),
                }
              : totals({
                  search: query.search.trim(),
                  filters: query.filters,
                }),
        }),
    [names.get as string]: (id: string) => ({ ok: true, row: required(id) }),
    [names.save as string]: (input: unknown) => {
      // The channel's schema refused a wrong input already; this reads its values again.
      const checked = checkRecordInput(record, input, { texts });
      refuseUnreadAnswers(checked, service.asks, sentences);
      const previous = checked.id === null ? null : required(checked.id);
      const label = sentences.undoSaved(
        titleOf({ ...previous, ...checked.values })
      );
      return track(label, () => {
        const id = written(
          {
            id: checked.id,
            version: checked.version,
            values: checked.values,
            ...(checked.accept === undefined ? {} : { accept: checked.accept }),
          },
          previous
        );
        const row = required(id);
        raise("saved", row);
        return { ok: true, row };
      });
    },
    [names.remove as string]: (item: RecordVersion) => {
      const previous = required(item.id);
      return track(sentences.undoRemoved(titleOf(previous)), () => ({
        ok: true,
        row: removed(item, previous),
      }));
    },
    [names.restore as string]: (item: RecordVersion) => {
      const { restore } = service;
      if (restore === undefined)
        throw new EngineError(sentences.restoreByUndo, "WRONG_STATUS");
      return track(sentences.undoRestored(one), () => {
        const row = restore(item);
        raise("restored", row);
        return { ok: true, row };
      });
    },
    ...(names.export === undefined
      ? {}
      : {
          [names.export]: (query: CheckedQuery) =>
            recordExportTable(record, allRows(query), {
              ...(text === undefined ? {} : { text }),
              refTexts,
              ...(timeZone === undefined ? {} : { timeZone }),
              ...(texts === undefined ? {} : { texts }),
            }),
        }),
    ...(imports === null
      ? {}
      : {
          [names["import-preview"] as string]: (input: unknown) =>
            imports.preview(input),
          [names["import-commit"] as string]: (input: unknown) =>
            imports.commit(input),
          [names["import-undo"] as string]: (batchId: number) =>
            imports.undo(batchId),
        }),
  };
  const call = createOpCaller(recordChannels(record, texts), work as never, {
    texts,
  }) as (channel: string, input?: unknown) => unknown;
  const moduleOn = (): void => {
    if (!isModuleOn(record.module))
      throw new EngineError(sentences.moduleOff, "ENGINE_MODULE_OFF");
  };
  const ops: Record<string, (input?: unknown) => unknown> = {};
  for (const [action, channel] of Object.entries(names))
    ops[channel] = THROWING.has(action as RecordAction)
      ? (input?: unknown): unknown => {
          moduleOn();
          return call(channel, input);
        }
      : (input?: unknown): unknown => {
          try {
            moduleOn();
            return call(channel, input);
          } catch (error) {
            return refusalOf(
              isForeignKeyError(error)
                ? new EngineError(sentences.inUse, "CONFLICT")
                : error
            ) satisfies Refusal;
          }
        };
  return Object.freeze(ops);
};

export type {
  RecordService,
  RecordServiceImportStep,
  RecordServiceRefs,
  RecordServiceEvent,
  RecordServiceQuery,
  RecordServiceRow,
  RecordServiceSave,
  ServiceRecordOpsOptions,
};
export { serviceRecordOps };
