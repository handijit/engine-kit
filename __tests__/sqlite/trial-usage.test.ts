import { DatabaseSync } from "node:sqlite";

import { newId as newIdFor } from "@handijitcom/data";
import {
  initCompany,
  markSample,
  migrateDataTables,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { defineTrialCounters } from "../../lib/index";
import {
  countedRowsSql,
  createEngineContext,
  createTrialUsage,
  defineEngineModule,
  exemptFromTrial,
  isTrialExempt,
  migrateModules,
  notExemptSql,
} from "../../lib/sqlite";
import type { TrialCount } from "../../lib/sqlite";

const COUNTERS = defineTrialCounters([
  { key: "urun", label: "ürün", window: "total" },
  { key: "belge_aylik", label: "belge", window: "monthly" },
  { key: "fis_gunluk", label: "fiş", window: "daily" },
  { key: "silinen_aylik", label: "belge", window: "monthly" },
  { key: "ozel", label: "özel", window: "structure" },
  { key: "cihaz", label: "cihaz", window: "total", source: "main" },
]);

const COUNTS: readonly TrialCount[] = [
  { counter: "urun", table: "shop_product" },
  {
    counter: "belge_aylik",
    table: "shop_document",
    time: { column: "issued_at", kind: "instant" },
    where: "t.status = 'approved'",
  },
  {
    counter: "fis_gunluk",
    table: "shop_document",
    time: { column: "day", kind: "date" },
  },
  {
    counter: "silinen_aylik",
    table: "shop_document",
    time: { column: "issued_at", kind: "instant" },
    includeDeleted: true,
  },
  {
    counter: "ozel",
    count: ({ db, period, counted }) =>
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM shop_product p WHERE ${counted("shop_product", "p")}`
          )
          .get() as { n: number }
      ).n + (period === null ? 100 : 0),
  },
];

/** A file with the shop's tables and an engine context on a fixed clock. */
const open = () => {
  const db = new DatabaseSync(":memory:");
  migrateModules(db, [
    defineEngineModule({
      name: "shop",
      layer: "engine",
      steps: [
        `CREATE TABLE shop_product (id TEXT PRIMARY KEY, deleted_at TEXT);
         CREATE TABLE shop_document (id TEXT PRIMARY KEY, deleted_at TEXT, status TEXT, issued_at TEXT, day TEXT)`,
      ],
    }),
  ]);
  const context = createEngineContext(db, {
    now: () => Date.UTC(2026, 10, 14, 22, 30),
  });
  const product = (deleted: string | null = null): string => {
    const id = newIdFor();
    db.prepare("INSERT INTO shop_product (id, deleted_at) VALUES (?, ?)").run(
      id,
      deleted
    );
    return id;
  };
  const document = (
    status: string,
    issued: string,
    day: string,
    deleted: string | null = null
  ): string => {
    const id = newIdFor();
    db.prepare(
      "INSERT INTO shop_document (id, deleted_at, status, issued_at, day) VALUES (?, ?, ?, ?, ?)"
    ).run(id, deleted, status, issued, day);
    return id;
  };
  return { db, context, product, document };
};

describe("createTrialUsage", () => {
  test("should count live rows, leave sample and exempt rows out and count by the company's month and day", () => {
    const { db, context, product, document } = open();
    product();
    product("2026-11-01T00:00:00.000Z");
    const sample = product();
    context.transaction(() =>
      markSample(context.data, "shop_product", [sample])
    );
    const synced = product();
    exemptFromTrial(context.data, "shop_product", [synced, synced]);
    exemptFromTrial(context.data, "shop_product", [synced]);
    expect(isTrialExempt(db, "shop_product", synced)).toBe(true);
    expect(isTrialExempt(db, "shop_product", sample)).toBe(false);
    // Istanbul: 22:30 UTC on 14 November is already 15 November.
    document("approved", "2026-11-14T21:30:00.000Z", "2026-11-15");
    document("approved", "2026-10-31T20:59:00.000Z", "2026-10-31");
    document("draft", "2026-11-02T00:00:00.000Z", "2026-11-15");
    document(
      "approved",
      "2026-11-03T00:00:00.000Z",
      "2026-11-14",
      "2026-11-04T00:00:00.000Z"
    );
    document("approved", "2026-11-14T10:00:00.000Z", "2026-11-14");
    const usage = createTrialUsage(context.data, {
      counters: COUNTERS,
      counts: COUNTS,
    });
    expect(usage.usage()).toEqual({
      urun: 1,
      belge_aylik: 2,
      fis_gunluk: 2,
      silinen_aylik: 4,
      ozel: 101,
    });
    expect(usage.usage(["belge_aylik"], "2026-10-31T20:00:00.000Z")).toEqual({
      belge_aylik: 1,
    });
    expect(usage.count("fis_gunluk", "2026-11-14T12:00:00.000Z")).toBe(1);
    expect(usage.count("urun")).toBe(1);
    expect(() => usage.count("cihaz")).toThrow(
      'createTrialUsage: "cihaz" is counted in main; ask main\'s guard'
    );
    expect(() => usage.count("yok")).toThrow('no counter named "yok"');
    // In UTC the same instant is still 14 November: yesterday's day counter.
    expect(
      createTrialUsage(context.data, {
        counters: COUNTERS,
        counts: COUNTS,
        timeZone: "UTC",
      }).count("fis_gunluk")
    ).toBe(1);
    expect(
      createTrialUsage(context.data, {
        counters: COUNTERS,
        counts: COUNTS,
        timeZone: () => "UTC",
      }).count("fis_gunluk")
    ).toBe(1);
    db.close();
  });

  test("should take the company's time zone from the file", () => {
    const { db, context, document } = open();
    document("approved", "2026-11-14T21:30:00.000Z", "2026-11-14");
    initCompany(context.data, {
      id: newIdFor(),
      name: "Firma",
      time_zone: "UTC",
    });
    expect(
      createTrialUsage(context.data, {
        counters: COUNTERS,
        counts: COUNTS,
      }).count("fis_gunluk")
    ).toBe(1);
    db.close();
  });

  test.each([
    [
      "a counter counted in main",
      [{ counter: "cihaz", table: "shop_product" }],
      /"cihaz" is counted in main; the data process has no count of it/,
    ],
    [
      "a counter counted twice",
      [...COUNTS, { counter: "urun", table: "shop_product" }],
      /"urun" is counted twice/,
    ],
    ["a counter without a count", COUNTS.slice(1), /"urun" has no count/],
    [
      "a count that is not a function",
      [...COUNTS.slice(0, 4), { counter: "ozel", count: 5 }],
      /the count of "ozel" must be a function/,
    ],
    [
      "a monthly count without its time column",
      [
        COUNTS[0],
        { counter: "belge_aylik", table: "shop_document" },
        ...COUNTS.slice(2),
      ],
      /"belge_aylik" counts by month or day and needs the time column/,
    ],
    [
      "a total count with a time column",
      [
        {
          counter: "urun",
          table: "shop_product",
          time: { column: "x", kind: "date" },
        },
        ...COUNTS.slice(1),
      ],
      /"urun" counts without a period; it takes no time column/,
    ],
    [
      "two statements",
      [
        { counter: "urun", table: "shop_product", where: "1; DROP TABLE x" },
        ...COUNTS.slice(1),
      ],
      /the condition of "urun" must be one SQL expression/,
    ],
    [
      "a table name",
      [{ counter: "urun", table: "shop product" }, ...COUNTS.slice(1)],
      /table name/,
    ],
    [
      "an unknown counter",
      [...COUNTS, { counter: "yok", table: "t" }],
      /no counter named "yok"/,
    ],
  ])("should refuse %s", (_name, counts, message) => {
    const { db, context } = open();
    expect(() =>
      createTrialUsage(context.data, {
        counters: COUNTERS,
        counts: counts as TrialCount[],
      })
    ).toThrow(message);
    db.close();
  });

  test("should refuse a custom count that is not a count, and a file without this package's tables", () => {
    const { db, context } = open();
    const usage = createTrialUsage(context.data, {
      counters: COUNTERS,
      counts: [...COUNTS.slice(0, 4), { counter: "ozel", count: () => -1 }],
    });
    expect(() => usage.count("ozel")).toThrow(
      'createTrialUsage: the count of "ozel" answered -1'
    );
    db.close();
    const bare = new DatabaseSync(":memory:");
    migrateDataTables(bare);
    expect(() =>
      createTrialUsage(createEngineContext(bare).data, {
        counters: COUNTERS,
        counts: COUNTS,
      })
    ).toThrow(
      "createTrialUsage: the file has no enginekit_trial_exempt table; run migrateModules first"
    );
    bare.close();
  });
});

describe("the counted-row conditions", () => {
  test("should leave out deleted, sample and exempt rows by the table's alias", () => {
    expect(countedRowsSql("shop_product", "t")).toBe(
      "t.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM data_sample s WHERE s.table_name = 'shop_product' AND s.row_id = t.id) AND NOT EXISTS (SELECT 1 FROM enginekit_trial_exempt e WHERE e.table_name = 'shop_product' AND e.row_id = t.id)"
    );
    expect(notExemptSql("shop_product")).toContain("e.row_id = id)");
    expect(() => notExemptSql("shop_product", "1x")).toThrow(
      'notExemptSql: "1x" is not a column'
    );
    expect(() => notExemptSql("shop product")).toThrow(TypeError);
    expect(() => countedRowsSql("shop_product", "t x")).toThrow(TypeError);
  });
});
