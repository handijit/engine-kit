import {
  createImportPipeline,
  isServiceError,
  uniqueKey,
} from "@handijitcom/data";
import type { FieldIssue, ImportBatchStore, WireCell } from "@handijitcom/data";
import { identifier } from "@handijitcom/data/sqlite";
import type { SqlValue, Store } from "@handijitcom/data/sqlite";
import {
  checkRecordInput,
  columnValues,
  EngineError,
  readCell,
  recordSchemas,
  refTable,
} from "@handijitcom/engine-kit";
import type {
  EngineKitTexts,
  FieldDef,
  RecordColumn,
  RecordDefinition,
  RecordImportCommit,
  RecordImportReport,
  RecordImportRequest,
  RecordImportRow,
  RecordImportUndo,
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

/** What the import needs of its repository. */
type RecordImportOptions = {
  context: Pick<EngineContext, "db" | "data" | "transaction">;
  record: RecordDefinition;
  store: Store;
  columns: readonly RecordColumn[];
  prefix: string;
  sentences: EngineKitTexts;
  show: (ref: TextRef) => string;
  batches?: ImportBatchStore<RecordImportStep>;
  get: (id: string) => RowOf;
  insert: (values: Readonly<Record<string, StoredValue>>) => RowOf;
  update: (
    previous: RowOf,
    version: number,
    values: Readonly<Record<string, StoredValue>>
  ) => RowOf;
};

/** A record's import: a dry run, a commit and an undo by batch. */
type RecordImport = {
  readonly preview: (request: unknown) => RecordImportReport;
  readonly commit: (request: unknown) => RecordImportCommit;
  readonly undo: (batchId: number) => RecordImportUndo;
};

/** The import's request as the pipeline names it: its kind and file. */
type PipelineRequest = RecordImportRequest & {
  readonly kind: string;
  readonly fileName: string;
};

/** The undo of a commit that went beyond what the trial leaves. */
class TooMany extends Error {
  constructor(readonly report: RecordImportReport) {
    super("too many");
  }
}

/**
 * A record's spreadsheet import over `@handijitcom/data`'s pipeline: each mapped cell read for its
 * field (`readCell`: a number at its scale with the rounded warning, a reference by the display
 * text of its record), a row whose key finds a live record updates it (under the version it
 * has), every other row adds one; each row goes through the save's own checks in a savepoint of
 * its own, so the dry run reports what a commit would do, row by row (a code twice in the file
 * included). A commit writes the file whole or not at all and keeps how to take it back.
 */
const createRecordImport = ({
  context,
  record,
  store,
  columns,
  prefix,
  sentences,
  show,
  batches,
  get,
  insert,
  update,
}: RecordImportOptions): RecordImport => {
  const fields = record.fields as Readonly<Record<string, FieldDef>>;
  const schema = recordSchemas(record, sentences).importRequest;
  const keyField =
    record.import === false || record.import === undefined
      ? undefined
      : record.import.key;
  const tableName = store.table.name;
  // A local column moves no version, so an undo under the version leaves it as it is.
  const local = new Set(
    columns
      .filter((column) => column.spec.local === true)
      .map((column) => column.name)
  );

  /** The import request checked by the record's schema, or the refusal of what is wrong. */
  const checked = (request: unknown): PipelineRequest => {
    const result = schema["~standard"].validate(request) as
      | { value: RecordImportRequest }
      | {
          issues: readonly { message: string; path?: readonly PropertyKey[] }[];
        };
    if ("issues" in result)
      throw new EngineError(sentences.invalidInput, "INVALID", {
        fields: result.issues.map((issue) => ({
          field: (issue.path as readonly PropertyKey[]).map(String).join("."),
          message: issue.message,
        })),
      });
    return { ...result.value, kind: `record:${record.id}` };
  };

  /** A finder of live records of a reference field's table by their display text (folded). */
  const finders = new Map<string, (text: string) => string | null>();
  const finderOf = (name: string): ((text: string) => string | null) => {
    const known = finders.get(name);
    if (known !== undefined) return known;
    const field = fields[name] as Extract<
      FieldDef,
      { kind: "ref" | "ref-list" }
    >;
    const target = identifier(refTable(field, prefix) as string, "table name");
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
    const find = (text: string): string | null =>
      ids.has(text) ? text : (byText.get(uniqueKey(text)) ?? null);
    finders.set(name, find);
    return find;
  };

  /** The live record a row's key value names, if any. */
  const existing = (value: StoredValue): RowOf | null => {
    if (keyField === undefined || value === null) return null;
    const field = fields[keyField] as FieldDef;
    const column = field.kind === "code" ? `${keyField}_key` : keyField;
    const key = field.kind === "code" ? uniqueKey(String(value)) : value;
    const found = context.db
      .prepare(
        `SELECT id FROM ${identifier(tableName, "table name")} WHERE ${identifier(column, "column name")} = ? AND deleted_at IS NULL LIMIT 1`
      )
      .get(key as string | number) as { id: string } | undefined;
    return found === undefined ? null : get(found.id);
  };

  const process = (
    request: PipelineRequest,
    rows: readonly (readonly WireCell[])[],
    apply: boolean
  ): { report: RecordImportReport; undo: RecordImportStep[] } => {
    finders.clear();
    const mapping = Object.entries(request.mapping).filter(
      (entry): entry is [string, number] => entry[1] !== null
    );
    const first = request.firstRow as number;
    const seenKeys = new Set<string>();
    const report: RecordImportRow[] = [];
    const steps: RecordImportStep[] = [];
    let createCount = 0;
    let updateCount = 0;
    let warningCount = 0;
    rows.forEach((cells, index) => {
      const rowNumber = first + index;
      const issues: FieldIssue[] = [];
      const warnings: FieldIssue[] = [];
      const values: Record<string, StoredValue> = {};
      for (const [name, column] of mapping) {
        const field = fields[name] as FieldDef;
        const result = readCell(field, cells[column] ?? null, {
          text: show,
          ...(field.kind === "ref" || field.kind === "ref-list"
            ? { findRef: finderOf(name) }
            : {}),
          texts: sentences,
        });
        if (!result.ok) issues.push({ field: name, message: result.message });
        else {
          values[name] = result.value;
          if (result.warning !== null)
            warnings.push({ field: name, message: result.warning });
        }
      }
      const keyValue =
        keyField === undefined ? null : (values[keyField] ?? null);
      if (keyValue !== null && issues.length === 0) {
        const seen = uniqueKey(String(keyValue));
        if (seenKeys.has(seen))
          issues.push({
            field: keyField as string,
            message: sentences.importDuplicateKey,
          });
        seenKeys.add(seen);
      }
      const previous = issues.length === 0 ? existing(keyValue) : null;
      let id: string | null = previous?.id ?? null;
      if (issues.length === 0) {
        const input =
          previous === null
            ? values
            : { ...values, id: previous.id, version: previous.version };
        const check = checkRecordInput(record, input, { texts: sentences });
        issues.push(...check.issues);
        if (issues.length === 0) {
          try {
            const before =
              previous === null
                ? null
                : (store.get(previous.id) as Record<string, unknown>);
            const written = context.transaction(() =>
              previous === null
                ? insert(check.values)
                : update(previous, previous.version, check.values)
            );
            id = written.id;
            if (before === null)
              steps.push({
                id: rowNumber,
                table: tableName,
                rowId: written.id,
                op: "insert",
                version: written.version,
              });
            else if (written.version !== before.version) {
              const after = store.get(written.id) as Record<string, unknown>;
              const earlier: Record<string, SqlValue> = {};
              for (const column of Object.keys(
                columnValues(columns, check.values)
              ))
                if (!local.has(column) && after[column] !== before[column])
                  earlier[column] = (before[column] ?? null) as SqlValue;
              steps.push({
                id: rowNumber,
                table: tableName,
                rowId: written.id,
                op: "update",
                version: written.version,
                previous: earlier,
              });
            }
          } catch (error) {
            if (!isServiceError(error)) throw error;
            issues.push(
              ...(error.fields.length > 0
                ? error.fields.map(({ field, message }) => ({ field, message }))
                : [{ field: "", message: error.message }])
            );
          }
        }
      }
      if (issues.length > 0) id = previous?.id ?? null;
      const action =
        issues.length > 0 ? "error" : previous === null ? "create" : "update";
      if (action === "create") createCount += 1;
      if (action === "update") updateCount += 1;
      warningCount += warnings.length;
      report.push({
        row: rowNumber,
        action,
        id: action === "create" && !apply ? null : id,
        issues,
        warnings,
      });
    });
    const result: RecordImportReport = {
      createCount,
      updateCount,
      errorCount: report.filter((row) => row.action === "error").length,
      warningCount,
      rows: report,
    };
    if (
      apply &&
      request.maxCreates !== undefined &&
      createCount > request.maxCreates
    )
      throw new TooMany(result);
    return { report: result, undo: steps };
  };

  const takeBack = (step: RecordImportStep) => {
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
  };

  const missing: ImportBatchStore<RecordImportStep> = new Proxy(
    {} as ImportBatchStore<RecordImportStep>,
    {
      get: () => () => {
        throw new TypeError(
          `createRecordRepository(${tableName}): an import commit and undo need \`batches\``
        );
      },
    }
  );

  const pipeline = createImportPipeline<
    PipelineRequest,
    readonly WireCell[],
    RecordImportReport,
    RecordImportStep
  >({
    db: { transaction: context.transaction },
    process,
    undo: takeBack,
    batches: batches ?? missing,
  });

  const preview = (request: unknown): RecordImportReport => {
    const valid = checked(request);
    return pipeline.preview(valid, valid.rows);
  };

  const commit = (request: unknown): RecordImportCommit => {
    const valid = checked(request);
    try {
      const result = pipeline.commit(valid, valid.rows);
      if (result.ok) return result;
      return {
        ok: false,
        code: "INVALID",
        message: result.message,
        fields: [],
        details: {},
        report: result.report,
      };
    } catch (error) {
      if (!(error instanceof TooMany)) throw error;
      return {
        ok: false,
        code: "LIMIT_REACHED",
        message: sentences.importTooMany(valid.maxCreates as number),
        fields: [],
        details: { maxCreates: valid.maxCreates as number },
        report: error.report,
      };
    }
  };

  const undo = (batchId: number): RecordImportUndo => ({
    ok: true,
    ...pipeline.undoBatch(batchId),
  });

  return { preview, commit, undo };
};

export type { RecordImportStep };
export { createRecordImport };
