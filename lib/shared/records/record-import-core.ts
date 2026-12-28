import { createImportPipeline, isServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  ImportBatchStore,
  ServiceError,
  UndoOutcome,
  WireCell,
} from "@handijitcom/data";

import { EngineError } from "../errors/engine-error";
import { own } from "../helpers/own.helper";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import type {
  FieldDef,
  RecordDefinition,
  RecordExportTable,
  RecordImportAsk,
  RecordImportCommit,
  RecordImportReport,
  RecordImportRequest,
  RecordImportRow,
  RecordImportUndo,
  TextRef,
} from "../../types/records";
import { exportKind, plainText, readCell, writeCell } from "./record-cells";
import type { RefFieldDef } from "./record-cells";
import { inRecordCurrency } from "./field-currency";
import { importFold } from "./import-fold";
import { createImportLikeness } from "./import-likeness";
import type { ComparedRecord, RowLikeness } from "./import-likeness";
import { recordSchemas } from "./record-schemas";
import { asksBack, checkRecordInput } from "./record-values";
import type { RecordAsks, StoredValue } from "./record-values";

/**
 * A live record as an import reads it: its id and version. The record's own values beside them tell
 * the currency of an amount the file brings without one.
 */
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
  /** The company's time zone, for an instant's wall clock. Default Europe/Istanbul. */
  timeZone?: string;
  texts?: Partial<EngineKitTexts>;
  /** A finder of a reference field's live records by display text (or id); made once per run. */
  refFinder: (field: RefFieldDef) => (text: string) => string | null;
  /** Called before each run (a dry run, a commit): what the finders remember is read anew. */
  onRun?: () => void;
  /** The live record whose import key field holds `value` (folded for a code), or null. */
  existing: (key: string, value: StoredValue) => ImportedRow | null;
  /**
   * Writes a row's checked values (`previous` null: adds a record); answers its id and the step
   * that takes the write back (null: nothing changed). A `ServiceError` is the row's issue.
   */
  write: (
    row: number,
    previous: ImportedRow | null,
    values: Readonly<Record<string, StoredValue>>,
    /** The questions this row asked, each with a yes; absent for a row that asked none. */
    accept?: readonly string[]
  ) => { readonly id: string; readonly step: Step | null };
  /**
   * 2.33: `write` may refuse with a question (`details.accept`) and reads its `accept`: such a row
   * is asked about, not refused. Without it a question is an error like any other.
   */
  asks?: RecordAsks;
  /** Takes one step back. */
  takeBack: (step: Step) => UndoOutcome;
  /**
   * Needed by a definition with a duplicate hint (`import.duplicates`), else a `TypeError`:
   * `find` answers the live records whose hint field holds `value` (a code by its folded key),
   * `get` the live record a row's choice updates, or null.
   */
  duplicates?: {
    readonly find: (field: string, value: StoredValue) => readonly string[];
    readonly get: (id: string) => ImportedRow | null;
    /**
     * 2.15: the live records a field's value finds by an index of the owner's, undefined for a
     * field without one: a title is then looked for among all of them.
     */
    readonly known?: (
      field: string,
      value: string
    ) => readonly string[] | undefined;
    /**
     * 2.15: every live record, read at most twice for a run: finds the records a row is like by
     * its title or its values (`createImportLikeness`). Without it only the hint fields are asked.
     */
    readonly all?: () => Iterable<ComparedRecord>;
  };
};

/** A record's import: a dry run, a commit and an undo by batch. */
type RecordImportCore = {
  readonly preview: (request: unknown) => RecordImportReport;
  readonly commit: (request: unknown) => RecordImportCommit;
  readonly undo: (batchId: number) => RecordImportUndo;
};

/** What a file still asks when it is to be written: nothing of it is, until it is answered. */
class Unanswered extends Error {
  constructor(readonly report: RecordImportReport) {
    super("an import's questions are not answered");
  }
}

/** The import's request as the pipeline names it: its kind and file. */
type PipelineRequest = RecordImportRequest & {
  readonly kind: string;
  readonly fileName: string;
};

/**
 * A record's spreadsheet import over `@handijitcom/data`'s pipeline, whoever keeps its rows (the
 * record's table, a service): each mapped cell read for its field (`readCell`: a number at its
 * scale with the rounded warning, a reference by the display text of its record), a row whose
 * key finds a live record updates it (under the version it has), every other row adds one; each
 * row goes through the save's own checks (`checkRecordInput`) and is written in a savepoint of
 * its own, so the dry run reports what a commit would do, row by row (a key twice in the file
 * included). A row that names one further down the file (a parent, a formula's part) is tried
 * again once the others are written, so the file's order does not matter. A commit writes the file whole or not at all and keeps how to take it back.
 *
 * A row that would add a record names the live records it is like (`candidates`: by a hint field
 * of `import.duplicates`, by its title, or by every value it gives) and the earlier row of the file
 * it repeats (`repeats`); its choice in the request adds it anyway (the default), updates one of
 * those candidates or skips it. `isLikelySame` marks the rows the wizard leaves out by default.
 */
