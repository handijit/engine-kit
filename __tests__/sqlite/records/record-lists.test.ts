import { isServiceError, newId } from "@handijitcom/data";
import { openDatabase } from "@handijitcom/data/node";
import { describe, expect, test } from "vitest";

import {
  checkRecordInput,
  checkRecordQuery,
  columnValues,
  defineRecord,
  ENGINE_KIT_TEXTS,
  exportKind,
  normalizeValue,
  readCell,
  recordColumns,
  recordTable,
  writeCell,
} from "../../../lib/index";
import type { FieldDef, RecordDefinition } from "../../../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";

const PREFIX = "test_";

const TAG = defineRecord({
  id: "tag",
  module: "kart",
  class: "main",
  terms: { one: "tag", many: "tag.plural" },
  fields: { name: { kind: "text", label: "Ad", required: true } },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
});

/** A job: its tags (several references) and its planned start and end (wall clocks). */
const JOB = defineRecord({
  id: "job",
  module: "kart",
  class: "main",
  terms: { one: "job", many: "job.plural" },
  fields: {
    title: { kind: "text", label: "Başlık", required: true },
    tags: {
      kind: "ref-list",
      label: "Etiketler",
      record: "tag",
      display: "name",
    },
    plan_start: { kind: "wall-time", label: "Başlangıç" },
    plan_end: { kind: "wall-time", label: "Bitiş" },
  },
  title: "title",
  list: {
    columns: [{ field: "title" }, { field: "tags" }, { field: "plan_start" }],
    defaultSort: { field: "plan_start", direction: "asc" },
    filters: [{ id: "tag", label: "Etiket", field: "tags", kind: "ref" }],
  },
  import: {},
  export: { columns: ["title", "tags", "plan_start"] },
});

const TAGS = JOB.fields.tags as FieldDef;
const WALL = JOB.fields.plan_start as FieldDef;

const openJobs = () => {
  const module = defineEngineModule({
    name: "test",
    layer: "engine",
    tables: [recordTable(TAG, PREFIX), recordTable(JOB, PREFIX)],
    steps: [
      `${recordModuleStep(TAG, PREFIX)}\n${recordModuleStep(JOB, PREFIX)}`,
    ],
  });
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "records",
        up: (raw) => migrateModules(raw, [module]),
      },
    ],
  });
  let clock = Date.UTC(2026, 11, 13, 9, 0, 0);
  const context = createEngineContext(db.raw, {
    transaction: db.transaction,
    actor: () => null,
    now: () => (clock += 1000),
  });
  return {
    tags: createRecordRepository(context, TAG, { prefix: PREFIX }),
    jobs: createRecordRepository(context, JOB, { prefix: PREFIX }),
  };
};

const refusal = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (!isServiceError(error)) throw error;
    return {
      code: error.code,
      fields: error.fields.map((f) => f.field),
      details: error.details,
    };
  }
  throw new Error("expected a refusal");
};

const define = (patch: Partial<RecordDefinition>) => () =>
  defineRecord({ ...(JOB as unknown as RecordDefinition), ...patch });

