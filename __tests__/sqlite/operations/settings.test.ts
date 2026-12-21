import { DatabaseSync } from "node:sqlite";

import { defineTable } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  liveUniqueIndexSql,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { DataError } from "@handijitcom/data";
import {
  createEngineContext,
  createSettingStore,
  defineEngineModule,
  firstRunOps,
  migrateModules,
  settingsOps,
} from "../../../lib/sqlite";
import type { SettingsOpsOptions } from "../../../lib/sqlite";
import {
  daysSchema,
  openOperationWorld,
  SETTING,
  valueOf,
} from "../../support/operations";

const open = (options: Partial<SettingsOpsOptions> = {}) => {
  const file = openOperationWorld({
    settings: { defaults: { "sector.otoservis.bakim_ay": 12 } },
  });
  const ops = settingsOps(file.world, {
    settings: file.settings,
    ...options,
  });
  return {
    ...file,
    ops,
    call: (channel: string, input?: unknown): unknown => ops[channel]?.(input),
  };
};

describe("settingsOps", () => {
  test("should read a setting's default, keep a change under its version", () => {
    const { call, undo } = open();
    const key = "sector.otoservis.bakim_ay";
    const get = (...keys: string[]) =>
      valueOf(call("core.settings.get", { keys }));
    expect(get(key, "yok", "constructor")).toEqual({
      [key]: { value: 12, version: null },
      yok: { value: null, version: null },
      constructor: { value: null, version: null },
    });
    expect(valueOf(call("core.settings.save", { key, value: 6 }))).toBe(1);
    expect(call("core.settings.save", { key, value: 9 })).toMatchObject({
      code: "INVALID",
      fields: [{ field: "version" }],
      details: { reason: "versionRequired" },
    });
    expect(
      valueOf(
        call("core.settings.save", {
          key,
          value: { ay: [9, null] },
          version: 1,
        })
      )
    ).toBe(2);
    expect(
      call("core.settings.save", { key, value: 1, version: 1 })
    ).toMatchObject({ code: "VERSION_CONFLICT" });
    expect(get(key)).toEqual({
      [key]: { value: { ay: [9, null] }, version: 2 },
    });
    expect(undo.undo()?.label).toBe("Ayar değiştirildi");
    expect(get(key)).toMatchObject({ [key]: { value: 6 } });
  });

  test("should refuse a wrong key, value and version, each by its field", () => {
    const { call } = open();
    for (const keys of [undefined, [], "a"])
      expect(call("core.settings.get", { keys })).toMatchObject({
        code: "INVALID",
        fields: [{ field: "keys" }],
      });
    expect(call("core.settings.get")).toMatchObject({ code: "INVALID" });
    expect(call("core.settings.get", { keys: ["a", "Bad Key"] })).toMatchObject(
      { code: "INVALID", fields: [{ field: "keys.1" }] }
    );
    expect(
      call("core.settings.save", { key: 5, value: undefined, version: 0 })
    ).toMatchObject({
      fields: [{ field: "key" }, { field: "value" }, { field: "version" }],
    });
    expect(call("core.settings.save", "metin")).toMatchObject({
      code: "INVALID",
    });
    for (const value of [Number.NaN, new Date(), { a: [() => 1] }])
      expect(call("core.settings.save", { key: "a", value })).toMatchObject({
        fields: [{ field: "value" }],
      });
    for (const value of ["x", true, null, Object.create(null) as object])
      expect(
        call("core.settings.save", {
          key: `k${String(typeof value)}${String(value === null)}`,
          value,
        })
      ).toMatchObject({ ok: true });
  });

  test("should put a key's value through its schema", () => {
    const { call, settings } = open({
      schemaOf: (key) => {
        if (key === "broken")
          return {
            "~standard": {
              version: 1,
              vendor: "test",
              validate: () => {
                throw new RangeError("bug");
              },
            },
          };
        return key === "days" ? daysSchema : undefined;
      },
    });
    expect(
      valueOf(call("core.settings.save", { key: "days", value: "7" }))
    ).toBe(1);
    expect(settings.read("days")).toBe(7);
    expect(
      call("core.settings.save", { key: "days", value: "yedi", version: 1 })
    ).toMatchObject({
      code: "INVALID",
      fields: [{ field: "value", message: "Gün sayısı girin." }],
    });
    expect(
      call("core.settings.save", { key: "days", value: {}, version: 1 })
    ).toMatchObject({ fields: [{ field: "value.days" }] });
    expect(
      valueOf(call("core.settings.save", { key: "other", value: "yedi" }))
    ).toBe(1);
    expect(() =>
      call("core.settings.save", { key: "broken", value: 1 })
    ).toThrow(RangeError);
  });

  test("should answer the program's words, under the channels the engine names", () => {
    const { call } = open({
      terms: { object: "Araç" },
      channels: { terms: "kernel.terms" },
    });
    expect(valueOf(call("kernel.terms", {}))).toEqual({ object: "Araç" });
    expect(call("kernel.terms", 5)).toMatchObject({ code: "INVALID" });
    expect(valueOf(open().call("core.terms.get"))).toEqual({});
  });
});