const recordImportCore = <Step extends { readonly id: number }>({
  record,
  transaction,
  batches,
  owner,
  text = plainText,
  timeZone,
  texts,
  refFinder,
  onRun,
  existing,
  write,
  asks,
  takeBack,
  duplicates,
}: RecordImportCoreOptions<Step>): RecordImportCore => {
  const sentences = textsWith(texts);
  const fields = record.fields as Readonly<Record<string, FieldDef>>;
  const schema = recordSchemas(record, texts).importRequest;
  const declared =
    record.import === false || record.import === undefined
      ? undefined
      : record.import;
  const keyField = declared?.key;
  const hints = declared?.duplicates;
  if (hints !== undefined && duplicates === undefined)
    throw new TypeError(
      `${owner}: "${record.id}" declares a duplicate hint; it needs \`duplicates\``
    );

  const likeness =
    duplicates === undefined ? null : createImportLikeness(record, duplicates);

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

  /** Each question of the rows once, by the number of rows that ask it. */
  const asksOf = (
    report: readonly RecordImportRow[]
  ): Pick<RecordImportReport, "askCount" | "asks"> => {
    const found = new Map<string, { count: number; first: string }>();
    for (const row of report)
      for (const { accept, message } of row.asks ?? []) {
        const known = found.get(accept) ?? { count: 0, first: message };
        found.set(accept, { ...known, count: known.count + 1 });
      }
    if (found.size === 0) return {};
    const words = typeof asks === "object" ? asks : {};
    return {
      askCount: report.filter((row) => row.asks !== undefined).length,
      asks: [...found].map(([accept, { count, first }]) => {
        const what = own(words, accept);
        return {
          accept,
          count,
          message:
            what !== undefined
              ? sentences.importAsks(count, what)
              : count === 1
                ? first
                : sentences.importAsksFirst(count, first),
        };
      }),
    };
  };

  const process = (
    request: PipelineRequest,
    rows: readonly (readonly WireCell[])[],
    apply: boolean
  ): { report: RecordImportReport; undo: Step[] } => {
    onRun?.();
    likeness?.reset();
    let finders = new Map<string, (text: string) => string | null>();
    const foundRefs = new Map<string, string>();
    /** One finder per record and display field, a `rows` column's shared with a field's. */
    const findRef = (value: string, field: RefFieldDef): string | null => {
      const key = refKey(field);
      const find = finders.get(key) ?? refFinder(field);
      finders.set(key, find);
      // The same group or supplier stands on many rows: once found it is not looked for again. Not
      // among the records being written, where a later row may bring a second of the name.
      const asked = `${key} ${value}`;
      const known = foundRefs.get(asked);
      if (known !== undefined) return known;
      const id = find(value);
      if (id !== null && field.record !== record.id) foundRefs.set(asked, id);
      return id;
    };
    const mapping = Object.entries(request.mapping).filter(
      (entry): entry is [string, number] => entry[1] !== null
    );
    const isAmount = ([name]: readonly [string, number]): boolean => {
      const field = fields[name] as FieldDef;
      return field.kind === "number" && typeof field.currency === "object";
    };
    const amounts = mapping.filter(isAmount);
    const plain = mapping.filter((entry) => !isAmount(entry));
    const first = request.firstRow as number;
    const choices = new Map(
      (request.choices ?? []).map((choice) => [choice.row, choice])
    );
    const added = new Set<string>();
    const answered = new Set(request.accept);
    /** What a refusal asks, when `write` reads the answer; null: it is an error. */
    const questionOf = (error: ServiceError): string | null => {
      const { accept } = error.details;
      return asksBack(asks) && typeof accept === "string" ? accept : null;
    };
    let skipCount = 0;
    /** The row each key was first met on. */
    const seenKeys = new Map<string, number>();
    const report: RecordImportRow[] = [];
    const steps: Step[] = [];
    /** One attempt at a row; its line of the report takes the place of an earlier attempt's. */
    const attempt = (index: number): void => {
      const cells = rows[index] as readonly WireCell[];
      const rowNumber = first + index;
      const choice = choices.get(rowNumber);
      if (choice?.action === "skip") {
        skipCount += 1;
        report[index] = {
          row: rowNumber,
          action: "skip",
          id: null,
          issues: [],
          warnings: [],
          candidates: [],
        };
        return;
      }
      const issues: FieldIssue[] = [];
      const warnings: FieldIssue[] = [];
      const values: Record<string, StoredValue> = {};
      const read = (
        [name, column]: readonly [string, number],
        stored: ImportedRow | null
      ): void => {
        const field = inRecordCurrency(fields[name] as FieldDef, fields, {
          ...stored,
          ...values,
        });
        const result = readCell(field, cells[column] ?? null, {
          text,
          findRef,
          ...(timeZone === undefined ? {} : { timeZone }),
          texts: sentences,
        });
        if (!result.ok) issues.push({ field: name, message: result.message });
        // An empty cell of a field that must have a value, or that has no empty (a yes or no),
        // says nothing: a new record takes the field's default, a stored one keeps what it has.
        else if (
          field.kind === "boolean"
            ? !isBlank(cells[column])
            : result.value !== null ||
              field.required !== true ||
              field.default === undefined
        ) {
          values[name] = result.value;
          if (result.warning !== null)
            warnings.push({ field: name, message: result.warning });
        }
      };
      /** The amounts in the record's own currency: read once it is known which record that is. */
      const readAmounts = (stored: ImportedRow | null): void => {
        for (const entry of amounts) {
          const said = warnings.findIndex(({ field }) => field === entry[0]);
          if (said >= 0) warnings.splice(said, 1);
          read(entry, stored);
        }
      };
      for (const entry of plain) read(entry, null);
      const keyValue =
        keyField === undefined ? null : (values[keyField] ?? null);
      if (keyValue !== null && issues.length === 0) {
        const seen = importFold(record, keyField as string).of(keyValue);
        const owner = seenKeys.get(seen) ?? rowNumber;
        if (owner !== rowNumber)
          issues.push({
            field: keyField as string,
            message: sentences.importDuplicateKey,
          });
        seenKeys.set(seen, owner);
      }
      let previous =
        issues.length === 0 && keyValue !== null
          ? existing(keyField as string, keyValue)
          : null;
      readAmounts(previous);
      let id: string | null = previous?.id ?? null;
      let like: RowLikeness | null = null;
      let isUnchanged = false;
      let asked: { accept: string; message: string }[] = [];
      if (issues.length === 0) {
        const input =
          previous === null
            ? values
            : { ...values, id: previous.id, version: previous.version };
        let check = checkRecordInput(record, input, { texts: sentences });
        if (
          likeness !== null &&
          previous === null &&
          check.issues.length === 0
        ) {
          like = likeness.of(
            rowNumber,
            check.values,
            Object.keys(values),
            added
          );
          if (choice?.action === "update") {
            const chosen = like.candidates.some(
              (candidate) => candidate.id === choice.id
            )
              ? (duplicates as NonNullable<typeof duplicates>).get(choice.id)
              : null;
            if (chosen === null)
              issues.push({ field: "", message: sentences.importNotCandidate });
            else {
              previous = chosen;
              readAmounts(chosen);
              check = checkRecordInput(
                record,
                { ...values, id: chosen.id, version: chosen.version },
                { texts: sentences }
              );
            }
          }
        }
        issues.push(...check.issues);
        if (issues.length === 0) {
          // Written as if each question had its yes, so the rows after it are read as they will be;
          // what is not answered yet is told, and stops the commit.
          const yes: string[] = [];
          for (let isWaiting = true; isWaiting;) {
            isWaiting = false;
            try {
              const written = transaction(() =>
                yes.length === 0
                  ? write(rowNumber, previous, check.values)
                  : write(rowNumber, previous, check.values, [...yes])
              );
              id = written.id;
              if (previous === null) added.add(id);
              if (written.step !== null) steps.push(written.step);
              else isUnchanged = true;
            } catch (error) {
              if (!isServiceError(error)) throw error;
              const question = questionOf(error);
              if (question !== null && !yes.includes(question)) {
                yes.push(question);
                if (!answered.has(question))
                  asked.push({ accept: question, message: error.message });
                isWaiting = true;
              } else {
                asked = [];
                issues.push(
                  ...(error.fields.length > 0
                    ? error.fields.map(({ field, message }) => ({
                        field,
                        message,
                      }))
                    : [{ field: "", message: error.message }])
                );
              }
            }
          }
        }
      }
      if (issues.length > 0) id = previous?.id ?? null;
      const action =
        issues.length > 0 ? "error" : previous === null ? "create" : "update";
      report[index] = {
        row: rowNumber,
        action,
        id: action === "create" && !apply ? null : id,
        issues,
        warnings,
        ...(hints === undefined && (like?.candidates ?? []).length === 0
          ? {}
          : { candidates: like?.candidates ?? [] }),
        ...(like === null || like.repeats === null
          ? {}
          : { repeats: like.repeats }),
        ...(like?.isLikelySame === true ? { isLikelySame: true } : {}),
        ...(isUnchanged ? { isUnchanged: true } : {}),
        ...(asked.length > 0 ? { asks: asked } : {}),
      };
    };
    const countOf = (action: RecordImportRow["action"]): number =>
      report.filter((row) => row.action === action).length;
    // Every refused row again, as long as the last round wrote one it may have waited for.
    let waiting = rows.map((_, index) => index);
    let before: number;
    do {
      before = waiting.length;
      // A record an earlier round wrote is found by its text.
      finders = new Map();
      waiting.forEach(attempt);
      waiting = waiting.filter((index) => report[index]?.action === "error");
    } while (waiting.length > 0 && waiting.length < before);
    const result: RecordImportReport = {
      createCount: countOf("create"),
      updateCount: countOf("update"),
      errorCount: countOf("error"),
      warningCount: report.reduce((sum, row) => sum + row.warnings.length, 0),
      ...(hints === undefined && skipCount === 0 ? {} : { skipCount }),
      ...asksOf(report),
      rows: report,
    };
    if (apply && result.asks !== undefined) throw new Unanswered(result);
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
    let result: ReturnType<typeof pipeline.commit>;
    try {
      result = pipeline.commit(valid, valid.rows);
    } catch (error) {
      if (!(error instanceof Unanswered)) throw error;
      const { report } = error;
      const [ask] = report.asks as readonly [RecordImportAsk];
      return {
        ok: false,
        code: "INVALID",
        message: ask.message,
        fields: [],
        // One question at a time, as every save asks; the report has them all.
        details: { accept: ask.accept },
        report,
      };
    }
    if (result.ok) return result;
    return {
      ok: false,
      code: "INVALID",
      message: result.message,
      fields: [],
      details: {},
      report: result.report,
    };
  };

  const undo = (batchId: number): RecordImportUndo => ({
    ok: true,
    ...pipeline.undoBatch(batchId),
  });

  return { preview, commit, undo };
};

