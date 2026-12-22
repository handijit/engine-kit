import {
  createImportBatchStore,
  importBatchTableSql,
  openDatabase,
} from "@handijitcom/data/node";
import { describe, expect, test, vi } from "vitest";

import {
  defineRecord,
  recordImportCore,
  recordTable,
} from "../../../lib/index";
import type { RecordDefinition } from "../../../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";
import type { RecordImportStep } from "../../../lib/sqlite";

const list = {
  columns: [{ field: "name" }],
  defaultSort: { field: "name", direction: "asc" },
} as const;

/** People: found by their phone, else by their name. */
const PERSON = defineRecord({
  id: "person",
  module: "party",
  class: "main",
  terms: { one: "person", many: "person.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    phone: { kind: "phone", label: "Telefon" },
    note: { kind: "text", label: "Not" },
  },
  title: "name",
  list,
  import: { duplicates: ["phone"] },
});

/** A movement: nothing finds it, only all it says. */
const MOVEMENT = defineRecord({
  id: "movement",
  module: "party",
  class: "main",
  terms: { one: "movement", many: "movement.plural" },
  fields: {
    name: { kind: "text", label: "Açıklama" },
    day: { kind: "date", label: "Gün", required: true },
    amount: { kind: "integer", label: "Tutar" },
  },
  title: "name",
  list,
});

/** A record found by its key, and titled by a day. */
const DAY = defineRecord({
  id: "day",
  module: "party",
  class: "main",
  terms: { one: "day", many: "day.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    day: { kind: "date", label: "Gün" },
  },
  title: "day",
  list,
  import: { key: "name" },
});

const open = (record: RecordDefinition) => {
  const module = defineEngineModule({
    name: "party",
    layer: "engine",
    tables: [recordTable(record, "party_")],
    steps: [recordModuleStep(record, "party_")],
  });
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "records",
        up: (raw) => {
          migrateModules(raw, [module]);
          raw.exec(importBatchTableSql());
        },
      },
    ],
  });
  return createRecordRepository(
    createEngineContext(db.raw, {
      transaction: db.transaction,
      actor: () => null,
    }),
    record,
    { prefix: "party_", batches: createImportBatchStore<RecordImportStep>(db) }
  );
};

type Cell = string | number | null;
const people = (...rows: Cell[][]) => ({
  fileName: "kisiler.xlsx",
  mapping: { name: 0, phone: 1, note: 2 },
  rows: rows.map((row) => [row[0] ?? null, row[1] ?? null, row[2] ?? null]),
});
const movements = (...rows: Cell[][]) => ({
  fileName: "hareketler.xlsx",
  mapping: { name: 0, day: 1, amount: 2 },
  rows,
});

/** A till: in use unless the file says otherwise. */
const TILL = defineRecord({
  id: "till",
  module: "party",
  class: "main",
  terms: { one: "till", many: "till.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    minus: { kind: "boolean", label: "Eksiye düşer" },
  },
  title: "name",
  list,
  import: { key: "name" },
});

describe("record import: an empty yes or no", () => {
  test("should take the default in a new record and leave a stored one as it is", () => {
    const tills = open(TILL as never);
    const file = (rows: (string | null)[][]) => ({
      fileName: "kasalar.xlsx",
      mapping: { name: 0, active: 1, minus: 2 },
      rows,
    });
    tills.save({ name: "Eski", active: false, minus: true });
    const { ok } = tills.importCommit(
      file([
        ["Merkez", null, null],
        ["Şube", "Hayır", "Evet"],
        ["Eski", null, null],
      ])
    );
    expect(ok).toBe(true);
    const { rows } = tills.list();
    expect(
      Object.fromEntries(
        (rows as unknown as Record<string, unknown>[]).map((row) => [
          row.name,
          [row.active, row.minus],
        ])
      )
    ).toEqual({
      Merkez: [true, false],
      Şube: [false, true],
      Eski: [false, true],
    });
  });
});