describe("a ref-list field and a wall-time field", () => {
  test("defineRecord: a ref-list refers to a record, is no unique key, no import key, no order", () => {
    expect(
      define({
        fields: {
          ...JOB.fields,
          tags: { ...TAGS, record: "Kötü" } as FieldDef,
        },
      })
    ).toThrow(/refers to no record/);
    expect(define({ unique: [["tags"]] })).toThrow(/"tags" is a list/);
    expect(define({ import: { key: "tags" } })).toThrow(/"tags" is a list/);
    expect(
      define({
        list: { ...JOB.list, columns: [{ field: "tags", sortable: true }] },
      })
    ).toThrow(/cannot sort by "tags"/);
    expect(
      define({
        list: {
          ...JOB.list,
          filters: [
            {
              id: "from",
              label: "Gün",
              field: "plan_start",
              kind: "date-range",
            },
          ],
        },
      })
    ).toThrow(/cannot read the field "plan_start"/);
    expect(
      define({
        fields: { ...JOB.fields, tags: { ...TAGS, default: "x" } as FieldDef },
      })
    ).toThrow(/default that it would refuse/);
  });

  test("values: a list of distinct ids, a day and a time of day", () => {
    const [a, b] = [newId(), newId()];
    expect(normalizeValue(TAGS, null)).toEqual({ ok: true, value: [] });
    expect(normalizeValue(TAGS, [a, b, a])).toEqual({
      ok: true,
      value: [a, b],
    });
    for (const bad of [a, [a, "x"], [7], Array.from({ length: 1001 }, newId)])
      expect(normalizeValue(TAGS, bad)).toEqual({
        ok: false,
        message: ENGINE_KIT_TEXTS.refMissing,
      });
    expect(normalizeValue(WALL, " 2026-12-13T09:30 ")).toEqual({
      ok: true,
      value: "2026-12-13T09:30",
    });
    for (const bad of [
      "2026-02-30T09:30",
      "2026-12-13T24:00",
      "2026-12-13 09:30",
      "2026-12-13T09:30Z",
    ])
      expect(normalizeValue(WALL, bad)).toMatchObject({
        ok: false,
        message: ENGINE_KIT_TEXTS.fieldKind("bir tarih ve saat"),
      });
    const required = defineRecord({
      ...(JOB as unknown as RecordDefinition),
      fields: { ...JOB.fields, tags: { ...TAGS, required: true } as FieldDef },
    });
    expect(checkRecordInput(required, { title: "A", tags: [] }).issues).toEqual(
      [{ field: "tags", message: ENGINE_KIT_TEXTS.fieldRequired }]
    );
    expect(
      checkRecordInput(required, { title: "A", tags: [a] }).issues
    ).toEqual([]);
  });

  test("columns: JSON text (the empty list as null) and a wall-time column", () => {
    const columns = recordColumns(JOB, PREFIX);
    expect(columns.map((column) => [column.name, column.spec.type])).toEqual([
      ["title", "text"],
      ["title_sort", "text"],
      ["tags", "json"],
      ["plan_start", "wall-time"],
      ["plan_end", "wall-time"],
    ]);
    const a = newId();
    expect(
      columnValues(columns, { tags: [a], plan_start: "2026-12-13T09:30" })
    ).toEqual({
      tags: JSON.stringify([a]),
      plan_start: "2026-12-13T09:30",
    });
    expect(columnValues(columns, { tags: [] })).toEqual({ tags: null });
    expect(checkRecordQuery(JOB, { filters: { tag: [a] } })).toMatchObject({
      query: { filters: { tag: [a] } },
    });
    expect(checkRecordQuery(JOB, { filters: { tag: ["x"] } })).toHaveProperty(
      "issues"
    );
  });

  test("cells: names separated by commas, a wall clock as written in Türkiye", () => {
    const ids: Record<string, string> = { yağ: newId(), fren: newId() };
    const findRef = (text: string) => ids[text] ?? null;
    expect(readCell(TAGS, "yağ; fren ,", { findRef })).toEqual({
      ok: true,
      value: [ids.yağ, ids.fren],
      warning: null,
    });
    expect(readCell(TAGS, "", { findRef })).toEqual({
      ok: true,
      value: [],
      warning: null,
    });
    expect(readCell(TAGS, "yağ, lastik", { findRef })).toEqual({
      ok: false,
      message: ENGINE_KIT_TEXTS.refMissing,
    });
    expect(readCell(TAGS, "yağ")).toEqual({
      ok: false,
      message: ENGINE_KIT_TEXTS.refMissing,
    });
    for (const cell of [
      "13.12.2026 9:30",
      "2026-12-13 09:30",
      "2026-12-13T09:30",
    ])
      expect(readCell(WALL, cell)).toEqual({
        ok: true,
        value: "2026-12-13T09:30",
        warning: null,
      });
    expect(readCell(WALL, "31.02.2026 09:30")).toMatchObject({ ok: false });
    expect(readCell(WALL, "yarın")).toMatchObject({ ok: false });
    expect(exportKind(WALL)).toBe("datetime");
    expect(exportKind(TAGS)).toBe("text");
    expect(writeCell(WALL, "2026-12-13T09:30")).toEqual(
      new Date("2026-12-13T09:30:00Z")
    );
    const names: Record<string, string> = { [ids.yağ as string]: "Yağ" };
    const refText = (id: string) => names[id];
    expect(
      writeCell(TAGS, [ids.yağ as string, ids.fren as string], { refText })
    ).toBe("Yağ");
    expect(writeCell(TAGS, [ids.fren as string], { refText })).toBeNull();
    expect(writeCell(TAGS, [ids.fren as string])).toBeNull();
  });

  test("the repository: saved, filtered by any of its ids, exported and imported", () => {
    const { tags, jobs } = openJobs();
    const oil = tags.save({ name: "Yağ" });
    const brake = tags.save({ name: "Fren" });
    const tyre = tags.save({ name: "Lastik" });
    const first = jobs.save({
      title: "Bakım",
      tags: [oil.id, brake.id],
      plan_start: "2026-12-14T09:00",
      plan_end: "2026-12-14T11:30",
    });
    expect(first).toMatchObject({
      tags: [oil.id, brake.id],
      plan_start: "2026-12-14T09:00",
      plan_end: "2026-12-14T11:30",
    });
    const second = jobs.save({
      title: "Lastik",
      tags: [tyre.id],
      plan_start: "2026-12-13T16:00",
    });
    const bare = jobs.save({ title: "Boş" });
    expect(bare.tags).toEqual([]);
    expect(jobs.get(bare.id).tags).toEqual([]);
    const found = (tag: string[]) =>
      jobs.list({ filters: { tag } }).rows.map((row) => row.title);
    expect(found([brake.id])).toEqual(["Bakım"]);
    expect(found([tyre.id, oil.id])).toEqual(["Lastik", "Bakım"]);
    expect(found([])).toEqual(["Lastik", "Bakım", "Boş"]);
    expect(
      refusal(() => jobs.save({ title: "X", tags: [newId()] }))
    ).toMatchObject({
      code: "INVALID",
      fields: ["tags"],
    });
    // A tag removed since stays on the job; only what a save adds is checked.
    tags.remove({ id: brake.id, version: brake.version });
    const kept = jobs.save({
      id: first.id,
      version: first.version,
      title: "Bakım 2",
    });
    expect(kept.tags).toEqual([oil.id, brake.id]);
    const moved = jobs.save({
      id: first.id,
      version: kept.version,
      tags: [brake.id, tyre.id],
    });
    expect(moved.tags).toEqual([brake.id, tyre.id]);
    expect(
      refusal(() =>
        jobs.save({
          id: first.id,
          version: moved.version,
          tags: [oil.id, newId()],
        })
      )
    ).toMatchObject({ code: "INVALID", fields: ["tags"] });
    expect(jobs.exportTable().rows).toEqual([
      ["Lastik", "Lastik", new Date("2026-12-13T16:00:00Z")],
      ["Bakım 2", "Fren, Lastik", new Date("2026-12-14T09:00:00Z")],
      ["Boş", null, null],
    ]);
    const report = jobs.importPreview({
      fileName: "isler.csv",
      mapping: { title: 0, tags: 1, plan_start: 2 },
      rows: [
        ["Yeni", "yağ, lastik", "15.12.2026 8:15"],
        ["Kötü", "yok", ""],
      ],
    });
    expect(
      report.rows.map((row) => [row.action, row.issues.map((i) => i.field)])
    ).toEqual([
      ["create", []],
      ["error", ["tags"]],
    ]);
    expect(second.tags).toEqual([tyre.id]);
  });

  test("a missing record's refusal names its reason (ORTAK §10)", () => {
    const { jobs } = openJobs();
    expect(refusal(() => jobs.get(newId()))).toEqual({
      code: "NOT_FOUND",
      fields: [],
      details: { reason: "recordNotFound" },
    });
  });
});
