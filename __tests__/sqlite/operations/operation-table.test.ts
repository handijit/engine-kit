import { DataError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { inputSchema, parseInput } from "../../../lib/index";
import { operation, operationTable } from "../../../lib/sqlite";
import { daysSchema, openOperationWorld } from "../../support/operations";

const anything = inputSchema((value) => ({ value }));

describe("operationTable", () => {
  test("should answer a value, a refused input and a refusal of the work", () => {
    const { world } = openOperationWorld();
    const ops = operationTable(world, "shop", {
      "shop.days": operation({
        input: daysSchema,
        run: (days) => ({ days }),
      }),
      "shop.refuse": operation({
        input: anything,
        run: () => {
          throw new DataError("Kayıt değişti.", "VERSION_CONFLICT");
        },
      }),
      "shop.fault": operation({
        input: anything,
        run: () => {
          throw new RangeError("bug");
        },
      }),
    });
    expect(ops["shop.days"]?.("5")).toEqual({ ok: true, value: { days: 5 } });
    expect(ops["shop.days"]?.({})).toMatchObject({
      ok: false,
      code: "INVALID",
      fields: [{ field: "days", message: "Gün sayısı girin." }],
    });
    expect(ops["shop.refuse"]?.()).toMatchObject({
      ok: false,
      code: "VERSION_CONFLICT",
    });
    expect(() => ops["shop.fault"]?.()).toThrow(RangeError);
  });

  test("should refuse a module that is off in the program's words", () => {
    const refuse = (texts?: { moduleOff: string }) => {
      const { world } = openOperationWorld({
        off: ["shop"],
        ...(texts === undefined ? {} : { texts }),
      });
      return operationTable(world, "shop", {
        a: operation({ input: anything, run: () => 1 }),
      })["a"]?.();
    };
    expect(refuse()).toMatchObject({
      code: "ENGINE_MODULE_OFF",
      message: "Bu bölüm bu programda kapalı.",
    });
    expect(refuse({ moduleOff: "Yok." })).toMatchObject({ message: "Yok." });
  });

  test("should write in one transaction, an undoable write as one step", () => {
    const { world, settings, undo } = openOperationWorld({
      texts: { invalidInput: "Olmadı." },
    });
    const ops = operationTable(world, "shop", {
      tracked: operation({
        input: anything,
        undo: "İki ayar",
        run: () => settings.save("a", 1) + settings.save("b", 2),
      }),
      written: operation({
        input: anything,
        write: true,
        run: () => settings.save("c", 3),
      }),
      half: operation({
        input: anything,
        write: true,
        run: () => {
          settings.save("d", 4);
          throw new DataError("Dur.", "INVALID");
        },
      }),
      days: operation({ input: daysSchema, run: () => 0 }),
    });
    expect(ops["tracked"]?.()).toEqual({ ok: true, value: 2 });
    expect(ops["written"]?.()).toEqual({ ok: true, value: 1 });
    expect(undo.steps().map((step) => step.label)).toEqual(["İki ayar"]);
    expect(ops["half"]?.()).toMatchObject({ ok: false });
    expect(settings.read("d")).toBeNull();
    expect(ops["days"]?.(null)).toMatchObject({ message: "Olmadı." });
    undo.undo();
    expect([settings.read("a"), settings.read("c")]).toEqual([null, 3]);
  });

  test("should refuse an asynchronous schema as a fault", () => {
    const { world } = openOperationWorld();
    const later = {
      "~standard": {
        version: 1,
        vendor: "test",
        validate: async (value: unknown) => ({ value }),
      },
    } as const;
    const ops = operationTable(world, "shop", {
      a: operation({ input: later, run: () => 1 }),
    });
    expect(() => ops["a"]?.()).toThrow(
      'operationTable: the input schema of "a" is asynchronous'
    );
    expect(() => parseInput(later, 1)).toThrow(
      "parseInput: the input schema is asynchronous"
    );
  });
});
