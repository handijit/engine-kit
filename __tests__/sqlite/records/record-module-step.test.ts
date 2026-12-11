import { DatabaseSync } from "node:sqlite";

import { describe, expect, test } from "vitest";

import { defineRecord, recordColumns, recordTable } from "../../../lib/index";
import type { RecordDefinition } from "../../../lib/index";
import {
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";
import {
  CATEGORY,
  PREFIX,
  PRODUCT,
  RECORD_MODULE,
} from "../../support/records";

const open = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateModules(db, [RECORD_MODULE]);
  return db;
};

describe("recordModuleStep", () => {
  test("should make the table its declaration describes", () => {
    const db = open();
    for (const definition of [CATEGORY, PRODUCT] as RecordDefinition[]) {
      const table = recordTable(definition, PREFIX);
      const info = db.prepare(`PRAGMA table_info(${table.name})`).all() as {
        name: string;
        type: string;
        notnull: number;
      }[];
      const expected = [
        "id",
        "version",
        "created_at",
        "updated_at",
        "deleted_at",
        ...recordColumns(definition, PREFIX).map((column) => column.name),
        ...(table.search.length > 0 ? ["search"] : []),
      ];
      expect(info.map((column) => column.name)).toEqual(expected);
      for (const column of recordColumns(definition, PREFIX)) {
        const found = info.find((row) => row.name === column.name);
        expect(found?.notnull, column.name).toBe(
          column.spec.nullable === true ? 0 : 1
        );
        expect(found?.type, column.name).toBe(
          column.spec.type === "integer" || column.spec.type === "boolean"
            ? "INTEGER"
            : "TEXT"
        );
      }
    }
    const indexes = (
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name"
        )
        .all(`${PREFIX}product`) as { name: string }[]
    ).map((row) => row.name);
    expect(indexes).toEqual([
      "test_product_category_id_idx",
      "test_product_code_key_idx",
      "test_product_order_idx",
      "test_product_unique1_idx",
    ]);
    expect(
      db
        .prepare(
          "SELECT sql FROM sqlite_schema WHERE name = 'test_product_order_idx'"
        )
        .get()
    ).toEqual({
      sql: "CREATE INDEX test_product_order_idx ON test_product ((code_sort IS NULL), code_sort, id) WHERE deleted_at IS NULL",
    });
    expect(() =>
      db.exec(
        `INSERT INTO ${PREFIX}product (id, created_at, updated_at, code, code_key, name, active) VALUES ('0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71', 'a', 'a', 'A', 'A', 'A', 2)`
      )
    ).toThrow(/CHECK constraint/);
  });

  test("should key a unique group's code by its folded key", () => {
    const record = defineRecord({
      id: "slot",
      module: "raf",
      class: "main",
      terms: { one: "slot", many: "slot.plural" },
      fields: {
        code: { kind: "code", label: "Kod" },
        rack: { kind: "integer", label: "Raf", required: true },
      },
      title: "code",
      unique: [["code", "rack"]],
      list: {
        columns: [{ field: "rack" }],
        defaultSort: { field: "rack", direction: "asc" },
      },
    });
    const sql = recordModuleStep(record, "raf_");
    expect(sql).toContain(
      "CREATE UNIQUE INDEX raf_slot_unique1_idx ON raf_slot (code_key, rack) WHERE deleted_at IS NULL"
    );
    expect(sql).toContain("ON raf_slot ((rack IS NULL), rack, id)");
    expect(sql).not.toContain("search");
    const db = new DatabaseSync(":memory:");
    migrateModules(db, [
      defineEngineModule({
        name: "raf",
        layer: "engine",
        tables: [recordTable(record, "raf_")],
        steps: [sql],
      }),
    ]);
    expect(
      (
        db.prepare("PRAGMA table_info(raf_slot)").all() as { name: string }[]
      ).map((c) => c.name)
    ).toContain("code_key");
  });
});
