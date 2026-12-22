import { describe, expect, test } from "vitest";

import {
  allOf,
  fieldOf,
  flagClause,
  inClause,
  readPage,
  searchClause,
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
