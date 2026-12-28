import { defineTable } from "@handijitcom/data";
import type { JsonValue, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  createStore,
  liveUniqueIndexSql,
} from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";
import type {
  EngineKitTexts,
  SuggestedBankAccount,
} from "@handijitcom/engine-kit";

import { sentencesOf } from "./operation-inputs";

/** An engine's settings table and the SQL that makes it. */
type SettingTable = {
  /** `<prefix>setting`: a row a key, `key` unique among the live rows, `value_json`. */
  readonly table: TableDefinition;
  /** Its `CREATE TABLE` and index, for the engine's first migration step. */
  readonly step: string;
};

/**
 * The settings table every engine declares alike (ORTAK §10: `<engine>_setting` with `key` and
 * `value_json`): `settingTable("salon_")`.
 */
const settingTable = (prefix: string): SettingTable => {
  const name = `${prefix}setting`;
  return Object.freeze({
    table: defineTable({
      name,
      prefix,
      class: "main",
      columns: { key: { type: "text" }, value_json: { type: "json" } },
      description:
        "The engine's and the sector's settings (`sector.<id>.*`), one row a key.",
    }),
    step: `CREATE TABLE ${name} (
  ${COMMON_COLUMNS_SQL},
  key TEXT NOT NULL,
  value_json TEXT NOT NULL DEFAULT '{}'
);
${liveUniqueIndexSql(`${name}_key_idx`, name, ["key"])};`,
  });
};

/** A setting as it is read: its value and version (null while it is at its default). */
type SettingEntry = {
  readonly value: JsonValue;
  readonly version: number | null;
  /**
   * `company.bank_accounts` only: accounts the program knows and the company did not write down
   * (`settingsOps`' `bankAccounts`).
   */
  readonly suggested?: readonly Required<SuggestedBankAccount>[];
};

/** Options of `createSettingStore`. */
type SettingStoreOptions = {
  /** The table's declaration (`settingTable(prefix).table`, or an engine's own). */
  readonly table: TableDefinition;
  /** Its columns. Default `key` and `value_json`. */
  readonly columns?: { readonly key?: string; readonly value?: string };
  /** The value of a key nobody has set (the engine's, the sector's under `sector.<id>.*`). */
  readonly defaults?: Readonly<Record<string, JsonValue>>;
  readonly texts?: Partial<EngineKitTexts>;
};

/** An open file's settings (`createSettingStore`). */
type SettingStore = {
  /** The value kept, else the key's default, else null. */
  readonly read: (key: string) => JsonValue;
  /** The value with the version a change is saved under. */
  readonly entry: (key: string) => SettingEntry;
  /**
   * Keeps a value and answers its version. A setting changed before needs the version it was read
   * at: none is `INVALID` (`versionRequired`), an old one `VERSION_CONFLICT`.
   */
  readonly save: (key: string, value: JsonValue, version?: number) => number;
};

const COLUMN = /^[a-z][a-z0-9_]*$/u;

/** The settings of one open file over the engine's table, for its services and `settingsOps`. */
const createSettingStore = (
  data: DataContext,
  { table, columns = {}, defaults = {}, texts }: SettingStoreOptions
): SettingStore => {
  const { key: keyColumn = "key", value: valueColumn = "value_json" } = columns;
  for (const column of [keyColumn, valueColumn])
    if (!COLUMN.test(column) || !Object.hasOwn(table.columns, column))
      throw new TypeError(
        `createSettingStore: ${table.name} has no column "${column}"`
      );
  const store = createStore<
    { id: string; version: number } & Record<string, unknown>
  >(data, table);
  const stored = (key: string) =>
    store.list({ where: `${keyColumn} = ?`, params: [key], limit: 1 })[0];
  const entry = (key: string): SettingEntry => {
    const row = stored(key);
    return row === undefined
      ? {
          value: Object.hasOwn(defaults, key)
            ? (defaults[key] as JsonValue)
            : null,
          version: null,
        }
      : {
          value: JSON.parse(row[valueColumn] as string) as JsonValue,
          version: row.version,
        };
  };
  return Object.freeze({
    entry,
    read: (key) => entry(key).value,
    save: (key, value, version) => {
      const row = stored(key);
      const patch = { [valueColumn]: JSON.stringify(value) };
      if (row === undefined)
        return store.insert({ [keyColumn]: key, ...patch }).version;
      if (version === undefined) {
        const message = sentencesOf(texts).versionRequired;
        throw new EngineError(message, "INVALID", {
          fields: [{ field: "version", message }],
          details: { reason: "versionRequired" },
        });
      }
      return store.update(row.id, version, patch).version;
    },
  } satisfies SettingStore);
};

export type { SettingEntry, SettingStore, SettingStoreOptions, SettingTable };
export { createSettingStore, settingTable };
