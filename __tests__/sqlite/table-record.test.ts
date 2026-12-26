import type { DatabaseSync } from "node:sqlite";

import { uniqueKey } from "@handijitcom/data";
import { openDatabase } from "@handijitcom/data/node";
import { sortKeyTr } from "@handijitcom/tr";
import type { RecordServiceQuery } from "../../lib/index";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  column,
  createEngineContext,
  defineSchema,
  inClause,
  migrateModules,
  rangeClause,
  replaceChildren,
  tableRecord,
} from "../../lib/sqlite";
import type { EngineContext, TableRecordSpec } from "../../lib/sqlite";

const SCHEMA = defineSchema("shop_", {
  client: {
    columns: {
      name: column.required,
      name_sort: column.sortText,
      code: column.text,
      code_key: column.key("code"),
      active: column.flag(true),
      visits: column.whole("$ >= 0", 0),
    },
    search: ["name"],
  },
  step: {
    columns: {
      client_id: column.ref("shop_client"),
      kind: column.text,
      minutes: column.whole(),
    },
  },
});

let data: EngineContext["data"];
let file: { function: DatabaseSync["function"] };
const service = (more: Partial<TableRecordSpec> = {}) =>
  tableRecord(data, {
    table: SCHEMA.table.client,
    select: "t.name AS name, t.code AS code, t.active AS active, t.visits",
    booleans: ["active"],
    sorts: { visits: "t.visits" },
    filters: { active: "t.active", visits: (v) => rangeClause("t.visits", v) },
    keys: { code: "code_key" },
    write: ({ value }) => ({
      name: value("name"),
      name_sort: sortKeyTr(value("name") as string),
      code: value("code"),
      code_key: uniqueKey(value("code") as string),
      active: value("active"),
      visits: value("visits"),
    }),
    ...more,
  });
const QUERY = {
  search: "",
  filters: {},
  sort: { field: "name", direction: "asc" as const },
  offset: 0,
  limit: 10,
};
const add = (
  owner: ReturnType<typeof service>,
  name: string,
  visits: number,
  active = true
): string =>
  owner.save(
    { id: null, version: null, values: { name, code: name, visits, active } },
    null
  );

beforeEach(() => {
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "shop",
        up: (raw) => {
          file = raw as unknown as typeof file;
          migrateModules(raw, []);
          raw.exec(SCHEMA.sql);
        },
      },
    ],
  });
  ({ data } = createEngineContext(db.connection, {
    transaction: db.transaction,
  }));
});

