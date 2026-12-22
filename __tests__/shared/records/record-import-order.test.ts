import { newId } from "@handijitcom/data";

import { describe, expect, test } from "vitest";

import { defineRecord, recordImportCore } from "../../../lib/index";

/** A measure that may stand under another one of its own file. */
const MEASURE = defineRecord({
  id: "measure",
  module: "forms",
  class: "main",
  terms: { one: "measure", many: "measure.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true, search: true },
    parent: {
      kind: "ref",
      label: "Üst ölçüm",
      record: "measure",
      display: "code",
    },
  },
  title: "code",
  list: {
    columns: [{ field: "code" }],
    defaultSort: { field: "code", direction: "asc" },
  },
  import: { key: "code" },
});

const run = (rows: [string, string][]) => {
  let kept: { id: string; code: string; parent: unknown }[] = [];
  const core = recordImportCore<{ id: number }>({
    record: MEASURE,
    transaction: (work) => {
      const before = kept;
      kept = [...kept];
      try {
        return work();
      } catch (error) {
        kept = before;
        throw error;
      }
    },
    owner: "test",
    refFinder: () => {
      // Read once, as the table's own finder is.
      const known = new Map(kept.map(({ code, id }) => [code, id]));
      return (text) => known.get(text) ?? null;
    },
    existing: (_, value) => {
      const found = kept.find(({ code }) => code === value);
      return found === undefined ? null : { id: found.id, version: 1 };
    },
    write: (row, _, values) => {
      const id = newId();
      kept.push({ id, code: String(values.code), parent: values.parent });
      return { id, step: { id: row } };
    },
    takeBack: () => ({ done: 1, skipped: [] }),
  });
  return core.preview({
    fileName: "olcum.csv",
    mapping: { code: 0, parent: 1 },
    rows,
  });
};

describe("record import: the order of a file", () => {
  // Guard: a program's own export, sorted by code, was refused where a row named a later one.
  test("should not matter to a row that names one further down", () => {
    const report = run([
      ["A", "B"],
      ["B", "C"],
      ["C", ""],
      ["D", "A"],
    ]);
    expect(report).toMatchObject({ createCount: 4, errorCount: 0 });
    expect(report.rows.map(({ row, action }) => [row, action])).toEqual([
      [2, "create"],
      [3, "create"],
      [4, "create"],
      [5, "create"],
    ]);
  });

  test("should still refuse a circle, a name that is nowhere and a repeated key", () => {
    const report = run([
      ["A", "B"],
      ["B", "A"],
      ["C", "YOK"],
      ["D", ""],
      ["D", ""],
    ]);
    expect(report).toMatchObject({ createCount: 1, errorCount: 4 });
    expect(report.rows.map(({ issues }) => issues.length)).toEqual([
      1, 1, 1, 0, 1,
    ]);
    expect(report.rows[4]?.issues[0]?.field).toBe("code");
  });
});

/** A device under a group of another record's list. */
const DEVICE = defineRecord({
  id: "device",
  module: "forms",
  class: "main",
  terms: { one: "device", many: "device.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true, search: true },
    group: { kind: "ref", label: "Grup", record: "group", display: "name" },
  },
  title: "code",
  list: {
    columns: [{ field: "code" }],
    defaultSort: { field: "code", direction: "asc" },
  },
  import: { key: "code" },
});

test("a reference found once in a run is not looked for again; one not found is", () => {
  const asked: string[] = [];
  const scales = newId();
  const core = recordImportCore<{ id: number }>({
    record: DEVICE,
    transaction: (work) => work(),
    owner: "test",
    refFinder: () => (text) => {
      asked.push(text);
      return text === "Terazi" ? scales : null;
    },
    existing: () => null,
    write: (row) => ({ id: newId(), step: { id: row } }),
    takeBack: () => ({ done: 1, skipped: [] }),
  });
  const request = {
    fileName: "cihaz.csv",
    mapping: { code: 0, group: 1 },
    rows: [
      ["A", "Terazi"],
      ["B", "Terazi"],
      ["C", "Yok"],
      ["D", "Terazi"],
    ],
  };
  expect(core.preview(request)).toMatchObject({
    createCount: 3,
    errorCount: 1,
  });
  expect(asked.filter((text) => text === "Terazi")).toHaveLength(1);
  expect(asked.filter((text) => text === "Yok").length).toBeGreaterThan(0);
  // Each run reads anew.
  core.preview(request);
  expect(asked.filter((text) => text === "Terazi")).toHaveLength(2);
});
