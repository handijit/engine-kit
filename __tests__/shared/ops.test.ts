import { DataError } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  answered,
  createOpCaller,
  done,
  ENGINE_KIT_TEXTS,
  EngineError,
  isForeignKeyError,
  refusalOf,
  refusedWithin,
  saved,
  trialRefusal,
} from "../../lib/index";
import type { ChannelMap, OpsOf, StandardSchema } from "../../lib/index";

/** A schema that takes a whole number of at least 1 under `n`. */
const countSchema: StandardSchema<unknown, { n: number }> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) =>
      typeof value === "object" &&
      value !== null &&
      Number.isInteger((value as { n?: unknown }).n)
        ? { value: value as { n: number } }
        : {
            issues: [
              { message: "Sayı girin.", path: ["items", { key: 0 }, "n"] },
              { message: "Eksik." },
            ],
          },
  },
};
const asyncSchema: StandardSchema = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: async (value) => ({ value }),
  },
};

describe("refusals", () => {
  test("should answer a ServiceError as a refusal and throw anything else again", () => {
    const error = new EngineError("Stok yetmez", "NEGATIVE_STOCK" as never, {
      fields: [{ field: "qty", message: "Az" }],
      details: { left: 2 },
    });
    expect(refusalOf(error)).toEqual({
      ok: false,
      code: "NEGATIVE_STOCK",
      message: "Stok yetmez",
      fields: [{ field: "qty", message: "Az" }],
      details: { left: 2 },
    });
    expect(
      refusalOf(error, { codes: { NEGATIVE_STOCK: "CONFLICT" } }).code
    ).toBe("CONFLICT");
    expect(refusalOf(error, { codes: { OTHER: "X" } }).code).toBe(
      "NEGATIVE_STOCK"
    );
    expect(refusalOf(new DataError("Eski", "VERSION_CONFLICT")).code).toBe(
      "VERSION_CONFLICT"
    );
    const fault = new Error("disk");
    expect(() => refusalOf(fault)).toThrow(fault);
  });

  test("should tell SQLite's broken foreign key by its code or its message", () => {
    expect(
      isForeignKeyError(Object.assign(new Error("x"), { errcode: 787 }))
    ).toBe(true);
    expect(isForeignKeyError(new Error("FOREIGN KEY constraint failed"))).toBe(
      true
    );
    expect(
      isForeignKeyError(Object.assign(new Error("x"), { errcode: 19 }))
    ).toBe(false);
    expect(isForeignKeyError("FOREIGN KEY constraint failed")).toBe(false);
  });

  test("should answer a save, an action and an answer of its own, or their refusal", () => {
    const refuse = (): never => {
      throw new EngineError("Yok", "NOT_FOUND");
    };
    expect(saved(() => "id-1")).toEqual({ ok: true, id: "id-1" });
    expect(saved(refuse)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(done(() => {})).toEqual({ ok: true });
    expect(done(refuse, { codes: { NOT_FOUND: "GONE" } })).toMatchObject({
      ok: false,
      code: "GONE",
    });
    expect(answered(() => ({ ok: true, number: 7 }))).toEqual({
      ok: true,
      number: 7,
    });
    expect(answered(refuse)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(() =>
      saved(() => {
        throw new Error("disk");
      })
    ).toThrow("disk");
  });

  test("should answer a removal a foreign key still holds as the in-use refusal", () => {
    const blocked = (): void => {
      throw Object.assign(new Error("FOREIGN KEY constraint failed"), {
        errcode: 787,
      });
    };
    expect(done(blocked)).toEqual({
      ok: false,
      code: "CONFLICT",
      message: ENGINE_KIT_TEXTS.inUse,
      fields: [],
      details: {},
    });
    expect(done(blocked, { texts: { inUse: "Kullanımda." } })).toMatchObject({
      message: "Kullanımda.",
    });
  });

  test("should undo the work of a step whose answer is a refusal, and keep a success", () => {
    const log: string[] = [];
    const transaction = <T>(work: () => T): T => {
      const mark = log.length;
      try {
        return work();
      } catch (error) {
        log.length = mark;
        throw error;
      }
    };
    expect(
      refusedWithin(transaction, () => {
        log.push("draft");
        return { ok: false, code: "WRONG_STATUS" } as const;
      })
    ).toEqual({ ok: false, code: "WRONG_STATUS" });
    expect(log).toEqual([]);
    expect(
      refusedWithin(transaction, () => {
        log.push("kept");
        return { ok: true } as const;
      })
    ).toEqual({ ok: true });
    expect(log).toEqual(["kept"]);
    expect(() =>
      refusedWithin(transaction, () => {
        log.push("lost");
        throw new Error("disk");
      })
    ).toThrow("disk");
    expect(log).toEqual(["kept"]);
  });

  test("should give a trial verdict the refusal shape with its reason, counter and limit", () => {
    expect(
      trialRefusal({
        ok: false,
        code: "LIMIT_REACHED",
        message: "Sınır",
        counter: "urun",
        max: 20,
      })
    ).toEqual({
      ok: false,
      code: "LIMIT_REACHED",
      message: "Sınır",
      fields: [],
      details: { reason: "trialLimit", counter: "urun", max: 20 },
    });
    expect(
      trialRefusal({
        ok: false,
        code: "NOT_ENTITLED",
        message: "Salt okunur",
        counter: null,
        max: null,
      }).details
    ).toEqual({ reason: "readOnly", counter: null, max: null });
  });
});

describe("createOpCaller", () => {
  const channels = {
    "items:count": { input: countSchema, output: countSchema },
    "items:ping": {},
    "items:wait": { input: asyncSchema },
  } satisfies ChannelMap;
  const ops = {
    "items:count": (input: { n: number }) => ({ n: input.n + 1 }),
    "items:ping": () => undefined,
    "items:wait": (input: unknown) => input,
  } satisfies OpsOf<typeof channels>;

  test("should parse the input by the channel's schema before the operation runs", () => {
    const call = createOpCaller(channels, ops);
    expect(call("items:count", { n: 1 })).toEqual({ n: 2 });
    expect(call("items:ping", "ignored")).toBeUndefined();
    let refusal: unknown;
    try {
      call("items:count", { n: "x" });
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(EngineError);
    expect(refusal).toMatchObject({
      code: "INVALID",
      message: ENGINE_KIT_TEXTS.invalidInput,
      fields: [
        { field: "items.0.n", message: "Sayı girin." },
        { field: "", message: "Eksik." },
      ],
    });
    const custom = createOpCaller(channels, ops, {
      texts: { invalidInput: "Düzeltin." },
    });
    expect(() => custom("items:count", {})).toThrow("Düzeltin.");
  });

  test("should refuse a channel without an operation, an unknown channel and an asynchronous schema", () => {
    expect(() =>
      createOpCaller(channels, { ...ops, "items:ping": 1 } as never)
    ).toThrow('createOpCaller: the channel "items:ping" has no operation');
    const call = createOpCaller(channels, ops);
    expect(() => call("items:nope" as never)).toThrow(
      'createOpCaller: no channel named "items:nope"'
    );
    expect(() => call("items:wait", 1)).toThrow(
      'createOpCaller: the input schema of "items:wait" is asynchronous'
    );
  });
});

describe("ENGINE_KIT_TEXTS", () => {
  test("should be frozen Turkish sentences with Turkish digit grouping", () => {
    expect(Object.isFrozen(ENGINE_KIT_TEXTS)).toBe(true);
    expect(ENGINE_KIT_TEXTS.limitReached("ürün", "monthly", 1000)).toBe(
      "Deneme sürümünde ayda en çok 1.000 ürün kullanılabilir. Sınırsız kullanım için abone olun."
    );
    expect(ENGINE_KIT_TEXTS.limitReached("depo", "structure", 2)).toContain(
      "en çok 2 depo"
    );
    expect(ENGINE_KIT_TEXTS.limitReached("fiş", "daily", 50)).toContain(
      "günde en çok 50 fiş"
    );
    expect(ENGINE_KIT_TEXTS.limitReached("x", "total", 1)).toContain(
      "en çok 1 x"
    );
    expect(ENGINE_KIT_TEXTS.fieldTooLong(1200)).toBe(
      "En çok 1.200 karakter girin."
    );
    expect(ENGINE_KIT_TEXTS.importTooMany(3)).toContain("en çok 3 yeni kayıt");
    expect(ENGINE_KIT_TEXTS.undoBulkUpdated(1500)).toBe(
      "1.500 kayıt toplu güncellendi"
    );
    expect(ENGINE_KIT_TEXTS.undoBulkRemoved(2)).toBe("2 kayıt toplu silindi");
    expect(ENGINE_KIT_TEXTS.undoRemoved("Su")).toBe("Su silindi");
    expect(ENGINE_KIT_TEXTS.undoRestored("Su")).toBe("Su geri getirildi");
    expect(ENGINE_KIT_TEXTS.fieldBelow("0,5")).toBe("En az 0,5 girin.");
  });
});
