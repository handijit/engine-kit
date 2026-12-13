import { isServiceError } from "@handijitcom/data";
import {
  createImportBatchStore,
  importBatchTableSql,
  openDatabase,
} from "@handijitcom/data/node";
import { describe, expect, test } from "vitest";

import {
  defineRecord,
  recordImportCore,
  recordTable,
} from "../../../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";
import type { RecordImportReport } from "../../../lib/index";
import type { RecordImportStep } from "../../../lib/sqlite";
import { openRecordWorld } from "../../support/records";

/** An account: a code to update by, a phone and a tax number to suggest duplicates by. */
const ACCOUNT = defineRecord({
  id: "account",
  module: "party",
  class: "main",
  terms: { one: "account", many: "account.plural" },
  fields: {
    code: { kind: "code", label: "Kod" },
    name: { kind: "text", label: "Ad", required: true },
    phone: { kind: "phone", label: "Telefon" },
    vkn: { kind: "vkn", label: "VKN" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: { key: "code", duplicates: ["phone", "vkn", "phone"] },
});

const PHONE = "+905321112233";
const VKN = "1234567890";
const MAPPING = { code: 0, name: 1, phone: 2, vkn: 3 };

const openAccounts = () => {
  const module = defineEngineModule({
    name: "party",
    layer: "engine",
    tables: [recordTable(ACCOUNT, "party_")],
    steps: [recordModuleStep(ACCOUNT, "party_")],
  });
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "accounts",
        up: (raw) => {
          migrateModules(raw, [module]);
          raw.exec(importBatchTableSql());
        },
      },
    ],
  });
  const context = createEngineContext(db.raw, {
    transaction: db.transaction,
    actor: () => null,
  });
  const accounts = createRecordRepository(context, ACCOUNT, {
    prefix: "party_",
    batches: createImportBatchStore<RecordImportStep>(db),
  });
  const byPhone = accounts.save({ name: "Ali", phone: PHONE });
  const byBoth = accounts.save({ name: "Ayşe", phone: PHONE, vkn: VKN });
  const coded = accounts.save({ code: "AB-1", name: "Kodlu", vkn: VKN });
  return { accounts, byPhone, byBoth, coded };
};

const sheet = (rows: (string | null)[][], extra: object = {}) => ({
  fileName: "hesaplar.xlsx",
  mapping: MAPPING,
  rows,
  ...extra,
});

const refusal = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (isServiceError(error)) return error.fields[0]?.field ?? "";
  }
  return "none";
};

