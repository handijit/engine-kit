import { createImportBatchStore } from "@handijitcom/data/node";
import { describe, expect, test } from "vitest";

import { defineRecord, EngineError, recordTable } from "../../../lib/index";
import {
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";
import type { RecordImportStep } from "../../../lib/sqlite";
import { openRecordWorld, RECORD_MODULE } from "../../support/records";

// A record of another engine prefix that refers to the test engine's products by their table:
// a text import key, an optional title, a code in a unique group, a boolean without a default,
// no bulk actions and the export of its list.
const SHELF = defineRecord({
  id: "shelf",
  module: "depo",
  class: "main",
  terms: { one: "shelf", many: "shelf.plural" },
  fields: {
    label: { kind: "text", label: "Etiket" },
    code: { kind: "code", label: "Kod" },
    product_id: {
      kind: "ref",
      label: "Ürün",
      record: "product",
      display: "barcode",
      table: "test_product",
    },
    blocked: { kind: "boolean", label: "Kapalı" },
    note: { kind: "text", label: "Not" },
  },
  title: "note",
  unique: [["code", "product_id"]],
  list: {
    columns: [
      { field: "label" },
      { field: "product_id" },
      { field: "blocked" },
    ],
    defaultSort: { field: "label", direction: "asc" },
  },
  import: { key: "label" },
});

const openShelves = () => {
  const world = openRecordWorld();
  const module = defineEngineModule({
    name: "extra",
    layer: "engine",
    tables: [recordTable(SHELF, "extra_")],
    steps: [recordModuleStep(SHELF, "extra_")],
    after: ["test"],
  });
  migrateModules(world.db.raw, [RECORD_MODULE, module], {
    transaction: world.db.transaction,
  });
  const batches = createImportBatchStore<RecordImportStep>(world.db);
  const shelves = createRecordRepository(world.context, SHELF, {
    prefix: "extra_",
    undo: world.undo,
    batches,
  });
  return { world, shelves };
};

describe("a record of another engine prefix", () => {
  test("should name an untitled record by its term and read a boolean left out as false", () => {
    const { world, shelves } = openShelves();
    const row = shelves.save({ label: "A1" });
    expect(row).toMatchObject({
      label: "A1",
      blocked: false,
      note: null,
      code: null,
    });
    expect(world.undo.peek()?.label).toBe("shelf kaydedildi");
  });

  test("should hold a code unique together with its group, by its folded key", () => {
    const { world, shelves } = openShelves();
    const product = world.products.save({ code: "P1", name: "Su" });
    const first = shelves.save({
      label: "A1",
      code: "r-1",
      product_id: product.id,
    });
    expect(() =>
      shelves.save({ label: "A2", code: "R-1", product_id: product.id })
    ).toThrow(EngineError);
    const other = shelves.save({
      label: "A2",
      code: "R-2",
      product_id: product.id,
    });
    let refusal: unknown;
    try {
      shelves.save({ id: other.id, version: other.version, code: "R-1" });
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toMatchObject({
      code: "CONFLICT",
      fields: [{ field: "code" }, { field: "product_id" }],
    });
    expect((refusal as { fields: unknown[] }).fields).toHaveLength(2);
    expect(
      shelves.save({ id: first.id, version: first.version, note: "x" }).version
    ).toBe(2);
  });

  test("should refuse a bulk update it does not declare, and export its list with a reference's empty display", () => {
    const { world, shelves } = openShelves();
    const product = world.products.save({ code: "P1", name: "Su" });
    const row = shelves.save({ label: "A1", product_id: product.id });
    expect(() =>
      shelves.bulkUpdate({ items: [row], patch: { note: "x" } })
    ).toThrow(EngineError);
    expect(shelves.exportTable()).toEqual({
      name: "shelf.plural",
      columns: [
        { header: "Etiket", kind: "text" },
        { header: "Ürün", kind: "text" },
        { header: "Kapalı", kind: "text" },
      ],
      rows: [["A1", null, "Hayır"]],
    });
    const inUtc = createRecordRepository(
      world.context,
      world.products.definition,
      { prefix: "test_", timeZone: "UTC" }
    );
    world.products.save({
      code: "P2",
      name: "Ayran",
      checked_at: "2026-11-14T22:30:00.000Z",
    });
    const exported = inUtc.exportTable({ search: "ayran" });
    expect(
      exported.rows[0]?.[
        exported.columns.findIndex((column) => column.header === "Sayım anı")
      ]
    ).toEqual(new Date("2026-11-14T22:30:00.000Z"));
    const hidden = createRecordRepository(
      world.context,
      defineRecord({ ...SHELF, export: false }),
      { prefix: "extra_" }
    );
    expect(hidden.exportTable().columns.map((column) => column.header)).toEqual(
      ["Etiket", "Ürün", "Kapalı"]
    );
  });

  test("should import by a text key, a row without one as new, and name a reference whose display is empty by its id", () => {
    const { world, shelves } = openShelves();
    const bare = world.products.save({ code: "P1", name: "Su" });
    const barcoded = world.products.save({
      code: "P2",
      name: "Ayran",
      barcode: "869",
    });
    shelves.save({ label: "A1", note: "eski" });
    const report = shelves.importPreview({
      fileName: "raflar.csv",
      mapping: { label: 0, product_id: 1, note: 2 },
      rows: [
        ["A1", "869", "yeni"],
        ["", bare.id, "etiketsiz"],
        ["B1", "yok", ""],
      ],
    });
    expect(
      report.rows.map((row) => [
        row.action,
        row.issues.map((issue) => issue.field),
      ])
    ).toEqual([
      ["update", []],
      ["create", []],
      ["error", ["product_id"]],
    ]);
    expect(barcoded.barcode).toBe("869");
    const unkeyed = createRecordRepository(
      world.context,
      defineRecord({ ...SHELF, import: {} }),
      { prefix: "extra_" }
    );
    expect(
      unkeyed.importPreview({
        fileName: "r.csv",
        mapping: { label: 0 },
        rows: [["A1"]],
      }).createCount
    ).toBe(1);
  });

  test("should report a refusal without fields that a hook raises as the row's own", () => {
    const { world, shelves } = openShelves();
    world.context.events.on("extra.shelf.saved", () => {
      throw new EngineError("Raf kilitli.", "WRONG_STATUS");
    });
    const report = shelves.importPreview({
      fileName: "r.csv",
      mapping: { label: 0 },
      rows: [["A1"]],
    });
    expect(report.rows[0]).toMatchObject({
      action: "error",
      issues: [{ field: "", message: "Raf kilitli." }],
    });
  });
});
