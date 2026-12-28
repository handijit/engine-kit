import { DataError, isServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  ImportBatchStore,
  TableDefinition,
} from "@handijitcom/data";
import {
  createSequences,
  createStore,
  identifier,
} from "@handijitcom/data/sqlite";
import type {
  DataContext,
  SampleSeeder,
  SqlValue,
  Store,
  UndoStack,
} from "@handijitcom/data/sqlite";
import {
  checkRecordInput,
  refuseUnreadAnswers,
  isFieldVisible,
  checkRecordQuery,
  columnValues,
  draftRow,
  ENGINE_KIT_TEXTS,
  EngineError,
  recordColumns,
  recordTable,
  refTable,
  exportTooLong,
  MAX_EXPORT_ROWS,
  recordExportTable,
} from "@handijitcom/engine-kit";
import type {
  CheckedInput,
  CheckedQuery,
  EngineEvent,
  EngineKitTexts,
  FieldDef,
  FieldMap,
  RecordAsks,
  RecordBulkReport,
  RecordColumn,
  RecordDefinition,
  RecordExportTable,
  RecordImportCommit,
  RecordImportReport,
  RecordImportUndo,
  RecordPage,
  RecordPrintModel,
  RecordPrintRequest,
  RecordTotals,
  RecordVersion,
  RefFieldDef,
  RowOf,
  StoredValue,
  TextRef,
} from "@handijitcom/engine-kit";

import type { EngineContext } from "../engine-context";
import { countRows, readTotals } from "../read";
import { createRecordImport } from "./record-import";
import type { RecordImportStep } from "./record-import";
import { filterSql, pageSql } from "./record-query";

/** The most rows a printed list gives: thousands of pages already. */
const MAX_PRINT_ROWS = 100_000;

/** Options of `createRecordRepository`. */
type RecordRepositoryOptions = {
  /** The engine's table prefix (`stocksales_`). */
  prefix: string;
  /** The file's undo stack: each save, removal, restore and bulk action is one step. */
  undo?: UndoStack;
  /** Where import batches are kept (`createImportBatchStore` of `@handijitcom/data/node`). */
  batches?: ImportBatchStore<RecordImportStep>;
  /** A text as the user reads it: a term key resolved (default: the key itself). */
  text?: (ref: TextRef) => string;
  /**
   * 2.29: a hook of the record's `saved` event may refuse with a question (`details.accept`) and
   * reads the event's `accept`. Without it a save that carries a yes is refused. 2.33: words
   * instead of `true`, as `RecordService.asks` takes them.
   */
  asks?: RecordAsks;
  /** The company's time zone, for an exported instant. Default Europe/Istanbul. */
  timeZone?: string;
  /**
   * The most rows an export or a printed list gives; a longer one is refused, never cut. No limit
   * by default for an export, 100 000 for a printed list.
   */
  maxRows?: number;
  texts?: Partial<EngineKitTexts>;
};

/** A record's data side (`createRecordRepository`): every action of its channels. */
type RecordRepository<F extends FieldMap = FieldMap> = {
  readonly definition: RecordDefinition<F>;
  readonly table: TableDefinition;
  /** The underlying store (`@handijitcom/data`), for a service of the engine's own. */
  readonly store: Store;
  /** A page of live records (or of the bin) found, filtered and ordered. */
  readonly list: (query?: unknown) => RecordPage<RowOf<F>>;
  /** The count and the sums of `list.totals` over every record the query finds. */
  readonly totals: (query?: unknown) => RecordTotals;
  /** The record; `NOT_FOUND` when there is none (or it is in the bin, unless `deleted`). */
  readonly get: (id: string, options?: { deleted?: boolean }) => RowOf<F>;
  /** Adds a record (no id) or changes one under its version. */
  readonly save: (input: unknown) => RowOf<F>;
  readonly remove: (item: RecordVersion) => RowOf<F>;
  readonly restore: (item: RecordVersion) => RowOf<F>;
  readonly bulkUpdate: (input: {
    readonly items: readonly RecordVersion[];
    readonly patch: Readonly<Record<string, unknown>>;
  }) => RecordBulkReport;
  readonly bulkRemove: (input: {
    readonly items: readonly RecordVersion[];
  }) => RecordBulkReport;
  readonly exportTable: (query?: unknown) => RecordExportTable;
  readonly importPreview: (request: unknown) => RecordImportReport;
  readonly importCommit: (request: unknown) => RecordImportCommit;
  readonly importUndo: (batchId: number) => RecordImportUndo;
  readonly print: (request: RecordPrintRequest) => RecordPrintModel<RowOf<F>>;
  /** Seeds the record's sample rows (`sample`) through a sample context (`seedSampleData`). */
  readonly sampleSeeder: SampleSeeder;
};

