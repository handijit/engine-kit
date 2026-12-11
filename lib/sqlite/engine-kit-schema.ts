import { defineTable, schemaTable } from "@handijitcom/data";
import type { TableDefinition } from "@handijitcom/data";

/**
 * The rows a trial counter leaves out besides sample data: what a sync package applied from
 * another node (data contract §11.9). Auxiliary: this installation's own, never synced.
 */
export const ENGINE_KIT_TRIAL_EXEMPT: TableDefinition = defineTable({
  name: "enginekit_trial_exempt",
  prefix: "enginekit_",
  class: "auxiliary",
  key: ["table_name", "row_id"],
  columns: {
    table_name: { type: "text" },
    row_id: { type: "id" },
    created_at: { type: "instant" },
  },
  description:
    "Rows a sync package applied from another node, which no trial counter counts.",
});

/** The version of `@handijitcom/engine-kit`'s tables (`migrateModule`'s, one row). */
export const ENGINE_KIT_SCHEMA: TableDefinition =
  /* @__PURE__ */ schemaTable("enginekit_");

/** Every table of `@handijitcom/engine-kit`, for a program's table registry. */
export const ENGINE_KIT_TABLES: readonly TableDefinition[] = Object.freeze([
  ENGINE_KIT_TRIAL_EXEMPT,
  ENGINE_KIT_SCHEMA,
]);

/** The steps of `@handijitcom/engine-kit`'s tables; the version is in `enginekit_schema`. */
export const ENGINE_KIT_SCHEMA_STEPS: readonly string[] = Object.freeze([
  `CREATE TABLE enginekit_trial_exempt (
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (table_name, row_id)
) WITHOUT ROWID;`,
]);
