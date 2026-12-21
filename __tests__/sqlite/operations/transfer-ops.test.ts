import { describe, expect, test } from "vitest";

import { defineRecord } from "../../../lib/index";
import { recordOps, transferOps } from "../../../lib/sqlite";
import type { OperationTable } from "../../../lib/sqlite";
import { openOperationWorld, valueOf } from "../../support/operations";
import { CATEGORY, openRecordWorld, PRODUCT } from "../../support/records";

const NOTE = defineRecord({
  id: "note",
  module: "notes",
  class: "main",
  channel: "party.note",
  terms: { one: "note", many: "note.plural" },
  fields: { title: { kind: "text", label: "Başlık", required: true } },
  title: "title",
  list: {
    columns: [{ field: "title" }],
    defaultSort: { field: "title", direction: "asc" },
  },
  export: false,
  import: false,
});

const open = (off: readonly string[] = []) => {
  const records = openRecordWorld();
  records.categories.save({ name: "Süt" });
  const { world } = openOperationWorld({ off });
  const ops: Record<string, (input?: unknown) => unknown> = {
    ...recordOps(records.categories),
    ...recordOps(records.products),
  };
  const transfer = transferOps(world, {
    exports: [CATEGORY, PRODUCT],
    imports: [PRODUCT],
    ops,
    journal: records.context.journal,
    term: (key) => `<${key}>`,
  });
  return { ops, transfer, world, journal: records.context.journal };
};

describe("transferOps", () => {
  test("should export every record, or the kinds asked for, a sheet each", () => {
    const { transfer } = open();
    const tables = (input?: unknown) =>
      transfer["transfer.export.tables"]?.(input);
    expect(valueOf(tables())).toMatchObject([
      { name: "<category.plural>", rows: [["Süt", "K001"]] },
      { name: "<product.plural>", rows: [] },
    ]);
    expect(valueOf(tables({ kinds: ["products"] }))).toMatchObject([
      { name: "<product.plural>" },
    ]);
    expect(valueOf<unknown[]>(tables({}))).toHaveLength(2);
    expect(tables({ kinds: ["billing.invoice"] })).toMatchObject({
      code: "INVALID",
      fields: [{ field: "kind" }],
      details: { reason: "kindUnknown", kinds: ["category", "products"] },
    });
    for (const input of ["metin", { kinds: [] }, { kinds: [1] }])
      expect(tables(input)).toMatchObject({
        code: "INVALID",
        fields: [{ field: "kinds" }],
      });
  });

  test("should name what can be imported with its fields, and check the journal", () => {
    const { transfer } = open();
    const kinds = valueOf<{ kind: string; fields: { label: string }[] }[]>(
      transfer["transfer.import.kinds"]?.()
    );
    expect(kinds).toMatchObject([
      { kind: "products", label: "<product.plural>" },
    ]);
    expect(kinds[0]?.fields.slice(0, 2).map((field) => field.label)).toEqual([
      "Ürün kodu",
      "<product>",
    ]);
    expect(valueOf(transfer["transfer.integrity"]?.())).toMatchObject({
      journal: { ok: true },
    });
  });

  test("should leave out the records of a module that is off", () => {
    const { transfer } = open(["stok"]);
    expect(valueOf(transfer["transfer.export.tables"]?.())).toEqual([]);
    expect(valueOf(transfer["transfer.import.kinds"]?.())).toEqual([]);
  });

  test("should refuse a record without the export or the import it is listed for", () => {
    const { world, journal, ops } = open();
    const make = (
      exports: (typeof NOTE)[],
      imports: (typeof NOTE)[],
      table: OperationTable = ops
    ) =>
      transferOps(world, {
        exports: exports as never,
        imports: imports as never,
        ops: table,
        journal,
        term: String,
      });
    expect(() => make([NOTE], [])).toThrow(
      'transferOps: "note" declares no export'
    );
    expect(() => make([], [NOTE])).toThrow(
      'transferOps: "note" declares no import'
    );
    const bare = make([CATEGORY as never], [], {});
    expect(() => bare["transfer.export.tables"]?.()).toThrow(
      'transferOps: no operation "category:export"'
    );
  });
});
