import { isServiceError, newId, suggestMapping } from "@handijitcom/data";
import type { WireCell } from "@handijitcom/data";
import { readSpreadsheet, writeCsv, writeXlsx } from "@handijitcom/data/sheet";
import { describe, expect, test } from "vitest";

import {
  defineRecord,
  recordImportCore,
  recordImportFields,
} from "../../../lib/index";
import { openRecordWorld, PREFIX, PRODUCT } from "../../support/records";

/** Cells as they cross a process boundary: a date as its ISO day. */
const wire = (rows: readonly (readonly unknown[])[]): WireCell[][] =>
  rows.map((row) =>
    row.map((cell) =>
      cell instanceof Date
        ? cell.toISOString().slice(0, 10)
        : (cell as WireCell)
    )
  );

const MAPPING = {
  code: 0,
  name: 1,
  category_id: 2,
  price: 3,
  active: 4,
  kind: 5,
  expiry: 6,
  opens: 7,
  owner_tckn: 8,
  shelf: 9,
};

describe("record import: preview", () => {
  test("should read every cell for its field and report each row", () => {
    const world = openRecordWorld();
    const drinks = world.categories.save({ name: "İçecek" });
    world.categories.save({ name: "Kuru gıda" });
    world.categories.save({ name: "Kuru Gıda" });
    const existing = world.products.save({
      code: "SU-1",
      name: "Su",
      price: 10000,
    });
    const report = world.products.importPreview({
      fileName: "urunler.csv",
      mapping: { ...MAPPING, stock: null },
      rows: [
        [
          "su-1",
          "Şişe su",
          "içecek",
          "4,5",
          "Evet",
          "Mal",
          "01.12.2026",
          "9:30",
          null,
          3,
        ],
        [
          "AY-2",
          "Ayran",
          drinks.id,
          "1.250,12345",
          "hayır",
          "service",
          "2026-11-20",
          "",
          "",
          "",
        ],
        [
          "EK-3",
          "Ekmek",
          "Yok",
          "x",
          "belki",
          "Ekmeklik",
          "31.02.2026",
          "25:00",
          "123",
          0,
        ],
        ["AY-2", "Ayran tekrar", "", 12.5, true, "", "", "", "", ""],
        ["", "", "Kuru gıda", "", "", "", "", "", "", ""],
        ["TT-6", "Tam", "", 7, 1, "MAL", "", "", "10000000146", 100],
      ],
    });
    expect(report).toMatchObject({
      createCount: 2,
      updateCount: 1,
      errorCount: 3,
      warningCount: 1,
    });
    const rows = report.rows;
    expect(rows[0]).toMatchObject({
      row: 2,
      action: "update",
      id: existing.id,
      issues: [],
    });
    expect(rows[1]).toMatchObject({
      row: 3,
      action: "create",
      id: null,
      warnings: [
        {
          field: "price",
          message: "Ondalık haneler alanın hassasiyetine yuvarlandı.",
        },
      ],
    });
    expect(rows[2]?.issues.map((issue) => issue.field)).toEqual([
      "category_id",
      "price",
      "active",
      "kind",
      "expiry",
      "opens",
      "owner_tckn",
      "shelf",
    ]);
    expect(rows[3]?.issues).toEqual([
      {
        field: "code",
        message:
          "Bu anahtar dosyada birden çok satırda var. Satırlardan birini çıkarın.",
      },
    ]);
    expect(rows[4]?.issues.map((issue) => issue.field)).toEqual([
      "category_id",
    ]);
    expect(rows[5]?.action).toBe("create");
    // Nothing is written by a dry run.
    expect(world.products.list().total).toBe(1);
  });

  test("should report what the save refuses: a taken value, the rule, a required field", () => {
    const world = openRecordWorld();
    world.products.save({ code: "A", name: "Ayran", barcode: "869" });
    const report = world.products.importPreview({
      fileName: "a.csv",
      mapping: { code: 0, name: 1, barcode: 2, kind: 3, stock: 4 },
      rows: [
        ["B", "Bal", "869", "", ""],
        ["C", "Ceviz", "", "service", "2"],
        ["D", "", "", "", ""],
        ["E", "Elma", "870", "", ""],
        ["F", "Fındık", "870", "", ""],
      ],
    });
    expect(report.rows.map((row) => row.action)).toEqual([
      "error",
      "error",
      "error",
      "create",
      "error",
    ]);
    expect(report.rows.map((row) => row.issues[0]?.field)).toEqual([
      "barcode",
      "stock",
      "name",
      undefined,
      "barcode",
    ]);
  });

  test("should take a must-have field's default for an empty cell, and keep a stored one", () => {
    const record = defineRecord({
      id: "visitor",
      module: "stok",
      class: "main",
      terms: { one: "visitor", many: "visitor.plural" },
      fields: {
        code: { kind: "code", label: "Kod", required: true },
        side: {
          kind: "choice",
          label: "Durum",
          required: true,
          default: "in",
          options: [
            { value: "in", label: "İçeride" },
            { value: "out", label: "Dışarıda" },
          ],
        },
      },
      title: "code",
      list: {
        columns: [{ field: "code" }],
        defaultSort: { field: "code", direction: "asc" },
      },
      import: { key: "code" },
    });
    const stored = { id: newId(), version: 1 };
    const written: Readonly<Record<string, unknown>>[] = [];
    const core = recordImportCore({
      record,
      transaction: (work) => work(),
      owner: "test",
      refFinder: () => () => null,
      existing: (_key, value) => (value === "B" ? stored : null),
      write: (_row, _previous, values) => {
        written.push(values);
        return { id: newId(), step: null };
      },
      takeBack: () => ({ done: 0, skipped: [] }),
    });
    expect(
      core.preview({
        fileName: "a.csv",
        mapping: { code: 0, side: 1 },
        rows: [
          ["A", null],
          ["B", " "],
          ["C", "Dışarıda"],
        ],
      })
    ).toMatchObject({ createCount: 2, updateCount: 1, errorCount: 0 });
    expect(written).toEqual([
      { code: "A", side: "in" },
      { code: "B" },
      { code: "C", side: "out" },
    ]);
  });

  test("should map a spreadsheet's headers and read csv and xlsx alike", () => {
    const world = openRecordWorld();
    const fields = recordImportFields(PRODUCT);
    const header = ["Stok kodu", "Ürün adı", "Fiyat", "Son kullanma"];
    const data = [
      ["A-1", "Ayran", 12.5, new Date("2026-12-01T00:00:00Z")],
      ["B-2", "Bal", 1250.1234, null],
    ];
    for (const bytes of [
      writeCsv(
        header.map((text) => ({ header: text })),
        data
      ),
      writeXlsx([
        {
          name: "Ürünler",
          columns: header.map((text) => ({ header: text })),
          rows: data,
        },
      ]),
    ]) {
      const read = readSpreadsheet(
        bytes,
        bytes[0] === 0x50 ? "u.xlsx" : "u.csv"
      );
      if (!read.ok) throw new Error(read.message);
      const sheet = read.sheets[0] as { rows: unknown[][] };
      const mapping = suggestMapping(sheet.rows[0] as string[], fields);
      expect(mapping).toMatchObject({ code: 0, name: 1, price: 2, expiry: 3 });
      const report = world.products.importPreview({
        fileName: "u",
        mapping,
        rows: wire(sheet.rows.slice(1)),
      });
      expect(report).toMatchObject({ createCount: 2, errorCount: 0 });
    }
  });

  test("should refuse a request its schema refuses", () => {
    const world = openRecordWorld();
    try {
      world.products.importPreview({ fileName: "", rows: [], mapping: {} });
      throw new Error("expected a refusal");
    } catch (error) {
      expect(isServiceError(error) && error.fields).toEqual([
        {
          field: "fileName",
          message:
            "Girilen bilgiler geçerli değil. İşaretli alanları düzeltin.",
        },
      ]);
    }
  });
});

