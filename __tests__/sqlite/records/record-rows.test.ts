import {
  createImportBatchStore,
  importBatchTableSql,
  openDatabase,
} from "@handijitcom/data/node";
import { describe, expect, test } from "vitest";

import {
  checkRecordInput,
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
import type { RecordImportStep } from "../../../lib/sqlite";

const PREFIX = "test_";

/** A prim rule: its stage shares, a small table of a stage and its percent per row. */
const RULE = defineRecord({
  id: "rule",
  module: "prim",
  class: "main",
  terms: { one: "rule", many: "rule.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    shares: {
      kind: "rows",
      label: "Aşama payları",
      maxRows: 3,
      columns: {
        stage: {
          kind: "choice",
          label: "Aşama",
          required: true,
          options: [
            { value: "kabul", label: "Kabul" },
            { value: "onarim", label: "Onarım" },
          ],
        },
        percent: {
          kind: "number",
          label: { term: "percent" },
          scale: "pct2",
          min: 0,
          max: 10000,
        },
        count: { kind: "integer", label: "Adet" },
        paid: { kind: "boolean", label: "Ödendi" },
        day: { kind: "date", label: "Gün" },
        at: { kind: "time-of-day", label: "Saat" },
        note: { kind: "text", label: "Not", maxLength: 20 },
      },
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "shares" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: {},
});

const SHARES = RULE.fields.shares as FieldDef;

/** A row with every column, the given ones filled. */
const row = (cells: Record<string, unknown>) => ({
  stage: null,
  percent: null,
  count: null,
  paid: false,
  day: null,
  at: null,
  note: null,
  ...cells,
});

const define = (patch: Partial<RecordDefinition>) => () =>
  defineRecord({ ...(RULE as unknown as RecordDefinition), ...patch });

const withShares = (shares: unknown) =>
  define({ fields: { ...RULE.fields, shares: shares as FieldDef } });

const openRules = (definition: RecordDefinition = RULE as never) => {
  const module = defineEngineModule({
    name: "test",
    layer: "engine",
    tables: [recordTable(definition, PREFIX)],
    steps: [recordModuleStep(definition, PREFIX)],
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
  let clock = Date.UTC(2026, 11, 13, 9, 0, 0);
  const context = createEngineContext(db.raw, {
    transaction: db.transaction,
    actor: () => null,
    now: () => (clock += 1000),
  });
  return createRecordRepository(context, definition, {
    prefix: PREFIX,
    batches: createImportBatchStore<RecordImportStep>(db),
  });
};

describe("a rows field", () => {
  test("defineRecord: columns of plain kinds checked as fields; never a key, an order or a search", () => {
    const columns = (SHARES as { columns: Record<string, unknown> }).columns;
    expect(withShares({ ...SHARES, columns: undefined })).toThrow(
      /"shares" needs its columns/
    );
    expect(withShares({ ...SHARES, columns: [] })).toThrow(/needs its columns/);
    expect(withShares({ ...SHARES, columns: {} })).toThrow(/needs its columns/);
    expect(
      withShares({ ...SHARES, columns: { ...columns, who: null } })
    ).toThrow(/column "who" that is not a text/);
    expect(
      withShares({
        ...SHARES,
        columns: {
          who: { kind: "ref-list", label: "Kim", record: "x", display: "y" },
        },
      })
    ).toThrow(/column "who" that is not a text/);
    expect(
      withShares({
        ...SHARES,
        columns: { kind: { kind: "choice", label: "Tür", options: [] } },
      })
    ).toThrow(/"shares"'s column "kind" needs options/);
    expect(
      withShares({ ...SHARES, columns: { Kötü: { kind: "text", label: "X" } } })
    ).toThrow(/received "Kötü"/);
    for (const maxRows of [0, 1001, 1.5])
      expect(withShares({ ...SHARES, maxRows })).toThrow(
        /keeps 1 to 1000 rows/
      );
    expect(withShares({ ...SHARES, search: true })).toThrow(
      /rows and cannot be searched/
    );
    expect(withShares({ ...SHARES, default: "x" })).toThrow(
      /default that it would refuse/
    );
    expect(define({ unique: [["shares"]] })).toThrow(/"shares" is a list/);
    expect(define({ import: { key: "shares" } })).toThrow(/"shares" is a list/);
    expect(
      define({
        list: { ...RULE.list, columns: [{ field: "shares", sortable: true }] },
      })
    ).toThrow(/cannot sort by "shares"/);
    expect(
      define({
        list: {
          ...RULE.list,
          filters: [{ id: "s", label: "S", field: "shares", kind: "choice" }],
        },
      })
    ).toThrow(/cannot read the field "shares"/);
    expect(withShares({ ...SHARES, maxRows: undefined })).not.toThrow();
  });

  test("values: each row with every column, each cell checked by its column", () => {
    expect(normalizeValue(SHARES, null)).toEqual({ ok: true, value: [] });
    expect(
      normalizeValue(SHARES, [
        { stage: "kabul", percent: 2000 },
        { stage: "onarim", percent: 8000, paid: true, note: "  son  " },
      ])
    ).toEqual({
      ok: true,
      value: [
        row({ stage: "kabul", percent: 2000 }),
        row({ stage: "onarim", percent: 8000, paid: true, note: "son" }),
      ],
    });
    const kind = {
      ok: false,
      message: ENGINE_KIT_TEXTS.fieldKind("satırlar"),
    };
    for (const value of [
      "kabul 20",
      [null],
      [["kabul"]],
      [{ stage: "kabul", other: 1 }],
    ])
      expect(normalizeValue(SHARES, value)).toEqual(kind);
    expect(
      normalizeValue(SHARES, [
        { stage: "kabul" },
        { stage: "kabul" },
        { stage: "kabul" },
        { stage: "kabul" },
      ])
    ).toEqual({ ok: false, message: ENGINE_KIT_TEXTS.rowsTooMany(3) });
    expect(normalizeValue(SHARES, [{ stage: "kabul" }, {}])).toEqual({
      ok: false,
      message: "2. satır, Aşama: Bu alanı doldurun.",
    });
    expect(
      normalizeValue(SHARES, [{ stage: "kabul", percent: 10001 }])
    ).toEqual({
      ok: false,
      message: "1. satır, percent: En çok 100 girin.",
    });
    const plenty = defineRecord({
      ...(RULE as unknown as RecordDefinition),
      fields: {
        ...RULE.fields,
        shares: { ...SHARES, maxRows: undefined } as FieldDef,
      },
    }).fields.shares as FieldDef;
    const many = Array.from({ length: 101 }, () => ({ stage: "kabul" }));
    expect(normalizeValue(plenty, many.slice(1))).toMatchObject({ ok: true });
    expect(normalizeValue(plenty, many)).toEqual({
      ok: false,
      message: "En çok 100 satır girin.",
    });
    const required = defineRecord({
      ...(RULE as unknown as RecordDefinition),
      fields: {
        ...RULE.fields,
        shares: { ...SHARES, required: true } as FieldDef,
      },
    });
    expect(
      checkRecordInput(required, { name: "Kural", shares: [] }).issues
    ).toEqual([{ field: "shares", message: ENGINE_KIT_TEXTS.fieldRequired }]);
  });

  test("columns: JSON text, the empty list as null", () => {
    const columns = recordColumns(RULE, PREFIX);
    expect(columns.filter((column) => column.field === "shares")).toEqual([
      expect.objectContaining({
        name: "shares",
        role: "value",
        spec: { type: "json", nullable: true },
      }),
    ]);
    const rows = [row({ stage: "kabul", percent: 2000 })];
    expect(columnValues(columns, { shares: rows })).toEqual({
      shares: JSON.stringify(rows),
    });
    expect(columnValues(columns, { shares: [] })).toEqual({ shares: null });
  });

  test("cells: the text form or JSON, read and written cell by cell", () => {
    const text = (ref: string | { term: string }) =>
      typeof ref === "string" ? ref : "Yüzde";
    expect(exportKind(SHARES)).toBe("text");
    expect(readCell(SHARES, "")).toEqual({
      ok: true,
      value: [],
      warning: null,
    });
    expect(readCell(SHARES, " ; ")).toEqual({
      ok: true,
      value: [],
      warning: null,
    });
    expect(
      readCell(
        SHARES,
        "Kabul | 20; onarım | 79,995 | 2 | evet | 14.12.2026 | 9:30 | son"
      )
    ).toEqual({
      ok: true,
      value: [
        row({ stage: "kabul", percent: 2000 }),
        row({
          stage: "onarim",
          percent: 8000,
          count: 2,
          paid: true,
          day: "2026-12-14",
          at: "09:30",
          note: "son",
        }),
      ],
      warning: ENGINE_KIT_TEXTS.importRounded,
    });
    expect(readCell(SHARES, '[{"stage":"kabul","percent":2000}]')).toEqual({
      ok: true,
      value: [row({ stage: "kabul", percent: 2000 })],
      warning: null,
    });
    const kind = {
      ok: false,
      message: ENGINE_KIT_TEXTS.fieldKind("satırlar"),
    };
    expect(readCell(SHARES, "[kabul")).toEqual(kind);
    expect(readCell(SHARES, "kabul|1|2|evet|||x|fazla")).toEqual(kind);
    expect(readCell(SHARES, "kabul | yüz", { text })).toEqual({
      ok: false,
      message: "1. satır, Yüzde: Bu alana bir sayı girin.",
    });
    expect(readCell(SHARES, "kabul | yüz")).toEqual({
      ok: false,
      message: "1. satır, percent: Bu alana bir sayı girin.",
    });
    expect(readCell(SHARES, "| 20")).toEqual({
      ok: false,
      message: "1. satır, Aşama: Bu alanı doldurun.",
    });

    expect(writeCell(SHARES, [])).toBeNull();
    expect(
      writeCell(SHARES, [
        row({ stage: "kabul", percent: 2000 }),
        row({
          stage: "onarim",
          percent: 7950,
          count: 2,
          paid: true,
          day: "2026-12-14",
          at: "09:30",
          note: "son",
        }),
      ])
    ).toBe("Kabul | 20; Onarım | 79,5 | 2 | Evet | 14.12.2026 | 09:30 | son");
    // A text with a separator, or one the form would start with "[", is written as JSON.
    for (const note of ["a; b", "a | b"]) {
      const rows = [row({ stage: "kabul", note })];
      expect(writeCell(SHARES, rows)).toBe(JSON.stringify(rows));
      expect(readCell(SHARES, writeCell(SHARES, rows) as string)).toEqual({
        ok: true,
        value: rows,
        warning: null,
      });
    }
    const odd = defineRecord({
      ...(RULE as unknown as RecordDefinition),
      fields: {
        ...RULE.fields,
        shares: {
          kind: "rows",
          label: "Notlar",
          columns: { note: { kind: "text", label: "Not" } },
        },
      },
    }).fields.shares as FieldDef;
    expect(writeCell(odd, [{ note: "[1]" }])).toBe('[{"note":"[1]"}]');
    expect(writeCell(odd, [{ note: "1" }])).toBe("1");
    expect(writeCell(odd, [{}] as never)).toBe("[{}]");
  });

  test("the repository: saved and read back, exported and imported", () => {
    const rules = openRules();
    const saved = rules.save({
      name: "Aşamalı",
      shares: [
        { stage: "kabul", percent: 2000 },
        { stage: "onarim", percent: 8000 },
      ],
    });
    const expected = [
      row({ stage: "kabul", percent: 2000 }),
      row({ stage: "onarim", percent: 8000 }),
    ];
    expect(saved.shares).toEqual(expected);
    expect(rules.get(saved.id).shares).toEqual(expected);
    const bare = rules.save({ name: "Boş" });
    expect(rules.get(bare.id).shares).toEqual([]);
    expect(() =>
      rules.save({ name: "Kötü", shares: [{ stage: "yok" }] as never })
    ).toThrow();
    expect(rules.exportTable().rows).toEqual([
      ["Aşamalı", "Kabul | 20; Onarım | 80"],
      ["Boş", null],
    ]);
    const result = rules.importCommit({
      fileName: "kurallar.csv",
      mapping: { name: 0, shares: 1 },
      rows: [
        ["Yeni", "kabul | 30; onarım | 70"],
        ["Kötü", "tamir | 10"],
      ],
    });
    expect(result).toMatchObject({ ok: false });
    const good = rules.importCommit({
      fileName: "kurallar.csv",
      mapping: { name: 0, shares: 1 },
      rows: [["Yeni", "kabul | 30; onarım | 70"]],
    });
    if (!good.ok) throw new Error(good.message);
    const id = good.report.rows[0]?.id as string;
    expect(rules.get(id).shares).toEqual([
      row({ stage: "kabul", percent: 3000 }),
      row({ stage: "onarim", percent: 7000 }),
    ]);
  });

  test("a ref column: a live record or refused; exported by its name and read back", () => {
    /** A kit: the kits it is made of, each with its count. */
    const KIT = defineRecord({
      id: "kit",
      module: "prim",
      class: "main",
      terms: { one: "kit", many: "kit.plural" },
      fields: {
        name: { kind: "text", label: "Ad", required: true, search: true },
        parts: {
          kind: "rows",
          label: "Parçalar",
          columns: {
            part: {
              kind: "ref",
              label: "Parça",
              record: "kit",
              display: "name",
              required: true,
            },
            count: { kind: "integer", label: "Adet" },
          },
        },
      },
      title: "name",
      list: {
        columns: [{ field: "name" }, { field: "parts" }],
        defaultSort: { field: "name", direction: "asc" },
      },
      import: {},
    });
    const kits = openRules(KIT as never);
    const save = (input: Record<string, unknown>) => kits.save(input as never);
    const bolt = save({ name: "Cıvata" });
    const nut = save({ name: "Somun" });
    save({
      name: "Takım",
      parts: [
        { part: bolt.id, count: 4 },
        { part: nut.id, count: null },
      ],
    });
    const gone = { part: "019b0000-0000-7000-8000-000000000000", count: 1 };
    expect(() => save({ name: "Bozuk", parts: [gone] })).toThrow(
      expect.objectContaining({
        fields: [{ field: "parts", message: ENGINE_KIT_TEXTS.refMissing }],
      })
    );
    const { rows } = kits.exportTable({});
    expect(rows).toEqual([
      ["Cıvata", null],
      ["Somun", null],
      ["Takım", "Cıvata | 4; Somun"],
    ]);
    const report = kits.importPreview({
      fileName: "takim.xlsx",
      mapping: { name: 0, parts: 1 },
      rows: [
        ["İkinci takım", "Somun | 2"],
        ["Üçüncü takım", "Pul | 1"],
      ],
    });
    expect(report.rows).toMatchObject([
      { action: "create", issues: [] },
      {
        action: "error",
        issues: [
          {
            field: "parts",
            message: `1. satır, Parça: ${ENGINE_KIT_TEXTS.refMissing}`,
          },
        ],
      },
    ]);
  });
});