describe("createSettingStore", () => {
  test("should work on an engine's own table without a migration", () => {
    const table = defineTable({
      name: "service_setting",
      prefix: "service_",
      class: "main",
      columns: { name: { type: "text" }, body: { type: "json" } },
    });
    const db = new DatabaseSync(":memory:");
    migrateModules(db, [
      defineEngineModule({
        name: "service",
        layer: "engine",
        tables: [table],
        steps: [
          `CREATE TABLE service_setting (${COMMON_COLUMNS_SQL}, name TEXT NOT NULL, body TEXT NOT NULL);
           ${liveUniqueIndexSql("service_setting_name_idx", "service_setting", ["name"])};`,
        ],
      }),
    ]);
    const { data } = createEngineContext(db);
    const settings = createSettingStore(data, {
      table,
      columns: { key: "name", value: "body" },
      texts: { versionRequired: "Sürüm?" },
    });
    expect(settings.save("shell.started", true)).toBe(1);
    expect(settings.entry("shell.started")).toEqual({
      value: true,
      version: 1,
    });
    expect(() => settings.save("shell.started", false)).toThrow("Sürüm?");
    expect(settings.save("shell.started", false, 1)).toBe(2);
    expect(() => settings.save("shell.started", 1, 1)).toThrow(DataError);
  });

  test("should refuse a column the table does not have", () => {
    const { data } = openOperationWorld();
    expect(() =>
      createSettingStore(data, { table: SETTING.table, columns: { key: "ad" } })
    ).toThrow('createSettingStore: shop_setting has no column "ad"');
    expect(() =>
      createSettingStore(data, {
        table: SETTING.table,
        columns: { value: "value_json; --" },
      })
    ).toThrow(TypeError);
  });
});

describe("firstRunOps", () => {
  test("should offer the first start to a new file only, until it is marked done", () => {
    const { world, data, settings, undo } = openOperationWorld();
    let records = 0;
    const ops = firstRunOps(world, {
      data,
      settings,
      hasRecords: () => records > 0,
    });
    const first = () => valueOf(ops["shell.firstRun"]?.({}));
    expect(first()).toEqual({ due: true, company: null });
    records = 1;
    expect(first()).toMatchObject({ due: false });
    records = 0;
    settings.save("shell.started", false);
    expect(valueOf(ops["shell.firstRun.done"]?.())).toEqual({ done: true });
    expect(first()).toMatchObject({ due: false });
    // Marked twice, nothing changes; and it is no step "Geri al" would take back.
    expect(valueOf(ops["shell.firstRun.done"]?.({}))).toEqual({ done: false });
    expect(settings.entry("shell.started")).toEqual({
      value: true,
      version: 2,
    });
    expect(undo.steps()).toEqual([]);
  });

  test("should mark a file never marked before, by the engine's own marker", () => {
    const { world, data, settings } = openOperationWorld();
    const ops = firstRunOps(world, {
      data,
      settings,
      hasRecords: () => false,
      marker: "core.ready",
      channels: { done: "core.ready.done" },
    });
    expect(valueOf(ops["core.ready.done"]?.())).toEqual({ done: true });
    expect(settings.read("core.ready")).toBe(true);
  });
});
