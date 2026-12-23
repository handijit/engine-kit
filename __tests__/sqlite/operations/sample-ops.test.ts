import { createTableRegistry, defineTable, newId } from "@handijitcom/data";
import { markSample } from "@handijitcom/data/sqlite";
import { instantToZonedTime, zonedTimeToInstant } from "@handijitcom/date";
import { describe, expect, test } from "vitest";

import {
  createDailyCounter,
  createRecordRepository,
  recordOps,
  sampleOps,
  settingsOps,
} from "../../../lib/sqlite";
import type {
  ClearedSample,
  SampleOpsOptions,
  SampleScript,
} from "../../../lib/sqlite";
import { openOperationWorld, valueOf } from "../../support/operations";
import { CATEGORY, PREFIX } from "../../support/records";

type Extra = { readonly stageSet: string };

const open = (
  script: SampleScript<Extra>,
  options: Partial<SampleOpsOptions<Extra>> = {},
  at?: string
) => {
  const file = openOperationWorld({
    off: ["field"],
    ...(at === undefined ? {} : { at }),
  });
  const categories = createRecordRepository(file.context, CATEGORY, {
    prefix: PREFIX,
    undo: file.undo,
  });
  const ops: Record<string, (input?: unknown) => unknown> = {
    ...recordOps(categories),
    ...settingsOps(file.world, { settings: file.settings }),
    "clock.now": () => file.clock.now(),
    nothing: () => null,
  };
  const sample = sampleOps<Extra>(file.world, {
    data: file.data,
    script,
    ops,
    registry: file.registry,
    clock: file.clock,
    undo: file.undo,
    extra: { stageSet: "standart" },
    ...options,
  });
  const names = () =>
    categories.list({}).rows.map((row) => (row as { name: string }).name);
  return { ...file, ops, sample, names };
};