describe("record import: duplicate hint", () => {
  test("should name the candidates of a row that adds a record, by their stored form", () => {
    const { accounts, byPhone, byBoth, coded } = openAccounts();
    const report = accounts.importPreview(
      sheet([
        [null, "Ali Bey", "0532 111 22 33", null],
        [null, "Firma", null, "1234 567 890"],
        ["ab-1", "Kodlu güncel", "0532 111 22 33", null],
        [null, "Yeni", "0533 000 00 00", null],
        [null, "", "0532 111 22 33", null],
      ])
    );
    expect(report).toMatchObject({
      createCount: 3,
      updateCount: 1,
      errorCount: 1,
      skipCount: 0,
    });
    expect(report.rows.map((row) => row.candidates)).toEqual([
      [
        { id: byPhone.id, fields: ["phone"] },
        { id: byBoth.id, fields: ["phone"] },
      ],
      [
        { id: byBoth.id, fields: ["vkn"] },
        { id: coded.id, fields: ["vkn"] },
      ],
      [],
      [],
      [],
    ]);
    expect(report.rows[2]).toMatchObject({ action: "update", id: coded.id });

    const both = accounts.importPreview(
      sheet([[null, "İkisi", "05321112233", VKN]])
    );
    expect(both.rows[0]?.candidates).toEqual([
      { id: byPhone.id, fields: ["phone"] },
      { id: byBoth.id, fields: ["phone", "vkn"] },
      { id: coded.id, fields: ["vkn"] },
    ]);
  });

  test("should not name a record an earlier row of the file adds", () => {
    const { accounts, byPhone, byBoth } = openAccounts();
    const report = accounts.importPreview(
      sheet([
        [null, "Bir", "0532 111 22 33", null],
        [null, "İki", "0532 111 22 33", null],
      ])
    );
    const expected = [
      { id: byPhone.id, fields: ["phone"] },
      { id: byBoth.id, fields: ["phone"] },
    ];
    expect(report.rows.map((row) => row.candidates)).toEqual([
      expected,
      expected,
    ]);
  });

  test("should add, update a candidate or skip a row by its choice, and take it back", () => {
    const { accounts, byPhone, byBoth } = openAccounts();
    const result = accounts.importCommit(
      sheet(
        [
          [null, "Ali Bey", "0532 111 22 33", null],
          [null, "Ayşe Hanım", "0532 111 22 33", VKN],
          [null, "Atla", "bozuk", null],
          [null, "Yeni", "0532 111 22 33", null],
        ],
        {
          choices: [
            { row: 2, action: "update", id: byPhone.id },
            { row: 3, action: "new" },
            { row: 4, action: "skip" },
            { row: 99, action: "skip" },
          ],
          maxCreates: 2,
        }
      )
    );
    if (!result.ok) throw new Error(result.message);
    expect(result.report).toMatchObject({
      createCount: 2,
      updateCount: 1,
      errorCount: 0,
      skipCount: 1,
    });
    expect(result.report.rows[2]).toEqual({
      row: 4,
      action: "skip",
      id: null,
      issues: [],
      warnings: [],
      candidates: [],
    });
    expect(result.report.rows[0]).toMatchObject({
      action: "update",
      id: byPhone.id,
    });
    expect(accounts.get(byPhone.id)).toMatchObject({
      name: "Ali Bey",
      version: 2,
    });
    expect(accounts.get(byBoth.id).name).toBe("Ayşe");
    expect(accounts.list().total).toBe(5);

    expect(accounts.importUndo(result.batchId)).toEqual({
      ok: true,
      done: 3,
      skipped: [],
    });
    expect(accounts.get(byPhone.id).name).toBe("Ali");
    expect(accounts.list().total).toBe(3);
  });

  test("should refuse a choice to update a record that is not a candidate", () => {
    const { accounts, coded } = openAccounts();
    const result = accounts.importCommit(
      sheet([[null, "Ali Bey", "0532 111 22 33", null]], {
        choices: [{ row: 2, action: "update", id: coded.id }],
      })
    );
    expect(result).toMatchObject({ ok: false, code: "INVALID" });
    expect(
      (result as { report: RecordImportReport }).report.rows[0]?.issues
    ).toEqual([
      {
        field: "",
        message:
          "Seçilen kayıt bu satırın olası mükerrerleri arasında değil. Önizlemeyi yenileyip yeniden seçin.",
      },
    ]);
  });

  test("should check the choices and take them only with a hint", () => {
    const { accounts, byPhone } = openAccounts();
    const rows = [[null, "Ali", null, null]];
    for (const choices of [
      "skip",
      [null],
      [{ row: 0, action: "new" }],
      [
        { row: 2, action: "new" },
        { row: 2, action: "skip" },
      ],
      [{ row: 2, action: "drop" }],
      [{ row: 2, action: "update" }],
      [{ row: 2, action: "update", id: "x" }],
      [{ row: 2, action: "update", id: byPhone.id, extra: 1 }],
      [{ row: 2, action: "new", id: byPhone.id }],
    ])
      expect(
        refusal(() => accounts.importPreview(sheet(rows, { choices })))
      ).toBe("choices");
    const products = openRecordWorld().products;
    expect(
      refusal(() =>
        products.importPreview({
          fileName: "urunler.csv",
          mapping: { name: 0 },
          rows: [["Su"]],
          choices: [],
        })
      )
    ).toBe("choices");
    const plain = products.importPreview({
      fileName: "urunler.csv",
      mapping: { code: 0, name: 1 },
      rows: [["S-1", "Su"]],
    });
    expect(plain).not.toHaveProperty("skipCount");
    expect(plain.rows[0]).not.toHaveProperty("candidates");
  });

  test("should refuse a hint over a field it cannot compare, and a core without its lookups", () => {
    const define =
      (duplicates: unknown, fields: object = {}) =>
      () =>
        defineRecord({
          ...ACCOUNT,
          fields: { ...ACCOUNT.fields, ...fields },
          import: { duplicates },
        } as never);
    expect(define(["nope"])).toThrow(
      'the duplicate hint names no field "nope"'
    );
    expect(define(["name"])).toThrow(
      'the duplicate hint: "name" is not a code, a phone, an e-mail, an IBAN, a VKN or a TCKN'
    );
    expect(
      define(["mail"], {
        mail: { kind: "email", label: "E-posta", readOnly: true },
      })
    ).toThrow('the duplicate hint: "mail" is read-only');
    expect(define("phone")).toThrow("import.duplicates must be a list");
    expect(() =>
      recordImportCore({
        record: ACCOUNT as never,
        transaction: (work) => work(),
        owner: "test",
        refFinder: () => () => null,
        existing: () => null,
        write: () => ({ id: "x", step: null }),
        takeBack: () => ({ done: 0, skipped: [] }),
      })
    ).toThrow(
      'test: "account" declares a duplicate hint; it needs `duplicates`'
    );
  });
});