/** A field's value only when the values hold it: `constructor` must not find Object's member. */
const ownValue = (
  values: Readonly<Record<string, StoredValue>>,
  name: string
): StoredValue | undefined =>
  Object.hasOwn(values, name) ? values[name] : undefined;

/** The rows `seedSampleData` and `defineRecord`'s `sample` know a record by: its table's. */
const sampleIds = (context: DataContext, table: string): string[] =>
  (
    context.db
      .prepare(
        "SELECT row_id FROM data_sample WHERE table_name = ? ORDER BY created_at, row_id"
      )
      .all(table) as { row_id: string }[]
  ).map((row) => row.row_id);

/**
 * A record's data side from its definition (HIZLI_URETIM §3.3), over `@handijitcom/data`'s store:
 * every write in one transaction of the engine context, journaled, under the optimistic lock
 * (data contract §2.4), each save, removal, restore and bulk action one step of the undo stack.
 * A save reads its input against the fields (`checkRecordInput`), numbers an empty code, keeps
 * the folded key, E.164 and sort columns, refuses a code or unique group another live record has
 * (`CONFLICT`), a reference to a record that is not live and what the record's `rules` say
 * (`INVALID`), and raises `<engine>.<record>.saved` (`removed`, `restored`) in its transaction.
 * A list is a keyset page with search, filters and a Turkish order; an export reads the same
 * rows as a spreadsheet's; the import is `@handijitcom/data`'s pipeline (a dry run, whole or
 * nothing, undone by batch).
 */
const createRecordRepository = <
  F extends FieldMap,
  E extends EngineEvent = EngineEvent,
