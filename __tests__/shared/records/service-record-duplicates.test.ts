import { newId } from "@handijitcom/data";
import type { ImportBatchStore } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { defineRecord, serviceRecordOps } from "../../../lib/index";
import type {
  RecordImportCommit,
  RecordDefinition,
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

/** A lead: its title is worked out of the person and the company, so no file gives it. */
const LEAD = defineRecord({
  id: "lead",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "account", many: "account.plural" },
  fields: {
    name: { kind: "text", label: "Ad", readOnly: true },
    person: { kind: "text", label: "Kişi" },
    company: { kind: "text", label: "Firma" },
    phone: { kind: "phone", label: "Telefon" },
    called_on: { kind: "date", label: "Aranacak gün" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: { duplicates: ["phone"] },
});

/** A service over a map; its `list` answers every row (the import compares them itself). */
const openOps = (record: RecordDefinition = ACCOUNT) => {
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
    record,
    {
      list: (query) => {
        const all = [...rows.values()];
        return { rows: all.slice(query.offset), total: all.length };
      },
      get: (id) => rows.get(id) ?? null,
      save: ({ id, values }, previous) => {
        const key = id ?? newId();
        rows.set(key, {
          ...Object.fromEntries(
            Object.keys(record.fields).map((field) => [field, null])
          ),
          ...previous,
          ...values,
          ...(record === LEAD
            ? {
                name: [values["person"], values["company"]]
                  .filter(Boolean)
                  .join(", "),
              }
            : {}),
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

describe("serviceRecordOps: import of records whose title no file gives", () => {
  const leads = (rows: (string | null)[][], extra: object = {}) => ({
    fileName: "adaylar.xlsx",
    mapping: { person: 0, company: 1, phone: 2, called_on: 3 },
    rows,
    ...extra,
  });
  const ROWS = [
    ["Selin Ak", "Ak Yapı", null, null],
    ["Murat Uçar", null, null, "05.01.2027"],
    ["Deniz Yalın", "Yalın AŞ", "0532 111 22 33", null],
  ];

  test("should say of every row of a file given twice that the program has it, and leave the choice", () => {
    const { rows, call } = openOps(LEAD);
    call("import-commit", leads(ROWS));
    expect(rows.size).toBe(3);

    const again = call("import-preview", leads(ROWS)) as RecordImportReport;
    expect(again.rows.every((row) => row.isLikelySame === true)).toBe(true);
    expect(
      again.rows.map(({ candidates }) =>
        candidates?.map(({ title, fields }) => [title, fields])
      )
    ).toEqual([
      [["Selin Ak, Ak Yapı", ["company", "person"]]],
      [["Murat Uçar", ["called_on", "person"]]],
      [["Deniz Yalın, Yalın AŞ", ["phone"]]],
    ]);

    // The wizard leaves them out; the user may still say that one is another person.
    call(
      "import-commit",
      leads(ROWS, {
        choices: [
          { row: 2, action: "skip" },
          { row: 4, action: "skip" },
        ],
      })
    );
    expect(rows.size).toBe(4);
  });

  test("should keep apart what differs in any value the row gives, and what gives no text", () => {
    const { call, add } = openOps(LEAD);
    add({ person: "Selin Ak", company: "Ak Yapı" });
    add({ company: "Gün AŞ", called_on: "2027-01-05" });
    const report = call(
      "import-preview",
      leads([
        ["Selin Ak", "Başka Yapı", null, null],
        ["Selin Ak", "Ak Yapı", "0532 111 22 33", null],
        [null, null, null, "05.01.2027"],
      ])
    ) as RecordImportReport;
    expect(report.createCount).toBe(3);
    expect(report.rows.flatMap(({ candidates }) => candidates ?? [])).toEqual(
      []
    );
  });

  test("should point at the earlier row of the file that says the same, and still add it", () => {
    const { call } = openOps(LEAD);
    const report = call(
      "import-preview",
      leads([ROWS[0] ?? [], ROWS[0] ?? []])
    ) as RecordImportReport;
    expect(report.createCount).toBe(2);
    expect(report.rows[1]).toMatchObject({
      repeats: { row: 2, fields: ["company", "person"] },
    });
  });
});
