import {
  createImportBatchStore,
  importBatchTableSql,
  openDatabase,
} from "@handijitcom/data/node";
import type { Database } from "@handijitcom/data/node";
import { createUndoStack } from "@handijitcom/data/sqlite";
import type { UndoStack } from "@handijitcom/data/sqlite";

import { defineRecord, recordTable } from "../../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  moduleTables,
  recordModuleStep,
} from "../../lib/sqlite";
import type {
  EngineContext,
  RecordImportStep,
  RecordRepository,
} from "../../lib/sqlite";

export const PREFIX = "test_";

/** A category: a sequenced code and a name. */
export const CATEGORY = defineRecord({
  id: "category",
  module: "stok",
  class: "main",
  terms: { one: "category", many: "category.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, search: true },
    code: {
      kind: "code",
      label: "Kod",
      required: true,
      search: true,
      sequence: { key: "test.category", prefix: "K", width: 3 },
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "code" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: { key: "code" },
  sample: () => [{ name: "Örnek grup" }],
});

/** A product: every field kind, a rule, filters, import, export, print and bulk actions. */
export const PRODUCT = defineRecord({
  id: "product",
  module: "stok",
  class: "main",
  channel: "products",
  terms: { one: "product", many: "product.plural" },
  fields: {
    code: {
      kind: "code",
      label: "Ürün kodu",
      required: true,
      search: true,
      maxLength: 20,
      specName: "urun_kodu",
    },
    name: {
      kind: "text",
      label: { term: "product" },
      required: true,
      search: true,
      maxLength: 80,
    },
    category_id: {
      kind: "ref",
      label: "Grup",
      record: "category",
      display: "name",
    },
    price: { kind: "number", label: "Fiyat", scale: "price4", min: 0 },
    amount: { kind: "number", label: "Tutar", scale: "kurus" },
    stock: { kind: "number", label: "Stok", scale: "qty4" },
    shelf: { kind: "integer", label: "Raf", min: 1, max: 999 },
    active: { kind: "boolean", label: "Etkin", default: true },
    kind: {
      kind: "choice",
      label: "Tür",
      options: [
        { value: "goods", label: "Mal" },
        { value: "service", label: { term: "service" } },
      ],
      default: "goods",
      search: true,
    },
    expiry: { kind: "date", label: "Son kullanma" },
    checked_at: { kind: "instant", label: "Sayım anı" },
    opens: { kind: "time-of-day", label: "Açılış" },
    phone: { kind: "phone", label: "Telefon", search: true },
    email: { kind: "email", label: "E-posta" },
    iban: { kind: "iban", label: "IBAN" },
    vkn: { kind: "vkn", label: "VKN" },
    owner_tckn: { kind: "tckn", label: "TCKN" },
    note: { kind: "text", label: "Not", multiline: true, local: true },
    barcode: { kind: "text", label: "Barkod", help: "Ürünün barkodu" },
    stock_value: {
      kind: "number",
      label: "Stok değeri",
      scale: "kurus",
      readOnly: true,
    },
  },
  title: "name",
  children: [{ record: "price_history", via: "product_id", label: "Fiyatlar" }],
  unique: [["barcode"]],
  rules: (row) =>
    row.kind === "service" && row.stock !== null && row.stock !== 0
      ? [{ field: "stock", message: "Hizmette stok tutulmaz." }]
      : [],
  list: {
    columns: [
      { field: "code" },
      { field: "name", width: 240 },
      { field: "category_id" },
      { field: "price", align: "end" },
      { field: "active" },
      { field: "kind" },
      { field: "expiry" },
      { field: "shelf" },
      { field: "barcode", sortable: false },
    ],
    defaultSort: { field: "code", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "active", label: "Etkin", field: "active", kind: "boolean" },
      { id: "category", label: "Grup", field: "category_id", kind: "ref" },
      { id: "price", label: "Fiyat", field: "price", kind: "range" },
      { id: "expiry", label: "SKT", field: "expiry", kind: "date-range" },
    ],
    pageSize: 50,
  },
  import: {
    key: "code",
    headers: { code: ["stok kodu"], name: ["ürün adı"] },
  },
  export: {
    columns: [
      "code",
      "name",
      "category_id",
      "price",
      "amount",
      "shelf",
      "active",
      "kind",
      "expiry",
      "checked_at",
    ],
  },
  print: {
    list: true,
    detail: { template: "urun-karti" },
    label: { template: "raf-etiketi", fields: ["code", "name", "price"] },
  },
  bulk: {
    update: ["price", "active", "category_id", "kind", "stock"],
    remove: true,
  },
  permissions: {
    read: "products.read",
    write: "products.write",
    remove: "products.remove",
  },
  sample: ({ idsOf }) => [
    { code: "ORN-1", name: "Örnek ürün", category_id: idsOf("category")[0] },
  ],
});

/** The test engine's module: the two records' tables. */
export const RECORD_MODULE = defineEngineModule({
  name: "test",
  layer: "engine",
  tables: [recordTable(CATEGORY, PREFIX), recordTable(PRODUCT, PREFIX)],
  steps: [
    `${recordModuleStep(CATEGORY, PREFIX)}\n${recordModuleStep(PRODUCT, PREFIX)}`,
  ],
});

/** An open file with the records' tables, an engine context, an undo stack and batches. */
export type RecordWorld = {
  db: Database;
  context: EngineContext;
  undo: UndoStack;
  categories: RecordRepository<typeof CATEGORY.fields>;
  products: RecordRepository<typeof PRODUCT.fields>;
  events: string[];
};

/** A fresh in-memory file with both records' repositories over one engine context. */
export const openRecordWorld = (
  options: {
    batches?: boolean;
    undo?: boolean;
    text?: boolean;
    maxRows?: number;
    asks?: boolean;
  } = {}
): RecordWorld => {
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "records",
        up: (raw) => {
          migrateModules(raw, [RECORD_MODULE]);
          raw.exec(importBatchTableSql());
        },
      },
    ],
  });
  let clock = Date.UTC(2026, 10, 14, 9, 0, 0);
  const context = createEngineContext(db.raw, {
    transaction: db.transaction,
    actor: () => null,
    now: () => (clock += 1000),
  });
  const undo = createUndoStack(context.data, {
    tables: moduleTables([RECORD_MODULE]),
  });
  const batches = createImportBatchStore<RecordImportStep>(db);
  const text = (ref: string | { term: string }): string =>
    typeof ref === "string"
      ? ref
      : ({ product: "Ürün", "product.plural": "Ürünler", service: "Hizmet" }[
          ref.term
        ] ?? ref.term);
  const common = {
    prefix: PREFIX,
    ...(options.undo === false ? {} : { undo }),
    ...(options.batches === false ? {} : { batches }),
    ...(options.text === false ? {} : { text }),
    ...(options.maxRows === undefined ? {} : { maxRows: options.maxRows }),
    ...(options.asks === undefined ? {} : { asks: options.asks }),
  };
  const events: string[] = [];
  for (const type of [
    "test.product.saved",
    "test.product.removed",
    "test.product.restored",
  ])
    context.events.on(type, () => {
      events.push(type);
    });
  return {
    db,
    context,
    undo,
    categories: createRecordRepository(context, CATEGORY, common),
    products: createRecordRepository(context, PRODUCT, common),
    events,
  };
};
