import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";

import { settingTable } from "./operations/setting-store";

/**
 * One column written once: its SQL (`$` stands for its name) and its declaration for the store.
 * A table's SQL and its `defineTable` declaration are both made from it, so they never differ.
 */
type SchemaColumn = { readonly sql: string; readonly spec: ColumnSpec };
type Scale = NonNullable<ColumnSpec["scale"]>;

const inList = (values: readonly string[]): string =>
  `$ IN (${values.map((value) => `'${value}'`).join(",")})`;
const defaultSql = (initial: number | string | undefined): string =>
  initial === undefined
    ? ""
    : ` DEFAULT ${typeof initial === "string" ? `'${initial}'` : initial}`;

const ref = (table: string, cascade = ""): SchemaColumn => ({
  sql: `TEXT NOT NULL REFERENCES ${table} (id)${cascade}`,
  spec: { type: "id", references: table },
});

/** The columns an engine's tables are made of. A column of its own is written the same way. */
const column = Object.freeze({
  text: { sql: "TEXT NOT NULL DEFAULT ''", spec: { type: "text" } },
  required: { sql: "TEXT NOT NULL CHECK ($ <> '')", spec: { type: "text" } },
  optionalText: { sql: "TEXT", spec: { type: "text", nullable: true } },
  instant: { sql: "TEXT NOT NULL", spec: { type: "instant" } },
  optionalInstant: { sql: "TEXT", spec: { type: "instant", nullable: true } },
  day: {
    sql: "TEXT NOT NULL CHECK (length($) = 10)",
    spec: { type: "date" },
  },
  optionalDay: {
    sql: "TEXT CHECK (length($) = 10)",
    spec: { type: "date", nullable: true },
  },
  wallTime: {
    sql: "TEXT NOT NULL CHECK (length($) = 16)",
    spec: { type: "wall-time" },
  },
  optionalWallTime: {
    sql: "TEXT CHECK (length($) = 16)",
    spec: { type: "wall-time", nullable: true },
  },
  list: { sql: "TEXT NOT NULL DEFAULT '[]'", spec: { type: "json" } },
  object: { sql: "TEXT NOT NULL DEFAULT '{}'", spec: { type: "json" } },
  /** The id of a record of any table: no foreign key. */
  anyId: { sql: "TEXT NOT NULL", spec: { type: "id" } },
  optionalId: { sql: "TEXT", spec: { type: "id", nullable: true } },
  /** The ledger row that takes this one back. */
  reversedBy: {
    sql: "TEXT",
    spec: { type: "id", nullable: true, link: true },
  },
  /** The Turkish sort key of a name (`sortKeyTr`). */
  sortText: { sql: "TEXT NOT NULL", spec: { type: "text" } },
  /** The folded key of a text column; its index is in the table's `unique`. */
  key: (of: string) => ({
    sql: "TEXT NOT NULL",
    spec: { type: "text", businessKey: of },
  }),
  flag: (isOn = false) => ({
    sql: `INTEGER NOT NULL DEFAULT ${isOn ? 1 : 0} CHECK ($ IN (0,1))`,
    spec: { type: "boolean" },
  }),
  whole: (check = "$ >= 0", initial?: number) => ({
    sql: `INTEGER NOT NULL${defaultSql(initial)} CHECK (${check})`,
    spec: { type: "integer" },
  }),
  optionalWhole: (check = "$ >= 0") => ({
    sql: `INTEGER CHECK (${check})`,
    spec: { type: "integer", nullable: true },
  }),
  /** A scaled number, 0 until one is written. */
  scaled: (scale: Scale, check = "$ >= 0") => ({
    sql: `INTEGER NOT NULL DEFAULT 0 CHECK (${check})`,
    spec: { type: "integer", scale },
  }),
  optionalScaled: (scale: Scale) => ({
    sql: "INTEGER CHECK ($ >= 0)",
    spec: { type: "integer", scale, nullable: true },
  }),
  /** A number that may be below zero: a correction, a temperature. */
  signed: (scale?: Scale) => ({
    sql: "INTEGER NOT NULL",
    spec: { type: "integer", ...(scale === undefined ? {} : { scale }) },
  }),
  optionalSigned: (scale?: Scale) => ({
    sql: "INTEGER",
    spec: {
      type: "integer",
      ...(scale === undefined ? {} : { scale }),
      nullable: true,
    },
  }),
  /** An amount that is something: a tip, a deposit. */
  amount: {
    sql: "INTEGER NOT NULL CHECK ($ > 0)",
    spec: { type: "integer", scale: "kurus" },
  },
  quantity: {
    sql: "INTEGER NOT NULL CHECK ($ > 0)",
    spec: { type: "integer", scale: "qty4" },
  },
  currency: {
    sql: "TEXT NOT NULL DEFAULT 'TRY' CHECK (length($) BETWEEN 3 AND 8)",
    spec: { type: "text" },
  },
  ref: (table: string) => ref(table),
  /** A row that goes with the one it belongs to. */
  childOf: (table: string) => ref(table, " ON DELETE CASCADE"),
  optionalRef: (table: string) => ({
    sql: `TEXT REFERENCES ${table} (id)`,
    spec: { type: "id", references: table, nullable: true },
  }),
  choice: (values: readonly string[], initial?: string) => ({
    sql: `TEXT NOT NULL${defaultSql(initial)} CHECK (${inList(values)})`,
    spec: { type: "text" },
  }),
  optionalChoice: (values: readonly string[]) => ({
    sql: `TEXT CHECK (${inList(values)})`,
    spec: { type: "text", nullable: true },
  }),
} as const satisfies Readonly<
  Record<
    string,
    SchemaColumn | ((...args: never[]) => { sql: string; spec: ColumnSpec })
  >
>);

