import { DataError, newId } from "@handijitcom/data";
import type { ImportBatchStore } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  defineRecord,
  ENGINE_KIT_TEXTS,
  recordChannelRules,
  serviceRecordOps,
} from "../../../lib/index";
import type {
  RecordImportCommit,
  RecordImportReport,
  RecordService,
  RecordServiceImportStep,
  RecordServiceRow,
  ServiceRecordOpsOptions,
} from "../../../lib/index";

const ITEM = defineRecord({
  id: "item",
  module: "stok",
  class: "main",
  channel: "stok.item",
  terms: { one: "item", many: "item.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true },
    name: { kind: "text", label: "Ad", required: true },
    group_id: { kind: "ref", label: "Grup", record: "group", display: "name" },
    price: { kind: "number", label: "Fiyat", scale: "kurus" },
  },
  title: "name",
  list: {
    columns: [{ field: "code" }, { field: "name" }, { field: "group_id" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: { key: "code" },
});

/** A service over a map whose `transaction` snapshots it (a throw rolls back; it nests). */
const openWorld = () => {
  const rows = new Map<string, RecordServiceRow>();
  const groups = new Map<string, RecordServiceRow>();
  const searches: string[] = [];
  const transaction = <T>(work: () => T): T => {
    const before = new Map(rows);
    try {
      return work();
    } catch (error) {
      rows.clear();
      for (const [id, row] of before) rows.set(id, row);
      throw error;
    }
  };
  const listOf =
    (source: Map<string, RecordServiceRow>): RecordService["list"] =>
    (query) => {
      searches.push(query.search);
      const all = [...source.values()];
      return {
        rows: all.slice(query.offset, query.offset + query.limit),
        total: all.length,
      };
    };
  const service: RecordService = {
    list: listOf(rows),
    get: (id) => rows.get(id) ?? null,
    save: ({ id, version, values }, previous) => {
      if (values.name === "Kapalı")
        throw new DataError("Bu ad kapalı.", "INVALID", {
          fields: [{ field: "name", message: "Bu ad kapalı." }],
        });
      if (values.name === "Sessiz") throw new DataError("Olmaz.", "INVALID");
      if (previous !== null && previous.version !== version)
        throw new DataError("Kayıt değişti.", "VERSION_CONFLICT");
      const key = id ?? newId();
      const same =
        previous !== null &&
        Object.entries(values).every(
          ([name, value]) =>
            JSON.stringify(previous[name] ?? null) === JSON.stringify(value)
        );
      rows.set(key, {
        ...previous,
        ...values,
        id: key,
        version: same ? previous.version : (previous?.version ?? 0) + 1,
      });
      return key;
    },
    remove: ({ id }) => {
      rows.delete(id);
    },
  };
  const group: Pick<RecordService, "get" | "list"> = {
    list: listOf(groups),
    get: (id) => groups.get(id) ?? null,
  };
  const addGroup = (name: string | null): string => {
    const id = newId();
    groups.set(id, { id, version: 1, name });
    return id;
  };
  const kept = new Map<
    number,
    { kind: string; undo: RecordServiceImportStep[]; undoneAt: number | null }
  >();
  const batches = {
    insert: (batch: {
      kind: string;
      undo: readonly RecordServiceImportStep[];
    }) => {
      const id = kept.size + 1;
      kept.set(id, { kind: batch.kind, undo: [...batch.undo], undoneAt: null });
      return id;
    },
    get: (id: number) => kept.get(id),
    markUndone: (id: number, at: number) => {
      (kept.get(id) as { undoneAt: number | null }).undoneAt = at;
    },
    keepUndo: (id: number, undo: readonly RecordServiceImportStep[]) => {
      (kept.get(id) as { undo: RecordServiceImportStep[] }).undo = [...undo];
    },
    list: () => [],
  } as unknown as ImportBatchStore<RecordServiceImportStep>;
  return {
    rows,
    groups,
    searches,
    service,
    group,
    addGroup,
    transaction,
    batches,
  };
};

type World = ReturnType<typeof openWorld>;

const openOps = (
  world: World,
  options: Partial<ServiceRecordOpsOptions> = {}
) => {
  const events: string[] = [];
  const ops = serviceRecordOps(ITEM, world.service, {
    track: (_label, work) => world.transaction(work),
    emit: (event, row) => events.push(`${event} ${String(row.name)}`),
    transaction: world.transaction,
    batches: world.batches,
    refs: (record) => (record === "group" ? world.group : undefined),
    ...options,
  });
  const call = (channel: string, input?: unknown): unknown =>
    (ops[`stok.item:${channel}`] as (input?: unknown) => unknown)(input);
  return { ops, call, events };
};

const sheet = (
  rows: (string | number | null)[][],
  extra: Record<string, unknown> = {}
) => ({
  fileName: "urunler.xlsx",
  rows,
  mapping: { code: 0, name: 1, group_id: 2, price: 3 },
  ...extra,
});

const add = (world: World, values: Record<string, unknown>): string =>
  world.service.save(
    { id: null, version: null, values: values as never },
    null
  );

describe("serviceRecordOps: export and import", () => {
  test("should serve the export and the import a definition declares", () => {
    const { ops } = openOps(openWorld());
    expect(Object.keys(ops)).toEqual(Object.keys(recordChannelRules(ITEM)));
    expect(Object.keys(ops)).toEqual([
      "stok.item:list",
      "stok.item:get",
      "stok.item:save",
      "stok.item:remove",
      "stok.item:restore",
      "stok.item:export",
      "stok.item:import-preview",
      "stok.item:import-commit",
      "stok.item:import-undo",
    ]);
  });

  test("should refuse an import without a transaction", () => {
    expect(() =>
      serviceRecordOps(ITEM, openWorld().service, {
        track: (_label, work) => work(),
      })
    ).toThrow(
      'serviceRecordOps: "item" declares an import; it needs `transaction`'
    );
  });

  test("should export every row by the cell rules, a reference by its record's text", () => {
    const world = openWorld();
    const süt = world.addGroup("Süt");
    const unnamed = world.addGroup(null);
    add(world, { code: "A1", name: "Ayran", group_id: süt, price: 1250 });
    add(world, { code: "A2", name: "Yok", group_id: newId() });
    add(world, { code: "A3", name: "Adsız", group_id: unnamed });
    add(world, { code: "A4", name: "Boş" });
    const { call } = openOps(world, {
      text: (ref) => (typeof ref === "string" ? ref : `<${ref.term}>`),
      timeZone: "UTC",
      texts: { yes: "E" },
    });
    expect(call("export", {})).toEqual({
      name: "<item.plural>",
      columns: [
        { header: "Kod", kind: "text" },
        { header: "Ad", kind: "text" },
        { header: "Grup", kind: "text" },
      ],
      rows: [
        ["A1", "Ayran", "Süt"],
        ["A2", "Yok", null],
        ["A3", "Adsız", null],
        ["A4", "Boş", null],
      ],
    });
    expect(call("export", { deleted: "only" })).toMatchObject({ rows: [] });
    expect(world.searches).toEqual([""]);
    const bare = openOps(world, { refs: undefined });
    expect((bare.call("export", {}) as { rows: unknown[][] }).rows[0]).toEqual([
      "A1",
      "Ayran",
      null,
    ]);
    const other = openOps(world, { refs: () => undefined });
    expect(
      (other.call("export", { search: " a " }) as { name: string }).name
    ).toBe("item.plural");
  });

  test("should refuse an export longer than its most rows, count it once, and stop where the service runs out", () => {
    const world = openWorld();
    for (const code of ["A", "B", "C", "D", "E"])
      add(world, { code, name: code });
    expect(() => openOps(world, { maxRows: 4 }).call("export", {})).toThrow(
      "Tek seferde en çok 4 kayıt alınabilir."
    );
    const asked: object[] = [];
    const paged: RecordService = {
      ...world.service,
      pageSize: 2,
      list: (query) => {
        const { countLimit, limit, offset } = query;
        asked.push({ countLimit, limit, offset });
        return world.service.list(query);
      },
    };
    const { call } = openOps({ ...world, service: paged }, { maxRows: 5 });
    expect((call("export", {}) as { rows: unknown[] }).rows).toHaveLength(5);
    expect(asked).toEqual([
      { countLimit: undefined, limit: 2, offset: 0 },
      { countLimit: 1, limit: 2, offset: 2 },
      { countLimit: 1, limit: 2, offset: 4 },
    ]);
    const short = openOps(
      {
        ...world,
        service: {
          ...world.service,
          list: (query) => ({
            rows:
              query.offset === 0 ? [...world.rows.values()].slice(0, 2) : [],
            total: 99,
          }),
        },
      },
      {}
    );
    expect((short.call("export", {}) as { rows: unknown[] }).rows).toHaveLength(
      2
    );
    const off = openOps(world, { isModuleOn: () => false });
    expect(() => off.call("export", {})).toThrow(
      expect.objectContaining({ code: "ENGINE_MODULE_OFF" })
    );
    expect(() => off.call("import-preview", sheet([]))).toThrow(
      expect.objectContaining({ code: "ENGINE_MODULE_OFF" })
    );
    expect(off.call("import-commit", sheet([]))).toMatchObject({
      ok: false,
      code: "ENGINE_MODULE_OFF",
    });
  });

  test("should dry-run a sheet row by row and write nothing", () => {
    const world = openWorld();
    const süt = world.addGroup("Süt");
    world.addGroup("Çift");
    world.addGroup("çift");
    world.addGroup(null);
    const bare = newId();
    world.groups.set(bare, { id: bare, version: 1 });
    const old = add(world, { code: "K-1", name: "Eski", price: 100 });
    const { call, events } = openOps(world);
    const report = call(
      "import-preview",
      sheet([
        ["k-1", "Yeni ad", "süt", "2,3456"],
        ["B1", "Kefir", süt, null],
        ["B1", "Tekrar", null, null],
        ["B2", "Çiftli", "Çift", null],
        ["B3", "Kapalı", null, null],
        ["B4", "Sessiz", null, null],
        ["B5", null, null, null],
        ["B6", "Fiyat", null, "abc"],
      ])
    ) as RecordImportReport;
    expect(report).toMatchObject({
      createCount: 1,
      updateCount: 1,
      errorCount: 6,
      warningCount: 1,
    });
    expect(report.rows.map((row) => [row.row, row.action, row.id])).toEqual([
      [2, "update", old],
      [3, "create", null],
      [4, "error", null],
      [5, "error", null],
      [6, "error", null],
      [7, "error", null],
      [8, "error", null],
      [9, "error", null],
    ]);
    expect(report.rows[2]?.issues).toEqual([
      { field: "code", message: ENGINE_KIT_TEXTS.importDuplicateKey },
    ]);
    expect(report.rows[3]?.issues[0]?.field).toBe("group_id");
    expect(report.rows[4]?.issues).toEqual([
      { field: "name", message: "Bu ad kapalı." },
    ]);
    expect(report.rows[5]?.issues).toEqual([{ field: "", message: "Olmaz." }]);
    expect(report.rows[6]?.issues[0]?.field).toBe("name");
    expect(report.rows[7]?.issues[0]?.field).toBe("price");
    expect(world.rows.get(old)).toMatchObject({ name: "Eski", version: 1 });
    expect(world.rows.size).toBe(1);
    expect(events).toEqual(["saved Yeni ad", "saved Kefir"]);
    expect(() => call("import-preview", { fileName: "" })).toThrow(
      expect.objectContaining({ code: "INVALID" })
    );
  });

  test("should find nothing by a reference without its record's service", () => {
    const world = openWorld();
    world.addGroup("Süt");
    const { call } = openOps(world, { refs: undefined });
    const report = call(
      "import-preview",
      sheet([["C1", "Ayran", "Süt", null]])
    ) as RecordImportReport;
    expect(report.rows[0]).toMatchObject({
      action: "error",
      issues: [{ field: "group_id" }],
    });
  });

  test("should commit a sheet whole, keep its batch and take it back", () => {
    const world = openWorld();
    const süt = world.addGroup("Süt");
    const old = add(world, { code: "K-1", name: "Eski", price: 100 });
    const same = add(world, { code: "K-2", name: "Aynı" });
    const changed = add(world, { code: "K-3", name: "Sonra" });
    const gone = add(world, { code: "K-4", name: "Gidecek" });
    const { call, events } = openOps(world);
    const commit = call(
      "import-commit",
      sheet([
        ["K-1", "Yeni", "Süt", "2,5"],
        ["K-2", "Aynı", null, null],
        ["N-1", "Kefir", süt, null],
        ["K-3", "Değişti", null, null],
        ["K-4", "Değişecek", null, null],
      ])
    ) as Extract<RecordImportCommit, { ok: true }>;
    expect(commit).toMatchObject({
      ok: true,
      batchId: 1,
      report: { createCount: 1, updateCount: 4, errorCount: 0 },
    });
    const added = commit.report.rows[2]?.id as string;
    expect(world.rows.get(added)).toMatchObject({
      name: "Kefir",
      group_id: süt,
      version: 1,
    });
    expect(world.rows.get(old)).toMatchObject({
      name: "Yeni",
      price: 250,
      group_id: süt,
      version: 2,
    });
    expect(world.rows.get(same)).toMatchObject({ version: 1 });
    // Someone changes one after the import; another is removed.
    world.service.save(
      { id: changed, version: 2, values: { name: "Elle" } },
      world.rows.get(changed) as RecordServiceRow
    );
    world.rows.delete(gone);
    events.length = 0;
    expect(call("import-undo", 1)).toEqual({
      ok: true,
      done: 2,
      skipped: [
        { id: 6, reason: ENGINE_KIT_TEXTS.importChanged },
        { id: 5, reason: ENGINE_KIT_TEXTS.importChanged },
      ],
    });
    expect(world.rows.has(added)).toBe(false);
    expect(world.rows.get(old)).toMatchObject({
      name: "Eski",
      price: 100,
      group_id: null,
      version: 3,
    });
    expect(events).toEqual(["removed Kefir", "saved Eski"]);
  });

  test("should refuse a commit with errors", () => {
    const world = openWorld();
    const { call } = openOps(world);
    expect(
      call("import-commit", sheet([["A", null, null, null]]))
    ).toMatchObject({
      ok: false,
      code: "INVALID",
      report: { errorCount: 1 },
    });
    expect(world.rows.size).toBe(0);
    expect(call("import-commit", { fileName: 1 })).toMatchObject({
      ok: false,
      code: "INVALID",
    });
  });

  test("should need batches for a commit and an undo", () => {
    const world = openWorld();
    const { call } = openOps(world, { batches: undefined });
    expect(
      (
        call("import-preview", sheet([["A", "Bir", null, null]])) as {
          createCount: number;
        }
      ).createCount
    ).toBe(1);
    expect(() =>
      call("import-commit", sheet([["A", "Bir", null, null]]))
    ).toThrow(
      "serviceRecordOps(item): an import commit and undo need `batches`"
    );
    expect(() => call("import-undo", 1)).toThrow(TypeError);
  });
});
