import { DatabaseSync } from "node:sqlite";

import { defineTable } from "@handijitcom/data";
import { savepointTransaction } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  createEngineContext,
  defineEngineModule,
  defineSectorModule,
  ENGINE_KIT_SCHEMA,
  ENGINE_KIT_SCHEMA_STEPS,
  ENGINE_KIT_TABLES,
  ENGINE_KIT_TRIAL_EXEMPT,
  foreignSectorTables,
  migrateModules,
  moduleTables,
  orderModules,
} from "../../lib/sqlite";
import type { EngineLayer, EngineModule } from "../../lib/sqlite";

const step = (name: string): string =>
  `CREATE TABLE ${name}_item (id TEXT PRIMARY KEY)`;
const module = (
  name: string,
  layer: EngineLayer,
  after?: readonly string[]
): EngineModule =>
  defineEngineModule({
    name,
    layer,
    steps: [step(name)],
    ...(after === undefined ? {} : { after }),
  });

describe("defineEngineModule", () => {
  test("should check the module and add its version table", () => {
    const table = defineTable({
      name: "product_item",
      prefix: "product_",
      class: "main",
      columns: {},
    });
    const product = defineEngineModule({
      name: "product",
      layer: "domain",
      tables: [table],
      steps: [step("product")],
      adopt: { version: 1, table: "urun" },
    });
    expect(product.prefix).toBe("product_");
    expect(product.tables.map((item) => item.name)).toEqual([
      "product_item",
      "product_schema",
    ]);
    expect(product.adopt).toEqual({ version: 1, table: "urun" });
    expect(Object.isFrozen(product.steps)).toBe(true);
    const withSchema = defineEngineModule({
      name: "product",
      layer: "domain",
      tables: [table, product.tables[1] as never],
      steps: ["x"],
    });
    expect(withSchema.tables).toHaveLength(2);
    const sector = defineSectorModule(
      { id: "lastik" },
      { steps: ["x"], after: ["product"] }
    );
    expect(sector).toMatchObject({
      name: "paket_lastik",
      layer: "sector",
      prefix: "paket_lastik_",
      tables: [],
      after: ["product"],
    });
    expect(defineSectorModule("kuafor", { steps: ["x"] }).name).toBe(
      "paket_kuafor"
    );
  });

  test.each([
    [
      "a name",
      { name: "Product", layer: "domain", steps: ["x"] },
      /a name is the catalog's short name/,
    ],
    [
      "a name with _",
      { name: "a_b", layer: "domain", steps: ["x"] },
      /a name is the catalog's short name/,
    ],
    [
      "a layer",
      { name: "product", layer: "app", steps: ["x"] },
      /has the layer "app"/,
    ],
    [
      "data's name",
      { name: "data", layer: "infrastructure", steps: ["x"] },
      /"data" is migrated by migrateModules itself/,
    ],
    [
      "this package's name",
      { name: "enginekit", layer: "infrastructure", steps: ["x"] },
      /migrated by migrateModules itself/,
    ],
    [
      "paket",
      { name: "paket", layer: "domain", steps: ["x"] },
      /"paket_" is the prefix of every sector package/,
    ],
    [
      "a sector named otherwise",
      { name: "lastik", layer: "sector", steps: ["x"] },
      /a sector module is named "paket_<sector>"/,
    ],
    [
      "a paket_ module of another layer",
      { name: "paket_lastik", layer: "domain", steps: ["x"] },
      /only a sector module is named "paket_…"/,
    ],
    [
      "no steps",
      { name: "product", layer: "domain", steps: [] },
      /needs at least one migration step/,
    ],
    [
      "steps not a list",
      { name: "product", layer: "domain" },
      /needs at least one migration step/,
    ],
    [
      "another module's table",
      {
        name: "product",
        layer: "domain",
        steps: ["x"],
        tables: [
          defineTable({
            name: "stock_x",
            prefix: "stock_",
            class: "main",
            columns: {},
          }),
        ],
      },
      /the table "stock_x" \(prefix "stock_"\) is not one of "product"'s/,
    ],
    [
      "a dependency name",
      { name: "product", layer: "domain", steps: ["x"], after: ["Stock"] },
      /names "Stock" after/,
    ],
    [
      "itself",
      { name: "product", layer: "domain", steps: ["x"], after: ["product"] },
      /"product" names itself after/,
    ],
  ])("should refuse %s", (_name, spec, message) => {
    expect(() => defineEngineModule(spec as never)).toThrow(message);
    expect(() => defineEngineModule(spec as never)).toThrow(
      /^defineEngineModule: /
    );
  });
});

describe("orderModules", () => {
  test("should put each module after those it names, otherwise in the layer order, otherwise as given", () => {
    const ordered = orderModules([
      module("paket_lastik", "sector", ["stocksales"]),
      module("stocksales", "engine", ["stock"]),
      module("efatura", "connector"),
      module("stock", "domain", ["product", "data"]),
      module("product", "domain"),
      module("access", "infrastructure"),
    ]);
    expect(ordered.map((item) => item.name)).toEqual([
      "access",
      "product",
      "stock",
      "efatura",
      "stocksales",
      "paket_lastik",
    ]);
    expect(orderModules([])).toEqual([]);
  });

  test("should refuse a module twice, an unlisted or higher dependency and a cycle", () => {
    expect(() =>
      orderModules([module("a", "domain"), module("a", "domain")])
    ).toThrow('orderModules: "a" is listed twice');
    expect(() => orderModules([module("a", "domain", ["b"])])).toThrow(
      '"a" migrates after "b", which is not listed'
    );
    expect(() =>
      orderModules([module("a", "domain", ["b"]), module("b", "engine")])
    ).toThrow('"a" (domain) cannot depend on "b" (engine), a layer above it');
    expect(() =>
      orderModules([module("a", "domain", ["b"]), module("b", "domain", ["a"])])
    ).toThrow('the modules "a", "b" wait for each other');
  });
});

