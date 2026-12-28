import {
  extractZip,
  listZip,
  readSpreadsheet,
  writeXlsx,
} from "@handijitcom/data/sheet";
import { describe, expect, test } from "vitest";

import {
  defineRecord,
  ENGINE_KIT_TEXTS,
  exportKind,
  readCell,
  recordExportTable,
  writeCell,
} from "../../../lib/index";
import type { FieldDef } from "../../../lib/index";

const PRICE: FieldDef = {
  kind: "number",
  label: "Fiyat",
  scale: "price4",
  min: 0,
};
const AMOUNT: FieldDef = { kind: "number", label: "Tutar", scale: "kurus" };
const SHELF: FieldDef = { kind: "integer", label: "Raf" };
const YEAR: FieldDef = { kind: "integer", label: "Yıl", grouping: false };
const ACTIVE: FieldDef = { kind: "boolean", label: "Etkin" };
const KIND: FieldDef = {
  kind: "choice",
  label: "Tür",
  options: [
    { value: "goods", label: "Mal" },
    { value: "service", label: { term: "service" } },
  ],
};
const REF: FieldDef = {
  kind: "ref",
  label: "Grup",
  record: "category",
  display: "name",
};
const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";

const read = (
  field: FieldDef,
  cell: string | number | boolean | null,
  options = {}
) => readCell(field, cell, options);

describe("readCell", () => {
  test("should read numbers at their scale, Turkish text and real numbers alike", () => {
    expect(read(PRICE, "1.234,5")).toEqual({
      ok: true,
      value: 12345000,
      warning: null,
    });
    expect(read(PRICE, "1.250")).toEqual({
      ok: true,
      value: 12500000,
      warning: null,
    });
    expect(read(PRICE, "12.5")).toEqual({
      ok: true,
      value: 125000,
      warning: null,
    });
    // A comma before three digits groups thousands in money, never in a price of four decimals.
    for (const [cell, value] of [
      ["1,500", 150000],
      ["-1,500", -150000],
      ["1,50", 150],
    ] as const)
      expect(read(AMOUNT, cell)).toEqual({ ok: true, value, warning: null });
    expect(read(PRICE, "1,500")).toEqual({
      ok: true,
      value: 15000,
      warning: null,
    });
    expect(read(PRICE, " 12,34567 ")).toEqual({
      ok: true,
      value: 123457,
      warning: ENGINE_KIT_TEXTS.importRounded,
    });
    expect(read(PRICE, 0.1)).toEqual({ ok: true, value: 1000, warning: null });
    expect(read(AMOUNT, 12.345)).toEqual({
      ok: true,
      value: 1235,
      warning: ENGINE_KIT_TEXTS.importRounded,
    });
    expect(read(SHELF, 3)).toEqual({ ok: true, value: 3, warning: null });
    expect(read(PRICE, "-1")).toEqual({ ok: false, message: "En az 0 girin." });
    expect(read(PRICE, "on iki")).toEqual({
      ok: false,
      message: "Bu alana bir sayı girin.",
    });
    expect(read(PRICE, true)).toEqual({
      ok: false,
      message: "Bu alana bir sayı girin.",
    });
    expect(read(PRICE, 1e300)).toEqual({
      ok: false,
      message: "Bu alana bir sayı girin.",
    });
    expect(read(PRICE, "")).toEqual({ ok: true, value: null, warning: null });
    expect(read(PRICE, null)).toEqual({ ok: true, value: null, warning: null });
  });

  test("should read booleans, days, times and options as people write them", () => {
    expect(read(ACTIVE, "Evet")).toEqual({
      ok: true,
      value: true,
      warning: null,
    });
    expect(read(ACTIVE, "HAYIR")).toEqual({
      ok: true,
      value: false,
      warning: null,
    });
    expect(read(ACTIVE, 1)).toEqual({ ok: true, value: true, warning: null });
    expect(read(ACTIVE, false)).toEqual({
      ok: true,
      value: false,
      warning: null,
    });
    expect(read(ACTIVE, "belki")).toEqual({
      ok: false,
      message: "Bu alana evet ya da hayır girin.",
    });
    expect(read(ACTIVE, "")).toEqual({ ok: true, value: false, warning: null });
    expect(read({ kind: "date", label: "D" }, "01.12.2026")).toMatchObject({
      value: "2026-12-01",
    });
    expect(read({ kind: "date", label: "D" }, "2026-12-01")).toMatchObject({
      value: "2026-12-01",
    });
    expect(read({ kind: "time-of-day", label: "T" }, "9:05")).toMatchObject({
      value: "09:05",
    });
    expect(read(KIND, "service")).toMatchObject({ value: "service" });
    expect(read(KIND, "MAL")).toMatchObject({ value: "goods" });
    expect(read(KIND, "Goods")).toMatchObject({ value: "goods" });
    expect(read(KIND, "hizmet", { text: () => "Hizmet" })).toMatchObject({
      value: "goods",
    });
    expect(read(KIND, "Service")).toMatchObject({ value: "service" });
    expect(read(KIND, "Ürün")).toMatchObject({ ok: false });
  });

  test("should find a reference by its record's display text", () => {
    expect(
      read(REF, "İçecek", {
        findRef: (text: string) => (text === "İçecek" ? ID : null),
      })
    ).toEqual({
      ok: true,
      value: ID,
      warning: null,
    });
    expect(read(REF, "Yok", { findRef: () => null })).toEqual({
      ok: false,
      message: ENGINE_KIT_TEXTS.refMissing,
    });
    expect(read(REF, "Yok")).toMatchObject({ ok: false });
    expect(read({ kind: "email", label: "E" }, "A@B.CO")).toMatchObject({
      value: "a@b.co",
    });
    expect(read({ kind: "text", label: "E" }, 42)).toMatchObject({
      value: "42",
    });
  });
});