>(
  context: EngineContext<E>,
  definition: RecordDefinition<F>,
  options: RecordRepositoryOptions
): RecordRepository<F> => {
  const record = definition as unknown as RecordDefinition;
  const { prefix, undo, batches, text, timeZone, texts } = options;
  const maxRows = options.maxRows ?? MAX_EXPORT_ROWS;
  const sentences: EngineKitTexts = { ...ENGINE_KIT_TEXTS, ...texts };
  const show =
    text ?? ((ref: TextRef) => (typeof ref === "string" ? ref : ref.term));
  const table = recordTable(record, prefix);
  const tableName = identifier(table.name, "table name");
  const columns: readonly RecordColumn[] = recordColumns(record, prefix);
  const fields = record.fields as Readonly<Record<string, FieldDef>>;
  const store = createStore(context.data, table);
  const sequences = createSequences(context.data);
  const eventPrefix = `${prefix.slice(0, -1).replaceAll("_", "")}.${record.id}`;
  const localFields = new Set(
    Object.entries(fields)
      .filter(([, field]) => field.local === true)
      .map(([name]) => name)
  );
  const bondFields = new Set(
    Object.entries(fields)
      .filter(([, field]) => field.bond === true)
      .map(([name]) => name)
  );

  const invalid = (issues: readonly FieldIssue[]): never => {
    throw new EngineError(sentences.invalidInput, "INVALID", {
      fields: [...issues],
    });
  };
  const notFound = (): never => {
    throw new EngineError(sentences.recordNotFound, "NOT_FOUND", {
      details: { reason: "recordNotFound" },
    });
  };

  /**
   * A stored row as the record's row: common columns and fields, a boolean as a boolean, a
   * `ref-list` as its ids, a `rows` field as its rows.
   */
  const toRow = (raw: Readonly<Record<string, unknown>>): RowOf<F> => {
    const row: Record<string, unknown> = {
      id: raw.id,
      version: raw.version,
      created_at: raw.created_at,
      updated_at: raw.updated_at,
      deleted_at: raw.deleted_at,
    };
    for (const [name, field] of Object.entries(fields))
      row[name] =
        field.kind === "boolean"
          ? raw[name] === 1
          : field.kind === "ref-list" || field.kind === "rows"
            ? typeof raw[name] === "string"
              ? (JSON.parse(raw[name]) as unknown[])
              : (raw[name] ?? [])
            : (raw[name] ?? null);
    return row as RowOf<F>;
  };

  /** A row's field values only, as `columnValues` takes them. */
  const valuesOf = (row: RowOf<F>): Record<string, StoredValue> => {
    const values: Record<string, StoredValue> = {};
    for (const name of Object.keys(fields))
      values[name] = (row as Record<string, StoredValue>)[name] as StoredValue;
    return values;
  };

  const titleOf = (values: Readonly<Record<string, StoredValue>>): string => {
    const title = ownValue(values, record.title);
    const one = (): string => show({ term: record.terms.one });
    if (title === null || title === undefined) return one();
    const field = fields[record.title];
    // A record named by the one it refers to is called by that one's name.
    return field?.kind === "ref"
      ? (refTexts(field, [String(title)]).get(String(title)) ?? one())
      : String(title);
  };

  const emit = (
    event: string,
    row: RowOf<F>,
    said: Pick<CheckedInput, "accept"> = {}
  ): void => {
    context.events.emit({
      type: `${eventPrefix}.${event}`,
      row,
      ...said,
    } as never);
  };

  const tracked = <T>(label: string, work: () => T): T =>
    undo === undefined ? context.transaction(work) : undo.track(label, work);

  /** The live record other than `self` that holds these columns' values, if any. */
  const takenBy = (
    where: Readonly<Record<string, SqlValue>>,
    self: string | null
  ): boolean =>
    context.db
      .prepare(
        `SELECT 1 AS taken FROM ${tableName} WHERE ${Object.keys(where)
          .map((column) => `${identifier(column, "column name")} = ?`)
          .join(" AND ")} AND deleted_at IS NULL AND id IS NOT ? LIMIT 1`
      )
      .get(...Object.values(where), self) !== undefined;

  /**
   * What another live record already holds: each code (by its folded key) and each unique
   * group with every member given (a group with an empty member is never a duplicate).
   */
  const uniqueIssues = (
    values: Readonly<Record<string, StoredValue>>,
    self: string | null
  ): FieldIssue[] => {
    const written = columnValues(columns, values);
    const issues: FieldIssue[] = [];
    for (const column of columns) {
      const key = written[column.name];
      if (column.role !== "key" || key === null || key === undefined) continue;
      if (takenBy({ [column.name]: key }, self))
        issues.push({ field: column.field, message: sentences.valueTaken });
    }
    for (const group of record.unique ?? []) {
      const where: Record<string, SqlValue> = {};
      for (const field of group) {
        const column = fields[field]?.kind === "code" ? `${field}_key` : field;
        where[column] = (
          Object.hasOwn(written, column) ? written[column] : null
        ) as SqlValue;
      }
      if (Object.values(where).some((value) => value === null)) continue;
      if (takenBy(where, self))
        for (const field of group)
          // A code taken on its own is named once, not again for its group.
          if (!issues.some((issue) => issue.field === field))
            issues.push({ field, message: sentences.valueTaken });
    }
    return issues;
  };

  /** Each reference given that names no live record, a `rows` field's columns among them. */
  const refIssues = (
    values: Readonly<Record<string, StoredValue>>
  ): FieldIssue[] => {
    const isMissing = (field: FieldDef, ids: readonly unknown[]): boolean => {
      if (field.kind !== "ref" && field.kind !== "ref-list") return false;
      const target = identifier(
        refTable(field, prefix) as string,
        "table name"
      );
      const found = context.db.prepare(
        `SELECT 1 AS found FROM ${target} WHERE id = ? AND deleted_at IS NULL`
      );
      return ids.some(
        (id) => typeof id === "string" && found.get(id) === undefined
      );
    };
    return Object.entries(values)
      .filter(([name, value]) => {
        const field = fields[name] as FieldDef;
        return field.kind === "rows"
          ? Object.entries(field.columns).some(([column, def]) =>
              isMissing(
                def as FieldDef,
                (value as Record<string, unknown>[]).map((row) => row[column])
              )
            )
          : isMissing(field, [value].flat());
      })
      .map(([name]) => ({ field: name, message: sentences.refMissing }));
  };

  /** The record's own rule over the row as it will be. */
  const ruleIssues = (row: RowOf<F>, previous: RowOf<F> | null) =>
    record.rules === undefined
      ? []
      : record.rules(row as RowOf, {
          isNew: previous === null,
          previous: previous as RowOf | null,
        });

  /** Fills each empty code that has a sequence with the series' next number. */
  const numbered = (
    values: Readonly<Record<string, StoredValue>>,
    series = sequences
  ): Record<string, StoredValue> => {
    const filled = { ...values };
    for (const [name, field] of Object.entries(fields)) {
      if (field.kind !== "code" || field.sequence === undefined) continue;
      if ((ownValue(filled, name) ?? null) !== null) continue;
      const { key, prefix: before = "", width = 5 } = field.sequence;
      filled[name] = series.next(key, { prefix: before, width }).text;
    }
    return filled;
  };

  /** Adds a record whose values are checked; the caller has opened the transaction. */
  const insert = (
    values: Readonly<Record<string, StoredValue>>,
    target: Store = store,
    series = sequences
  ): RowOf<F> => {
    const filled = numbered(values, series);
    const conflicts = uniqueIssues(filled, null);
    if (conflicts.length > 0)
      throw new EngineError(sentences.valueTaken, "CONFLICT", {
        fields: conflicts,
      });
    const issues = [
      ...refIssues(filled),
      ...ruleIssues(draftRow(fields, filled) as RowOf<F>, null),
    ];
    if (issues.length > 0) invalid(issues);
    return toRow(target.insert(columnValues(columns, filled)));
  };

  /** The required fields a change brings into the form without a value. */
  const askedIssues = (
    after: RowOf<F>,
    changed: Readonly<Record<string, StoredValue>>
  ): FieldIssue[] =>
    Object.entries(fields as FieldMap)
      .filter(
        ([name, field]) =>
          field.required === true &&
          field.visibleWhen !== undefined &&
          Object.hasOwn(changed, field.visibleWhen.field) &&
          !Object.hasOwn(changed, name) &&
          isFieldVisible(field, after) &&
          (after as Record<string, unknown>)[name] === null
      )
      .map(([field]) => ({ field, message: sentences.fieldRequired }));

  /** Changes a record whose values are checked; the caller has opened the transaction. */
  const update = (
    previous: RowOf<F>,
    version: number,
    values: Readonly<Record<string, StoredValue>>
  ): RowOf<F> => {
    if (previous.version !== version)
      throw new DataError(
        context.data.texts.versionConflict,
        "VERSION_CONFLICT",
        {
          details: { currentVersion: previous.version },
        }
      );
    const merged = { ...valuesOf(previous), ...values };
    const conflicts = uniqueIssues(merged, previous.id);
    if (conflicts.length > 0)
      throw new EngineError(sentences.valueTaken, "CONFLICT", {
        fields: conflicts,
      });
    // Only what the save names anew is checked: a list keeps an id that was removed since.
    const changedRefs = Object.fromEntries(
      Object.entries(values)
        .map(([name, value]): [string, StoredValue] => {
          const before = (previous as Record<string, unknown>)[name];
          return [
            name,
            Array.isArray(value)
              ? value.filter((id) => !(before as string[]).includes(id))
              : value,
          ];
        })
        .filter(
          ([name, value]) =>
            (previous as Record<string, unknown>)[name] !== value
        )
    );
    const after = toRow({ ...previous, ...merged });
    const issues = [
      ...askedIssues(after, values),
      ...refIssues(changedRefs),
      ...ruleIssues(after, previous),
    ];
    if (issues.length > 0) invalid(issues);
    const written = columnValues(columns, values);
    const stored = columnValues(columns, valuesOf(previous));
    // A final document changes only its bonds (data contract §2.1): its other columns go to the
    // store only when they change, and the store refuses them then (`DOCUMENT_FINAL`).
    const final =
      record.final !== undefined &&
      (previous as Record<string, unknown>)[record.final] !== null;
    const versioned: Record<string, StoredValue> = {};
    const local: Record<string, StoredValue> = {};
    const bonds: Record<string, SqlValue> = {};
    for (const column of columns) {
      if (!Object.hasOwn(written, column.name)) continue;
      const value = written[column.name] as StoredValue;
      if (bondFields.has(column.field)) bonds[column.name] = value as SqlValue;
      else if (localFields.has(column.field)) local[column.name] = value;
      else if (!final || value !== stored[column.name])
        versioned[column.name] = value;
    }
    let raw: Record<string, unknown> =
      final && Object.keys(versioned).length === 0
        ? store.require(previous.id)
        : store.update(previous.id, version, versioned);
    for (const [column, value] of Object.entries(bonds))
      raw = store.link(previous.id, column, value);
    if (Object.keys(local).length > 0) raw = store.setLocal(previous.id, local);
    return toRow(raw);
  };

  const get = (id: string, { deleted = false } = {}): RowOf<F> => {
    const raw = store.get(id, { deleted: true });
    if (raw === undefined || (raw.deleted_at !== null && !deleted))
      return notFound();
    return toRow(raw);
  };

  const save = (input: unknown): RowOf<F> => {
    const checked = checkRecordInput(record, input, { texts });
    if (checked.issues.length > 0) invalid(checked.issues);
    refuseUnreadAnswers(checked, options.asks, sentences);
    const said = checked.accept === undefined ? {} : { accept: checked.accept };
    if (checked.id === null)
      return context.transaction(() => {
        const label = sentences.undoSaved(
          titleOf(numberedPreview(checked.values))
        );
        const row = tracked(label, () => insert(checked.values));
        emit("saved", row, said);
        return row;
      });
    return context.transaction(() => {
      const previous = get(checked.id as string);
      const label = sentences.undoSaved(
        titleOf({ ...valuesOf(previous), ...checked.values })
      );
      const row = tracked(label, () =>
        update(previous, checked.version as number, checked.values)
      );
      emit("saved", row, said);
      return row;
    });
  };

  /** The values with each empty sequenced code as its next number would read, nothing taken. */
  const numberedPreview = (
    values: Readonly<Record<string, StoredValue>>
  ): Record<string, StoredValue> => {
    const filled = { ...values };
    for (const [name, field] of Object.entries(fields)) {
      if (field.kind !== "code" || field.sequence === undefined) continue;
      if ((ownValue(filled, name) ?? null) !== null) continue;
      const { key, prefix: before = "", width = 5 } = field.sequence;
      filled[name] = sequences.format(sequences.peek(key) + 1, {
        prefix: before,
        width,
      });
    }
    return filled;
  };

  const remove = ({ id, version }: RecordVersion): RowOf<F> =>
    context.transaction(() => {
      const previous = get(id);
      const row = tracked(
        sentences.undoRemoved(titleOf(valuesOf(previous))),
        () => toRow(store.remove(id, version))
      );
      emit("removed", row);
      return row;
    });

  const restore = ({ id, version }: RecordVersion): RowOf<F> =>
    context.transaction(() => {
      const previous = get(id, { deleted: true });
      if (previous.deleted_at !== null && previous.version === version) {
        const conflicts = uniqueIssues(valuesOf(previous), id);
        if (conflicts.length > 0)
          throw new EngineError(sentences.valueTaken, "CONFLICT", {
            fields: conflicts,
          });
      }
      const row = tracked(
        sentences.undoRestored(titleOf(valuesOf(previous))),
        () => toRow(store.restore(id, version))
      );
      emit("restored", row);
      return row;
    });

  /** Runs one record's part of a bulk action; a refusal skips the record with its reason. */
  const bulk = (
    items: readonly RecordVersion[],
    label: string,
    work: (item: RecordVersion) => void
  ): RecordBulkReport => {
    const skipped: { id: string; code: string; message: string }[] = [];
    let changed = 0;
    context.transaction(() =>
      tracked(label, () => {
        for (const item of items) {
          try {
            context.transaction(() => work(item));
            changed += 1;
          } catch (error) {
            if (!isServiceError(error)) throw error;
            skipped.push({
              id: item.id,
              code: error.code,
              message: error.message,
            });
          }
        }
      })
    );
    return { ok: true, changed, skipped };
  };

  const bulkUpdate: RecordRepository<F>["bulkUpdate"] = ({ items, patch }) => {
    const allowed = record.bulk?.update ?? [];
    const checked = checkRecordInput(record, patch, {
      only: allowed,
      partial: true,
      texts,
    });
    if (checked.issues.length > 0) invalid(checked.issues);
    if (Object.keys(checked.values).length === 0 || checked.id !== null)
      invalid([{ field: "patch", message: sentences.fieldUnknown }]);
    return bulk(items, sentences.undoBulkUpdated(items.length), (item) => {
      const row = update(get(item.id), item.version, checked.values);
      emit("saved", row);
    });
  };

  const bulkRemove: RecordRepository<F>["bulkRemove"] = ({ items }) => {
    if (record.bulk?.remove !== true)
      invalid([{ field: "items", message: sentences.fieldUnknown }]);
    return bulk(items, sentences.undoBulkRemoved(items.length), (item) => {
      get(item.id);
      emit("removed", toRow(store.remove(item.id, item.version)));
    });
  };

  const checkedQuery = (query: unknown): CheckedQuery => {
    const checked = checkRecordQuery(record, query, texts);
    if ("issues" in checked) return invalid(checked.issues);
    return checked.query;
  };

  const list = (query?: unknown): RecordPage<RowOf<F>> => {
    const checked = checkedQuery(query);
    const { where, params } = filterSql(record, checked);
    const page = pageSql(record, checked, sentences);
    const rows = store.list({
      where: page.after === null ? where : `${where} AND ${page.after.where}`,
      params: page.after === null ? params : [...params, ...page.after.params],
      orderBy: page.orderBy,
      limit: checked.limit + 1,
      deleted: checked.deleted,
    });
    const more = rows.length > checked.limit;
    const shown = more ? rows.slice(0, checked.limit) : rows;
    // The first page that is the whole list says the count by itself.
    const counted =
      more || checked.cursor !== null
        ? countRows(
            context.db,
            `${tableName} WHERE deleted_at IS ${checked.deleted === "only" ? "NOT NULL" : "NULL"} AND (${where})`,
            params,
            checked.countLimit
          )
        : { total: shown.length };
    return {
      rows: shown.map(toRow),
      nextCursor: more
        ? page.cursorOf(shown.at(-1) as Record<string, unknown>)
        : null,
      ...counted,
    };
  };

  const totals = (query?: unknown): RecordTotals => {
    const checked = checkedQuery(query);
    const { where, params } = filterSql(record, checked);
    return readTotals(
      context.db,
      `${tableName} WHERE deleted_at IS ${checked.deleted === "only" ? "NOT NULL" : "NULL"} AND (${where})`,
      params,
      Object.fromEntries(
        (record.list.totals ?? []).map((field) => [
          field,
          identifier(field, "column name"),
        ])
      )
    );
  };

  /** Every row a query finds, in its order (an export, a list print); more than `most` are refused. */
  const allRows = (query: unknown, most: number): RowOf<F>[] => {
    const checked = checkedQuery(query);
    const { where, params } = filterSql(record, checked);
    const page = pageSql(record, { ...checked, cursor: null }, sentences);
    const rows = store.list({
      where,
      params,
      orderBy: page.orderBy,
      limit: most + 1,
      deleted: checked.deleted,
    });
    if (rows.length > most) throw exportTooLong(sentences, most);
    return rows.map(toRow);
  };

  /** The display text of the records a reference field names, read in chunks. */
  const refTexts = (
    field: RefFieldDef,
    ids: readonly string[]
  ): Map<string, string | null> => {
    const found = new Map<string, string | null>();
    const target = identifier(refTable(field, prefix) as string, "table name");
    const display = identifier(field.display, "column name");
    const unique = [...new Set(ids)];
    for (let start = 0; start < unique.length; start += 500) {
      const chunk = unique.slice(start, start + 500);
      const rows = context.db
        .prepare(
          `SELECT id, ${display} AS shown FROM ${target} WHERE id IN (${chunk.map(() => "?").join(", ")})`
        )
        .all(...chunk) as { id: string; shown: unknown }[];
      for (const row of rows)
        found.set(row.id, row.shown === null ? null : String(row.shown));
    }
    return found;
  };

  const exportTable = (query?: unknown): RecordExportTable =>
    recordExportTable(
      record,
      allRows(query, maxRows) as unknown as readonly Readonly<
        Record<string, unknown>
      >[],
      {
        text: show,
        refTexts,
        ...(timeZone === undefined ? {} : { timeZone }),
        texts: sentences,
      }
    );

  const print = (request: RecordPrintRequest): RecordPrintModel<RowOf<F>> => {
    const declared =
      record.print === undefined || record.print === false ? {} : record.print;
    const refuse = (): never =>
      invalid([{ field: "kind", message: sentences.invalidInput }]);
    if (request.kind === "list") {
      if (declared.list !== true) refuse();
      return {
        kind: "list",
        template: null,
        fields: record.list.columns.map((column) => column.field),
        rows: allRows(request.query, Math.min(maxRows, MAX_PRINT_ROWS)),
      };
    }
    if (request.kind === "detail") {
      if (declared.detail === undefined) refuse();
      return {
        kind: "detail",
        template: (declared.detail as { template: string }).template,
        fields: Object.keys(fields),
        rows: [get(request.id)],
      };
    }
    const label = declared.label ?? refuse();
    return {
      kind: "label",
      template: label.template,
      fields: [...label.fields],
      rows: request.ids.map((id) => get(id)),
    };
  };

  const imports = createRecordImport({
    context,
    record,
    store,
    columns,
    prefix,
    sentences,
    timeZone,
    show,
    ...(batches === undefined ? {} : { batches }),
    get: (id) => get(id) as RowOf,
    all: () =>
      (
        context.db
          .prepare(
            `SELECT * FROM ${identifier(tableName, "table name")} WHERE deleted_at IS NULL ORDER BY id`
          )
          .all() as Record<string, unknown>[]
      ).map((raw) => toRow(raw) as RowOf),
    ...(options.asks === undefined ? {} : { asks: options.asks }),
    insert: (values, said) => {
      const row = insert(values);
      emit("saved", row, said);
      return row as RowOf;
    },
    update: (previous, version, values, said) => {
      const row = update(previous as RowOf<F>, version, values);
      emit("saved", row, said);
      return row as RowOf;
    },
  });

  const sampleSeeder: SampleSeeder = (sample) => {
    if (record.sample === undefined) return;
    const target = createStore(sample, table);
    const series = createSequences(sample);
    const rows = record.sample({
      idsOf: (other) => sampleIds(sample, `${prefix}${other}`),
    });
    sample.transaction(() => {
      for (const row of rows) {
        const checked = checkRecordInput(record, row, { texts });
        if (checked.issues.length > 0 || checked.id !== null)
          throw new TypeError(
            `${tableName}: a sample row is refused (${checked.issues
              .map((issue) => `${issue.field}: ${issue.message}`)
              .join("; ")})`
          );
        insert(checked.values, target, series);
      }
    });
  };

  return Object.freeze({
    definition,
    table,
    store,
    list,
    totals,
    get,
    save,
    remove,
    restore,
    bulkUpdate,
    bulkRemove,
    exportTable,
    importPreview: imports.preview,
    importCommit: imports.commit,
    importUndo: imports.undo,
    print,
    sampleSeeder,
  });
};

export type { RecordRepository, RecordRepositoryOptions };
export { createRecordRepository };