describe("record import: what a row is like", () => {
  test("should find every row of a file imported a second time", () => {
    const persons = open(PERSON as never);
    const file = people(
      ["Ali Demir", "0532 111 22 33"],
      ["Ayşe Kaya"],
      ["Can Öz", null, "Kısa not"]
    );
    const first = persons.importPreview(file);
    expect(first.rows.some((row) => row.isLikelySame === true)).toBe(false);
    expect(persons.importCommit(file)).toMatchObject({ ok: true });

    const second = persons.importPreview(file);
    expect(second.rows.map((row) => row.isLikelySame)).toEqual([
      true,
      true,
      true,
    ]);
    expect(second.rows.map((row) => row.candidates?.[0])).toMatchObject([
      { title: "Ali Demir", fields: ["phone", "name"] },
      { title: "Ayşe Kaya", fields: ["name"] },
      { title: "Can Öz", fields: ["name"] },
    ]);
    // Said by the report; the choice is the caller's.
    expect(second.createCount).toBe(3);
    const left = persons.importCommit({
      ...file,
      choices: second.rows.map(({ row }) => ({ row, action: "skip" as const })),
    });
    expect(left).toMatchObject({ report: { createCount: 0, skipCount: 3 } });
    expect(persons.list().total).toBe(3);
  });

  test("should take two of one name with different phones as two", () => {
    const persons = open(PERSON as never);
    persons.save({ name: "Mehmet Yılmaz", phone: "+905321112233" });
    const { rows } = persons.importPreview(
      people(
        ["Mehmet Yılmaz", "0533 000 00 00"],
        ["MEHMET YILMAZ"],
        ["Mehmet Yılmaz", "0534 000 00 00"]
      )
    );
    expect(rows[0]).toMatchObject({ candidates: [] });
    expect(rows[0]).not.toHaveProperty("isLikelySame");
    expect(rows[1]).toMatchObject({
      candidates: [{ fields: ["name"] }],
      repeats: { row: 2, fields: ["name"] },
    });
    // Its phone is neither the first row's nor the stored one's; the second has none.
    expect(rows[2]?.repeats).toEqual({ row: 3, fields: ["name"] });
  });

  test("should name the earlier row a row repeats", () => {
    const { rows } = open(PERSON as never).importPreview(
      people(
        ["Ali", "0532 111 22 33"],
        ["Veli", "0532 111 22 33"],
        ["ali", "0532 111 22 33"]
      )
    );
    expect(rows[0]).not.toHaveProperty("repeats");
    // One phone, two names: shown, not left out by itself.
    expect(rows[1]?.repeats).toEqual({ row: 2, fields: ["phone"] });
    expect(rows[1]).not.toHaveProperty("isLikelySame");
    expect(rows[2]).toMatchObject({
      repeats: { row: 2, fields: ["phone", "name"] },
      isLikelySame: true,
    });
  });

  test("should compare a record without a hint by all the row says", () => {
    const ledger = open(MOVEMENT as never);
    for (let count = 0; count < 7; count += 1)
      ledger.save({ name: "Masraf", day: "2026-03-05", amount: 100 });
    const { rows, ...counts } = ledger.importPreview(
      movements(
        ["masraf", "2026-03-05", 100],
        ["Masraf", "2026-03-05", 101],
        ["Kira", "2026-03-05", null],
        ["Kira", "2026-03-05", null]
      )
    );
    expect(rows[0]?.candidates).toHaveLength(5);
    expect(rows[0]?.candidates?.[0]?.fields).toEqual(["amount", "day", "name"]);
    expect(rows[1]).not.toHaveProperty("candidates");
    // Two equal movements in one file may both be true: shown only.
    expect(rows[3]).toMatchObject({ repeats: { row: 4 } });
    expect(rows[3]).not.toHaveProperty("isLikelySame");
    expect(counts).not.toHaveProperty("skipCount");
  });

  test("should mark an update that changes nothing, and skip one when asked", () => {
    const days = open(DAY as never);
    days.save({ name: "Bayram", day: "2026-03-20" });
    days.save({ name: "Tatil", day: null });
    const file = {
      fileName: "gunler.xlsx",
      mapping: { name: 0, day: 1 },
      rows: [
        ["Bayram", "2026-03-20"],
        ["Tatil", "2026-05-01"],
      ],
    };
    const { rows } = days.importPreview(file);
    expect(rows[0]).toMatchObject({ action: "update", isUnchanged: true });
    expect(rows[1]).not.toHaveProperty("isUnchanged");
    expect(
      days.importPreview({ ...file, choices: [{ row: 3, action: "skip" }] })
    ).toMatchObject({ updateCount: 1, skipCount: 1 });
  });

  describe("over a service's rows", () => {
    const core = (
      record: RecordDefinition,
      rows: object[],
      known?: () => readonly string[]
    ) => {
      const all = vi.fn(() => rows as never);
      const get = (id: string) =>
        (rows as { id: string; version: number }[]).find(
          (row) => row.id === id
        ) ?? { id, version: 1, name: "Ali" };
      return {
        all,
        ...recordImportCore({
          record,
          transaction: (work) => work(),
          owner: "test",
          refFinder: () => () => null,
          existing: () => null,
          write: () => ({ id: "new", step: null }),
          takeBack: () => ({ done: 0, skipped: [] }),
          duplicates: {
            find: () => [],
            get,
            all,
            ...(known === undefined ? {} : { known }),
          },
        }),
      };
    };

    test("should do without a field the list leaves out, as long as the title tells", () => {
      const row = { id: "a", version: 1, name: "Kira", day: "2026-03-05" };
      const { preview, all } = core(MOVEMENT as never, [row]);
      const report = preview(
        movements(["Kira", "2026-03-05", 9], [null, "2026-03-05", 9])
      );
      expect(report.rows[0]).toMatchObject({ candidates: [{ id: "a" }] });
      expect(report.rows[1]).not.toHaveProperty("candidates");
      expect(all).toHaveBeenCalledTimes(1);
      expect(
        core(MOVEMENT as never, []).preview(
          movements(["Kira", "2026-03-05", 9])
        ).rows[0]
      ).not.toHaveProperty("candidates");
    });

    test("should ask an index for the title before reading every record", () => {
      const rows = [
        { id: "a", version: 1, name: "Ali", phone: "+905321112233" },
        { id: "b", version: 1, name: "Ali", phone: null },
      ];
      const { preview, all } = core(PERSON as never, rows, () => ["a", "b"]);
      expect(
        preview(people(["Ali", "0533 000 00 00"])).rows[0]?.candidates
      ).toEqual([{ id: "b", fields: ["name"], title: "Ali" }]);
      expect(all).not.toHaveBeenCalled();
    });

    test("should not name a record this run added", () => {
      const { rows } = core(PERSON as never, [], () => ["new"]).preview(
        people(["Ali"], ["Ali"])
      );
      expect(rows[1]).toMatchObject({ candidates: [], repeats: { row: 2 } });
    });

    test("should do without the whole list", () => {
      const { preview } = recordImportCore({
        record: PERSON as never,
        transaction: (work) => work(),
        owner: "test",
        refFinder: () => () => null,
        existing: () => null,
        write: () => ({ id: "new", step: null }),
        takeBack: () => ({ done: 0, skipped: [] }),
        duplicates: { find: () => [], get: () => null },
      });
      expect(preview(people(["Ali"])).rows[0]).toMatchObject({
        candidates: [],
      });
    });

    test("should give no title that a person does not read", () => {
      const row = { id: "a", version: 1, name: "Bayram", day: "2026-03-20" };
      const { rows } = core({ ...DAY, import: false } as never, [row]).preview({
        fileName: "gunler.csv",
        mapping: { name: 0, day: 1 },
        rows: [["Bayram", "2026-03-20"]],
      });
      expect(rows[0]?.candidates).toEqual([
        { id: "a", fields: ["day", "name"] },
      ]);
    });
  });
});
