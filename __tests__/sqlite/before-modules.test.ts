import { DatabaseSync } from "node:sqlite";

import {
  hasTable,
  legacyIdOf,
  mapLegacyIds,
  moduleSchemaVersion,
} from "@handijitcom/data/sqlite";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  defineEngineModule,
  migrateModules,
  setAsideTables,
} from "../../lib/sqlite";
import type { SetAsideReport } from "../../lib/sqlite";

// A 1.x file in miniature (Stok Takip 1.0, v21): unprefixed program tables two of whose names a
// package takes over (`product_axis`, `stock_summary`), an index of the same name a package makes
// (`stock_summary_quantity_idx`), triggers, the full-text index `product_search`, and package
// tables that stay where they are (`lan_*`, `connect_*`, `accounting_export`).
const V21 = `
CREATE TABLE warehouse (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE product_axis (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE stock_summary (warehouse_id INTEGER NOT NULL REFERENCES warehouse (id), quantity_milli INTEGER NOT NULL);
CREATE INDEX stock_summary_quantity_idx ON stock_summary (quantity_milli);
CREATE TABLE document (id INTEGER PRIMARY KEY, status TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE movement (id INTEGER PRIMARY KEY, device_id INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE lan_context (id INTEGER PRIMARY KEY, device_id INTEGER);
CREATE TABLE lan_scan (id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES document (id) ON DELETE CASCADE);
CREATE INDEX lan_scan_document_idx ON lan_scan (document_id);
CREATE TABLE connect_job (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE accounting_export (id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL);
CREATE TRIGGER movement_device AFTER INSERT ON movement
WHEN (SELECT device_id FROM lan_context WHERE id = 1) IS NOT NULL
BEGIN
  UPDATE movement SET device_id = (SELECT device_id FROM lan_context WHERE id = 1) WHERE id = NEW.id;
END;
CREATE TRIGGER lan_scan_settled AFTER UPDATE OF status ON document
WHEN NEW.status <> OLD.status
BEGIN
  DELETE FROM lan_scan WHERE document_id = NEW.id;
END;
CREATE VIRTUAL TABLE product_search USING fts5 (text, content = '', contentless_delete = 1);
INSERT INTO warehouse VALUES (1, 'Merkez', 1700000000000);
INSERT INTO product_axis VALUES (1, 'Beden', 0), (2, 'Renk', 0);
INSERT INTO stock_summary VALUES (1, 5000);
INSERT INTO document VALUES (1, 'draft', 1700000001000), (2, 'approved', 1700000002000);
INSERT INTO movement VALUES (1, NULL, 1700000003000);
INSERT INTO lan_scan VALUES (1, 1);
INSERT INTO connect_job VALUES (1, '{}');
INSERT INTO accounting_export VALUES (1, 2);
INSERT INTO product_search (rowid, text) VALUES (1, 'kazak');
`;

// The 1.x program tables (PAKET_ADLARI §3.2's first item, here in miniature): renamed, the
// full-text index dropped.
const PROGRAM_TABLES = [
  "warehouse",
  "product_axis",
  "stock_summary",
  "document",
  "movement",
  "product_search",
];

const COMPANY = "019e7c82-0000-7000-8000-000000000001";

// The packages' tables that take the 1.x names (domain-product, domain-stock).
const PRODUCT = defineEngineModule({
  name: "product",
  layer: "domain",
  steps: [
    "CREATE TABLE product_axis (id TEXT PRIMARY KEY, name TEXT NOT NULL)",
  ],
});
const STOCK = defineEngineModule({
  name: "stock",
  layer: "domain",
  steps: [
    `CREATE TABLE stock_summary (warehouse_id TEXT NOT NULL, quantity TEXT NOT NULL);
     CREATE INDEX stock_summary_quantity_idx ON stock_summary (quantity);`,
  ],
  after: ["product"],
});
const PRINT = defineEngineModule({
  name: "print",
  layer: "infrastructure",
  steps: ["CREATE TABLE print_job (id TEXT PRIMARY KEY)"],
});

const objects = (db: DatabaseSync, type: string): string[] =>
  (
    db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all(type) as { name: string }[]
  ).map((row) => row.name);

