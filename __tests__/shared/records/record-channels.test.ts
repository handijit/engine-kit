import { describe, expect, test } from "vitest";

import {
  defineRecord,
  recordChannelNames,
  recordChannelRules,
  recordChannels,
  recordColumns,
  recordImportFields,
  recordTable,
  recordTableName,
  refTable,
  sortColumn,
} from "../../../lib/index";
import type { RecordDefinition } from "../../../lib/index";
import { CATEGORY, PREFIX, PRODUCT } from "../../support/records";

const NOTE = defineRecord({
  id: "shelf_note",
  module: "notlar",
  class: "document",
  final: "closed_at",
  terms: { one: "note", many: "note.plural" },
  fields: {
    text: { kind: "text", label: "Metin", required: true },
    closed_at: { kind: "instant", label: "Kapanış" },
    owner: {
      kind: "ref",
      label: "Cari",
      record: "account",
      display: "name",
      table: "cari_account",
    },
    phone: { kind: "phone", label: "Telefon", local: true },
    title: { kind: "text", label: "Başlık", local: true },
  },
  title: "text",
  list: {
    columns: [
      { field: "text", sortable: false },
      { field: "owner" },
      { field: "title" },
    ],
    defaultSort: { field: "closed_at", direction: "desc" },
  },
  import: false,
  export: false,
});

describe("record channels", () => {
  test("should name a channel for each action the record has", () => {
    expect(recordChannelNames(PRODUCT)).toEqual({
      list: "products:list",
      get: "products:get",
      save: "products:save",
      remove: "products:remove",
      restore: "products:restore",
      "bulk-update": "products:bulk-update",
      "bulk-remove": "products:bulk-remove",
      export: "products:export",
      "import-preview": "products:import-preview",
      "import-commit": "products:import-commit",
      "import-undo": "products:import-undo",
      print: "products:print",
    });
    expect(Object.values(recordChannelNames(NOTE))).toEqual([
      "shelf-note:list",
      "shelf-note:get",
      "shelf-note:save",
      "shelf-note:remove",
      "shelf-note:restore",
    ]);
    expect(Object.keys(recordChannelNames(CATEGORY))).toContain(
      "import-commit"
    );
  });

  test("should name ORTAK §10's channels module.record:action", () => {
    const account = defineRecord({
      ...(NOTE as unknown as RecordDefinition),
      channel: "party.account",
    });
    expect(recordChannelNames(account)).toMatchObject({
      list: "party.account:list",
      restore: "party.account:restore",
    });
    expect(Object.keys(recordChannels(account))).toContain(
      "party.account:save"
    );
  });

  test("should give each channel its input schema", () => {
    const channels = recordChannels(PRODUCT);
    expect(Object.isFrozen(channels)).toBe(true);
    const output = channels["products:list"]?.output["~standard"].validate({
      rows: [],
    });
    expect(output).toEqual({ value: { rows: [] } });
    const input = channels["products:remove"]?.input["~standard"].validate({
      id: "x",
    });
    expect(input).toMatchObject({ issues: [{ path: [] }] });
  });

  test("should need a signed-in user only for a record without permissions", () => {
    expect(recordChannelRules(NOTE)["shelf-note:remove"]).toEqual({
      access: "write",
      permissions: [],
    });
    const rules = recordChannelRules({
      ...(PRODUCT as unknown as RecordDefinition),
      permissions: { read: "r", write: "w" },
    });
    expect(rules["products:remove"]).toEqual({
      access: "write",
      permissions: ["w"],
    });
    expect(rules["products:print"]).toEqual({
      access: "read",
      permissions: ["r"],
    });
    expect(rules["products:import-preview"]).toEqual({
      access: "write",
      permissions: ["w"],
    });
  });

  test("should list the fields an import can fill", () => {
    const fields = recordImportFields(PRODUCT, (ref) =>
      typeof ref === "string" ? ref : `[${ref.term}]`
    );
    expect(fields.map((field) => field.key)).not.toContain("stock_value");
    expect(fields[0]).toEqual({
      key: "code",
      label: "Ürün kodu",
      type: "code",
      required: true,
      aliases: ["stok kodu"],
    });
    expect(fields[1]).toMatchObject({
      label: "[product]",
      aliases: ["ürün adı"],
    });
    expect(fields.find((field) => field.key === "barcode")?.hint).toBe(
      "Ürünün barkodu"
    );
    expect(
      recordImportFields(CATEGORY).find((field) => field.key === "code")
        ?.required
    ).toBe(false);
    expect(recordImportFields(NOTE)[0]?.aliases).toEqual([]);
    expect(recordImportFields(NOTE)[0]?.label).toBe("Metin");
  });
});

