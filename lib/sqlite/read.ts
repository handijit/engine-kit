import { searchWords } from "@handijitcom/data";
import type { SqlConnection, SqlValue } from "@handijitcom/data/sqlite";
import type { RecordTotals } from "@handijitcom/engine-kit";

/** A piece of a WHERE clause and its parameters. */
type Clause = { readonly sql: string; readonly params: readonly SqlValue[] };

/** The most words a search reads. */
const MAX_WORDS = 8;

/**
 * What finds the Turkish phone these typed digits may be, in a folded text that keeps a phone as one
 * word of its E.164 digits ("905325551234"): the phone's beginning ("0532 555", six digits also
 * without the 0) or its end ("555 12 34", the last four). LIKE patterns; none for other numbers.
 */
const phonePatterns = (typed: string): readonly string[] => {
  const national = typed.replace(/^(?:00)?90(?=\d{10}$)|^0(?=[2-58])/, "");
  const { length } = national;
  const isBegun = national !== typed;
  const starts = isBegun ? length >= 3 : length >= 6;
  const ends = !isBegun && (length === 4 || length >= 6);
  if (length > 10) return [];
  return [
    ...(starts ? [`% 90${national}%`] : []),
    ...(ends && length < 10
      ? [`% 90${"_".repeat(10 - length)}${national} %`]
      : []),
  ];
};

/** Whether a folded text holds what a `?` of `searchOver` is bound to: a word's beginning, a phone. */
const hasWord = (column: string): string => `(' ' || ${column} || ' ') LIKE ?`;

/**
 * The search of a list whose words stand in several places: every word in one of the `parts`, each
 * an SQL test of one word with `hasWord` in it (`c.id IN (SELECT … WHERE ${hasWord("p.search")})`).
 * Numbers typed after each other are also read as one phone, however it is written: "0532 555 12 34",
 * "+90 532…", "555 12 34", its last four digits.
 */
const searchOver = (parts: readonly string[], search: string): Clause => {
  const runs: string[][] = [];
  let isNumber = false;
  for (const word of searchWords(search, MAX_WORDS)) {
    const wasNumber = isNumber;
    isNumber = /^\d+$/.test(word);
    if (isNumber && wasNumber) runs.at(-1)?.push(word);
    else runs.push([word]);
  }
  const part = parts.join(" OR ");
  const binds = part.split("?").length - 1;
  const has = (pattern: string): Clause => ({
    sql: part,
    params: Array.from({ length: binds }, () => pattern),
  });
  return allOf(
    runs.map((words) => {
      const typed = words.join("");
      const either = [
        allOf(words.map((word) => has(`% ${word}%`))),
        ...(/^\d+$/.test(typed) ? phonePatterns(typed).map(has) : []),
      ];
      return {
        sql: either.map(({ sql }) => `(${sql})`).join(" OR "),
        params: either.flatMap(({ params }) => params),
      };
    })
  );
};

/**
 * The search of a list (data contract section 8.1): each folded word of the text must start a
 * word of the row's `search` column, or a phone in it (`searchOver`).
 */
const searchClause = (column: string, search: string): Clause =>
  searchOver([hasWord(column)], search);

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

/**
 * How many rows of `source` (a FROM with its WHERE) there are and what `sums` come to over them,
 * each an SQL number by its name, in one read of the rows found.
 */
const readTotals = (
  db: SqlConnection,
  source: string,
  params: readonly SqlValue[],
  sums: Readonly<Record<string, string>>
): RecordTotals => {
  const names = Object.keys(sums);
  const row = db
    .prepare(
      `SELECT ${[
        "COUNT(*) AS count",
        ...names.map(
          (name, at) =>
            `COALESCE(SUM(${sums[name] as string}), 0) AS sum_${String(at)}`
        ),
      ].join(", ")} FROM ${source}`
    )
    .get(...params) as Readonly<Record<string, number>>;
  return {
    count: row["count"] as number,
    sums: Object.fromEntries(
      names.map((name, at) => [name, row[`sum_${String(at)}`] as number])
    ),
  };
};

export type { Clause, CountedRows };
export {
  allOf,
  countRows,
  flagClause,
  hasWord,
  inClause,
  rangeClause,
  readPage,
  readTotals,
  searchClause,
  searchOver,
};