const v21File = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec(V21);
  return db;
};

/** The L0 phase of a 1.x file's migration: old ids mapped, the old tables set aside. */
const l0 =
  (seen: { report?: SetAsideReport; at?: Record<string, boolean> }) =>
  (db: SqlConnection) => {
    seen.at = {
      data: hasTable(db, "data_legacy_map"),
      enginekit: hasTable(db, "enginekit_schema"),
      print: hasTable(db, "print_schema"),
      product: hasTable(db, "product_schema"),
    };
    for (const table of ["warehouse", "document"]) {
      const rows = db
        .prepare(`SELECT id, created_at AS createdAt FROM ${table}`)
        .all() as {
        id: number;
        createdAt: number;
      }[];
      // The logical 1.x name, not the physical one it will have (PAKET_ADLARI §3.3.4, 1).
      mapLegacyIds(db, {
        companyId: COMPANY,
        table,
        oldestAt: 1700000000000,
        rows,
      });
    }
    seen.report = setAsideTables(db, {
      tables: PROGRAM_TABLES,
      prefix: "v21_",
    });
  };

describe("migrateModules' beforeModules (the L0 phase)", () => {
  test("should run after data's and this package's tables and before every module, in one transaction", () => {
    const db = v21File();
    const seen: { report?: SetAsideReport; at?: Record<string, boolean> } = {};
    const report = migrateModules(db, [STOCK, PRODUCT, PRINT], {
      beforeModules: l0(seen),
    });

    expect(seen.at).toEqual({
      data: true,
      enginekit: true,
      print: false,
      product: false,
    });
    expect(report.map((step) => step.name)).toEqual([
      "data",
      "enginekit",
      "print",
      "product",
      "stock",
    ]);
    expect(moduleSchemaVersion(db, "stock")).toBe(1);

    // The packages own the names now; the 1.x rows wait under v21_ for the copy.
    expect(
      db.prepare("SELECT name FROM v21_product_axis ORDER BY id").all()
    ).toEqual([{ name: "Beden" }, { name: "Renk" }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM product_axis").get()).toEqual({
      n: 0,
    });
    expect(objects(db, "index")).toContain("stock_summary_quantity_idx");
    expect(
      (
        db
          .prepare(
            "SELECT tbl_name FROM sqlite_schema WHERE name = 'stock_summary_quantity_idx'"
          )
          .get() as {
          tbl_name: string;
        }
      ).tbl_name
    ).toBe("stock_summary");

    // The old ids are mapped by their logical names.
    expect(legacyIdOf(db, "document", 2)).toMatch(/^[0-9a-f-]{36}$/);
    expect(legacyIdOf(db, "v21_document", 2)).toBeNull();

    // Package tables stay; the full-text index and the old triggers are gone.
    const tables = objects(db, "table");
    for (const table of [
      "lan_context",
      "lan_scan",
      "connect_job",
      "accounting_export",
    ]) {
      expect(tables).toContain(table);
    }
    expect(tables.filter((name) => name.startsWith("product_search"))).toEqual(
      []
    );
    expect(objects(db, "trigger")).toEqual([]);
    expect(objects(db, "index")).toContain("lan_scan_document_idx");

    // A package table's reference follows the renamed table.
    expect(
      (
        db
          .prepare("SELECT sql FROM sqlite_schema WHERE name = 'lan_scan'")
          .get() as { sql: string }
      ).sql
    ).toContain('REFERENCES "v21_document"');

    expect(seen.report).toEqual({
      renamed: [
        { from: "warehouse", to: "v21_warehouse" },
        { from: "product_axis", to: "v21_product_axis" },
        { from: "stock_summary", to: "v21_stock_summary" },
        { from: "document", to: "v21_document" },
        { from: "movement", to: "v21_movement" },
      ],
      droppedIndexes: ["stock_summary_quantity_idx"],
      droppedTriggers: ["lan_scan_settled", "movement_device"],
      droppedVirtualTables: ["product_search"],
    });
  });

  test("should fail on the 1.x names without it", () => {
    expect(() => migrateModules(v21File(), [PRODUCT])).toThrow(
      /product_axis already exists/
    );
  });

  test("should undo the whole chain, the L0 phase's work too, when anything fails", () => {
    const db = v21File();
    const before = objects(db, "table");
    const failing = defineEngineModule({
      name: "stock",
      layer: "domain",
      steps: ["CREATE TABLE stock_x (", "x"],
    });
    expect(() =>
      migrateModules(db, [PRODUCT, failing], { beforeModules: l0({}) })
    ).toThrow();
    expect(objects(db, "table")).toEqual(before);
    expect(objects(db, "trigger")).toEqual([
      "lan_scan_settled",
      "movement_device",
    ]);

    expect(() =>
      migrateModules(db, [PRODUCT], {
        beforeModules: () => {
          throw new Error("the 1.x file is damaged");
        },
      })
    ).toThrow("the 1.x file is damaged");
    expect(objects(db, "table")).toEqual(before);
  });

  test("should run in the caller's transaction and hand it to the phase", () => {
    const db = new DatabaseSync(":memory:");
    const calls: string[] = [];
    const transaction = <T>(work: () => T): T => {
      calls.push("transaction");
      return work();
    };
    migrateModules(db, [PRODUCT], {
      transaction,
      beforeModules: (_db, given) => {
        expect(given).toBe(transaction);
        calls.push("beforeModules");
      },
    });
    expect(calls[0]).toBe("transaction");
    expect(calls).toContain("beforeModules");
  });

  test("should refuse a phase that is not a function", () => {
    expect(() =>
      migrateModules(new DatabaseSync(":memory:"), [], {
        beforeModules: "x" as never,
      })
    ).toThrow("migrateModules: beforeModules must be a function");
  });
});

