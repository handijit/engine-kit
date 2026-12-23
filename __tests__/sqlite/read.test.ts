import { DatabaseSync } from "node:sqlite";

import { describe, expect, test } from "vitest";

import {
  allOf,
  fieldOf,
  flagClause,
  hasWord,
  inClause,
  readPage,
  searchClause,
  searchOver,
  textOf,
} from "../../lib/sqlite";
import { openRecordWorld } from "../support/records";

describe("read helpers", () => {
  test("should page a search with its count, each word starting a word of the row", () => {
    const { categories, context } = openRecordWorld();
    for (const name of ["Süt Ürünleri", "Kuru Gıda", "Sütlü Tatlı", "Bütün"])
      categories.save({ name });
    const page = (search: string, codes?: unknown, limit = 10) =>
      readPage<{ name: string; tag: string }>(context.db, {
        select: "c.name AS name, ? AS tag",
        selectParams: ["x"],
        from: "test_category c",
        where: allOf([
          searchClause("c.search", search),
          inClause("c.code", codes),
        ]),
        orderBy: "c.code",
        offset: 0,
        limit,
      });
    expect(page("SÜT")).toEqual({
      total: 2,
      rows: [
        { name: "Süt Ürünleri", tag: "x" },
        { name: "Sütlü Tatlı", tag: "x" },
      ],
    });
    expect(page("ürün süt").total).toBe(1);
    expect(page("", ["K002", 5]).rows).toEqual([
      { name: "Kuru Gıda", tag: "x" },
    ]);
    // No clause at all reads every row.
    expect(page("", [], 1)).toMatchObject({ total: 4, rows: [{}] });
    expect(
      readPage(context.db, {
        select: "code",
        from: "test_category",
        where: { sql: "", params: [] },
        orderBy: "code",
        offset: 3,
        limit: 5,
      }).rows
    ).toEqual([{ code: "K004" }]);
  });
});

describe("a phone in a search", () => {
  const found = (search: string, texts: readonly string[]): string[] => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE card (search TEXT)");
    const insert = db.prepare("INSERT INTO card VALUES (?)");
    for (const text of texts) insert.run(text);
    const { params, sql } = searchClause("search", search);
    return (
      db.prepare(`SELECT search FROM card WHERE ${sql}`).all(...params) as {
        search: string;
      }[]
    ).map((row) => row.search);
  };
  const AYSE = "ayse yilmaz 905325551234 kadikoy";
  const CAN = "can demir 902125559876";
  const PAPER = "sft20260001234 2026 5 1234567";
  const all = [AYSE, CAN, PAPER];

  test.each([
    "0532 555 12 34",
    "532 555 12 34",
    "05325551234",
    "5325551234",
    "+90 532 555 12 34",
    "0090 532 555 12 34",
    "(0532) 555-12-34",
    "905325551234",
    "0532",
    "0532 555",
    "532555",
    "5551234",
    "555 12 34",
    "12 34",
    "ayşe 0532 555 12 34",
    "0532 555 kadıköy",
  ])("%s finds the card however it is written", (search) => {
    expect(found(search, all)).toEqual([AYSE]);
  });

  test("the last four digits find the card, and still what they found before", () => {
    expect(found("1234", all)).toEqual([AYSE, PAPER]);
    expect(found("9876", all)).toEqual([CAN]);
  });

  test.each([
    // [search, what it finds]: a year, a paper's number, a barcode, a phone of nobody.
    ["2026", [PAPER]],
    ["sft2026000", [PAPER]],
    ["5", [PAPER]],
    ["123", [PAPER]],
    ["12345", [PAPER]],
    ["8690000012345", []],
    ["0533 555 12 34", []],
    ["mehmet 0532 555 12 34", []],
    ["555123", []],
  ] as const)("%s reads as no phone it is not", (search, rows) => {
    expect(found(search, all)).toEqual(rows);
  });
});

