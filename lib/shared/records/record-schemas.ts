import { isCalendarDate, isId } from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";

import type { StandardResult, StandardSchema } from "../../types/ops";
import type {
  FieldDef,
  FieldMap,
  FilterDef,
  FilterValue,
  RecordBulkUpdate,
  RecordDefinition,
  RecordImportChoice,
  RecordImportRequest,
  RecordPrintRequest,
  RecordQuery,
  RecordVersion,
  RowInput,
} from "../../types/records";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import { sortFields } from "./record-columns";
import { checkRecordInput, isWritable } from "./record-values";

/** The most rows a page, a bulk action or a label print takes at once. */
const MAX_BATCH = 1000;
/** The most characters a search takes. */
const MAX_SEARCH = 200;

/** A query as the repository reads it: every part given, checked against the record. */
type CheckedQuery = {
  readonly search: string;
  readonly filters: Readonly<Record<string, FilterValue>>;
  readonly sort: { readonly field: string; readonly direction: "asc" | "desc" };
  readonly cursor: string | null;
  readonly limit: number;
  readonly deleted: "exclude" | "only";
};

/** The schemas of a record's channels (`recordSchemas`), Standard Schema v1 without a library. */
type RecordSchemas<F extends FieldMap = FieldMap> = {
  readonly input: StandardSchema<unknown, RowInput<F>>;
  readonly query: StandardSchema<unknown, RecordQuery>;
  readonly id: StandardSchema<unknown, string>;
  readonly version: StandardSchema<unknown, RecordVersion>;
  readonly bulkUpdate: StandardSchema<unknown, RecordBulkUpdate<F>>;
  readonly bulkRemove: StandardSchema<
    unknown,
    { readonly items: readonly RecordVersion[] }
  >;
  readonly importRequest: StandardSchema<unknown, RecordImportRequest>;
  readonly batchId: StandardSchema<unknown, number>;
  readonly print: StandardSchema<unknown, RecordPrintRequest>;
};

