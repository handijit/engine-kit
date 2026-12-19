import { describe, expect, test } from "vitest";

import {
  createOpCaller,
  recordChannelNames,
  recordChannelRules,
  recordChannels,
} from "../../../lib/index";
import { recordOps } from "../../../lib/sqlite";
import { CATEGORY, openRecordWorld, PRODUCT } from "../../support/records";

const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";

describe("recordOps", () => {
  test("should answer every channel of the record through its schemas", () => {
    const world = openRecordWorld();
    const channels = recordChannels(PRODUCT);
    const call = createOpCaller(channels, recordOps(world.products));
    const saved = call("products:save", { code: "A", name: "Ayran" }) as {
      ok: true;
      row: { id: string; version: number };
    };
    expect(saved).toMatchObject({ ok: true, row: { version: 1 } });
    const { id } = saved.row;
    expect(call("products:get", id)).toMatchObject({ ok: true, row: { id } });
    expect(call("products:list", {})).toMatchObject({ total: 1 });
    expect(call("products:save", { code: "a", name: "Başka" })).toMatchObject({
      ok: false,
      code: "CONFLICT",
      fields: [{ field: "code" }],
    });
    expect(call("products:get", ID)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(
      call("products:bulk-update", {
        items: [{ id, version: 1 }],
        patch: { price: 1 },
      })
    ).toMatchObject({ ok: true, changed: 1 });
    expect(call("products:export", {})).toMatchObject({ name: "Ürünler" });
    expect(call("products:print", { kind: "detail", id })).toMatchObject({
      kind: "detail",
    });
    expect(call("products:print", { kind: "detail", id: ID })).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    const request = {
      fileName: "u.csv",
      mapping: { code: 0, name: 1 },
      rows: [["B", "Bal"]],
    };
    expect(call("products:import-preview", request)).toMatchObject({
      createCount: 1,
    });
    const commit = call("products:import-commit", request) as {
      ok: true;
      batchId: number;
    };
    expect(call("products:import-undo", commit.batchId)).toMatchObject({
      ok: true,
      done: 1,
    });
    expect(call("products:remove", { id, version: 2 })).toMatchObject({
      ok: true,
      row: { version: 3 },
    });
    expect(call("products:restore", { id, version: 3 })).toMatchObject({
      ok: true,
      row: { version: 4 },
    });
    expect(
      call("products:bulk-remove", { items: [{ id, version: 4 }] })
    ).toMatchObject({ ok: true, changed: 1 });
    expect(() => call("products:save", { code: 1 })).toThrow(/geçerli değil/);
  });

  test("should refuse every operation of a module the program has off", () => {
    const world = openRecordWorld();
    const ops = recordOps(world.products, {
      isModuleOn: (module) => module !== "stok",
    });
    expect(ops["products:save"]?.({ code: "A", name: "Ayran" })).toEqual({
      ok: false,
      code: "ENGINE_MODULE_OFF",
      message: "Bu bölüm bu programda kapalı.",
      fields: [],
      details: {},
    });
    expect(() => ops["products:list"]?.({})).toThrow(
      "Bu bölüm bu programda kapalı."
    );
    expect(world.products.list().total).toBe(0);
  });

  test("should let a fault through", () => {
    const world = openRecordWorld();
    world.context.events.on("test.product.saved", () => {
      throw new Error("disk");
    });
    const ops = recordOps(world.products);
    expect(() => ops["products:save"]?.({ code: "A", name: "Ayran" })).toThrow(
      "disk"
    );
  });

  test("should have only the channels a record declares", () => {
    const world = openRecordWorld();
    expect(Object.keys(recordOps(world.categories))).toEqual(
      Object.values(recordChannelNames(CATEGORY))
    );
  });
});

describe("record channels with access", () => {
  test("should give every channel the requirement access's channel rules take", () => {
    const rules = {
      ...recordChannelRules(PRODUCT),
      ...recordChannelRules(CATEGORY),
    };
    expect(Object.keys(rules).sort()).toEqual(
      [
        ...Object.keys(recordChannels(PRODUCT)),
        ...Object.keys(recordChannels(CATEGORY)),
      ].sort()
    );
    expect(rules["products:list"]).toEqual({
      access: "read",
      permissions: ["products.read"],
    });
    expect(rules["products:save"]).toEqual({
      access: "write",
      permissions: ["products.write"],
    });
    expect(rules["products:bulk-remove"]).toEqual({
      access: "write",
      permissions: ["products.remove"],
    });
    expect(rules["category:save"]).toEqual({
      access: "write",
      permissions: [],
    });
  });
});