/** A table of an engine: its columns beside the common ones, its indexes and its checks. */
type SchemaTable = {
  /** Default `main`. A `derived` table has no common columns and names its `key`. */
  readonly class?: NonNullable<TableDefinition["class"]>;
  readonly columns: Readonly<Record<string, SchemaColumn>>;
  /** The primary key of a derived table. */
  readonly key?: readonly string[];
  /** The columns its folded `search` is made of. */
  readonly search?: readonly string[];
  /** Unique among live rows; a column or an expression (`IFNULL(lot_id, '')`). */
  readonly unique?: readonly (readonly string[])[];
  /** Unique among a ledger's rows that are not taken back. */
  readonly uniqueUnreversed?: readonly string[];
  readonly index?: readonly (readonly string[])[];
  /** Checks over more than one column. */
  readonly checks?: readonly string[];
  /** Statements of its own (an index with a condition); `$` stands for the table. */
  readonly raw?: readonly string[];
};

/** A table's `CREATE TABLE` with its indexes. */
const tableSql = (name: string, table: SchemaTable): string => {
  const unique = table.unique ?? [];
  const lines = [
    ...(table.class === "derived" ? [] : [COMMON_COLUMNS_SQL]),
    ...Object.entries(table.columns).map(
      ([of, { sql }]) => `${of} ${sql.replaceAll("$", of)}`
    ),
    ...(table.search === undefined ? [] : [SEARCH_COLUMN_SQL]),
    ...(table.key === undefined
      ? []
      : [`PRIMARY KEY (${table.key.join(", ")})`]),
    ...(table.checks ?? []).map((check) => `CHECK (${check})`),
  ];
  // `_u1`, `_u2` for the unique ones, `_i1` for the rest: a name of its columns gets too long.
  const uniqueIndex = (
    columns: readonly string[],
    position: number,
    of: string
  ): string =>
    `CREATE UNIQUE INDEX ${name}_u${position + 1}_idx ON ${name} (${columns.join(", ")}) WHERE ${of}deleted_at IS NULL`;
  return [
    `CREATE TABLE ${name} (\n  ${lines.join(",\n  ")}\n)`,
    ...unique.map((columns, position) => uniqueIndex(columns, position, "")),
    ...(table.uniqueUnreversed === undefined
      ? []
      : [
          uniqueIndex(
            table.uniqueUnreversed,
            unique.length,
            "reversed_by IS NULL AND "
          ),
        ]),
    ...(table.raw ?? []).map((statement) => statement.replaceAll("$", name)),
    ...(table.index ?? []).map(
      (columns, position) =>
        `CREATE INDEX ${name}_i${position + 1}_idx ON ${name} (${columns.join(", ")})`
    ),
  ]
    .map((statement) => `${statement};`)
    .join("\n");
};

