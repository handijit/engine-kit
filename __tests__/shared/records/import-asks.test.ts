import { DataError, newId } from "@handijitcom/data";
import type { ImportBatchStore } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { defineRecord, serviceRecordOps } from "../../../lib/index";
import type {
  RecordImportCommit,
  RecordImportReport,
  RecordService,
  RecordServiceImportStep,
  RecordServiceRow,
} from "../../../lib/index";
import { openRecordWorld } from "../../support/records";

const EXPENSE = defineRecord({
  id: "expense",
  module: "till",
  class: "main",
  terms: { one: "Gider", many: "Giderler" },
  fields: {
    what: { kind: "text", label: "Ne için", required: true },
    amount: { kind: "integer", label: "Tutar", required: true },
  },
  title: "what",
  list: {
    columns: [{ field: "what" }],
    defaultSort: { field: "what", direction: "asc" },
  },
});

const ASKS = {
  insufficient_balance: "kasada yeterli para yok",
  far_off: "tutar çok büyük",
};

/** A till that asks before it goes below nothing, and about a very large amount. */
const openTill = (balance: number, asks: RecordService["asks"] = ASKS) => {
  const rows = new Map<string, RecordServiceRow>();
  const seen: (readonly string[] | undefined)[] = [];
  const left = (): number =>
    [...rows.values()].reduce((sum, row) => sum - Number(row.amount), balance);
  const transaction = <T>(work: () => T): T => {
    const before = [...rows];
    try {
      return work();
    } catch (error) {
      rows.clear();
      for (const [id, row] of before) rows.set(id, row);
      throw error;
    }
  };
  const question = (accept: string, message: string): DataError =>
    new DataError(message, "INVALID", { details: { accept } });
  const service: RecordService = {
    ...(asks === undefined ? {} : { asks }),
    list: () => ({ rows: [...rows.values()], total: rows.size }),
    get: (id) => rows.get(id) ?? null,
    save: ({ id, values, accept }, previous) => {
      const amount = Number(values.amount);
      if (values.what === "Yasak")
        throw new DataError("Bu gider yazılmaz.", "INVALID");
      if (amount >= 1_000 && accept?.includes("far_off") !== true)
        throw question("far_off", `${String(amount)} TL mi?`);
      if (amount > left() && accept?.includes("insufficient_balance") !== true)
        throw question(
          "insufficient_balance",
          `Kasada ${String(left())} TL var. Yine de yazılsın mı?`
        );
      seen.push(accept);
      const key = id ?? newId();
      rows.set(key, {
        ...values,
        id: key,
        version: (previous?.version ?? 0) + 1,
      });
      return key;
    },
    remove: ({ id }) => void rows.delete(id),
  };
  const batches = {
    insert: () => 1,
  } as unknown as ImportBatchStore<RecordServiceImportStep>;
  const ops = serviceRecordOps(EXPENSE, service, {
    track: (_label, work) => transaction(work),
    transaction,
    batches,
  });
  const file = (
    lines: readonly (readonly [string, number])[],
    more: Record<string, unknown> = {}
  ) => ({
    fileName: "giderler.xlsx",
    rows: lines,
    mapping: { what: 0, amount: 1 },
    ...more,
  });
  return {
    commit: (...given: Parameters<typeof file>) =>
      ops["expense:import-commit"]?.(file(...given)) as RecordImportCommit,
    preview: (...given: Parameters<typeof file>) =>
      ops["expense:import-preview"]?.(file(...given)) as RecordImportReport,
    rows,
    seen,
  };
};

