import { describe, expect, test } from "vitest";

import {
  checkRecordQuery,
  ENGINE_KIT_TEXTS,
  recordSchemas,
} from "../../../lib/index";
import type { StandardSchema } from "../../../lib/index";
import { CATEGORY, PRODUCT } from "../../support/records";

const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";
const OTHER = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c72";
const INVALID = ENGINE_KIT_TEXTS.invalidInput;

/** What a schema answers, its issues as `path: message`. */
const check = (schema: StandardSchema, value: unknown) => {
  const result = schema["~standard"].validate(value) as
    | { value: unknown }
    | { issues: { message: string; path?: PropertyKey[] }[] };
  return "value" in result
    ? { value: result.value }
    : { issues: result.issues.map((issue) => (issue.path ?? []).join(".")) };
};

describe("checkRecordQuery", () => {
  test("should fill a query's defaults from the record", () => {
    expect(checkRecordQuery(PRODUCT, undefined)).toEqual({
      query: {
        search: "",
        filters: {},
        sort: { field: "code", direction: "asc" },
        cursor: null,
        limit: 50,
        deleted: "exclude",
      },
    });
    expect(checkRecordQuery(CATEGORY, null)).toMatchObject({
      query: { limit: 100 },
    });
  });

  test("should take every filter's value by its kind", () => {
    const query = {
      search: "su",
      filters: {
        kind: ["goods", "service"],
        active: false,
        category: [ID],
        price: { from: 0, to: null },
        expiry: { from: "2026-01-01", to: undefined },
      },
      sort: { field: "name", direction: "desc" },
      cursor: "x",
      limit: 1000,
      deleted: "only",
    };
    expect(checkRecordQuery(PRODUCT, query)).toEqual({ query });
  });

  test.each([
    ["not an object", "x", [""]],
    ["an unknown part", { page: 2 }, ["page"]],
    ["a search", { search: "x".repeat(201) }, ["search"]],
    ["filters", { filters: [] }, ["filters"]],
    ["an unknown filter", { filters: { colour: ["red"] } }, ["filters.colour"]],
    ["an option", { filters: { kind: ["other"] } }, ["filters.kind"]],
    ["a choice list", { filters: { kind: "goods" } }, ["filters.kind"]],
    ["an id", { filters: { category: ["x"] } }, ["filters.category"]],
    [
      "too many ids",
      { filters: { category: Array(1001).fill(ID) } },
      ["filters.category"],
    ],
    ["a boolean", { filters: { active: 1 } }, ["filters.active"]],
    ["a range", { filters: { price: 5 } }, ["filters.price"]],
    ["a range bound", { filters: { price: { from: 1.5 } } }, ["filters.price"]],
    ["a range part", { filters: { price: { min: 1 } } }, ["filters.price"]],
    [
      "a day bound",
      { filters: { expiry: { to: "01.01.2026" } } },
      ["filters.expiry"],
    ],
    ["a sort", { sort: { field: "barcode", direction: "asc" } }, ["sort"]],
    [
      "a sort direction",
      { sort: { field: "code", direction: "up" } },
      ["sort"],
    ],
    ["a sort of no field", { sort: { field: 1, direction: "asc" } }, ["sort"]],
    ["a sort that is not an object", { sort: "code" }, ["sort"]],
    ["a cursor", { cursor: 1 }, ["cursor"]],
    ["a limit", { limit: 1001 }, ["limit"]],
    ["a deleted", { deleted: "include" }, ["deleted"]],
  ])("should refuse %s", (_name, value, fields) => {
    const result = checkRecordQuery(PRODUCT, value);
    expect(
      "issues" in result && result.issues.map((issue) => issue.field)
    ).toEqual(fields);
  });
});