describe("setAsideTables", () => {
  test("should be all or nothing by itself", () => {
    const db = v21File();
    db.exec("CREATE TABLE v21_movement (id INTEGER)");
    expect(() =>
      setAsideTables(db, { tables: ["warehouse", "movement"], prefix: "v21_" })
    ).toThrow('setAsideTables: "v21_movement" is already in the file');
    expect(objects(db, "table")).toContain("warehouse");
  });

  test("should drop nothing for a list of none", () => {
    expect(setAsideTables(v21File(), { tables: [], prefix: "v21_" })).toEqual({
      renamed: [],
      droppedIndexes: [],
      droppedTriggers: [],
      droppedVirtualTables: [],
    });
  });

  test("should keep the indexes SQLite made for a constraint, under the new name", () => {
    const db = v21File();
    setAsideTables(db, { tables: ["product_axis"], prefix: "v21_" });
    expect(() =>
      db.exec("INSERT INTO v21_product_axis VALUES (3, 'Beden', 0)")
    ).toThrow(/UNIQUE/);
  });

  test.each([
    [
      { tables: ["warehouse"], prefix: "V21_" },
      /a prefix is lower-case letters/,
    ],
    [
      { tables: ["warehouse"], prefix: "v21" },
      /a prefix is lower-case letters/,
    ],
    [{ tables: ["warehouse"], prefix: 21 }, /received 21/],
    [{ tables: "warehouse", prefix: "v21_" }, /tables must be a list/],
    [{ tables: ["ware house"], prefix: "v21_" }, /table name/],
    [
      { tables: ["warehouse", "warehouse"], prefix: "v21_" },
      /"warehouse" is named twice/,
    ],
    [
      { tables: ["v21_warehouse"], prefix: "v21_" },
      /already begins with "v21_"/,
    ],
    [
      { tables: ["product_search_data"], prefix: "v21_" },
      /is a shadow table; name its virtual table/,
    ],
    [
      { tables: ["stock_view"], prefix: "v21_" },
      /"stock_view" is a view, not a table/,
    ],
  ])("should refuse a mistaken call (%#)", (options, message) => {
    const db = v21File();
    db.exec("CREATE VIEW stock_view AS SELECT * FROM stock_summary");
    expect(() => setAsideTables(db, options as never)).toThrow(message);
  });

  test("should refuse a table the file does not have", () => {
    expect(() =>
      setAsideTables(v21File(), { tables: ["shelf"], prefix: "v21_" })
    ).toThrow('setAsideTables: the file has no table "shelf"');
  });
});