describe("a search over several places", () => {
  test("each word in any of them, a phone in the card behind the row", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE card (id INTEGER PRIMARY KEY, search TEXT);
      CREATE TABLE room (search TEXT, card INTEGER);
      INSERT INTO card VALUES (1, 'ayse yilmaz 905325551234'), (2, 'can demir 902125559876');
      INSERT INTO room VALUES ('oda 101', 1), ('oda 102', 2);`);
    const found = (search: string): unknown => {
      const { params, sql } = searchOver(
        [
          hasWord("r.search"),
          `r.card IN (SELECT id FROM card WHERE ${hasWord("search")})`,
        ],
        search
      );
      return db
        .prepare(
          `SELECT r.search AS room FROM room r WHERE ${sql === "" ? "1" : sql}`
        )
        .all(...params)
        .map((row) => row["room"]);
    };
    expect(found("ayşe 101")).toEqual(["oda 101"]);
    expect(found("ayşe 102")).toEqual([]);
    expect(found("0212 555 98 76")).toEqual(["oda 102"]);
    expect(found("oda 1234")).toEqual(["oda 101"]);
    expect(found("")).toEqual(["oda 101", "oda 102"]);
  });
});

describe("readPage's count", () => {
  const open = (rows: number) => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE sale (id INTEGER PRIMARY KEY, customer INTEGER, amount INTEGER);
      CREATE TABLE customer (id INTEGER PRIMARY KEY, city INTEGER, name TEXT);
      CREATE TABLE city (id INTEGER PRIMARY KEY, name TEXT);
      CREATE TABLE line (id INTEGER PRIMARY KEY, sale INTEGER);
      CREATE INDEX line_sale ON line (sale);`);
    for (let id = 1; id <= rows; id += 1) {
      // The last customers are of no city, the last sales of no customer.
      db.prepare("INSERT INTO customer VALUES (?, ?, ?)").run(
        id,
        id % 4,
        `Müşteri ${String(id)}`
      );
      db.prepare("INSERT INTO sale VALUES (?, ?, ?)").run(id, id + 3, id * 10);
      // Two lines to an even sale, none to an odd one.
      if (id % 2 === 0)
        db.prepare("INSERT INTO line (sale) VALUES (?), (?)").run(id, id);
    }
    db.exec("INSERT INTO city VALUES (1, 'Ankara'), (2, 'İzmir')");
    const asked: string[] = [];
    const watched = {
      prepare: (sql: string) => {
        asked.push(sql);
        return db.prepare(sql);
      },
    } as unknown as Parameters<typeof readPage>[0];
    const count = (from: string, sql = "", params: number[] = []): number =>
      readPage(watched, {
        select: "s.id AS id",
        from,
        where: { sql, params },
        orderBy: "s.id",
        offset: 0,
        limit: 1,
      }).total;
    const plain = (from: string, sql = "1 = 1", params: number[] = []) =>
      db
        .prepare(`SELECT COUNT(*) AS count FROM ${from} WHERE ${sql}`)
        .get(...params)?.["count"];
    /** The tables the last count read. */
    const plan = (...params: number[]): string =>
      db
        .prepare(`EXPLAIN QUERY PLAN ${asked.at(-1) as string}`)
        .all(...params)
        .map((row) => row["detail"])
        .join("\n");
    return { count, plain, plan };
  };
  const JOINED = `sale s LEFT JOIN customer c ON c.id = s.customer
    LEFT JOIN city y ON y.id = c.city`;
  const LINES = "sale s LEFT JOIN line l ON l.sale = s.id";

  test.each([0, 20])("should be the plain count's, of %i rows", (rows) => {
    const { count, plain } = open(rows);
    for (const from of [
      "sale s",
      JOINED,
      LINES,
      "sale s JOIN line l ON l.sale = s.id",
    ]) {
      expect(count(from)).toBe(plain(from));
      expect(count(from, "s.amount > ?", [70])).toBe(
        plain(from, "s.amount > ?", [70])
      );
    }
    expect(count(JOINED, "y.name IS NULL")).toBe(
      plain(JOINED, "y.name IS NULL")
    );
    // A join that multiplies the rows is counted with them.
    expect(count(LINES)).toBe(rows * 1.5);
  });

  test("should read no LEFT JOIN the clause does not use", () => {
    const { count, plan } = open(20);
    count(JOINED);
    expect(plan()).toMatch(/SCAN s\b/u);
    expect(plan()).not.toMatch(/\b[cy]\b/u);
    count(JOINED, "c.city = ?", [1]);
    expect(plan(1)).toMatch(/SEARCH c\b/u);
    expect(plan(1)).not.toMatch(/\by\b/u);
  });
});

test("flagClause should take a yes or no, or a list of values", () => {
  expect(flagClause("c.on", true)).toEqual({ sql: "c.on = 1", params: [] });
  expect(flagClause("c.on", false)).toEqual({ sql: "c.on = 0", params: [] });
  expect(flagClause("c.kind", ["a", "b"])).toEqual({
    sql: "c.kind IN (?, ?)",
    params: ["a", "b"],
  });
  expect(flagClause("c.on", undefined).sql).toBe("");
});

describe("value helpers", () => {
  test("should read a save's field, else the stored one, else none", () => {
    const row = { id: "1", version: 1, name: "Eski", note: "Not" };
    const field = fieldOf({ name: null }, row);
    expect([field("name"), field("note"), field("yok")]).toEqual([
      null,
      "Not",
      null,
    ]);
    expect(fieldOf({}, null)("name")).toBeNull();
    expect([textOf("a"), textOf(5), textOf(null)]).toEqual(["a", "", ""]);
  });
});

describe("readPage's limited count", () => {
  const { categories, context } = openRecordWorld();
  for (let index = 0; index < 7; index += 1)
    categories.save({ name: `Süt ${String(index)}` });
  const page = (offset: number, limit: number, countLimit?: number) => {
    const { rows, ...counted } = readPage(context.db, {
      select: "c.code AS code",
      from: "test_category c",
      where: searchClause("c.search", "süt"),
      orderBy: "c.code",
      offset,
      limit,
      ...(countLimit === undefined ? {} : { countLimit }),
    });
    return { ...counted, shown: rows.length };
  };

  test("should stop one past the limit and say so, and be exact up to it", () => {
    expect(page(0, 2, 6)).toEqual({ total: 6, isTotalCapped: true, shown: 2 });
    expect(page(0, 2, 7)).toEqual({ total: 7, shown: 2 });
    expect(page(0, 2)).toEqual({ total: 7, shown: 2 });
  });

  test("should know the count of a list that ends on its page, whatever the limit", () => {
    expect(page(0, 10, 3)).toEqual({ total: 7, shown: 7 });
    expect(page(5, 5, 3)).toEqual({ total: 7, shown: 2 });
    // Past the end nothing on the page says how many there are.
    expect(page(9, 5)).toEqual({ total: 7, shown: 0 });
  });
});