test("should not ask an import for a required field that has a default", () => {
  const TASK = defineRecord({
    id: "task",
    module: "notlar",
    class: "main",
    terms: { one: "task", many: "task.plural" },
    fields: {
      title: { kind: "text", label: "Başlık", required: true },
      status: {
        kind: "choice",
        label: "Durum",
        required: true,
        default: "open",
        options: [{ value: "open", label: "Açık" }],
      },
    },
    title: "title",
    list: {
      columns: [{ field: "title" }],
      defaultSort: { field: "title", direction: "asc" },
    },
  });
  expect(
    recordImportFields(TASK).map(({ key, required }) => [key, required])
  ).toEqual([
    ["title", true],
    ["status", false],
  ]);
});

describe("record columns and table", () => {
  test("should add key, E.164 and sort columns to the fields'", () => {
    const columns = recordColumns(NOTE, "notes_");
    expect(columns.map((column) => `${column.name}:${column.role}`)).toEqual([
      "text:value",
      "closed_at:value",
      "owner:value",
      "phone:value",
      "phone_e164:e164",
      "title:value",
      "title_sort:sort",
    ]);
    expect(
      columns.find((column) => column.name === "phone_e164")?.spec
    ).toEqual({
      type: "text",
      nullable: true,
      local: true,
    });
    expect(
      columns.find((column) => column.name === "title_sort")?.spec
    ).toEqual({
      type: "text",
      nullable: true,
      local: true,
    });
    expect(
      columns.find((column) => column.name === "owner")?.spec
    ).toMatchObject({
      type: "id",
      references: "cari_account",
    });
    expect(
      recordColumns(PRODUCT, PREFIX).find(
        (column) => column.name === "code_key"
      )?.spec
    ).toEqual({
      type: "text",
      businessKey: "code",
    });
    expect(
      recordColumns(PRODUCT, PREFIX).find(
        (column) => column.name === "phone_e164"
      )?.spec
    ).toEqual({
      type: "text",
      nullable: true,
    });
    expect(
      recordColumns(PRODUCT, PREFIX).some(
        (column) => column.name === "barcode_sort"
      )
    ).toBe(false);
  });

  test("should declare the table for @handijitcom/data", () => {
    const table = recordTable(NOTE, "notes_");
    expect(table).toMatchObject({
      name: "notes_shelf_note",
      class: "document",
      final: "closed_at",
      search: [],
    });
    expect(table.localColumns).toEqual([
      "phone",
      "phone_e164",
      "title",
      "title_sort",
    ]);
    const products = recordTable(PRODUCT, PREFIX);
    expect(products.search).toEqual(["code", "name", "kind", "phone"]);
    expect(products.columns.price).toEqual({
      type: "integer",
      scale: "price4",
      nullable: true,
    });
    expect(products.columns.code).toEqual({
      type: "text",
      specName: "urun_kodu",
    });
    expect(products.columns.active).toEqual({ type: "boolean" });
    expect(products.columns.shelf).toEqual({ type: "integer", nullable: true });
    expect(products.columns.expiry).toEqual({ type: "date", nullable: true });
    expect(products.columns.opens).toEqual({
      type: "time-of-day",
      nullable: true,
    });
    expect(recordTableName(PRODUCT, PREFIX)).toBe("test_product");
    expect(refTable(PRODUCT.fields.category_id, PREFIX)).toBe("test_category");
    expect(refTable(PRODUCT.fields.name, PREFIX)).toBeNull();
    expect(sortColumn(PRODUCT, "name")).toBe("name_sort");
    expect(sortColumn(PRODUCT, "price")).toBe("price");
  });
});