describe("recordSchemas", () => {
  const schemas = recordSchemas(PRODUCT);

  test("should check a save's input and answer it normalised", () => {
    expect(check(schemas.input, { code: " A ", name: "Ayran" })).toEqual({
      value: { code: "A", name: "Ayran", active: true, kind: "goods" },
    });
    expect(check(schemas.input, { id: ID, version: 3, price: 5 })).toEqual({
      value: { id: ID, version: 3, price: 5 },
    });
    expect(check(schemas.input, { name: "" })).toEqual({
      issues: ["code", "name"],
    });
    expect(check(schemas.input, null)).toEqual({ issues: [""] });
  });

  test("should check a query, an id, a version and a batch", () => {
    expect(check(schemas.query, {})).toMatchObject({ value: { limit: 50 } });
    expect(check(schemas.query, { limit: 0 })).toEqual({ issues: ["limit"] });
    expect(check(schemas.id, ID)).toEqual({ value: ID });
    expect(check(schemas.id, "x")).toEqual({ issues: [""] });
    expect(check(schemas.version, { id: ID, version: 1 })).toEqual({
      value: { id: ID, version: 1 },
    });
    expect(check(schemas.version, { id: ID, version: 0 })).toEqual({
      issues: [""],
    });
    expect(check(schemas.batchId, 3)).toEqual({ value: 3 });
    expect(check(schemas.batchId, 0)).toEqual({ issues: [""] });
  });

  test("should check bulk actions", () => {
    const items = [
      { id: ID, version: 1 },
      { id: OTHER, version: 2 },
    ];
    expect(check(schemas.bulkUpdate, { items, patch: { price: 5 } })).toEqual({
      value: { items, patch: { price: 5 } },
    });
    expect(check(schemas.bulkUpdate, null)).toEqual({ issues: [""] });
    expect(
      check(schemas.bulkUpdate, { items: [], patch: { price: 5 } })
    ).toEqual({ issues: ["items"] });
    expect(
      check(schemas.bulkUpdate, {
        items: Array(1001).fill(items[0]),
        patch: {},
      })
    ).toEqual({
      issues: ["items"],
    });
    expect(
      check(schemas.bulkUpdate, {
        items: [items[0], items[0], { id: "x" }],
        patch: {},
      })
    ).toEqual({
      issues: ["items.1", "items.2"],
    });
    expect(check(schemas.bulkUpdate, { items, patch: { name: "X" } })).toEqual({
      issues: ["patch.name"],
    });
    expect(check(schemas.bulkUpdate, { items, patch: null })).toEqual({
      issues: ["patch"],
    });
    expect(check(schemas.bulkUpdate, { items, patch: {} })).toEqual({
      issues: ["patch"],
    });
    expect(
      check(schemas.bulkUpdate, {
        items,
        patch: { id: ID, version: 1, price: 1 },
      })
    ).toEqual({
      issues: ["patch"],
    });
    expect(
      check(recordSchemas(CATEGORY).bulkUpdate, { items, patch: { name: "A" } })
    ).toEqual({
      issues: ["patch.name"],
    });
    expect(check(schemas.bulkRemove, { items })).toEqual({ value: { items } });
    expect(check(schemas.bulkRemove, { items: "x" })).toEqual({
      issues: ["items"],
    });
    expect(check(schemas.bulkRemove, 1)).toEqual({ issues: [""] });
  });

  test("should check an import request", () => {
    const request = {
      fileName: "u.csv",
      rows: [["A", 1, true, null]],
      mapping: { code: 0, name: null },
    };
    expect(check(schemas.importRequest, request)).toEqual({
      value: { ...request, firstRow: 2 },
    });
    expect(
      check(schemas.importRequest, { ...request, firstRow: 1, maxCreates: 0 })
    ).toEqual({
      value: { ...request, firstRow: 1, maxCreates: 0 },
    });
    for (const [change, field] of [
      [{ fileName: " " }, "fileName"],
      [{ rows: {} }, "rows"],
      [{ rows: [["a", {}]] }, "rows"],
      [{ rows: [[Number.NaN]] }, "rows"],
      [{ rows: ["a"] }, "rows"],
      [{ mapping: [] }, "mapping"],
      [{ mapping: { colour: 0 } }, "mapping.colour"],
      [{ mapping: { stock_value: 0 } }, "mapping.stock_value"],
      [{ mapping: { code: -1 } }, "mapping.code"],
      [{ mapping: { hasOwnProperty: 0 } }, "mapping.hasOwnProperty"],
      [{ firstRow: 0 }, "firstRow"],
      [{ maxCreates: -1 }, "maxCreates"],
    ] as const)
      expect(check(schemas.importRequest, { ...request, ...change })).toEqual({
        issues: [field],
      });
    expect(check(schemas.importRequest, "x")).toEqual({ issues: [""] });
  });

  test("should check a print request", () => {
    expect(check(schemas.print, { kind: "list" })).toEqual({
      value: { kind: "list" },
    });
    expect(
      check(schemas.print, { kind: "list", query: { search: "a" } })
    ).toMatchObject({
      value: { kind: "list", query: { search: "a", limit: 50 } },
    });
    expect(check(schemas.print, { kind: "list", query: { limit: 0 } })).toEqual(
      { issues: ["query"] }
    );
    expect(check(schemas.print, { kind: "detail", id: ID })).toEqual({
      value: { kind: "detail", id: ID },
    });
    expect(check(schemas.print, { kind: "detail", id: 1 })).toEqual({
      issues: ["id"],
    });
    expect(check(schemas.print, { kind: "label", ids: [ID] })).toEqual({
      value: { kind: "label", ids: [ID] },
    });
    expect(check(schemas.print, { kind: "label", ids: [] })).toEqual({
      issues: ["ids"],
    });
    expect(check(schemas.print, { kind: "label", ids: ["x"] })).toEqual({
      issues: ["ids"],
    });
    expect(check(schemas.print, { kind: "label", ids: "x" })).toEqual({
      issues: ["ids"],
    });
    expect(
      check(schemas.print, { kind: "label", ids: Array(1001).fill(ID) })
    ).toEqual({ issues: ["ids"] });
    expect(check(schemas.print, { kind: "card" })).toEqual({
      issues: ["kind"],
    });
    expect(check(schemas.print, null)).toEqual({ issues: [""] });
  });

  test("should be frozen Standard Schemas of the house vendor", () => {
    expect(Object.isFrozen(schemas)).toBe(true);
    expect(schemas.input["~standard"]).toMatchObject({
      version: 1,
      vendor: "handijit-engine-kit",
    });
    expect(check(recordSchemas(PRODUCT, { invalidInput: "x" }).id, 1)).toEqual({
      issues: [""],
    });
    expect(INVALID).toBeTruthy();
  });
});
