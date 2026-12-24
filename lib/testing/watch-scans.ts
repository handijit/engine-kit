import type { SqlConnection } from "@handijitcom/data/sqlite";

/** The open file's connection (`EngineWorld.db.raw`). */
type ScannedConnection = Pick<SqlConnection, "prepare">;

/** The watch over the queries of an open file (`watchScans`). */
type ScanWatch = {
  /** `table: query` for each query that read the whole of a watched table, in the order they were asked. */
  readonly findings: () => readonly string[];
};

const escaped = (name: string): string =>
  name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, "\\$&");

/** Whether the query calls the table by this name: its own, or an alias it is given. */
const isCalled = (sql: string, table: string, name: string): boolean =>
  name === table
    ? new RegExp(String.raw`\b${escaped(table)}\b`, "iu").test(sql)
    : new RegExp(
        String.raw`\b${escaped(table)}\b"?\s+(?:AS\s+)?"?${escaped(name)}\b`,
        "iu"
      ).test(sql);

/**
 * Finds the queries that read every row of a table that grows with the business (movements, documents,
 * contacts), which a test's few rows never show: SQLite's own plan is asked for each query as it is
 * prepared, and the plan is the same at ten rows and at a million. A walk of an index is no finding, nor
 * is a row written: the plan of an INSERT names the tables its foreign keys would look at only when a
 * reference is still missing.
 * For an engine's test world: put before the first operation, `findings` read after the last.
 */
const watchScans = (
  db: ScannedConnection,
  tables: readonly string[]
): ScanWatch => {
  const prepare = db.prepare.bind(db);
  const asked = new Set<string>();
  const found: string[] = [];
  db.prepare = (sql) => {
    const statement = prepare(sql);
    if (asked.has(sql) || !/^\s*(?:SELECT|WITH|UPDATE|DELETE)\b/iu.test(sql))
      return statement;
    asked.add(sql);
    const steps = prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as {
      detail: string;
    }[];
    const scanned = new Set(
      steps.flatMap(({ detail }) => {
        const name = /^SCAN (\w+)$/u.exec(detail)?.[1];
        return name === undefined
          ? []
          : tables.filter((table) => isCalled(sql, table, name));
      })
    );
    const text = sql.replaceAll(/\s+/gu, " ").trim();
    for (const table of scanned) found.push(`${table}: ${text}`);
    return statement;
  };
  return { findings: () => [...found] };
};

export type { ScannedConnection, ScanWatch };
export { watchScans };
