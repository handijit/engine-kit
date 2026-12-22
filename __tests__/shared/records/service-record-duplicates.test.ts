import { newId } from "@handijitcom/data";
import type { ImportBatchStore } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { defineRecord, serviceRecordOps } from "../../../lib/index";
import type {
  RecordImportCommit,
  RecordImportReport,
  RecordServiceImportStep,
  RecordServiceRow,
} from "../../../lib/index";

const ACCOUNT = defineRecord({
  id: "account",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "account", many: "account.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    phone: { kind: "phone", label: "Telefon" },
    vkn: { kind: "vkn", label: "VKN" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: { duplicates: ["phone", "vkn"] },
});

/** A service over a map; its `list` answers every row (the import compares them itself). */
const openOps = () => {
  const rows = new Map<string, RecordServiceRow>();
  const transaction = <T>(work: () => T): T => {
    const before = new Map(rows);
    try {
      return work();
    } catch (error) {
      rows.clear();
      for (const [id, row] of before) rows.set(id, row);
      throw error;
    }
  };
  const kept: { undo: RecordServiceImportStep[] }[] = [];
  const batches = {
    insert: (batch: { undo: RecordServiceImportStep[] }) =>
      kept.push({ undo: [...batch.undo] }),
  } as unknown as ImportBatchStore<RecordServiceImportStep>;
  const ops = serviceRecordOps(
    ACCOUNT,
    {
      list: (query) => {
        const all = [...rows.values()];
        return { rows: all.slice(query.offset), total: all.length };
      },
      get: (id) => rows.get(id) ?? null,
      save: ({ id, values }, previous) => {
        const key = id ?? newId();
        rows.set(key, {
          ...previous,
          ...values,
          id: key,
          version: (previous?.version ?? 0) + 1,
        });
        return key;
      },
      remove: ({ id }) => {
        rows.delete(id);
      },
    },
    { track: (_label, work) => transaction(work), transaction, batches }
  );
  const call = (channel: string, input: unknown): unknown =>
    (ops[`party.account:${channel}`] as (input: unknown) => unknown)(input);
  const add = (values: Record<string, unknown>): string =>
    (call("save", values) as { row: RecordServiceRow }).row.id;
  return { rows, call, add };
};

const sheet = (extra: object = {}) => ({
  fileName: "hesaplar.xlsx",
  mapping: { name: 0, phone: 1, vkn: 2 },
  rows: [
    ["Ali Bey", "0532 111 22 33", null],
    ["Firma", null, "1234567890"],
    ["Yeni", "0533 000 00 00", null],
  ],
  ...extra,
});

describe("serviceRecordOps: import duplicate hint", () => {
  test("should name candidates by the service's search and follow each row's choice", () => {
    const { rows, call, add } = openOps();
    const ali = add({ name: "Ali", phone: "05321112233" });
    const firm = add({ name: "Firma AŞ", vkn: "1234567890" });

    const report = call("import-preview", sheet()) as RecordImportReport;
    expect(report.rows.map((row) => row.candidates)).toEqual([
      [{ id: ali, fields: ["phone"], title: "Ali" }],
      [{ id: firm, fields: ["vkn"], title: "Firma AŞ" }],
      [],
    ]);

    const result = call(
      "import-commit",
      sheet({
        choices: [
          { row: 2, action: "update", id: ali },
          { row: 3, action: "skip" },
        ],
      })
    ) as RecordImportCommit;
    expect(result).toMatchObject({
      ok: true,
      report: { createCount: 1, updateCount: 1, skipCount: 1 },
    });
    expect(rows.get(ali)).toMatchObject({ name: "Ali Bey", version: 2 });
    expect(rows.get(firm)?.name).toBe("Firma AŞ");
    expect(rows.size).toBe(3);
  });
});