describe("an import that is asked about", () => {
  const FILE = [
    ["Ekmek", 60],
    ["Süt", 50],
    ["Su", 10],
  ] as const;

  test("should count the rows a yes would write apart from the wrong ones", () => {
    const { preview, rows } = openTill(100);
    const report = preview(FILE);
    // The third is asked about too: with the second written there is nothing left for it.
    expect(report).toMatchObject({
      createCount: 3,
      errorCount: 0,
      askCount: 2,
      asks: [
        {
          accept: "insufficient_balance",
          count: 2,
          message: "2 satırda kasada yeterli para yok. Yine de alınsın mı?",
        },
      ],
      rows: [
        { row: 2, action: "create" },
        {
          row: 3,
          action: "create",
          issues: [],
          asks: [
            {
              accept: "insufficient_balance",
              message: "Kasada 40 TL var. Yine de yazılsın mı?",
            },
          ],
        },
        { row: 4, action: "create" },
      ],
    });
    expect(report.rows[0]).not.toHaveProperty("asks");
    expect(rows.size).toBe(0);
  });

  test("should write nothing before the answer, then only those rows with the yes", () => {
    const { commit, rows, seen } = openTill(100);
    expect(commit(FILE)).toMatchObject({
      ok: false,
      code: "INVALID",
      message: "2 satırda kasada yeterli para yok. Yine de alınsın mı?",
      details: { accept: "insufficient_balance" },
      report: { askCount: 2 },
    });
    expect(rows.size).toBe(0);
    seen.length = 0;
    const done = commit(FILE, { accept: ["insufficient_balance"] });
    expect(done).toMatchObject({ ok: true, report: { createCount: 3 } });
    expect(done.report).not.toHaveProperty("askCount");
    expect(rows.size).toBe(3);
    // The dry run, then the write: the first row is never given a yes it did not need.
    expect(seen).toEqual([
      undefined,
      ["insufficient_balance"],
      ["insufficient_balance"],
      undefined,
      ["insufficient_balance"],
      ["insufficient_balance"],
    ]);
  });

  test("should tell each reason by itself and still refuse what is wrong", () => {
    const { commit, preview, rows } = openTill(100);
    const lines = [
      ["Kira", 5_000],
      ["Yasak", 1],
      ["Su", 10],
    ] as const;
    expect(preview(lines)).toMatchObject({
      createCount: 2,
      errorCount: 1,
      askCount: 2,
      asks: [
        {
          accept: "far_off",
          count: 1,
          message: "1 satırda tutar çok büyük. Yine de alınsın mı?",
        },
        { accept: "insufficient_balance", count: 2 },
      ],
    });
    const yes = { accept: ["far_off", "insufficient_balance"] };
    // A yes to the questions is none to the row that is wrong.
    expect(commit(lines, yes)).toMatchObject({
      ok: false,
      report: { errorCount: 1 },
    });
    expect(rows.size).toBe(0);
    // One question answered: the other is still asked.
    const [rent, , water] = lines;
    expect(commit([rent, water], { accept: ["far_off"] })).toMatchObject({
      ok: false,
      details: { accept: "insufficient_balance" },
    });
    expect(commit([rent, water], yes)).toMatchObject({ ok: true });
    expect(rows.size).toBe(2);
  });

  test("should say the first row's own question for a reason the service gives no words for", () => {
    const { preview } = openTill(0, true);
    expect(preview([["Su", 10]]).asks).toEqual([
      {
        accept: "insufficient_balance",
        count: 1,
        message: "Kasada 0 TL var. Yine de yazılsın mı?",
      },
    ]);
    expect(
      preview([
        ["Su", 10],
        ["Süt", 5],
      ]).asks?.[0]?.message
    ).toBe(
      "2 satırda onay gerekiyor. İlkinde yazan: Kasada 0 TL var. Yine de yazılsın mı?"
    );
  });

  test("should keep the refusal of a service that reads no yes", () => {
    const { preview, commit } = openTill(0, false);
    expect(preview([["Su", 10]])).toMatchObject({
      errorCount: 1,
      rows: [{ action: "error" }],
    });
    expect(
      commit([["Su", 10]], { accept: ["insufficient_balance"] })
    ).toMatchObject({ ok: false, code: "INVALID" });
  });

  test("should refuse a yes that is not a word", () => {
    const { preview } = openTill(0);
    expect(() => preview([["Su", 10]], { accept: [3] })).toThrow(
      expect.objectContaining({
        fields: [expect.objectContaining({ field: "accept" })],
      })
    );
  });
});

test("a record kept in its own table is asked by its `saved` hook, on a new row and a changed one", () => {
  const world = openRecordWorld({ asks: true, batches: true });
  const heard: unknown[] = [];
  world.context.events.on("test.product.saved", (event) => {
    const { accept } = event as { accept?: readonly string[] };
    if (accept?.includes("no_price") !== true)
      throw new DataError("Fiyatı yok.", "BLOCKED", {
        details: { accept: "no_price" },
      });
    heard.push(accept);
  });
  const file = (accept?: readonly string[]) => ({
    fileName: "urunler.csv",
    mapping: { code: 0, name: 1 },
    rows: [["A", "Ayran"]],
    ...(accept === undefined ? {} : { accept }),
  });
  expect(world.products.importPreview(file())).toMatchObject({
    errorCount: 0,
    askCount: 1,
  });
  expect(world.products.importCommit(file(["no_price"]))).toMatchObject({
    ok: true,
  });
  const changed = { ...file(["no_price"]), rows: [["A", "Ayran 1 L"]] };
  expect(world.products.importCommit(changed)).toMatchObject({
    ok: true,
    report: { updateCount: 1 },
  });
  expect(world.products.list().rows).toMatchObject([{ name: "Ayran 1 L" }]);
});
