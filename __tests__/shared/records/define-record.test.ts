import { describe, expect, test } from "vitest";

import { defineRecord, recordTable } from "../../../lib/index";
import type { RecordDefinition } from "../../../lib/index";
import { PRODUCT } from "../../support/records";

type Loose = Record<string, unknown> & { fields: Record<string, unknown> };

const BASE = (): Loose => ({
  id: "product",
  module: "stok",
  class: "main",
  terms: { one: "product", many: "product.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true },
    name: { kind: "text", label: "Ad", required: true },
    price: { kind: "number", label: "Fiyat", scale: "price4" },
    kind: {
      kind: "choice",
      label: "Tür",
      options: [{ value: "goods", label: "Mal" }],
    },
    category_id: {
      kind: "ref",
      label: "Grup",
      record: "category",
      display: "name",
    },
    active: { kind: "boolean", label: "Etkin" },
    expiry: { kind: "date", label: "SKT" },
  },
  title: "name",
  list: {
    columns: [{ field: "code" }, { field: "name" }],
    defaultSort: { field: "code", direction: "asc" },
  },
});

const define = (change: (record: Loose) => void): (() => unknown) => {
  const record = BASE();
  change(record);
  return () => defineRecord(record as unknown as RecordDefinition);
};

const field = (record: Loose, name: string) =>
  record.fields[name] as Record<string, unknown>;

