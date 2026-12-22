import { newId } from "@handijitcom/data";
import { describe, expect, test, vi } from "vitest";

import { defineRecord, importFold, serviceRecordOps } from "../../../lib/index";
import type {
  RecordDefinition,
  RecordImportReport,
  RecordService,
  RecordServiceRow,
} from "../../../lib/index";
import { createRecordRepository, recordModuleStep } from "../../../lib/sqlite";
import { openRecordWorld } from "../../support/records";

const plate = (text: string): string => text.replace(/[\s-]/g, "");
const vehicle = (more: object = {}) =>
  defineRecord({
    id: "vehicle",
    module: "fleet",
    class: "main",
    channel: "fleet.vehicle",
    terms: { one: "vehicle", many: "vehicle.plural" },
    fields: {
      plate: { kind: "code", label: "Plaka", required: true, search: true },
      chassis: { kind: "code", label: "Şasi no" },
    },
    title: "plate",
    list: {
      columns: [{ field: "plate" }],
      defaultSort: { field: "plate", direction: "asc" },
    },
    import: {
      key: "plate",
      duplicates: ["chassis"],
      fold: { plate, chassis: plate },
      ...more,
    },
  });
const VEHICLE = vehicle();

const file = (...rows: (string | null)[][]) => ({
  fileName: "araclar.xlsx",
  mapping: { plate: 0, chassis: 1 },
  rows,
});

/** A service over a map whose list answers page by page and whose search finds nothing. */
const openService = (more: Partial<RecordService> = {}) => {
  const rows = new Map<string, RecordServiceRow>();
  const add = (values: object): string => {
    const id = newId();
    rows.set(id, { ...values, id, version: 1 });
    return id;
  };
  const list = vi.fn<RecordService["list"]>(({ offset, limit, search }) => {
    const all = search === "" ? [...rows.values()] : [];
    return { rows: all.slice(offset, offset + limit), total: all.length };
  });
  const service: RecordService = {
    list,
    get: (id) => rows.get(id) ?? null,
    save: ({ values, id }) => {
      if (id === null) return add(values);
      rows.set(id, { ...(rows.get(id) as RecordServiceRow), ...values });
      return id;
    },
    remove: () => undefined,
    ...more,
  };
  const transaction = <T>(work: () => T): T => {
    const before = [...rows];
    try {
      return work();
    } catch (error) {
      rows.clear();
      for (const [id, row] of before) rows.set(id, row);
      throw error;
    }
  };
  const preview = (request: object): RecordImportReport =>
    (
      serviceRecordOps(VEHICLE, service, {
        track: (_, work) => work(),
        transaction,
      })["fleet.vehicle:import-preview"] as (
        input: unknown
      ) => RecordImportReport
    )(request);
  return { add, list, preview };
};

const actions = ({ rows }: RecordImportReport) =>
  rows.map(({ action, id }) => [action, id]);

describe("an import that compares a field in the engine's own form", () => {
  // Guard: "34ABC123" in the file added a second vehicle beside "34 ABC 123".
  test("should find a service's record however its key is written", () => {
    const { add, list, preview } = openService();
    for (let n = 0; n < 501; n += 1) add({ plate: `06 X ${String(n)}` });
    const id = add({ plate: "34 ABC 123", chassis: "WVW 1" });
    const twin = add({ plate: "34 ABC 124", chassis: "wvw-1" });
    add({ plate: null });
    const report = preview(
      file(["34-YNI-1", "wvw1"], ["34abc123", null], ["34 yni 1", null])
    );
    expect(actions(report)).toEqual([
      ["create", null],
      ["update", id],
      ["error", null],
    ]);
    expect(report.rows[0]?.candidates).toMatchObject([
      { id, fields: ["chassis"] },
      { id: twin, fields: ["chassis"] },
    ]);
    // Two pages for each field and for the titles, once, not a search for every row.
    expect(list).toHaveBeenCalledTimes(6);
    // The next run reads the records again.
    const late = add({ plate: "34 GEC 1" });
    expect(actions(preview(file(["34GEC1", null])))).toEqual([
      ["update", late],
    ]);
  });

  test("should do the same over a table", () => {
    const world = openRecordWorld();
    world.db.raw.exec(recordModuleStep(VEHICLE, "test_"));
    const vehicles = createRecordRepository(world.context, VEHICLE, {
      prefix: "test_",
    });
    const { id } = vehicles.save({ plate: "34 ABC 123", chassis: "WVW 1" });
    const report = vehicles.importPreview(
      file(["34 B 1", "WVW-1"], ["34ABC123", null])
    );
    expect(actions(report)).toEqual([
      ["create", null],
      ["update", id],
    ]);
    expect(report.rows[0]?.candidates).toMatchObject([
      { id, fields: ["chassis"] },
    ]);
  });

  test("should fold only what an import compares", () => {
    for (const from of [false, undefined] as const)
      expect(
        importFold({ ...VEHICLE, import: from } as never, "plate").of("34 a")
      ).toBe("34 A");
    expect(() => vehicle({ duplicates: undefined })).toThrow(
      /import\.fold: "chassis" is neither/
    );
  });
});

describe("a service that finds a field by an index of its own", () => {
  test("should be asked instead of its search, for the key, a hint and a reference", () => {
    const RENTAL = defineRecord({
      id: "rental",
      module: "fleet",
      class: "main",
      channel: "fleet.rental",
      terms: { one: "rental", many: "rental.plural" },
      fields: {
        no: { kind: "code", label: "No", required: true },
        vehicle: {
          kind: "ref",
          label: "Araç",
          record: "vehicle",
          display: "plate",
        },
      },
      title: "no",
      list: {
        columns: [{ field: "no" }],
        defaultSort: { field: "no", direction: "asc" },
      },
      import: { key: "no" },
    });
    const list = vi.fn(() => ({ rows: [], total: 0 }));
    const known = { id: newId(), version: 3, no: "K-1", vehicle: null };
    const car = newId();
    const saved: unknown[] = [];
    const ops = serviceRecordOps(
      RENTAL as unknown as RecordDefinition,
      {
        list,
        get: (id) => (id === known.id ? known : null),
        find: (field, value) =>
          field === "no" ? (value === "K-1" ? [known.id] : []) : undefined,
        save: ({ values }) => {
          saved.push(values);
          return known.id;
        },
        remove: () => undefined,
      },
      {
        track: (_, work) => work(),
        transaction: (work) => work(),
        refs: () => ({
          list,
          get: () => null,
          find: (_, value) => (plate(value) === "34ABC123" ? [car] : []),
        }),
      }
    );
    const report = (
      ops["fleet.rental:import-preview"] as (
        input: unknown
      ) => RecordImportReport
    )({
      fileName: "kira.xlsx",
      mapping: { no: 0, vehicle: 1 },
      rows: [["K-1", "34 abc 123".toUpperCase()]],
    });
    expect(report).toMatchObject({ updateCount: 1, errorCount: 0 });
    expect(saved).toEqual([{ no: "K-1", vehicle: car }]);
    expect(list).not.toHaveBeenCalled();
  });
});