describe("tableRecord", () => {
  test("should list by search, filter and order, a yes or no read as one", () => {
    const owner = service();
    add(owner, "Çınar", 5);
    add(owner, "Ada", 1, false);
    add(owner, "Deniz", 9);
    const names = (query: object): unknown[] =>
      owner.list({ ...QUERY, ...query }).rows.map(({ name }) => name);
    expect(names({})).toEqual(["Ada", "Çınar", "Deniz"]);
    expect(names({ sort: { field: "name", direction: "desc" } })).toEqual([
      "Deniz",
      "Çınar",
      "Ada",
    ]);
    expect(names({ sort: { field: "visits", direction: "desc" } })).toEqual([
      "Deniz",
      "Çınar",
      "Ada",
    ]);
    expect(names({ search: "cin" })).toEqual(["Çınar"]);
    expect(names({ filters: { active: false } })).toEqual(["Ada"]);
    expect(names({ filters: { visits: { from: 5 } } })).toEqual([
      "Çınar",
      "Deniz",
    ]);
    expect(names({ filters: { visits: { from: null, to: 5 } } })).toEqual([
      "Ada",
      "Çınar",
    ]);
    expect(names({ filters: { visits: {} } })).toHaveLength(3);
    expect(owner.list({ ...QUERY, limit: 1 })).toMatchObject({
      total: 3,
      rows: [{ name: "Ada", active: false }],
    });
    expect(owner.list({ ...QUERY, limit: 1, countLimit: 2 })).toMatchObject({
      total: 2,
      isTotalCapped: true,
    });
  });

  test("should order by a first term with a direction or a comma of its own", () => {
    const names = (name: string, direction: "asc" | "desc"): unknown[] => {
      const owner = service({ name });
      return owner
        .list({ ...QUERY, sort: { field: "code", direction } })
        .rows.map((row) => row.name);
    };
    const owner = service();
    add(owner, "Çınar", 5);
    add(owner, "Ada", 5);
    add(owner, "Deniz", 9);
    const newest = "t.visits DESC, t.name_sort";
    expect(names(newest, "asc")).toEqual(["Deniz", "Ada", "Çınar"]);
    expect(names(newest, "desc")).toEqual(["Deniz", "Ada", "Çınar"]);
    expect(names("t.visits asc, t.name_sort", "desc")).toEqual([
      "Ada",
      "Çınar",
      "Deniz",
    ]);
    const either = "coalesce(t.visits, 0), t.name_sort";
    expect(names(either, "desc")).toEqual(["Deniz", "Ada", "Çınar"]);
    expect(names(either, "asc")).toEqual(["Ada", "Çınar", "Deniz"]);
  });

  test("should save, find by an indexed key, remove and bring back", () => {
    const saved = vi.fn();
    const removed = vi.fn();
    const owner = service({ saved, removed, read: () => ({ steps: 2 }) });
    const id = add(owner, "Ada", 1);
    const row = owner.get(id);
    expect(row).toMatchObject({ name: "Ada", steps: 2, active: true });
    expect(saved).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ previous: null })
    );
    expect(owner.find("code", "ADA")).toEqual([id]);
    expect(owner.find("name", "Ada")).toBeUndefined();
    owner.save({ id, version: 1, values: { visits: 4 } }, row);
    expect(owner.get(id)).toMatchObject({ name: "Ada", visits: 4, version: 2 });
    owner.remove({ id, version: 2 }, owner.get(id) as never);
    expect(removed).toHaveBeenCalledTimes(1);
    expect(owner.get(id)).toBeNull();
    expect(owner.restore({ id, version: 3 })).toMatchObject({ name: "Ada" });
  });

  test("should keep a record its owner says is in use, and read a changing select each time", () => {
    let word = "'one'";
    const owner = service({
      select: () => `t.name AS name, ${word} AS word`,
      booleans: [],
      where: "t.visits > 0",
      canRemove: () => {
        throw new Error("in use");
      },
    });
    const id = add(owner, "Ada", 1);
    expect(add(owner, "Hidden", 0)).toBeTruthy();
    expect(owner.list(QUERY).rows).toMatchObject([{ word: "one" }]);
    word = "'two'";
    expect(owner.get(id)).toMatchObject({ word: "two" });
    expect(() =>
      owner.remove({ id, version: 1 }, owner.get(id) as never)
    ).toThrow("in use");
    expect(owner.get(id)).not.toBeNull();
    // Removed with nothing beside it, as most records are.
    const plain = service();
    plain.remove({ id, version: 1 }, plain.get(id) as never);
    expect(plain.get(id)).toBeNull();
  });
});