/** A cell the file says nothing in. */
const isBlank = (cell: WireCell | undefined): boolean =>
  cell === null || cell === undefined || String(cell).trim() === "";

/** What tells one reference's records from another's: their table and the text shown. */
const refKey = (field: RefFieldDef): string =>
  `${field.table ?? field.record}.${field.display}`;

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

/** An export has no limit of its own: the writer goes on in a second sheet past Excel's own rows. */
const MAX_EXPORT_ROWS = Number.MAX_SAFE_INTEGER - 1;

/** An export longer than its limit is refused whole: a file that is cut says nothing of it. */
const exportTooLong = (sentences: EngineKitTexts, max: number): EngineError =>
  new EngineError(sentences.exportTooLong(max), "INVALID", {
    details: { reason: "exportTooLong", max },
  });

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
  /** The references a column names: the field itself, or a `rows` field's `ref` columns. */
  const asked = new Map<string, { field: RefFieldDef; ids: Set<string> }>();
  const ask = (field: FieldDef, values: readonly unknown[]): void => {
    if (field.kind !== "ref" && field.kind !== "ref-list") return;
    const key = refKey(field);
    const entry = asked.get(key) ?? { field, ids: new Set<string>() };
    asked.set(key, entry);
    for (const id of values.flat())
      if (typeof id === "string") entry.ids.add(id);
  };
  for (const name of names) {
    const field = fields[name] as FieldDef;
    const values = rows.map((row) => row[name]);
    ask(field, values);
    if (field.kind === "rows")
      for (const [column, def] of Object.entries(field.columns))
        ask(
          def as FieldDef,
          (values.flat() as (Record<string, unknown> | null | undefined)[]).map(
            (row) => row?.[column]
          )
        );
  }
  const lookups = new Map(
    [...asked].map(([key, { field, ids }]) => [key, refTexts(field, [...ids])])
  );
  return {
    name: text({ term: record.terms.many }),
    columns: names.map((name) => {
      const field = fields[name] as FieldDef;
      const kind = exportKind(field);
      return {
        header: text(field.label),
        ...(kind === undefined ? {} : { kind }),
      };
    }),
    rows: rows.map((row) =>
      names.map((name) =>
        writeCell(
          inRecordCurrency(fields[name] as FieldDef, fields, row),
          (row[name] ?? null) as StoredValue,
          {
            text,
            refText: (id, field) => lookups.get(refKey(field))?.get(id),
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
export { exportTooLong, MAX_EXPORT_ROWS, recordExportTable, recordImportCore };