describe("writeCell", () => {
  test("should write each kind as a spreadsheet cell", () => {
    expect(writeCell(PRICE, 123456)).toBe(12.3456);
    expect(writeCell(AMOUNT, null)).toBeNull();
    expect(writeCell(SHELF, 4)).toBe(4);
    expect(writeCell(ACTIVE, true)).toBe("Evet");
    expect(writeCell(ACTIVE, false, { texts: { no: "H" } })).toBe("H");
    expect(writeCell({ kind: "date", label: "D" }, "2026-12-01")).toEqual(
      new Date("2026-12-01T00:00:00Z")
    );
    expect(
      writeCell({ kind: "instant", label: "I" }, "2026-07-01T09:00:00.000Z", {
        timeZone: "Europe/London",
      })
    ).toEqual(new Date("2026-07-01T10:00:00Z"));
    expect(writeCell(KIND, "service")).toBe("service");
    expect(writeCell(KIND, "service", { text: () => "Hizmet" })).toBe("Hizmet");
    expect(writeCell(KIND, "goods")).toBe("Mal");
    expect(writeCell(KIND, "old")).toBe("old");
    expect(writeCell(REF, ID, { refText: () => "İçecek" })).toBe("İçecek");
    expect(writeCell(REF, ID, { refText: () => null })).toBeNull();
    expect(writeCell(REF, ID)).toBeNull();
    expect(writeCell({ kind: "text", label: "T" }, "Şişe")).toBe("Şişe");
  });

  test("should write a phone as people write it, and read it back as it is kept", () => {
    const PHONE = { kind: "phone", label: "Telefon" } as const;
    const cell = writeCell(PHONE, "+905329876543");
    expect(cell).toBe("0532 987 65 43");
    expect(read(PHONE, cell as string)).toMatchObject({
      value: "+905329876543",
    });
    // A value the formatter does not know stays as it is.
    expect(writeCell(PHONE, "12")).toBe("12");
  });

  test("should name each kind's number format", () => {
    expect(exportKind(PRICE)).toBe("number");
    expect(exportKind(AMOUNT)).toBe("money");
    expect(exportKind(SHELF)).toBe("integer");
    expect(exportKind({ kind: "date", label: "D" })).toBe("date");
    expect(exportKind({ kind: "instant", label: "I" })).toBe("datetime");
    expect(exportKind(KIND)).toBe("text");
    // None: a number in the general format, so 2019 is never "2.019".
    expect(exportKind(YEAR)).toBeUndefined();
  });

  test("should write an ungrouped integer as a number that reads back (a year)", () => {
    const cell = writeCell(YEAR, 2019);
    expect(cell).toBe(2019);
    expect(read(YEAR, cell as number)).toMatchObject({ value: 2019 });
    expect(writeCell(SHELF, 2019)).toBe(2019);
  });

  test("should put a year in the file as a number without a group separator", () => {
    const record = defineRecord({
      id: "car",
      module: "cars",
      class: "main",
      terms: { one: "car", many: "car.plural" },
      fields: {
        name: { kind: "text", label: "Ad", required: true },
        year: YEAR,
        shelf: SHELF,
      },
      title: "name",
      list: {
        columns: [{ field: "year" }, { field: "shelf" }],
        defaultSort: { field: "year", direction: "asc" },
      },
    } as never);
    const table = recordExportTable(record, [{ year: 2024, shelf: 2024 }], {
      refTexts: () => new Map(),
    });
    expect(table.columns).toEqual([
      { header: "Yıl" },
      { header: "Raf", kind: "integer" },
    ]);
    const file = writeXlsx([
      {
        name: table.name,
        columns: [...table.columns],
        rows: table.rows.map((row) => [...row]),
      },
    ]);
    const sheet = listZip(file).get("xl/worksheets/sheet1.xml") as Parameters<
      typeof extractZip
    >[1];
    // No style at all: Excel's general format. The shelf's groups by three.
    expect(extractZip(file, sheet).toString()).toMatch(
      /<c r="A2"><v>2024<\/v><\/c><c r="B2" s="\d+"><v>2024</u
    );
    const read = readSpreadsheet(file, "a.xlsx");
    expect(read.ok && read.sheets[0]?.rows[1]).toEqual([2024, 2024]);
  });
});