describe("sampleOps", () => {
  test("should load once, mark every row it wrote and remove exactly those", () => {
    const cleared: ClearedSample[] = [];
    const moments: string[] = [];
    const file = open(
      (call, { today, stageSet, on, has }) => {
        expect([today, stageSet, has("field"), has("shop")]).toEqual([
          "2026-12-14",
          "standart",
          false,
          true,
        ]);
        on("2026-11-01", () => moments.push(call<string>("clock.now")));
        on(
          "2026-11-02",
          () => moments.push(call<string>("clock.now")),
          "14:30"
        );
        moments.push(call<string>("clock.now"));
        expect(call("nothing")).toBeNull();
        expect(
          call<{ row: { code: string } }>("category:save", { name: "Örnek" })
        ).toMatchObject({ ok: true, row: { code: "K001" } });
        expect(
          call("core.settings.save", { key: "sector.demo.ready", value: true })
        ).toBe(1);
      },
      { afterClear: (sample) => cleared.push(sample) }
    );
    const { sample, names, ops, undo, db } = file;
    ops["category:save"]?.({ name: "Gerçek", code: "G-1" });
    // One record: the setting and the number series the script left are marked, not counted.
    expect(valueOf(sample["sample.load"]?.())).toEqual({ rows: 1 });
    expect(
      db
        .prepare(
          "SELECT table_name AS name FROM data_sample ORDER BY table_name"
        )
        .all()
    ).toEqual([
      { name: "data_sequence" },
      { name: "shop_setting" },
      { name: "test_category" },
    ]);
    expect(moments.map((moment) => moment.slice(0, 16))).toEqual([
      "2026-11-01T06:00",
      "2026-11-02T11:30",
      "2026-12-14T09:00",
    ]);
    // No step of the script's own is left for "Geri al".
    expect(undo.steps()).toEqual([]);
    expect(valueOf(sample["sample.status"]?.())).toEqual({ rows: 1 });
    expect(sample["sample.load"]?.()).toMatchObject({
      code: "CONFLICT",
      details: { reason: "sampleLoaded" },
    });
    ops["category:save"]?.({ name: "Sonra", code: "G-2" });
    const [marked] = db
      .prepare(
        "SELECT row_id AS id FROM data_sample WHERE table_name = 'test_category'"
      )
      .all() as { id: string }[];
    expect(valueOf(sample["sample.clear"]?.())).toEqual({ rows: 1 });
    expect(cleared[0]?.rowIds("test_category")).toEqual([marked?.id]);
    expect(cleared[0]?.rowIds("test_product")).toEqual([]);
    expect(undo.steps()).toEqual([]);
    expect(names()).toEqual(["Gerçek", "Sonra"]);
    expect(valueOf(sample["sample.status"]?.())).toEqual({ rows: 0 });
    expect(file.context.journal.verify().ok).toBe(true);
  });

  test.each([
    ["00:10", "00:10"],
    ["02:30", "02:30"],
    ["08:59", "08:59"],
    ["13:00", "09:00"],
    ["23:50", "09:00"],
  ])(
    "should never date today's work ahead of a load at %s, nor lose its order",
    (loaded, written) => {
      const start = zonedTimeToInstant("2026-12-14", loaded, {
        timeZone: "Europe/Istanbul",
      });
      const local = (moment: string) =>
        instantToZonedTime(Date.parse(moment), {
          timeZone: "Europe/Istanbul",
        });
      const moments: string[] = [];
      const later: string[] = [];
      const file = open(
        (call, { on, today }) => {
          const write = () => moments.push(call<string>("clock.now"));
          const tick = (seconds: number) => {
            file.moveTo(new Date(start + seconds * 1000).toISOString());
          };
          on("2026-12-13", write);
          on(today, write);
          // The load goes on past the next minute, 08:59's past 09:00.
          tick(45);
          on(today, write);
          tick(90);
          on(today, write);
          write();
          on(today, () => later.push(call<string>("clock.now")), "23:55");
          on("2026-12-15", () => later.push(call<string>("clock.now")));
        },
        {},
        new Date(start).toISOString()
      );
      valueOf(file.sample["sample.load"]?.());
      expect(local(moments[0] as string)).toMatchObject({
        date: "2026-12-13",
        time: "09:00:00",
      });
      expect(local(moments[1] as string)).toMatchObject({
        date: "2026-12-14",
        time: `${written}:00`,
      });
      expect(moments).toEqual([...moments].sort());
      expect(new Set(moments.slice(0, 4)).size).toBe(4);
      expect(Date.parse(moments[3] as string)).toBeLessThanOrEqual(
        start + 90_000
      );
      // A time the script gives, and a day to come, are the script's own.
      expect(later.map((moment) => local(moment).time)).toEqual([
        "23:55:00",
        "09:00:00",
      ]);
    }
  );

  test("should take what was written for it since, and stay whole while a record leans on it", () => {
    const later: string[] = [];
    const { sample, names, ops, db } = open(
      (call) => call("category:save", { name: "Örnek" }),
      { alsoCleared: () => ({ test_category: later }) }
    );
    const save = (name: string): string =>
      (ops["category:save"]?.({ name }) as { row: { id: string } }).row.id;
    valueOf(sample["sample.load"]?.());
    later.push(save("Gece"));
    const mine = save("Gerçek");
    const [{ id }] = db
      .prepare(
        "SELECT row_id AS id FROM data_sample WHERE table_name = 'test_category'"
      )
      .all() as [{ id: string }];
    db.exec(
      "CREATE TABLE lean (id TEXT REFERENCES test_category (id) DEFERRABLE INITIALLY DEFERRED)"
    );
    db.prepare("INSERT INTO lean VALUES (?)").run(id);
    expect(sample["sample.clear"]?.()).toMatchObject({
      code: "CONFLICT",
      details: { reason: "sampleUsed" },
    });
    expect(names()).toHaveLength(3);
    db.prepare("UPDATE lean SET id = ?").run(mine);
    expect(valueOf(sample["sample.clear"]?.())).toEqual({ rows: 1 });
    expect(names()).toEqual(["Gerçek"]);
    // Anything else is a fault, and is not said to be a record's.
    db.exec("DROP TABLE data_sample");
    expect(() => sample["sample.clear"]?.()).toThrow(/data_sample/);
  });

  test("should take the words of what goes out of the full-text index", () => {
    const rows = defineTable({
      name: "product_search_row",
      prefix: "product_",
      class: "auxiliary",
      columns: { rowid: { type: "integer" }, product_id: { type: "id" } },
      key: ["rowid"],
      description: "Numbers the index.",
    });
    const file = open((call) => call("index", "örnek"), {
      registry: createTableRegistry(rows),
    });
    file.db
      .exec(`CREATE TABLE product_search_row (rowid INTEGER PRIMARY KEY, product_id TEXT);
      CREATE VIRTUAL TABLE product_product_fts USING fts5 (text, content = '', contentless_delete = 1)`);
    file.ops["index"] = (word) => {
      const { lastInsertRowid } = file.db
        .prepare("INSERT INTO product_search_row (product_id) VALUES (?)")
        .run(newId());
      file.db
        .prepare("INSERT INTO product_product_fts (rowid, text) VALUES (?, ?)")
        .run(lastInsertRowid, word as string);
      return null;
    };
    file.ops["index"]("benim");
    const found = (word: string) =>
      file.db
        .prepare(
          "SELECT rowid FROM product_product_fts WHERE product_product_fts MATCH ?"
        )
        .all(word).length;
    valueOf(file.sample["sample.load"]?.());
    expect([found("örnek"), found("benim")]).toEqual([1, 1]);
    valueOf(file.sample["sample.clear"]?.());
    expect([found("örnek"), found("benim")]).toEqual([0, 1]);
  });

  test("should leave nothing behind when an operation refuses", () => {
    const { sample, names, undo, ops } = open((call) => {
      call("category:save", { name: "Örnek" });
      call("category:save", { name: "" });
    });
    ops["category:save"]?.({ name: "Gerçek" });
    expect(sample["sample.load"]?.()).toMatchObject({
      code: "BLOCKED",
      // The reason is said, not only that it failed.
      message: expect.stringMatching(
        /^Örnek veri yüklenemedi; hiçbir satır eklenmedi\. \S.+/
      ) as string,
      details: {
        reason: "sampleRefused",
        channel: "category:save",
        code: "INVALID",
      },
    });
    expect(names()).toEqual(["Gerçek"]);
    // The script's steps left with its writes; the user's own before it can be taken back.
    expect(undo.steps()).toHaveLength(1);
    undo.undo();
    expect(names()).toEqual([]);
    expect(valueOf(sample["sample.clear"]?.())).toEqual({ rows: 0 });
  });

  test("should fail on an operation the engine does not have", () => {
    const { sample } = open((call) => {
      call("yok");
    });
    expect(() => sample["sample.load"]?.()).toThrow(
      'sampleOps: no operation "yok"'
    );
  });
});