/** An engine's tables (`defineSchema`). */
type EngineSchema<Name extends string> = {
  /** Every table's `CREATE TABLE` and indexes, the settings table first: a migration step. */
  readonly sql: string;
  /** The declarations by short name, for the store; `setting` is the settings table. */
  readonly table: Readonly<Record<Name | "setting", TableDefinition>>;
  /** The declarations in order, for the undo stack, the sample and the backup. */
  readonly tables: readonly TableDefinition[];
};

/** A schema's tables declared for the store, by short name. */
const declare = <Name extends string>(
  prefix: string,
  tables: Readonly<Record<Name, SchemaTable>>,
  classOf: (
    table: SchemaTable
  ) => Pick<TableDefinition, "class"> & { readonly rule?: "main" }
): Readonly<Record<Name, TableDefinition>> =>
  Object.fromEntries(
    Object.entries<SchemaTable>(tables).map(([short, table]) => [
      short,
      defineTable({
        name: `${prefix}${short}`,
        prefix,
        ...classOf(table),
        columns: Object.fromEntries(
          Object.entries(table.columns).map(([of, { spec }]) => [of, spec])
        ),
        ...(table.search === undefined ? {} : { search: table.search }),
        ...(table.key === undefined ? {} : { key: table.key }),
      }),
    ])
  ) as Readonly<Record<Name, TableDefinition>>;
const sqlOf = (
  prefix: string,
  tables: Readonly<Record<string, SchemaTable>>
): readonly string[] =>
  Object.entries(tables).map(([short, spec]) =>
    tableSql(`${prefix}${short}`, spec)
  );

/**
 * An engine's own tables, each written once: `defineSchema("salon_", { client: { columns: … } })`
 * makes `salon_client`. What a published engine's step says never changes: a later table is a new
 * step's (`defineTables`).
 */
const defineSchema = <Name extends string>(
  prefix: string,
  tables: Readonly<Record<Name, SchemaTable>>
): EngineSchema<Name> => {
  const setting = settingTable(prefix);
  const table = Object.freeze({
    setting: setting.table,
    ...declare(prefix, tables, ({ class: kind = "main" }) => ({ class: kind })),
  }) as Readonly<Record<Name | "setting", TableDefinition>>;
  return Object.freeze({
    sql: [setting.step, ...sqlOf(prefix, tables)].join("\n\n"),
    table,
    tables: Object.freeze(Object.values<TableDefinition>(table)),
  });
};

/** Tables beside those of a schema's first step (`defineTables`, `defineSectorSchema`). */
type SectorSchema<Name extends string> = {
  /** Every table's `CREATE TABLE` and indexes: a migration step. */
  readonly sql: string;
  readonly table: Readonly<Record<Name, TableDefinition>>;
  readonly tables: readonly TableDefinition[];
};

const beside = <Name extends string>(
  prefix: string,
  tables: Readonly<Record<Name, SchemaTable>>,
  classOf: Parameters<typeof declare>[2]
): SectorSchema<Name> => {
  const table = Object.freeze(declare(prefix, tables, classOf));
  return Object.freeze({
    sql: sqlOf(prefix, tables).join("\n\n"),
    table,
    tables: Object.freeze(Object.values<TableDefinition>(table)),
  });
};

/**
 * The tables an engine adds in a later step, written as `defineSchema` writes the first ones and
 * without the settings table, which the first step made.
 */
const defineTables = <Name extends string>(
  prefix: string,
  tables: Readonly<Record<Name, SchemaTable>>
): SectorSchema<Name> =>
  beside(prefix, tables, ({ class: kind = "main" }) => ({ class: kind }));

/**
 * A program's own tables beside its engine's, written as `defineSchema` writes the engine's:
 * `defineSectorSchema("dis", { chart: { columns: … } })` makes `paket_dis_chart`. Its settings are
 * the engine's (`sector.<id>.*`), so it has no settings table.
 */
const defineSectorSchema = <Name extends string>(
  sector: string,
  tables: Readonly<Record<Name, Omit<SchemaTable, "class" | "key">>>
): SectorSchema<Name> =>
  beside(`paket_${sector}_`, tables, () => ({
    class: "package",
    rule: "main",
  }));

export type { EngineSchema, SchemaColumn, SchemaTable, SectorSchema };
export { column, defineSchema, defineSectorSchema, defineTables };