describe("migrateModules", () => {
  test("should migrate data's tables, this package's and each module in its own savepoint", () => {
    const db = new DatabaseSync(":memory:");
    const report = migrateModules(db, [
      module("stock", "domain", ["product"]),
      module("product", "domain"),
    ]);
    expect(report).toEqual([
      { name: "data", from: 0, to: expect.any(Number) },
      { name: "enginekit", from: 0, to: ENGINE_KIT_SCHEMA_STEPS.length },
      { name: "product", from: 0, to: 1 },
      { name: "stock", from: 0, to: 1 },
    ]);
    expect(migrateModules(db, [module("product", "domain")]).at(-1)).toEqual({
      name: "product",
      from: 1,
      to: 1,
    });
    expect(db.isTransaction).toBe(false);
    db.close();
  });

  test("should adopt tables made before their package as a version", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE urun (id TEXT)");
    const adopted = defineEngineModule({
      name: "product",
      layer: "domain",
      steps: ["CREATE TABLE urun (id TEXT)", step("product")],
      adopt: { version: 1, table: "urun" },
    });
    expect(migrateModules(db, [adopted]).at(-1)).toEqual({
      name: "product",
      from: 1,
      to: 2,
    });
    db.close();
  });

  test("should run in the caller's transaction", () => {
    const db = new DatabaseSync(":memory:");
    const transaction = savepointTransaction(db, "outer");
    transaction(() => {
      migrateModules(db, [module("product", "domain")], { transaction });
      expect(db.isTransaction).toBe(true);
    });
    db.close();
  });

  test("should list every table with data's and this package's first", () => {
    const tables = moduleTables([
      module("stock", "domain", ["product"]),
      defineEngineModule({
        name: "product",
        layer: "domain",
        steps: ["x"],
        tables: [
          defineTable({
            name: "product_item",
            prefix: "product_",
            class: "main",
            columns: {},
          }),
        ],
      }),
    ]);
    const names = tables.list().map((table) => table.name);
    expect(names.slice(-3)).toEqual([
      "product_item",
      "product_schema",
      "stock_schema",
    ]);
    expect(names).toContain("enginekit_trial_exempt");
    expect(names.indexOf("enginekit_schema")).toBeLessThan(
      names.indexOf("product_item")
    );
    expect(names.indexOf("product_schema")).toBeLessThan(
      names.indexOf("stock_schema")
    );
    expect(ENGINE_KIT_TABLES).toEqual([
      ENGINE_KIT_TRIAL_EXEMPT,
      ENGINE_KIT_SCHEMA,
    ]);
  });
});

describe("foreignSectorTables", () => {
  test("should list the paket_ tables no listed sector module owns", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(
      "CREATE TABLE paket_lastik_otel (id TEXT); CREATE TABLE paket_kuafor_randevu (id TEXT); CREATE TABLE paketxyz (id TEXT); CREATE TABLE product_item (id TEXT)"
    );
    const lastik = defineSectorModule("lastik", { steps: ["x"] });
    expect(
      foreignSectorTables(db, [lastik, module("product", "domain")])
    ).toEqual(["paket_kuafor_randevu"]);
    expect(foreignSectorTables(db, [])).toEqual([
      "paket_kuafor_randevu",
      "paket_lastik_otel",
    ]);
    db.close();
  });
});

describe("createEngineContext", () => {
  test("should know when a transaction is open, its own or the connection's", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, []);
    const context = createEngineContext(db, {
      maxEventDepth: 2,
      now: () => Date.UTC(2026, 10, 14),
    });
    expect(context.inTransaction()).toBe(false);
    expect(context.transaction(() => context.inTransaction())).toBe(true);
    db.exec("BEGIN");
    expect(context.inTransaction()).toBe(true);
    db.exec("COMMIT");
    expect(context.now()).toMatch(/^2026-11-14T00:00:00\.\d{3}Z$/);
    expect(context.actor()).toBeNull();
    expect(context.journal.verify().ok).toBe(true);
    expect(context.db).toBe(db);
    let depth = 0;
    context.events.on("a.ping", () => {
      depth += 1;
      context.events.emit({ type: "a.ping" });
    });
    expect(() =>
      context.transaction(() => context.events.emit({ type: "a.ping" }))
    ).toThrow("raised 2 hooks deep");
    expect(depth).toBe(2);
    expect(() => context.events.emit({ type: "a.ping" })).toThrow(
      "outside a transaction"
    );
    // A throw inside leaves the depth where it was.
    expect(() =>
      context.transaction(() => {
        throw new Error("x");
      })
    ).toThrow("x");
    expect(context.inTransaction()).toBe(false);
    expect(Object.isFrozen(context)).toBe(true);
    db.close();
  });
});