describe("defineRecord", () => {
  test("should freeze a sound declaration as it is", () => {
    const record = defineRecord(BASE() as unknown as RecordDefinition);
    expect(Object.isFrozen(record)).toBe(true);
    expect(record.id).toBe("product");
    expect(Object.isFrozen(PRODUCT)).toBe(true);
    const document = defineRecord({
      ...(BASE() as unknown as RecordDefinition),
      class: "document",
      final: "expiry",
      channel: "invoices",
      children: [
        { record: "line", via: "invoice_id", label: { term: "line" } },
      ],
      unique: [["name", "kind"]],
      import: false,
      export: false,
      print: false,
      bulk: { remove: true },
      permissions: { read: "a.read", write: "a.write" },
      rules: () => [],
    });
    expect(document.final).toBe("expiry");
  });

  test.each([
    [
      "a missing declaration",
      () => defineRecord(null as never),
      /declared by an object/,
    ],
    ["a bad id", define((r) => (r.id = "Product")), /an id is lower-case/],
    ["no module", define((r) => (r.module = "")), /belongs to a module/],
    ["a class", define((r) => (r.class = "ledger")), /main or document/],
    ["a channel", define((r) => (r.channel = "Ürünler")), /channel base/],
    ["two dots", define((r) => (r.channel = "a.b.c")), /channel base/],
    ["an empty part", define((r) => (r.channel = "party.")), /channel base/],
    ["a dot first", define((r) => (r.channel = ".account")), /channel base/],
    ["no terms", define((r) => (r.terms = null)), /term keys/],
    [
      "an empty term",
      define((r) => (r.terms = { one: "a", many: " " })),
      /term keys/,
    ],
    ["no fields", define((r) => (r.fields = {})), /at least one field/],
    [
      "a null fields",
      define((r) => (r.fields = null as never)),
      /at least one field/,
    ],
    [
      "a field name",
      define((r) => (r.fields.Name = { kind: "text", label: "A" })),
      /snake_case/,
    ],
    [
      "a common column",
      define((r) => (r.fields.version = { kind: "integer", label: "A" })),
      /snake_case/,
    ],
    [
      "no kind",
      define((r) => (r.fields.x = { kind: "money", label: "A" })),
      /no known kind/,
    ],
    ["a null field", define((r) => (r.fields.x = null)), /no known kind/],
    [
      "no label",
      define((r) => (r.fields.x = { kind: "text" })),
      /needs a label/,
    ],
    [
      "a term label",
      define((r) => (r.fields.x = { kind: "text", label: { term: "" } })),
      /needs a label/,
    ],
    [
      "a help",
      define((r) => (r.fields.x = { kind: "text", label: "A", help: 3 })),
      /help/,
    ],
    [
      "a maxLength",
      define((r) => (field(r, "name").maxLength = 0)),
      /maxLength/,
    ],
    [
      "a code maxLength",
      define((r) => (field(r, "code").maxLength = 1.5)),
      /maxLength/,
    ],
    [
      "a series key",
      define((r) => (field(r, "code").sequence = { key: "A" })),
      /series key/,
    ],
    [
      "a series prefix",
      define((r) => (field(r, "code").sequence = { key: "a", prefix: 1 })),
      /prefix/,
    ],
    [
      "a series width",
      define((r) => (field(r, "code").sequence = { key: "a", width: 19 })),
      /width/,
    ],
    [
      "a series width of zero",
      define((r) => (field(r, "code").sequence = { key: "a", width: 0 })),
      /width/,
    ],
    [
      "a series width not whole",
      define((r) => (field(r, "code").sequence = { key: "a", width: 1.5 })),
      /width/,
    ],
    ["a scale", define((r) => (field(r, "price").scale = "qty2")), /scale/],
    ["a min", define((r) => (field(r, "price").min = 0.5)), /a min that/],
    [
      "a max",
      define((r) => (r.fields.n = { kind: "integer", label: "N", max: "9" })),
      /a max that/,
    ],
    [
      "min above max",
      define(
        (r) => (r.fields.n = { kind: "integer", label: "N", min: 9, max: 1 })
      ),
      /above its max/,
    ],
    [
      "a grouping not a boolean",
      define(
        (r) => (r.fields.n = { kind: "integer", label: "N", grouping: "no" })
      ),
      /grouping/,
    ],
    [
      "no options",
      define((r) => (field(r, "kind").options = [])),
      /needs options/,
    ],
    [
      "options not a list",
      define((r) => (field(r, "kind").options = {})),
      /must be a list/,
    ],
    [
      "an option",
      define((r) => (field(r, "kind").options = [{ value: "", label: "A" }])),
      /without a value/,
    ],
    [
      "an option label",
      define((r) => (field(r, "kind").options = [{ value: "a" }])),
      /without a value/,
    ],
    [
      "an option twice",
      define(
        (r) =>
          (field(r, "kind").options = [
            { value: "a", label: "A" },
            { value: "a", label: "B" },
          ])
      ),
      /twice/,
    ],
    [
      "a ref record",
      define((r) => (field(r, "category_id").record = "")),
      /refers to no record/,
    ],
    [
      "a ref display",
      define((r) => (field(r, "category_id").display = undefined)),
      /display field/,
    ],
    [
      "a ref table",
      define((r) => (field(r, "category_id").table = "Cari")),
      /refers to the table/,
    ],
    [
      "a boolean search",
      define((r) => (field(r, "active").search = true)),
      /cannot be searched/,
    ],
    [
      "a number search",
      define((r) => (field(r, "price").search = true)),
      /cannot be searched/,
    ],
    [
      "a default",
      define((r) => (field(r, "kind").default = "other")),
      /default/,
    ],
    [
      "an empty default",
      define((r) => (field(r, "name").default = " ")),
      /default/,
    ],
    [
      "a shared column",
      define((r) => (r.fields.code_key = { kind: "text", label: "A" })),
      /share a column/,
    ],
    ["a title", define((r) => (r.title = "title")), /title names no field/],
    [
      "a document without final",
      define((r) => (r.class = "document")),
      /makes it final/,
    ],
    [
      "a document final",
      define((r) => Object.assign(r, { class: "document", final: "x" })),
      /makes it final/,
    ],
    ["a main final", define((r) => (r.final = "expiry")), /only a document/],
    ["children", define((r) => (r.children = {})), /must be a list/],
    [
      "a child",
      define((r) => (r.children = [{ record: "line", via: "x" }])),
      /a child names/,
    ],
    [
      "a child via",
      define((r) => (r.children = [{ record: "line", via: "", label: "A" }])),
      /a child names/,
    ],
    [
      "a child record",
      define((r) => (r.children = [{ record: "", via: "x", label: "A" }])),
      /a child names/,
    ],
    ["rules", define((r) => (r.rules = [])), /rules is a function/],
    ["sample", define((r) => (r.sample = [])), /sample is a function/],
    [
      "a trial counter",
      define((r) => (r.trialCounter = "Ürün")),
      /trial counter/,
    ],
    ["no list", define((r) => (r.list = null)), /needs its list/],
    [
      "no columns",
      define((r) => ((r.list as Loose).columns = [])),
      /at least one column/,
    ],
    [
      "a column",
      define((r) => ((r.list as Loose).columns = [{ field: "x" }])),
      /names no field/,
    ],
    [
      "a column twice",
      define(
        (r) =>
          ((r.list as Loose).columns = [{ field: "code" }, { field: "code" }])
      ),
      /twice/,
    ],
    [
      "a ref sort",
      define(
        (r) =>
          ((r.list as Loose).columns = [
            { field: "category_id", sortable: true },
          ])
      ),
      /cannot sort/,
    ],
    [
      "a width",
      define(
        (r) => ((r.list as Loose).columns = [{ field: "code", width: 0 }])
      ),
      /width/,
    ],
    [
      "a width not whole",
      define(
        (r) => ((r.list as Loose).columns = [{ field: "code", width: 1.5 }])
      ),
      /width/,
    ],
    [
      "a priority of zero",
      define(
        (r) => ((r.list as Loose).columns = [{ field: "code", priority: 0 }])
      ),
      /priority/,
    ],
    [
      "a priority not whole",
      define(
        (r) => ((r.list as Loose).columns = [{ field: "code", priority: 1.5 }])
      ),
      /priority/,
    ],
    [
      "no default sort",
      define((r) => ((r.list as Loose).defaultSort = null)),
      /default order/,
    ],
    [
      "a ref default sort",
      define(
        (r) =>
          ((r.list as Loose).defaultSort = {
            field: "category_id",
            direction: "asc",
          })
      ),
      /default order/,
    ],
    [
      "a sort direction",
      define(
        (r) =>
          ((r.list as Loose).defaultSort = { field: "code", direction: "up" })
      ),
      /asc or desc/,
    ],
    [
      "a page size",
      define((r) => ((r.list as Loose).pageSize = 1001)),
      /1 to 1000/,
    ],
    [
      "a page size of zero",
      define((r) => ((r.list as Loose).pageSize = 0)),
      /1 to 1000/,
    ],
    [
      "a page size not whole",
      define((r) => ((r.list as Loose).pageSize = 2.5)),
      /1 to 1000/,
    ],
    [
      "a filter id",
      define(
        (r) =>
          ((r.list as Loose).filters = [
            { id: "Tür", label: "A", field: "kind", kind: "choice" },
          ])
      ),
      /filter id/,
    ],
    [
      "a filter twice",
      define(
        (r) =>
          ((r.list as Loose).filters = [
            { id: "a", label: "A", field: "kind", kind: "choice" },
            { id: "a", label: "A", field: "kind", kind: "choice" },
          ])
      ),
      /twice/,
    ],
    [
      "a filter label",
      define(
        (r) =>
          ((r.list as Loose).filters = [
            { id: "a", field: "kind", kind: "choice" },
          ])
      ),
      /needs a label/,
    ],
    [
      "a filter field",
      define(
        (r) =>
          ((r.list as Loose).filters = [
            { id: "a", label: "A", field: "name", kind: "choice" },
          ])
      ),
      /cannot read/,
    ],
    [
      "a filter kind",
      define(
        (r) =>
          ((r.list as Loose).filters = [
            { id: "a", label: "A", field: "kind", kind: "text" },
          ])
      ),
      /cannot read/,
    ],
    [
      "a filter of no field",
      define(
        (r) =>
          ((r.list as Loose).filters = [
            { id: "a", label: "A", field: "x", kind: "boolean" },
          ])
      ),
      /cannot read/,
    ],
    ["a unique group", define((r) => (r.unique = [[]])), /at least one field/],
    [
      "a unique group not a list",
      define((r) => (r.unique = ["code"])),
      /at least one field/,
    ],
    ["a unique field", define((r) => (r.unique = [["x"]])), /names no field/],
    [
      "an import key",
      define((r) => (r.import = { key: "active" })),
      /is a boolean/,
    ],
    [
      "import headers",
      define((r) => (r.import = { headers: { x: ["a"] } })),
      /names no field/,
    ],
    [
      "import header texts",
      define((r) => (r.import = { headers: { code: "kod" } })),
      /must be texts/,
    ],
    [
      "import header text",
      define((r) => (r.import = { headers: { code: [""] } })),
      /must be texts/,
    ],
    [
      "export columns",
      define((r) => (r.export = { columns: ["x"] })),
      /names no field/,
    ],
    [
      "a detail print",
      define((r) => (r.print = { detail: {} })),
      /detail print/,
    ],
    [
      "a label print",
      define((r) => (r.print = { label: { fields: [] } })),
      /label print/,
    ],
    [
      "label fields",
      define((r) => (r.print = { label: { template: "t", fields: ["x"] } })),
      /names no field/,
    ],
    [
      "a read-only bulk",
      define((r) => {
        field(r, "price").readOnly = true;
        r.bulk = { update: ["price"] };
      }),
      /read-only/,
    ],
    ["a code bulk", define((r) => (r.bulk = { update: ["code"] })), /a code/],
    [
      "a unique bulk",
      define((r) =>
        Object.assign(r, { unique: [["name"]], bulk: { update: ["name"] } })
      ),
      /unique to each record/,
    ],
    [
      "permissions",
      define((r) => (r.permissions = { read: "a" })),
      /permissions/,
    ],
    [
      "a remove permission",
      define((r) => (r.permissions = { read: "a", write: "b", remove: "" })),
      /permissions/,
    ],
    [
      "a read permission",
      define((r) => (r.permissions = { write: "b" })),
      /permissions/,
    ],
  ])("should refuse %s", (_name, work, message) => {
    expect(work).toThrow(TypeError);
    expect(work).toThrow(message);
  });
});