describe("record import: commit and undo", () => {
  test("should write the whole file, then take it back by batch", () => {
    const world = openRecordWorld();
    const existing = world.products.save({
      code: "SU-1",
      name: "Su",
      price: 10000,
      owner_tckn: "10000000146",
      note: "Raf 1",
    });
    const result = world.products.importCommit({
      fileName: "urunler.csv",
      mapping: { code: 0, name: 1, price: 2, owner_tckn: 3, note: 4 },
      rows: [
        ["SU-1", "Şişe su", "4,5", "10000000078", "Raf 2"],
        ["AY-2", "Ayran", "12", "", ""],
        ["SU-1", "Şişe su", "4,5", "10000000078", "Raf 2"].map((cell, index) =>
          index === 0 ? "SU-9" : cell
        ),
      ],
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.report).toMatchObject({ createCount: 2, updateCount: 1 });
    expect(result.report.rows.every((row) => row.id !== null)).toBe(true);
    const updated = world.products.get(existing.id);
    expect(updated).toMatchObject({
      name: "Şişe su",
      price: 45000,
      owner_tckn: "10000000078",
    });
    const batch = world.db.get<{ undo: string }>(
      "SELECT undo FROM import_batch"
    )!;
    // The undo keeps the earlier value as the file kept it: plain (no field is encrypted).
    expect(batch.undo).toContain("10000000146");
    const undone = world.products.importUndo(result.batchId);
    expect(undone).toEqual({ ok: true, done: 3, skipped: [] });
    expect(world.products.get(existing.id)).toMatchObject({
      name: "Su",
      price: 10000,
      owner_tckn: "10000000146",
      code: "SU-1",
    });
    expect(world.products.list().total).toBe(1);
    const raw = world.db.get<{ code_key: string }>(
      `SELECT code_key FROM ${PREFIX}product WHERE id = ?`,
      existing.id
    )!;
    expect(raw.code_key).toBe("SU-1");
  });

  test("should leave what someone changed after the import", () => {
    const world = openRecordWorld();
    const existing = world.products.save({ code: "SU-1", name: "Su" });
    const result = world.products.importCommit({
      fileName: "u.csv",
      mapping: { code: 0, name: 1 },
      rows: [
        ["SU-1", "Şişe su"],
        ["AY-2", "Ayran"],
        ["SU-1", "Su"].map((cell, index) => (index === 0 ? "BA-3" : cell)),
        ["SU-1", "Su"].map((cell, index) => (index === 0 ? "CE-4" : cell)),
      ],
    });
    if (!result.ok) throw new Error(result.message);
    const ayran = world.products.list({ search: "ayran" }).rows[0]!;
    world.products.save({ id: existing.id, version: 2, name: "Su 0,5 L" });
    world.products.save({ id: ayran.id, version: 1, price: 1 });
    const third = world.products.list({ search: "ba" }).rows[0]!;
    world.products.remove({ id: third.id, version: 1 });
    const fourth = world.products.list({ search: "ce" }).rows[0]!;
    world.db.run(`DELETE FROM ${PREFIX}product WHERE id = ?`, fourth.id);
    const undone = world.products.importUndo(result.batchId);
    expect(undone.done).toBe(0);
    expect(undone.skipped.map((step) => step.id)).toEqual([5, 4, 3, 2]);
    expect(world.products.importUndo(9999).skipped).toHaveLength(1);
  });

  test("should write nothing of a file with errors", () => {
    const world = openRecordWorld();
    const rows = [
      ["A", "Ayran"],
      ["B", ""],
    ];
    const refused = world.products.importCommit({
      fileName: "u.csv",
      mapping: { code: 0, name: 1 },
      rows,
    });
    expect(refused).toMatchObject({
      ok: false,
      code: "INVALID",
      report: { errorCount: 1 },
    });
    expect(world.products.list().total).toBe(0);
  });

  test("should need a batch store to commit, and let a fault through", () => {
    const world = openRecordWorld({ batches: false });
    const request = {
      fileName: "u.csv",
      mapping: { code: 0, name: 1 },
      rows: [["A", "Ayran"]],
    };
    expect(world.products.importPreview(request).createCount).toBe(1);
    expect(() => world.products.importCommit(request)).toThrow(
      /need `batches`/
    );
    expect(() => world.products.importUndo(1)).toThrow(/need `batches`/);
    const faulty = openRecordWorld();
    faulty.context.events.on("test.product.saved", () => {
      throw new Error("disk");
    });
    expect(() => faulty.products.importPreview(request)).toThrow("disk");
  });

  test("should import a phone in E.164 and refuse one tr does not read", () => {
    const world = openRecordWorld();
    const rows = [
      ["A", "Ayran", "0532 123 45 67"],
      ["B", "Bal", "+90 532 123 45 67"],
      ["C", "Çay", "532 123 45 67"],
      ["D", "Dut", "0090 532 123 45 67"],
    ];
    const preview = world.products.importPreview({
      fileName: "u.csv",
      mapping: { code: 0, name: 1, phone: 2 },
      rows: [...rows, ["E", "Elma", "12"]],
    });
    expect(preview.rows[4]?.issues).toEqual([
      {
        field: "phone",
        message: "Bu alana geçerli bir telefon numarası girin.",
      },
    ]);
    const result = world.products.importCommit({
      fileName: "u.csv",
      mapping: { code: 0, name: 1, phone: 2 },
      rows,
    });
    if (!result.ok) throw new Error(result.message);
    expect(
      world.db
        .all<{ phone: string; phone_e164: string }>(
          `SELECT phone, phone_e164 FROM ${PREFIX}product`
        )
        .flatMap((row) => [row.phone, row.phone_e164])
    ).toEqual(Array.from({ length: 8 }, () => "+905321234567"));
  });

  test("should update a record without a version step when nothing changes, and by a non-code key", () => {
    const world = openRecordWorld();
    world.products.save({ code: "A", name: "Ayran" });
    const result = world.products.importCommit({
      fileName: "u.csv",
      mapping: { code: 0, name: 1 },
      rows: [["A", "Ayran"]],
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.report.updateCount).toBe(1);
    expect(
      world.db.get<{ undo: string }>("SELECT undo FROM import_batch")!.undo
    ).toBe("[]");
    const local = world.products.importCommit({
      fileName: "u.csv",
      mapping: { code: 0, note: 1 },
      rows: [["A", "Raf"]],
    });
    expect(local.ok && local.report.updateCount).toBe(1);
  });
});