describe("createCompanyClock", () => {
  test("should give the company's day, not the computer's, and put a moved moment back", () => {
    const { clock, moveTo } = openOperationWorld();
    moveTo("2026-12-14T22:30:00.000Z");
    expect(clock.today()).toBe("2026-12-15");
    expect(clock.now()).toMatch(/^2026-12-14T22:30:00/);
    const inner = clock.shifted(-86_400_000, () => {
      const nested = clock.at("2026-01-05", "08:00", () => clock.today());
      return [nested, clock.today(), clock.offset()];
    });
    expect(inner).toEqual(["2026-01-05", "2026-12-14", -86_400_000]);
    expect(() =>
      clock.shifted(5, () => {
        throw new Error("dur");
      })
    ).toThrow("dur");
    expect(clock.offset()).toBe(0);
  });
});

describe("createDailyCounter", () => {
  test("should start again at 1 on the company's next day and keep the day before", () => {
    const { data, clock, moveTo, context } = openOperationWorld({
      at: "2026-12-14T20:00:00.000Z",
    });
    const counter = createDailyCounter(data, {
      key: "practice.queue",
      today: clock.today,
      prefix: "A",
      width: 3,
    });
    expect(counter.last()).toBe(0);
    expect(counter.next()).toEqual({
      day: "2026-12-14",
      value: 1,
      text: "A001",
    });
    expect(counter.next().text).toBe("A002");
    // A write that fails gives its number back.
    expect(() =>
      context.transaction(() => {
        counter.next();
        throw new Error("dur");
      })
    ).toThrow("dur");
    // Midnight in Istanbul is 21:00 UTC.
    moveTo("2026-12-14T21:00:00.000Z");
    expect(counter.next()).toMatchObject({ day: "2026-12-15", value: 1 });
    expect([counter.last("2026-12-14"), counter.last()]).toEqual([2, 1]);
  });

  test("should start a sample's day again once the sample is gone, never a real one's", () => {
    const { data, clock } = openOperationWorld();
    const counter = createDailyCounter(data, {
      key: "till",
      today: clock.today,
    });
    counter.next();
    markSample(data, "data_sequence", ["till.2026-12-14"]);
    expect(counter.next().value).toBe(2);
  });

  test("should refuse a key the series does not take, at the start", () => {
    const { data, clock } = openOperationWorld();
    expect(() =>
      createDailyCounter(data, { key: "Sıra", today: clock.today })
    ).toThrow(TypeError);
  });
});
