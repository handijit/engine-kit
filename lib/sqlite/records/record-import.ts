import { uniqueKey } from "@handijitcom/data";
import type { ImportBatchStore } from "@handijitcom/data";
import { identifier } from "@handijitcom/data/sqlite";
import type { SqlValue, Store } from "@handijitcom/data/sqlite";
import {
  columnValues,
  createFoldIndex,
  importFold,
  recordImportCore,
  refTable,
} from "@handijitcom/engine-kit";
import type {
  EngineKitTexts,
  FieldDef,
  RecordAsks,
  RecordColumn,
  RecordDefinition,
  RecordImportCore,
  RowOf,
  StoredValue,
  TextRef,
} from "@handijitcom/engine-kit";

import type { EngineContext } from "../engine-context";

/**
 * One step an import's undo takes back (kept with its batch): a record it added (removed
 * again) or changed (its earlier values written back), under the version the import left it at.
 */
type RecordImportStep = {
  /** The sheet's row number, which an undo's report names. */
  readonly id: number;
  readonly table: string;
  readonly rowId: string;
  readonly op: "insert" | "update";
  readonly version: number;
  readonly previous?: Readonly<Record<string, SqlValue>>;
};

/** How many records a duplicate hint names for one field of a row at most. */
const MAX_CANDIDATES = 50;

/** The questions of a row answered with yes. */
type Said = { readonly accept?: readonly string[] };

/** What the import needs of its repository. */
type RecordImportOptions = {
  context: Pick<EngineContext, "db" | "data" | "transaction">;
  record: RecordDefinition;
  store: Store;
  columns: readonly RecordColumn[];
  prefix: string;
  sentences: EngineKitTexts;
  timeZone?: string | undefined;
  show: (ref: TextRef) => string;
  batches?: ImportBatchStore<RecordImportStep>;
  get: (id: string) => RowOf;
  /** Every live record. */
  all: () => Iterable<RowOf>;
  asks?: RecordAsks;
  insert: (values: Readonly<Record<string, StoredValue>>, said: Said) => RowOf;
  update: (
    previous: RowOf,
    version: number,
    values: Readonly<Record<string, StoredValue>>,
    said: Said
  ) => RowOf;
};

/**
 * A record's spreadsheet import over its table (`recordImportCore` reads and checks the rows):
 * a reference found by the display text of its table's live records (two with the same text:
 * neither), the key by its column (a code by its folded key), a write by the repository's own
 * insert and update, and an undo step that writes the earlier columns back under the version.
 */
const createRecordImport = ({
  context,
  record,
  store,
  columns,
  prefix,
  sentences,
  timeZone,
  show,
  batches,
  get,
  all,
  asks,
  insert,
  update,
}: RecordImportOptions): RecordImportCore => {
  const fields = record.fields as Readonly<Record<string, FieldDef>>;
  const tableName = store.table.name;
  // A local column moves no version, so an undo under the version leaves it as it is.
  const local = new Set(
    columns
      .filter((column) => column.spec.local === true)
      .map((column) => column.name)
  );

  /** The live records whose field holds `value` as stored (a code by its folded key column). */
  const holding = (name: string, value: StoredValue, limit: number) => {
    const field = fields[name] as FieldDef;
    const column = field.kind === "code" ? `${name}_key` : name;
    const key = field.kind === "code" ? uniqueKey(String(value)) : value;
    return (
      context.db
        .prepare(
          `SELECT id FROM ${identifier(tableName, "table name")} WHERE ${identifier(column, "column name")} = ? AND deleted_at IS NULL ORDER BY id LIMIT ?`
        )
        .all(key as string | number, limit) as { id: string }[]
    ).map((row) => row.id);
  };

  /** Every live record by a field compared in the definition's own form. */
  const folded = createFoldIndex(record, (name) =>
    (
      context.db
        .prepare(
          `SELECT id, ${identifier(name, "column name")} AS value FROM ${identifier(tableName, "table name")} WHERE deleted_at IS NULL ORDER BY id`
        )
        .all() as { id: string; value: unknown }[]
    ).values()
  );
  const matching = (
    name: string,
    value: StoredValue,
    limit: number
  ): readonly string[] =>
    importFold(record, name).isOwn
      ? folded.find(name, value).slice(0, limit)
      : holding(name, value, limit);

  return recordImportCore<RecordImportStep>({
    record,
    transaction: context.transaction,
    ...(batches === undefined ? {} : { batches }),
    owner: `createRecordRepository(${tableName})`,
    text: show,
    ...(timeZone === undefined ? {} : { timeZone }),
    texts: sentences,
    refFinder: (field) => {
      const target = identifier(
        refTable(field, prefix) as string,
        "table name"
      );
      const display = identifier(field.display, "column name");
      const byText = new Map<string, string | null>();
      const ids = new Set<string>();
      for (const row of context.db
        .prepare(
          `SELECT id, ${display} AS shown FROM ${target} WHERE deleted_at IS NULL`
        )
        .all() as { id: string; shown: unknown }[]) {
        ids.add(row.id);
        if (row.shown === null) continue;
        const key = uniqueKey(String(row.shown));
        // Two live records with the same display text: neither is named by it.
        byText.set(key, byText.has(key) ? null : row.id);
      }
      return (text) =>
        ids.has(text) ? text : (byText.get(uniqueKey(text)) ?? null);
    },
    onRun: folded.reset,
    existing: (keyField, value) => {
      const found = matching(keyField, value, 1)[0];
      return found === undefined ? null : get(found);
    },
    duplicates: {
      find: (field, value) => matching(field, value, MAX_CANDIDATES),
      get,
      all,
    },
    ...(asks === undefined ? {} : { asks }),
    write: (rowNumber, previous, values, accept) => {
      const said: Said = accept === undefined ? {} : { accept };
      const before =
        previous === null
          ? null
          : (store.get(previous.id) as Record<string, unknown>);
      const written =
        previous === null
          ? insert(values, said)
          : update(previous as RowOf, previous.version, values, said);
      if (before === null)
        return {
          id: written.id,
          step: {
            id: rowNumber,
            table: tableName,
            rowId: written.id,
            op: "insert",
            version: written.version,
          },
        };
      if (written.version === before.version)
        return { id: written.id, step: null };
      const after = store.get(written.id) as Record<string, unknown>;
      const earlier: Record<string, SqlValue> = {};
      for (const column of Object.keys(columnValues(columns, values)))
        if (!local.has(column) && after[column] !== before[column])
          earlier[column] = (before[column] ?? null) as SqlValue;
      return {
        id: written.id,
        step: {
          id: rowNumber,
          table: tableName,
          rowId: written.id,
          op: "update",
          version: written.version,
          previous: earlier,
        },
      };
    },
    takeBack: (step) => {
      const raw = store.get(step.rowId, { deleted: true });
      if (
        raw === undefined ||
        raw.version !== step.version ||
        raw.deleted_at !== null
      )
        return {
          done: 0,
          skipped: [{ id: step.id, reason: sentences.importChanged }],
        };
      if (step.op === "insert") store.remove(step.rowId, step.version);
      else
        store.update(
          step.rowId,
          step.version,
          step.previous as Readonly<Record<string, SqlValue>>
        );
      return { done: 1, skipped: [] };
    },
  });
};

export type { RecordImportStep };
export { createRecordImport };