describe("a page of tableRecord", () => {
  // A page longer than a thousand rows is read in one statement, a shorter one is found by its ids
  // first: every short page has to be a part of the long one.
  const LONG = 5_000;
  const states = "CASE WHEN t.visits > 5 THEN 'often' ELSE 'seldom' END";
  const computed = (more: Partial<TableRecordSpec> = {}) =>
    service({
      select: `t.name AS name, t.active AS active, t.visits, -- a comma, and AS remark
        ${states} AS state, ', AS state' AS words, /* ( */ (SELECT COUNT(*) FROM shop_step s
          WHERE s.client_id = t.id) AS "steps", max(t.visits, 3) + 1 AS "at least", (t.visits * 2)`,
      filters: {
        active: "t.active",
        state: (value) => inClause(`(${states})`, value),
        steps: (value) =>
          rangeClause(
            "(SELECT COUNT(*) FROM shop_step s WHERE s.client_id = t.id)",
            value
          ),
        // By the column's own name: the count of a longer list does not know it.
        named: (value) => inClause("state", value),
      },
      sorts: { state: "state", steps: "steps", visits: "t.visits" },
      ...more,
    });
  const fill = (owner: ReturnType<typeof service>, count: number): void => {
    for (let n = 0; n < count; n += 1) {
      const client = add(owner, `N${String((n * 7) % 13)}`, n % 11, n % 3 > 0);
      replaceChildren(
        data,
        SCHEMA.table.step,
        { client_id: client },
        ["kind"],
        Array.from({ length: n % 4 }, (_, kind) => ({
          kind: String(kind),
          minutes: kind,
        }))
      );
    }
  };

  test("should be the same part of the whole list by every filter, order and page", () => {
    const owner = computed();
    fill(owner, 60);
    let pages = 0;
    const asked: RecordServiceQuery["filters"][] = [
      {},
      { active: true },
      { state: ["often"] },
      { state: ["often", "seldom"], active: false },
      { steps: { from: 2 } },
      { state: ["never"] },
    ];
    for (const filters of asked)
      for (const field of ["name", "state", "steps", "visits"])
        for (const direction of ["asc", "desc"] as const)
          for (const search of ["", "n1"]) {
            const query = { search, filters, sort: { field, direction } };
            const whole = owner.list({ ...query, offset: 0, limit: LONG });
            for (const [offset, limit] of [
              [0, 1],
              [0, 7],
              [5, 10],
              [40, 100],
              [500, 10],
            ] as const) {
              pages += 1;
              expect(owner.list({ ...query, offset, limit })).toEqual({
                ...whole,
                rows: whole.rows.slice(offset, offset + limit),
              });
            }
          }
    expect(pages).toBe(480);
    const named = { ...QUERY, filters: { named: ["often"] } };
    const often = owner.list({ ...named, limit: LONG });
    expect(often.rows.length).toBeGreaterThan(10);
    expect(owner.list({ ...named, limit: 100 })).toEqual(often);
  });

  test("should work out a column for the rows it shows, and all of them only when it is asked by", () => {
    const seen = vi.fn((value: unknown) => value as number);
    file.function("seen", (value) => seen(value));
    const owner = computed({
      select: "t.name AS name, t.active AS active, seen(t.visits) AS costly",
      sorts: { costly: "costly" },
      filters: {},
    });
    fill(owner, 40);
    seen.mockClear();
    expect(owner.list({ ...QUERY, limit: 5 }).rows).toHaveLength(5);
    expect(seen).toHaveBeenCalledTimes(5);
    seen.mockClear();
    owner.list({
      ...QUERY,
      limit: 5,
      sort: { field: "costly", direction: "asc" },
    });
    expect(seen).toHaveBeenCalledTimes(45);
  });

  test("should repeat a row its join repeats, as in one reading", () => {
    const owner = computed({
      select: "t.name AS name, t.active AS active, s.kind AS kind",
      joins: "JOIN shop_step s ON s.client_id = t.id",
      name: "t.name_sort, s.kind",
      filters: {},
      sorts: {},
    });
    fill(owner, 12);
    const whole = owner.list({ ...QUERY, limit: LONG });
    expect(whole.rows).toHaveLength(18);
    for (const limit of [1, 4, 18])
      for (const offset of [0, 1, 5])
        expect(owner.list({ ...QUERY, limit, offset })).toEqual({
          ...whole,
          rows: whole.rows.slice(offset, offset + limit),
        });
  });
});

test("replaceChildren should keep the id of a row whose key stays", () => {
  const client = add(service(), "Ada", 1);
  const put = (rows: { kind: string; minutes: number }[]): string[] =>
    replaceChildren(
      data,
      SCHEMA.table.step,
      { client_id: client },
      ["kind"],
      rows
    );
  const [wash, cut] = put([
    { kind: "wash", minutes: 10 },
    { kind: "cut", minutes: 30 },
  ]);
  const next = put([
    { kind: "cut", minutes: 45 },
    { kind: "dry", minutes: 5 },
  ]);
  expect(next[0]).toBe(cut);
  expect(next).not.toContain(wash);
  expect(
    data.db
      .prepare(
        "SELECT kind, minutes FROM shop_step WHERE deleted_at IS NULL ORDER BY minutes"
      )
      .all()
      .map((row) => ({ ...(row as object) }))
  ).toEqual([
    { kind: "dry", minutes: 5 },
    { kind: "cut", minutes: 45 },
  ]);
});
