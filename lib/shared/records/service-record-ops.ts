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
  RecordVersion,
  TextRef,
} from "../../types/records";
import type { CheckedQuery } from "./record-schemas";
import { recordChannelNames, recordChannels } from "./record-channels";
import type { RecordAction } from "./record-channels";
import { checkRecordInput } from "./record-values";
import type { StoredValue } from "./record-values";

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
};

/** A save as `checkRecordInput` read it. */
type RecordServiceSave = {
  /** Null for a new record. */
  readonly id: string | null;
  /** The version the record was read at; null for a new record. */
  readonly version: number | null;
  /** The given fields' values as kept (a new record's defaults filled in). */
  readonly values: Readonly<Record<string, StoredValue>>;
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
  };
  /** A live record, or null. */
  readonly get: (id: string) => RecordServiceRow | null;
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
  /** Brings a removed record back; answers it. */
  readonly restore?: (item: RecordVersion) => RecordServiceRow;
};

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
};

/** The actions a service's record serves. */
const SERVED: ReadonlySet<RecordAction> = new Set<RecordAction>([
  "list",
  "get",
  "save",
  "remove",
  "restore",
]);

const offsetOf = (cursor: string | null): number => {
  const offset = Number(cursor ?? 0);
  return Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
};

/**
 * A record's operation table over the service that owns its rows (engine documents §4.1: the
 * definition is a bond that calls its owner's service face), for a record `createRecordRepository`
 * cannot keep (its table is not the engine's `<prefix><id>`). The channels are `recordChannels`'
 * (`<channel>:list`, `get`, `save`, `remove`, `restore`), so `recordChannelRules` and
 * `recordTrialRules` guard them as they guard a repository's; each input is read by its channel's
 * schema first. As `recordOps`: a list answers its page and throws a refusal; the other actions
 * answer `{ ok: true, row }` or the refusal (`refusalOf`: a data code such as
 * `VERSION_CONFLICT` passes as it is; a foreign key still pointing at the record is `CONFLICT`);
 * a module turned off refuses each as `ENGINE_MODULE_OFF`. A write is one undo step and raises
 * its event in its transaction. A definition with a channel beyond these five (an import, an
 * export, a bulk action, a print) is a `TypeError`.
 */
const serviceRecordOps = <F extends FieldMap>(
  definition: RecordDefinition<F>,
  service: RecordService,
  { track, emit, isModuleOn = () => true, text, texts }: ServiceRecordOpsOptions
): Readonly<Record<string, (input?: unknown) => unknown>> => {
  const record = definition as unknown as RecordDefinition;
  const names = recordChannelNames(record);
  for (const [action, channel] of Object.entries(names)) {
    if (!SERVED.has(action as RecordAction))
      throw new TypeError(
        `serviceRecordOps: "${record.id}" declares "${channel}"; a service's record serves list, get, save, remove and restore only`
      );
  }
  const sentences = textsWith(texts);
  // The record's name for one, as an undo step without a title writes it.
  const one =
    text === undefined ? record.terms.one : text({ term: record.terms.one });
  const titleOf = (values: Readonly<Record<string, unknown>>): string => {
    const title = Object.hasOwn(values, record.title)
      ? values[record.title]
      : null;
    return title === null || title === undefined ? one : String(title);
  };
  const required = (id: string): RecordServiceRow => {
    const row = service.get(id);
    if (row === null)
      throw new EngineError(sentences.recordNotFound, "NOT_FOUND", {
        details: { reason: "recordNotFound" },
      });
    return row;
  };
  const raise = (event: RecordServiceEvent, row: RecordServiceRow): void =>
    emit?.(event, row);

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
      });
      const next = offset + page.rows.length;
      return {
        rows: page.rows,
        nextCursor: next < page.total ? String(next) : null,
        total: page.total,
      };
    },
    [names.get as string]: (id: string) => ({ ok: true, row: required(id) }),
    [names.save as string]: (input: unknown) => {
      // The channel's schema refused a wrong input already; this reads its values again.
      const checked = checkRecordInput(record, input, { texts });
      const previous = checked.id === null ? null : required(checked.id);
      const label = sentences.undoSaved(
        titleOf({ ...previous, ...checked.values })
      );
      return track(label, () => {
        const id = service.save(
          { id: checked.id, version: checked.version, values: checked.values },
          previous
        );
        const row = required(id);
        raise("saved", row);
        return { ok: true, row };
      });
    },
    [names.remove as string]: (item: RecordVersion) => {
      const previous = required(item.id);
      return track(sentences.undoRemoved(titleOf(previous)), () => {
        const row = service.remove(item, previous) ?? {
          ...previous,
          version: item.version + 1,
          deleted_at: new Date().toISOString(),
        };
        raise("removed", row);
        return { ok: true, row };
      });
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
    ops[channel] =
      action === "list"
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
  RecordServiceEvent,
  RecordServiceQuery,
  RecordServiceRow,
  RecordServiceSave,
  ServiceRecordOpsOptions,
};
export { serviceRecordOps };
