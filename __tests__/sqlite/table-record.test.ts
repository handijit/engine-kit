import { uniqueKey } from "@handijitcom/data";
import { openDatabase } from "@handijitcom/data/node";
import { sortKeyTr } from "@handijitcom/tr";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  column,
  createEngineContext,
  defineSchema,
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
