import { searchText, searchWords } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { EngineError, sortColumn } from "@handijitcom/engine-kit";
import { normalizePhone } from "@handijitcom/tr";
import type {
  CheckedQuery,
  EngineKitTexts,
  RecordDefinition,
} from "@handijitcom/engine-kit";

/** A query's condition in SQL over the record's table, with its parameters. */
type QuerySql = { readonly where: string; readonly params: SqlValue[] };

/** The most words a search reads. */
const MAX_WORDS = 8;

/** `%`, `_` and the escape itself taken literally in a LIKE pattern. */
const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

/**
 * A query's search and filters as SQL (data contract §8.1): every searched word must start a
 * word of the `search` column (a record without searched fields ignores the search), or, when a
 * phone is searched and the whole search is a Turkish number, its E.164 form must (a phone is
 * kept in E.164, so "0532 123 45 67" finds "+905321234567"); `choice`
 * and `ref` filters match any of their values (over a `ref-list`, a record that has any of
 * them), `boolean` the value, `range` and `date-range`
 * their bounds (both included). An empty filter value filters nothing.
 */
const filterSql = (
  definition: RecordDefinition,
  query: Pick<CheckedQuery, "search" | "filters">
): QuerySql => {
  const conditions: string[] = [];
  const params: SqlValue[] = [];
  const searched = Object.values(definition.fields).some(
    (field) => field.search === true
  );
  if (searched) {
    const words = searchWords(query.search, MAX_WORDS);
    const phoneSearched = Object.values(definition.fields).some(
      (field) => field.search === true && field.kind === "phone"
    );
    const e164 = phoneSearched ? normalizePhone(query.search) : undefined;
    const like = "(' ' || search) LIKE ? ESCAPE '\\'";
    if (e164 === undefined)
      for (const word of words) {
        conditions.push(like);
        params.push(`% ${escapeLike(word)}%`);
      }
    else {
      // A number has digits, so its words are never empty.
      conditions.push(`((${words.map(() => like).join(" AND ")}) OR ${like})`);
      params.push(
        ...words.map((word) => `% ${escapeLike(word)}%`),
        `% ${searchText(e164)}%`
      );
    }
  }
  const filters = new Map(
    (definition.list.filters ?? []).map((filter) => [filter.id, filter])
  );
  for (const [id, value] of Object.entries(query.filters)) {
    // checkRecordQuery has checked every id and value.
    const filter = filters.get(id) as NonNullable<
      ReturnType<typeof filters.get>
    >;
    const column = filter.field;
    if (filter.kind === "boolean") {
      conditions.push(`${column} = ?`);
      params.push(value === true ? 1 : 0);
    } else if (Array.isArray(value)) {
      if (value.length === 0) continue;
      const any = `IN (${value.map(() => "?").join(", ")})`;
      conditions.push(
        definition.fields[column]?.kind === "ref-list"
          ? `EXISTS (SELECT 1 FROM json_each(${column}) WHERE value ${any})`
          : `${column} ${any}`
      );
      params.push(...(value as string[]));
    } else {
      const { from, to } = value as {
        from?: SqlValue | undefined;
        to?: SqlValue | undefined;
      };
      if (from !== undefined && from !== null) {
        conditions.push(`${column} >= ?`);
        params.push(from);
      }
      if (to !== undefined && to !== null) {
        conditions.push(`${column} <= ?`);
        params.push(to);
      }
    }
  }
  return {
    where: conditions.length === 0 ? "1 = 1" : conditions.join(" AND "),
    params,
  };
};

/** What a cursor holds: the order, the query it pages and the last row's place in the order. */
type Cursor = {
  readonly order: string;
  readonly query: string;
  readonly key: readonly [number, SqlValue, string];
};

/** The query's identity a cursor is bound to: its search, filters and live or deleted rows. */
const queryKey = (query: CheckedQuery): string =>
  JSON.stringify([query.search, query.filters, query.deleted]);

/** The order's identity a cursor is bound to. */
const orderKey = (query: CheckedQuery): string =>
  `${query.sort.field}:${query.sort.direction}`;

/**
 * A list's order and its keyset page (PLAN §8.3: no OFFSET over a large list): empty values
 * last in either direction, then the field (a text by its Turkish sort key), then the id; a
 * cursor names the last row's place, so the next page starts right after it however the rows
 * before it change. A cursor of another order or another query is refused (`staleCursor`).
 */
const pageSql = (
  definition: RecordDefinition,
  query: CheckedQuery,
  sentences: EngineKitTexts
): {
  readonly orderBy: string;
  readonly after: QuerySql | null;
  readonly cursorOf: (row: Readonly<Record<string, unknown>>) => string;
} => {
  const column = sortColumn(definition, query.sort.field);
  const direction = query.sort.direction === "asc" ? "ASC" : "DESC";
  const op = query.sort.direction === "asc" ? ">" : "<";
  const orderBy = `(${column} IS NULL), ${column} ${direction}, id ${direction}`;
  const cursorOf = (row: Readonly<Record<string, unknown>>): string => {
    const value = (row[column] ?? null) as SqlValue;
    const cursor: Cursor = {
      order: orderKey(query),
      query: queryKey(query),
      key: [value === null ? 1 : 0, value, row.id as string],
    };
    return JSON.stringify(cursor);
  };
  if (query.cursor === null) return { orderBy, after: null, cursorOf };
  const stale = (): never => {
    throw new EngineError(sentences.staleCursor, "INVALID", {
      fields: [{ field: "cursor", message: sentences.staleCursor }],
    });
  };
  let cursor: Cursor;
  try {
    cursor = JSON.parse(query.cursor) as Cursor;
  } catch {
    return stale();
  }
  const key = (cursor as { key?: unknown } | null)?.key;
  if (
    cursor?.order !== orderKey(query) ||
    cursor.query !== queryKey(query) ||
    !Array.isArray(key) ||
    key.length !== 3 ||
    (key[0] !== 0 && key[0] !== 1) ||
    typeof key[2] !== "string" ||
    (key[1] !== null &&
      typeof key[1] !== "string" &&
      typeof key[1] !== "number")
  )
    return stale();
  const [isNull, value, id] = cursor.key;
  return {
    orderBy,
    after: {
      where: `((${column} IS NULL) > ? OR ((${column} IS NULL) = ? AND ${column} ${op} ?) OR ((${column} IS NULL) = ? AND ${column} IS ? AND id ${op} ?))`,
      params: [isNull, isNull, value, isNull, value, id],
    },
    cursorOf,
  };
};

export { filterSql, pageSql };