describe("defineRecord: bonds", () => {
  /** BASE as a document final by `expiry`, with `change` applied. */
  const documentWith = (change: (record: Loose) => void) =>
    define((r) => {
      Object.assign(r, { class: "document", final: "expiry" });
      r.fields.reversed_by = {
        kind: "ref",
        label: "Ters kayıt",
        record: "product",
        display: "name",
        bond: true,
      };
      change(r);
    });

  test("should declare a document's bond as a bond column of its table", () => {
    const record = documentWith((r) => {
      r.fields.reason = { kind: "text", label: "Neden", bond: true };
    })() as RecordDefinition;
    const table = recordTable(record, "x_");
    expect(table.linkColumns).toEqual(["reversed_by", "reason"]);
    expect(table.columns.reversed_by).toMatchObject({
      type: "id",
      nullable: true,
      link: true,
    });
    // A field without the option stays an ordinary column.
    expect(table.columns.name).not.toHaveProperty("link");
  });

  test.each([
    [
      "a bond on a main record",
      define((r) => (field(r, "expiry").bond = true)),
      /only a document's field is a bond/,
    ],
    [
      "a bond final field",
      documentWith((r) => (field(r, "expiry").bond = true)),
      /is the final field/,
    ],
    [
      "a required bond",
      documentWith((r) => (field(r, "reversed_by").required = true)),
      /empty until it is written/,
    ],
    [
      "a bond with a default",
      documentWith((r) =>
        Object.assign(field(r, "kind"), { default: "goods", bond: true })
      ),
      /empty until it is written/,
    ],
    [
      "a boolean bond",
      documentWith((r) => (field(r, "active").bond = true)),
      /empty until it is written/,
    ],
    [
      "a local bond",
      documentWith((r) => (field(r, "reversed_by").local = true)),
      /synced, never local/,
    ],
    [
      "a searched bond",
      documentWith((r) =>
        Object.assign(field(r, "price"), {
          kind: "text",
          search: true,
          bond: true,
        })
      ),
      /cannot be searched/,
    ],
    [
      "a code bond",
      documentWith((r) =>
        Object.assign(field(r, "code"), { required: false, bond: true })
      ),
      /is one column/,
    ],
    [
      "a phone bond",
      documentWith(
        (r) => (r.fields.phone = { kind: "phone", label: "Tel", bond: true })
      ),
      /is one column/,
    ],
    [
      "a bond the list orders by",
      documentWith((r) =>
        Object.assign(field(r, "name"), { required: false, bond: true })
      ),
      /is one column/,
    ],
  ])("should refuse %s", (_name, work, message) => {
    expect(work).toThrow(message);
  });
});