/** A schema over a check that answers the value or the issues. */
const schemaOf = <Output>(
  check: (
    value: unknown
  ) => { value: Output } | { issues: readonly FieldIssue[] }
): StandardSchema<unknown, Output> => ({
  "~standard": {
    version: 1,
    vendor: "handijit-engine-kit",
    validate: (value: unknown): StandardResult<Output> => {
      const result = check(value);
      if ("value" in result) return { value: result.value };
      return {
        issues: result.issues.map(({ field, message }) => ({
          message,
          path: field === "" ? [] : field.split("."),
        })),
      };
    },
  },
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max;

/** Whether `value` fits a filter of `filter`'s kind over `field`. */
const fitsFilter = (
  filter: FilterDef,
  field: FieldDef,
  value: unknown
): boolean => {
  switch (filter.kind) {
    case "choice":
    case "ref":
      return (
        Array.isArray(value) &&
        value.length <= MAX_BATCH &&
        value.every((item) =>
          field.kind === "choice"
            ? field.options.some((option) => option.value === item)
            : typeof item === "string" && isId(item)
        )
      );
    case "boolean":
      return typeof value === "boolean";
    case "range":
    case "date-range": {
      if (!isObject(value)) return false;
      const bound =
        filter.kind === "range"
          ? (item: unknown) => Number.isSafeInteger(item)
          : (item: unknown) => typeof item === "string" && isCalendarDate(item);
      return Object.entries(value).every(
        ([key, item]) =>
          (key === "from" || key === "to") &&
          (item === null || item === undefined || bound(item))
      );
    }
  }
};

/**
 * A list query read against a record: its search (at most 200 characters), each filter's value
 * by the filter's kind (options of the field, ids, a boolean, whole-number or day bounds), an
 * order by a sortable field, a cursor, a page size (1 to 1000) and live or deleted rows. Every
 * part left out takes the record's default.
 */
const checkRecordQuery = (
  definition: RecordDefinition,
  value: unknown,
  texts: Partial<EngineKitTexts> = {}
): { query: CheckedQuery } | { issues: readonly FieldIssue[] } => {
  const sentences = textsWith(texts);
  const given = value === undefined || value === null ? {} : value;
  if (!isObject(given))
    return { issues: [{ field: "", message: sentences.invalidInput }] };
  const issues: FieldIssue[] = [];
  const bad = (field: string): void => {
    issues.push({ field, message: sentences.invalidInput });
  };
  for (const key of Object.keys(given)) {
    if (
      !["search", "filters", "sort", "cursor", "limit", "deleted"].includes(key)
    )
      bad(key);
  }
  const search = given.search ?? "";
  if (typeof search !== "string" || search.length > MAX_SEARCH) bad("search");
  const filters = given.filters ?? {};
  const byId = new Map(
    (definition.list.filters ?? []).map((filter) => [filter.id, filter])
  );
  if (!isObject(filters)) bad("filters");
  else
    for (const [id, item] of Object.entries(filters)) {
      const filter = byId.get(id);
      if (
        filter === undefined ||
        !fitsFilter(filter, definition.fields[filter.field] as FieldDef, item)
      )
        bad(`filters.${id}`);
    }
  const sort = given.sort ?? definition.list.defaultSort;
  if (
    !isObject(sort) ||
    typeof sort.field !== "string" ||
    !sortFields(definition).has(sort.field) ||
    (sort.direction !== "asc" && sort.direction !== "desc")
  )
    bad("sort");
  const cursor = given.cursor ?? null;
  if (cursor !== null && typeof cursor !== "string") bad("cursor");
  const limit = given.limit ?? definition.list.pageSize ?? 100;
  if (!isWhole(limit, 1, MAX_BATCH)) bad("limit");
  const deleted = given.deleted ?? "exclude";
  if (deleted !== "exclude" && deleted !== "only") bad("deleted");
  if (issues.length > 0) return { issues };
  return {
    query: {
      search: search as string,
      filters: filters as Record<string, FilterValue>,
      sort: {
        field: (sort as { field: string }).field,
        direction: (sort as { direction: "asc" | "desc" }).direction,
      },
      cursor: cursor as string | null,
      limit: limit as number,
      deleted: deleted as "exclude" | "only",
    },
  };
};

/** A record and its version, or the issues of what was given instead. */
const checkVersion = (
  value: unknown,
  field: string,
  sentences: EngineKitTexts
): RecordVersion | FieldIssue => {
  if (
    isObject(value) &&
    typeof value.id === "string" &&
    isId(value.id) &&
    isWhole(value.version, 1)
  )
    return { id: value.id, version: value.version as number };
  return { field, message: sentences.invalidInput };
};

/** A list of records and their versions (1 to 1000, none twice). */
const checkItems = (
  value: unknown,
  sentences: EngineKitTexts
): readonly RecordVersion[] | readonly FieldIssue[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BATCH)
    return [{ field: "items", message: sentences.invalidInput }];
  const seen = new Set<string>();
  const items: RecordVersion[] = [];
  const issues: FieldIssue[] = [];
  value.forEach((item, index) => {
    const checked = checkVersion(item, `items.${index}`, sentences);
    if ("field" in checked) issues.push(checked);
    else if (seen.has(checked.id))
      issues.push({ field: `items.${index}`, message: sentences.invalidInput });
    else {
      seen.add(checked.id);
      items.push(checked);
    }
  });
  return issues.length > 0 ? issues : items;
};

const isIssueList = (
  value: readonly RecordVersion[] | readonly FieldIssue[]
): value is readonly FieldIssue[] =>
  value.length > 0 && "field" in (value[0] as object);

const isCell = (cell: unknown): boolean =>
  cell === null ||
  typeof cell === "string" ||
  typeof cell === "boolean" ||
  (typeof cell === "number" && Number.isFinite(cell));

/**
 * An import's choices: only with a duplicate hint, each for one sheet row (`new`, `skip`, or
 * `update` with a record's id).
 */
const areChoices = (value: unknown, hinted: boolean): boolean => {
  if (!hinted || !Array.isArray(value)) return false;
  const rows = new Set<unknown>();
  return value.every((choice: unknown) => {
    if (!isObject(choice) || !isWhole(choice.row, 1) || rows.has(choice.row))
      return false;
    rows.add(choice.row);
    const keys = Object.keys(choice).length;
    if (choice.action === "update")
      return typeof choice.id === "string" && isId(choice.id) && keys === 3;
    return (choice.action === "new" || choice.action === "skip") && keys === 2;
  });
};

/**
 * The schemas of a record's channels, made from its definition (no Zod; `~standard` only): a
 * save's input (`checkRecordInput`), a list query (`checkRecordQuery`), an id, a record and its
 * version, a bulk update (only the `bulk.update` fields) and removal, an import request (cells,
 * a mapping of writable fields), an import batch and a print request.
 */
const recordSchemas = <F extends FieldMap>(
  definition: RecordDefinition<F>,
  texts: Partial<EngineKitTexts> = {}
): RecordSchemas<F> => {
  const record = definition as unknown as RecordDefinition;
  const sentences = textsWith(texts);
  const invalid = (field = "") => ({
    issues: [{ field, message: sentences.invalidInput }],
  });
  const input = schemaOf<RowInput<F>>((value) => {
    const checked = checkRecordInput(record, value, { texts });
    if (checked.issues.length > 0) return { issues: checked.issues };
    return {
      value: {
        ...(checked.id === null
          ? {}
          : { id: checked.id, version: checked.version }),
        ...checked.values,
      } as RowInput<F>,
    };
  });
  const query = schemaOf<RecordQuery>((value) => {
    const checked = checkRecordQuery(record, value, texts);
    return "issues" in checked ? checked : { value: checked.query };
  });
  const id = schemaOf<string>((value) =>
    typeof value === "string" && isId(value) ? { value } : invalid()
  );
  const version = schemaOf<RecordVersion>((value) => {
    const checked = checkVersion(value, "", sentences);
    return "field" in checked ? { issues: [checked] } : { value: checked };
  });
  const bulkUpdate = schemaOf<RecordBulkUpdate<F>>((value) => {
    if (!isObject(value)) return invalid();
    const items = checkItems(value.items, sentences);
    if (isIssueList(items)) return { issues: items };
    const patch = checkRecordInput(record, value.patch, {
      only: record.bulk?.update ?? [],
      partial: true,
      texts,
    });
    if (patch.issues.length > 0)
      return {
        issues: patch.issues.map((issue) => ({
          ...issue,
          field: issue.field === "" ? "patch" : `patch.${issue.field}`,
        })),
      };
    if (
      patch.id !== null ||
      patch.version !== null ||
      Object.keys(patch.values).length === 0
    )
      return invalid("patch");
    return {
      value: { items, patch: patch.values } as unknown as RecordBulkUpdate<F>,
    };
  });
  const bulkRemove = schemaOf<{ readonly items: readonly RecordVersion[] }>(
    (value) => {
      if (!isObject(value)) return invalid();
      const items = checkItems(value.items, sentences);
      return isIssueList(items) ? { issues: items } : { value: { items } };
    }
  );
  const hinted =
    record.import !== undefined &&
    record.import !== false &&
    record.import.duplicates !== undefined;
  const importRequest = schemaOf<RecordImportRequest>((value) => {
    if (!isObject(value)) return invalid();
    const {
      fileName,
      rows,
      mapping,
      firstRow = 2,
      maxCreates,
      choices,
    } = value;
    if (typeof fileName !== "string" || fileName.trim() === "")
      return invalid("fileName");
    if (
      !Array.isArray(rows) ||
      !rows.every((row) => Array.isArray(row) && row.every(isCell))
    )
      return invalid("rows");
    if (!isObject(mapping)) return invalid("mapping");
    for (const [key, column] of Object.entries(mapping)) {
      const field = Object.hasOwn(record.fields, key)
        ? record.fields[key]
        : undefined;
      if (
        field === undefined ||
        !isWritable(field) ||
        (column !== null && !isWhole(column, 0))
      )
        return invalid(`mapping.${key}`);
    }
    if (!isWhole(firstRow, 1)) return invalid("firstRow");
    if (maxCreates !== undefined && !isWhole(maxCreates, 0))
      return invalid("maxCreates");
    if (choices !== undefined && !areChoices(choices, hinted))
      return invalid("choices");
    return {
      value: {
        fileName,
        rows: rows as RecordImportRequest["rows"],
        mapping: mapping as RecordImportRequest["mapping"],
        firstRow: firstRow as number,
        ...(maxCreates === undefined
          ? {}
          : { maxCreates: maxCreates as number }),
        ...(choices === undefined
          ? {}
          : { choices: choices as RecordImportChoice[] }),
      },
    };
  });
  const batchId = schemaOf<number>((value) =>
    isWhole(value, 1) ? { value: value as number } : invalid()
  );
  const print = schemaOf<RecordPrintRequest>((value) => {
    if (!isObject(value)) return invalid();
    if (value.kind === "list") {
      if (value.query === undefined) return { value: { kind: "list" } };
      const checked = checkRecordQuery(record, value.query, texts);
      return "issues" in checked
        ? invalid("query")
        : { value: { kind: "list", query: checked.query } };
    }
    if (value.kind === "detail")
      return typeof value.id === "string" && isId(value.id)
        ? { value: { kind: "detail", id: value.id } }
        : invalid("id");
    if (value.kind === "label") {
      const ids = value.ids;
      return Array.isArray(ids) &&
        ids.length > 0 &&
        ids.length <= MAX_BATCH &&
        ids.every((item) => typeof item === "string" && isId(item))
        ? { value: { kind: "label", ids: ids as string[] } }
        : invalid("ids");
    }
    return invalid("kind");
  });
  return Object.freeze({
    input,
    query,
    id,
    version,
    bulkUpdate,
    bulkRemove,
    importRequest,
    batchId,
    print,
  });
};

/** A schema that takes any answer as it is: an operation's output, typed for the caller. */
const answerSchema = <Output>(): StandardSchema<unknown, Output> =>
  schemaOf<Output>((value) => ({ value: value as Output }));

export type { CheckedQuery, RecordSchemas };
export { answerSchema, checkRecordQuery, recordSchemas };
