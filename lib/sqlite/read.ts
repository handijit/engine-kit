import { searchText } from "@handijitcom/data";
import type { SqlConnection, SqlValue } from "@handijitcom/data/sqlite";

/** A piece of a WHERE clause and its parameters. */
type Clause = { readonly sql: string; readonly params: readonly SqlValue[] };

/**
 * The search of a list (data contract section 8.1): each folded word of the text must start a
 * word of the row's `search` column.
 */
const searchClause = (column: string, search: string): Clause => {
  const words = searchText(search)
    .split(" ")
    .filter((word) => word !== "");
  return {
    sql: words.map(() => `(' ' || ${column}) LIKE ?`).join(" AND "),
    params: words.map((word) => `% ${word}%`),
  };
};

/** Clauses joined with AND, an empty one left out; none left is an empty clause. */
const allOf = (clauses: readonly Clause[]): Clause => {
  const used = clauses.filter((clause) => clause.sql !== "");
  return {
    sql: used.map((clause) => `(${clause.sql})`).join(" AND "),
    params: used.flatMap((clause) => clause.params),
  };
};

/** `column IN (…)` for a filter's values; empty when the filter is not set. */
const inClause = (column: string, values: unknown): Clause => {
  const list = Array.isArray(values)
    ? values.filter((value): value is string => typeof value === "string")
    : [];
  return list.length === 0
    ? { sql: "", params: [] }
    : { sql: `${column} IN (${list.map(() => "?").join(", ")})`, params: list };
};

/** A yes or no as a filter's clause, a list as one of its values; empty when it is not set. */
const flagClause = (column: string, value: unknown): Clause =>
  typeof value === "boolean"
    ? { sql: `${column} = ${value ? 1 : 0}`, params: [] }
    : inClause(column, value);

/** A from-to filter's clause, both ends included, either one open. */
const rangeClause = (column: string, value: unknown): Clause => {
  const { from, to } = value as {
    readonly from?: SqlValue;
    readonly to?: SqlValue;
  };
  const ends = [
    { sign: ">=", end: from },
    { sign: "<=", end: to },
  ].flatMap(({ sign, end }) =>
    end === undefined || end === null ? [] : [{ sign, end }]
  );
  return {
    sql: ends.map(({ sign }) => `${column} ${sign} ?`).join(" AND "),
    params: ends.map(({ end }) => end),
  };
};

/** The rows a condition finds, or where the count stopped. */
type CountedRows = { readonly total: number; readonly isTotalCapped?: true };

/** Counts the rows of `source` (a FROM with its WHERE), no further than one past `limit`. */
const countRows = (
  db: SqlConnection,
  source: string,
  params: readonly SqlValue[],
  limit?: number
): CountedRows => {
  // SQLite leaves an unused LEFT JOIN out of a plain query but never out of a COUNT, and a LIMIT
  // (-1: every row) keeps it from folding the two back into one: without it the count reads each
  // table.
  const { count } = db
    .prepare(`SELECT COUNT(*) AS count FROM (SELECT 1 FROM ${source} LIMIT ?)`)
    .get(...params, limit === undefined ? -1 : limit + 1) as { count: number };
  return limit !== undefined && count > limit
    ? { total: limit, isTotalCapped: true }
    : { total: count };
};

/**
 * A page of rows and the count over every page, read with one WHERE clause (an empty one reads
 * every row). A page that is not full ends the list and says the count by itself. With
 * `countLimit` (2.14) the count of a longer list stops there: `total` is the limit and
 * `isTotalCapped` true.
 */
const readPage = <R>(
  db: SqlConnection,
  {
    select,
    selectParams = [],
    from,
    where,
    orderBy,
    offset,
    limit,
    countLimit,
  }: {
    readonly select: string;
    /** The parameters of `select` itself, before the WHERE clause's. */
    readonly selectParams?: readonly SqlValue[];
    readonly from: string;
    readonly where: Clause;
    readonly orderBy: string;
    readonly offset: number;
    readonly limit: number;
    readonly countLimit?: number;
  }
): { rows: R[] } & CountedRows => {
  const source = where.sql === "" ? from : `${from} WHERE ${where.sql}`;
  const rows = db
    .prepare(
      `SELECT ${select} FROM ${source} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
    )
    .all(...selectParams, ...where.params, limit, offset) as R[];
  const isEnd = rows.length < limit && (rows.length > 0 || offset === 0);
  return {
    rows,
    ...(isEnd
      ? { total: offset + rows.length }
      : countRows(db, source, where.params, countLimit)),
  };
};

export type { Clause, CountedRows };
export {
  allOf,
  countRows,
  flagClause,
  inClause,
  rangeClause,
  readPage,
  searchClause,
};
