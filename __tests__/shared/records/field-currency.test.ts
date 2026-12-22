import { newId } from "@handijitcom/data";

import { describe, expect, test } from "vitest";

import {
  checkRecordInput,
  defineRecord,
  exportKind,
  readCell,
  recordExportTable,
  recordImportCore,
  writeCell,
} from "../../../lib/index";
import type { FieldDef, RecordDefinition } from "../../../lib/index";

/** A till, a bank account or a gold till: its amounts are in the currency chosen on it. */
const TILL = defineRecord({
  id: "till",
  module: "treasury",
  class: "main",
  terms: { one: "till", many: "till.plural" },
  fields: {
    name: { kind: "code", label: "Ad", required: true },
    note: { kind: "text", label: "Not" },
    currency: {
      kind: "choice",
      label: "Para birimi",
      required: true,
      default: "TRY",
      options: ["TRY", "USD", "HAS-G"].map((value) => ({
        value,
        label: value,
      })),
    },
    balance: {
      kind: "number",
      label: "Bakiye",
      scale: "kurus",
      max: 9_000_000,
      currency: { field: "currency" },
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "currency" }, { field: "balance" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: { key: "name", duplicates: ["name"] },
});

const amount = (more: object): FieldDef =>
  ({ kind: "number", label: "Tutar", scale: "kurus", ...more }) as FieldDef;

const define = (fields: Record<string, unknown>) => () =>
  defineRecord({
    ...TILL,
    import: false,
    fields: { ...TILL.fields, ...fields },
  } as unknown as RecordDefinition);

const STORED = {
  id: newId(),
  version: 1,
  name: "Has altın",
  currency: "HAS-G",
  balance: 1,
};

/** Imports rows over one stored gold till; what was written comes back with the report. */
const run = (
  mapping: Record<string, number>,
  rows: (string | number)[][],
  choices?: object[]
) => {
  const written: Record<string, unknown>[] = [];
  const core = recordImportCore<{ id: number }>({
    record: TILL,
    transaction: (work) => work(),
    owner: "test",
    refFinder: () => () => null,
    existing: (_, value) => (value === STORED.name ? STORED : null),
    duplicates: { find: () => [STORED.id], get: () => STORED },
    write: (row, _, values) => {
      written.push(values);
      return { id: newId(), step: { id: row } };
    },
    takeBack: () => ({ done: 1, skipped: [] }),
  });
  const report = core.preview({ fileName: "kasa.csv", mapping, rows, choices });
  return { report, written };
};

describe("the currency of an amount", () => {
  test("should be a code, or a field of the record that chooses it", () => {
    expect(define({ fee: amount({ currency: "USD" }) })).not.toThrow();
    expect(
      define({ fee: amount({ scale: "price4", currency: { field: "note" } }) })
    ).not.toThrow();
    for (const currency of ["TL", "", 5, null, {}, { field: "Para" }])
      expect(define({ fee: amount({ currency }) })).toThrow(/has the currency/);
    expect(define({ fee: amount({ currency: { field: "none" } }) })).toThrow(
      /names a choice or a text field/
    );
    expect(define({ fee: amount({ currency: { field: "balance" } }) })).toThrow(
      /names a choice or a text field/
    );
    expect(define({ fee: amount({ scale: "pct2", currency: "USD" }) })).toThrow(
      /is a pct2 and has no currency/
    );
    const rows = (currency: unknown) => ({
      lines: {
        kind: "rows",
        label: "Satırlar",
        columns: { price: amount({ currency }) },
      },
    });
    expect(define(rows("USD"))).not.toThrow();
    expect(define(rows({ field: "currency" }))).toThrow(
      /takes a currency code only/
    );
  });

  test("should give a kurus amount the digits of its smallest unit", () => {
    const gold = amount({ currency: "HAS-G" });
    const dollar = amount({ currency: "USD" });
    expect(writeCell(gold, 48_500)).toBe(48.5);
    expect(readCell(gold, "48,5")).toMatchObject({ value: 48_500 });
    expect(writeCell(dollar, 4_850)).toBe(48.5);
    expect([gold, dollar, amount({})].map(exportKind)).toEqual([
      "number",
      "money",
      "money",
    ]);
  });

  test("should say a bound in the record's own currency", () => {
    const say = (currency?: string) =>
      checkRecordInput(TILL, { name: "K", currency, balance: 9_000_001 })
        .issues[0]?.message;
    expect(say("HAS-G")).toContain("9000");
    expect(say("HAS-G")).not.toContain("90000");
    expect(say("USD")).toContain("90000");
    expect(say()).toBe(say("USD"));
    // A code nobody knows is refused by its own field; the amount then counts as lira.
    expect(say("ABC")).toBeDefined();
  });

  test("should be each row's own in an export", () => {
    const table = recordExportTable(
      TILL,
      [
        { name: "A", currency: "USD", balance: 1_050 },
        { name: "B", currency: "HAS-G", balance: 1_050 },
      ],
      { refTexts: () => new Map() }
    );
    expect(table.rows.map((row) => row[2])).toEqual([10.5, 1.05]);
  });

  test("should be read before the amount, whatever the columns' order", () => {
    const { report, written } = run({ balance: 0, currency: 1, name: 2 }, [
      ["48,5", "HAS-G", "Yeni"],
      ["48,5", "USD", "Dolar"],
      ["48,5", "", "Lira"],
    ]);
    expect(report.errorCount).toBe(0);
    expect(written.map(({ balance }) => balance)).toEqual([
      48_500, 4_850, 4_850,
    ]);
  });

  test("should be the stored record's when the file brings none", () => {
    expect(
      run({ name: 0, balance: 1 }, [["Has altın", "48,5"]]).written
    ).toMatchObject([{ balance: 48_500 }]);
  });

  test("should be that of the record a row's choice updates", () => {
    const { report, written } = run(
      { name: 0, balance: 1 },
      [["Altın kasası", "48,5055"]],
      [{ row: 2, action: "update", id: STORED.id }]
    );
    expect(written).toMatchObject([{ balance: 48_506 }]);
    expect(report.rows[0]?.warnings).toHaveLength(1);
  });
});
