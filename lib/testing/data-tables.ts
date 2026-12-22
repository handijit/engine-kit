import type { SqlConnection } from "@handijitcom/data/sqlite";

/**
 * The names of the tables a file really keeps rows in, in name order (2.18.0): no full-text index, none
 * of the tables such an index keeps for itself, none of SQLite's own. For a test that compares a whole
 * file before and after a step.
 */
const dataTables = (db: Pick<SqlConnection, "prepare">): readonly string[] =>
  (
    db
      .prepare(
        "SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name"
      )
      .all() as { name: string }[]
  ).map(({ name }) => name);

export { dataTables };
