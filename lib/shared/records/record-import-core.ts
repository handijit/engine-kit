import {
  createImportPipeline,
  isServiceError,
  uniqueKey,
} from "@handijitcom/data";
import type {
  FieldIssue,
  ImportBatchStore,
  UndoOutcome,
  WireCell,
} from "@handijitcom/data";

import { EngineError } from "../errors/engine-error";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import type {
  FieldDef,
  RecordDefinition,
  RecordExportTable,
  RecordImportCommit,
  RecordImportReport,
  RecordImportRequest,
  RecordImportRow,
  RecordImportUndo,
  TextRef,
} from "../../types/records";
import { exportKind, plainText, readCell, writeCell } from "./record-cells";
import { recordSchemas } from "./record-schemas";
import { checkRecordInput } from "./record-values";
import type { StoredValue } from "./record-values";

/** A reference field: what an import finds and an export names by its record's display text. */
type RefFieldDef = Extract<FieldDef, { kind: "ref" | "ref-list" }>;

/** A live record as an import reads it: its id and version. */
type ImportedRow = { readonly id: string; readonly version: number };

/** Options of `recordImportCore`: what the record's owner (a table, a service) does itself. */
type RecordImportCoreOptions<Step extends { readonly id: number }> = {
  record: RecordDefinition;
  /** A transaction that rolls back on a throw and nests (a savepoint): each row runs in one. */
  transaction: <T>(work: () => T) => T;
  /** Where committed batches are kept; without it a commit and an undo throw a `TypeError`. */
  batches?: ImportBatchStore<Step>;
  /** Who needs `batches`, as the `TypeError` names it. */
  owner: string;
  /** A text as the user reads it: a term key resolved. */
  text?: (ref: TextRef) => string;
  texts?: Partial<EngineKitTexts>;
  /** A finder of a reference field's live records by display text (or id); made once per run. */
  refFinder: (field: RefFieldDef) => (text: string) => string | null;
  /** The live record whose import key field holds `value` (folded for a code), or null. */
  existing: (key: string, value: StoredValue) => ImportedRow | null;
  /**
   * Writes a row's checked values (`previous` null: adds a record); answers its id and the step
   * that takes the write back (null: nothing changed). A `ServiceError` is the row's issue.
   */
  write: (
    row: number,
    previous: ImportedRow | null,
    values: Readonly<Record<string, StoredValue>>
  ) => { readonly id: string; readonly step: Step | null };
  /** Takes one step back. */
  takeBack: (step: Step) => UndoOutcome;
};

/** A record's import: a dry run, a commit and an undo by batch. */
type RecordImportCore = {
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
 * A record's spreadsheet import over `@handijitcom/data`'s pipeline, whoever keeps its rows (the
 * record's table, a service): each mapped cell read for its field (`readCell`: a number at its
 * scale with the rounded warning, a reference by the display text of its record), a row whose
 * key finds a live record updates it (under the version it has), every other row adds one; each
 * row goes through the save's own checks (`checkRecordInput`) and is written in a savepoint of
 * its own, so the dry run reports what a commit would do, row by row (a key twice in the file
 * included). A commit writes the file whole or not at all and keeps how to take it back.
 */
const recordImportCore = <Step extends { readonly id: number }>({
  record,
  transaction,
  batches,
  owner,
  text = plainText,
  texts,
  refFinder,
  existing,
  write,
  takeBack,
}: RecordImportCoreOptions<Step>): RecordImportCore => {
  const sentences = textsWith(texts);
  const fields = record.fields as Readonly<Record<string, FieldDef>>;
  const schema = recordSchemas(record, texts).importRequest;
  const keyField =
    record.import === false || record.import === undefined
      ? undefined
      : record.import.key;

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

  const process = (
    request: PipelineRequest,
    rows: readonly (readonly WireCell[])[],
    apply: boolean
  ): { report: RecordImportReport; undo: Step[] } => {
    const finders = new Map<string, (text: string) => string | null>();
    const finderOf = (name: string): ((text: string) => string | null) => {
      const known = finders.get(name);
      if (known !== undefined) return known;
      const find = refFinder(fields[name] as RefFieldDef);
      finders.set(name, find);
      return find;
    };
    const mapping = Object.entries(request.mapping).filter(
      (entry): entry is [string, number] => entry[1] !== null
    );
    const first = request.firstRow as number;
    const seenKeys = new Set<string>();
    const report: RecordImportRow[] = [];
    const steps: Step[] = [];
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
          text,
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
      const previous =
        issues.length === 0 && keyValue !== null
          ? existing(keyField as string, keyValue)
          : null;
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
            const written = transaction(() =>
              write(rowNumber, previous, check.values)
            );
            id = written.id;
            if (written.step !== null) steps.push(written.step);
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

  const missing: ImportBatchStore<Step> = new Proxy(
    {} as ImportBatchStore<Step>,
    {
      get: () => () => {
        throw new TypeError(
          `${owner}: an import commit and undo need \`batches\``
        );
      },
    }
  );

  const pipeline = createImportPipeline<
    PipelineRequest,
    readonly WireCell[],
    RecordImportReport,
    Step
  >({
    db: { transaction },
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

/** What `recordExportTable` needs besides the record and its rows. */
type RecordExportOptions = {
  text?: (ref: TextRef) => string;
  /** The display texts of the records a reference field names (an id not found: none). */
  refTexts: (
    field: RefFieldDef,
    ids: readonly string[]
  ) => ReadonlyMap<string, string | null>;
  /** The company's time zone, for an exported instant. Default Europe/Istanbul. */
  timeZone?: string;
  texts?: Partial<EngineKitTexts>;
};

/**
 * A record's rows as an export's table (`writeCell` for each cell): the export's columns
 * (default the list's), each headed by its field's label, a reference by its record's display
 * text (read once for every id of the column).
 */
const recordExportTable = (
  record: RecordDefinition,
  rows: readonly Readonly<Record<string, unknown>>[],
  { text = plainText, refTexts, timeZone, texts }: RecordExportOptions
): RecordExportTable => {
  const fields = record.fields as Readonly<Record<string, FieldDef>>;
  const names =
    (record.export === false ? undefined : record.export?.columns) ??
    record.list.columns.map((column) => column.field);
  const lookups = new Map(
    names.map((name) => {
      const field = fields[name] as FieldDef;
      if (field.kind !== "ref" && field.kind !== "ref-list")
        return [name, new Map<string, string | null>()] as const;
      const ids = rows
        .flatMap((row) => row[name])
        .filter((id): id is string => typeof id === "string");
      return [name, refTexts(field, ids)] as const;
    })
  );
  return {
    name: text({ term: record.terms.many }),
    columns: names.map((name) => ({
      header: text((fields[name] as FieldDef).label),
      kind: exportKind(fields[name] as FieldDef),
    })),
    rows: rows.map((row) =>
      names.map((name) =>
        writeCell(
          fields[name] as FieldDef,
          (row[name] ?? null) as StoredValue,
          {
            text,
            refText: (id) =>
              (lookups.get(name) as ReadonlyMap<string, string | null>).get(id),
            ...(timeZone === undefined ? {} : { timeZone }),
            texts: textsWith(texts),
          }
        )
      )
    ),
  };
};

export type {
  ImportedRow,
  RecordExportOptions,
  RecordImportCore,
  RecordImportCoreOptions,
  RefFieldDef,
};
export { recordExportTable, recordImportCore };
