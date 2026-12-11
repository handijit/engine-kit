import { identifier, savepointTransaction } from "@handijitcom/data/sqlite";
import type { SqlConnection } from "@handijitcom/data/sqlite";

/** Options of `setAsideTables`. */
type SetAsideOptions = {
  /**
   * The old tables, by their names in the file: each renamed `<prefix><name>`, or dropped when
   * it is a virtual table (a full-text index; its shadow tables go with it). Name the virtual
   * table, not its shadow tables.
   */
  tables: readonly string[];
  /** What the renamed tables begin with: lower-case letters and digits, then `_` (`v21_`). */
  prefix: string;
};

/** What `setAsideTables` did: tables in the order given, indexes and triggers by name. */
type SetAsideReport = {
  readonly renamed: readonly { readonly from: string; readonly to: string }[];
  readonly droppedIndexes: readonly string[];
  readonly droppedTriggers: readonly string[];
  readonly droppedVirtualTables: readonly string[];
};

const PREFIX = /^[a-z][a-z0-9]*_$/;

const fail = (message: string): never => {
  throw new TypeError(`setAsideTables: ${message}`);
};

const quoted = (name: string): string => `"${name}"`;

const namesOf = (
  db: SqlConnection,
  type: "index" | "trigger",
  tables: readonly string[]
): string[] => {
  if (tables.length === 0) return [];
  const marks = tables.map(() => "?").join(", ");
  // An index SQLite made itself (a UNIQUE or PRIMARY KEY constraint) has no SQL and follows
  // its table's new name.
  const rows = db
    .prepare(
      `SELECT name FROM sqlite_schema WHERE type = ? AND tbl_name IN (${marks}) AND sql IS NOT NULL ORDER BY name`
    )
    .all(type, ...tables) as { name: string }[];
  return rows.map((row) => row.name);
};

/**
 * Sets a program's old tables aside in its migration's L0 phase (`migrateModules`'
 * `beforeModules`), so the packages' tables can take their names: each table renamed
 * `<prefix><name>` with its own indexes and triggers dropped (SQLite keeps index and trigger
 * names on a rename, and they share the tables' namespace), each virtual table dropped. Other
 * tables' references follow the new names. All of it or none, in the caller's transaction.
 * The rows stay for the copy; the caller drops the set-aside tables after it.
 */
const setAsideTables = (
  db: SqlConnection,
  { tables, prefix }: SetAsideOptions
): SetAsideReport => {
  if (typeof prefix !== "string" || !PREFIX.test(prefix)) {
    fail(
      `a prefix is lower-case letters and digits then "_" (like "v21_"), received ${JSON.stringify(prefix)}`
    );
  }
  if (!Array.isArray(tables)) fail("tables must be a list of table names");
  const seen = new Set<string>();
  for (const name of tables) {
    identifier(name, "table name");
    if (seen.has(name)) fail(`"${name}" is named twice`);
    if (name.startsWith(prefix))
      fail(`"${name}" already begins with "${prefix}"`);
    seen.add(name);
  }
  const kindOf = db.prepare(
    "SELECT type FROM pragma_table_list WHERE schema = 'main' AND name = ?"
  );
  const virtual: string[] = [];
  const plain: string[] = [];
  for (const name of tables) {
    const row = kindOf.get(name) as { type: string } | undefined;
    if (row === undefined) {
      throw new Error(`setAsideTables: the file has no table "${name}"`);
    }
    if (row.type === "virtual") virtual.push(name);
    else if (row.type === "table") plain.push(name);
    else {
      fail(
        row.type === "shadow"
          ? `"${name}" is a shadow table; name its virtual table`
          : `"${name}" is a ${row.type}, not a table`
      );
    }
    if (row.type === "table" && kindOf.get(`${prefix}${name}`) !== undefined) {
      throw new Error(
        `setAsideTables: "${prefix}${name}" is already in the file`
      );
    }
  }
  return savepointTransaction(
    db,
    "enginekit_set_aside"
  )(() => {
    const droppedTriggers = namesOf(db, "trigger", plain);
    for (const name of droppedTriggers) db.exec(`DROP TRIGGER ${quoted(name)}`);
    const droppedIndexes = namesOf(db, "index", plain);
    for (const name of droppedIndexes) db.exec(`DROP INDEX ${quoted(name)}`);
    for (const name of virtual) db.exec(`DROP TABLE ${quoted(name)}`);
    const renamed = plain.map((from) => {
      const to = `${prefix}${from}`;
      db.exec(`ALTER TABLE ${quoted(from)} RENAME TO ${quoted(to)}`);
      return Object.freeze({ from, to });
    });
    return Object.freeze({
      renamed: Object.freeze(renamed),
      droppedIndexes: Object.freeze(droppedIndexes),
      droppedTriggers: Object.freeze(droppedTriggers),
      droppedVirtualTables: Object.freeze([...virtual]),
    });
  });
};

export type { SetAsideOptions, SetAsideReport };
export { setAsideTables };
