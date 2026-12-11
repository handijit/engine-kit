import type { ColumnSpec } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  identifier,
  liveUniqueIndexSql,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import {
  recordColumns,
  recordTableName,
  sortColumn,
} from "@handijitcom/engine-kit";
import type { FieldMap, RecordDefinition } from "@handijitcom/engine-kit";

/** A column's DDL from its declaration: type, NOT NULL, a boolean's check, a reference. */
const columnSql = (name: string, spec: ColumnSpec): string => {
  const column = identifier(name, "column name");
  if (spec.type === "boolean")
    return `${column} INTEGER NOT NULL DEFAULT 0 CHECK (${column} IN (0, 1))`;
  const type = spec.type === "integer" ? "INTEGER" : "TEXT";
  const notNull = spec.nullable === true ? "" : " NOT NULL";
  const reference =
    spec.references === undefined
      ? ""
      : ` REFERENCES ${identifier(spec.references, "table name")} (id)`;
  return `${column} ${type}${notNull}${reference}`;
};

/** The column a unique group holds a field by: a code's folded key, any other field itself. */
const uniqueColumn = (definition: RecordDefinition, field: string): string =>
  definition.fields[field]?.kind === "code" ? `${field}_key` : field;

/**
 * The first migration step of a record's table (`@handijitcom/data`'s `migrateModule` step, for
 * `defineEngineModule`'s `steps`): `CREATE TABLE` with the common columns (UUIDv7 id, version,
 * created_at, updated_at, deleted_at; data contract §2.1), a column for each field (a scaled
 * number and an integer as INTEGER, a boolean 0 or 1, a reference with its foreign key), the key,
 * E.164 and sort columns, `search` when a field is searched; a unique index over live rows for
 * each code and each unique group (§8.4, §9.1), an index for each reference and one for the
 * list's default order. A later change of the table is a migration step written by hand.
 */
const recordModuleStep = <F extends FieldMap>(
  definition: RecordDefinition<F>,
  prefix: string
): string => {
  const record = definition as unknown as RecordDefinition;
  const table = identifier(recordTableName(record, prefix), "table name");
  const columns = recordColumns(record, prefix);
  const hasSearch = Object.values(record.fields).some(
    (field) => field.search === true
  );
  const body = [
    COMMON_COLUMNS_SQL,
    ...columns.map((column) => columnSql(column.name, column.spec)),
    ...(hasSearch ? [SEARCH_COLUMN_SQL] : []),
  ].join(",\n  ");
  const statements = [`CREATE TABLE ${table} (\n  ${body}\n)`];
  for (const column of columns) {
    if (column.role === "key")
      statements.push(
        liveUniqueIndexSql(`${table}_${column.name}_idx`, table, [column.name])
      );
  }
  (record.unique ?? []).forEach((group, index) => {
    statements.push(
      liveUniqueIndexSql(
        `${table}_unique${index + 1}_idx`,
        table,
        group.map((field) => uniqueColumn(record, field))
      )
    );
  });
  for (const column of columns) {
    if (column.role === "value" && column.spec.references !== undefined)
      statements.push(
        `CREATE INDEX ${table}_${column.name}_idx ON ${table} (${column.name}) WHERE deleted_at IS NULL`
      );
  }
  const order = sortColumn(record, record.list.defaultSort.field);
  statements.push(
    `CREATE INDEX ${table}_order_idx ON ${table} ((${order} IS NULL), ${order}, id) WHERE deleted_at IS NULL`
  );
  return `${statements.join(";\n")};`;
};

export { recordModuleStep };
