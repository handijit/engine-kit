import { describe, expect, test } from "vitest";

import {
  createTrialGuard,
  defineTrialCounters,
  describeTrialUsage,
  trialPeriod,
} from "../../lib/index";
import type { AccessCheckLike, LicenseLike } from "../../lib/index";

const COUNTERS = defineTrialCounters([
  { key: "urun", label: "ürün", window: "total" },
  { key: "belge_aylik", label: "belge", window: "monthly" },
  { key: "fis_gunluk", label: "fiş", window: "daily" },
  { key: "depo", label: "depo", window: "structure", source: "data" },
]);

describe("defineTrialCounters", () => {
  test("should check and freeze the counters, each with its source", () => {
    expect(COUNTERS.keys).toEqual([
      "urun",
      "belge_aylik",
      "fis_gunluk",
      "depo",
    ]);
    expect(COUNTERS.get("urun")).toEqual({
      key: "urun",
      label: "ürün",
      window: "total",
      source: "data",
    });
    expect(COUNTERS.has("depo")).toBe(true);
    expect(COUNTERS.has("yok")).toBe(false);
    expect(() => COUNTERS.get("yok")).toThrow(
      'trial counters: no counter named "yok"'
    );
    expect(Object.isFrozen(COUNTERS.list)).toBe(true);
  });

  test.each([
    ["not a list", "urun", /expected a list of counters/],
    [
      "a key",
      [{ key: "Ürün", label: "x", window: "total" }],
      /a key is lower-case letters/,
    ],
    [
      "a long key",
      [{ key: "a".repeat(41), label: "x", window: "total" }],
      /a key is lower-case letters/,
    ],
    [
      "a label",
      [{ key: "a", label: " ", window: "total" }],
      /"a" needs a label/,
    ],
    [
      "a window",
      [{ key: "a", label: "A", window: "weekly" }],
      /expected total, structure, monthly or daily/,
    ],
    [
      "a source",
      [{ key: "a", label: "A", window: "total", source: "cloud" }],
      /expected data or main/,
    ],
    [
      "a key twice",
      [
        { key: "a", label: "A", window: "total" },
        { key: "a", label: "B", window: "daily" },
      ],
      /"a" is defined twice/,
    ],
  ])("should refuse %s", (_name, counters, message) => {
    expect(() => defineTrialCounters(counters as never)).toThrow(message);
    expect(() => defineTrialCounters(counters as never)).toThrow(
      /^defineTrialCounters: /
    );
  });
});

describe("trialPeriod", () => {
  test("should give the company's day and month, both ends, in its time zone", () => {
    expect(
      trialPeriod("daily", "2026-11-14T21:30:00.000Z", "Europe/Istanbul")
    ).toEqual({
      from: "2026-11-14T21:00:00.000Z",
      to: "2026-11-15T21:00:00.000Z",
      fromDate: "2026-11-15",
      toDate: "2026-11-16",
    });
    expect(
      trialPeriod("monthly", "2026-12-31T22:00:00.000Z", "Europe/Istanbul")
    ).toEqual({
      from: "2026-12-31T21:00:00.000Z",
      to: "2027-01-31T21:00:00.000Z",
      fromDate: "2027-01-01",
      toDate: "2027-02-01",
    });
    expect(
      trialPeriod("monthly", "2024-02-10T12:00:00.000Z", "UTC")
    ).toMatchObject({ fromDate: "2024-02-01", toDate: "2024-03-01" });
    // A day across a clock change is 23 hours long.
    expect(
      trialPeriod("daily", "2026-03-08T12:00:00.000Z", "America/New_York")
    ).toEqual({
      from: "2026-03-08T05:00:00.000Z",
      to: "2026-03-09T04:00:00.000Z",
      fromDate: "2026-03-08",
      toDate: "2026-03-09",
    });
  });

  test("should give no period for a total or structure window", () => {
    expect(trialPeriod("total", "x", "UTC")).toBeNull();
    expect(
      trialPeriod("structure", "2026-11-14T00:00:00.000Z", "UTC")
    ).toBeNull();
  });

  test("should refuse an instant that is not one, and an unknown window", () => {
    for (const at of ["2026-11-14", "2026-02-30T00:00:00.000Z", ""]) {
      expect(() => trialPeriod("daily", at, "UTC")).toThrow(
        /^trialPeriod: expected an instant/
      );
    }
    expect(() =>
      trialPeriod("weekly" as never, "2026-11-14T00:00:00.000Z", "UTC")
    ).toThrow(
      'trialPeriod: expected the window total, structure, monthly or daily, received "weekly"'
    );
    expect(() =>
      trialPeriod("daily", "2026-11-14T00:00:00.000Z", "Mars/Olympus")
    ).toThrow(RangeError);
  });
});

describe("describeTrialUsage", () => {
  test("should list each counter with its use, limit and what is left", () => {
    expect(
      describeTrialUsage({
        counters: COUNTERS,
        usage: { urun: 25, belge_aylik: 3 },
        limits: { urun: 20, belge_aylik: 30 },
      })
    ).toEqual([
      {
        key: "urun",
        label: "ürün",
        window: "total",
        used: 25,
        max: 20,
        remaining: 0,
        isReached: true,
      },
      {
        key: "belge_aylik",
        label: "belge",
        window: "monthly",
        used: 3,
        max: 30,
        remaining: 27,
        isReached: false,
      },
      {
        key: "fis_gunluk",
        label: "fiş",
        window: "daily",
        used: 0,
        max: null,
        remaining: null,
        isReached: false,
      },
      {
        key: "depo",
        label: "depo",
        window: "structure",
        used: 0,
        max: null,
        remaining: null,
        isReached: false,
      },
    ]);
  });
});

describe("createTrialGuard", () => {
  type Channel =
    "products:save" | "products:list" | "docs:approve" | "docs:print";
  const license = (
    entitled: boolean,
    verdict: (limit?: string, used?: number) => AccessCheckLike
  ): LicenseLike => ({
    isEntitled: () => entitled,
    check: verdict,
  });
  const limited = license(true, (limit, used = 0) =>
    limit === "urun" && used >= 20
      ? { isAllowed: false, reason: "limit-reached", limit, max: 20 }
      : { isAllowed: true }
  );
  const setup = (
    options: Partial<Parameters<typeof createTrialGuard<Channel>>[0]> = {}
  ) =>
    createTrialGuard<Channel>({
      counters: COUNTERS,
      license: limited,
      writes: ["products:save", "docs:approve", "docs:print"],
      rules: {
        "products:save": (input) =>
          (input as { id?: string } | undefined)?.id === undefined
            ? "urun"
            : null,
        "docs:approve": async () => ["belge_aylik", "fis_gunluk"],
      },
      usage: async (keys) =>
        Object.fromEntries(keys.map((key) => [key, key === "urun" ? 20 : 1])),
      ...options,
    });

  test("should let reads, edits and writes without a rule through, and refuse a counted write at the limit", async () => {
    const guard = setup();
    expect(await guard.check("products:list")).toEqual({ ok: true });
    expect(await guard.check("products:save", { id: "x" })).toEqual({
      ok: true,
    });
    expect(await guard.check("docs:print")).toEqual({ ok: true });
    expect(await guard.check("docs:approve")).toEqual({ ok: true });
    expect(await guard.check("products:save", {})).toEqual({
      ok: false,
      code: "LIMIT_REACHED",
      message:
        "Deneme sürümünde en çok 20 ürün kullanılabilir. Sınırsız kullanım için abone olun.",
      counter: "urun",
      max: 20,
    });
    expect(guard.isWrite("products:save")).toBe(true);
    expect(guard.isWrite("products:list")).toBe(false);
    expect(await guard.usage()).toEqual({
      urun: 20,
      belge_aylik: 1,
      fis_gunluk: 1,
      depo: 1,
    });
  });

  test("should refuse every write and nothing else when no license is in force", async () => {
    const guard = setup({
      license: license(false, () => ({ isAllowed: true })),
      texts: { notEntitled: "Abone olun." },
    });
    const refused = {
      ok: false,
      code: "NOT_ENTITLED",
      message: "Abone olun.",
      counter: null,
      max: null,
    };
    expect(await guard.check("docs:print")).toEqual(refused);
    expect(await guard.check("products:list")).toEqual({ ok: true });
    const lapsed = setup({
      license: license(true, () => ({
        isAllowed: false,
        reason: "not-entitled",
        limit: null,
        max: null,
      })),
    });
    expect(await lapsed.check("products:save", {})).toMatchObject({
      ok: false,
      code: "NOT_ENTITLED",
    });
  });

  test("should read a limit the license leaves unset as 0", async () => {
    const guard = setup({
      license: license(true, (limit) => ({
        isAllowed: false,
        reason: "limit-reached",
        limit: limit ?? null,
        max: null,
      })),
    });
    expect(await guard.check("products:save", {})).toMatchObject({
      code: "LIMIT_REACHED",
      max: 0,
    });
  });

  test("should refuse a rule naming an unknown counter and a usage that is not a count", async () => {
    await expect(
      setup({ rules: { "products:save": () => "yok" } }).check("products:save")
    ).rejects.toThrow('no counter named "yok"');
    await expect(
      setup({ usage: async () => ({ urun: 1.5 }) }).check("products:save", {})
    ).rejects.toThrow(
      'createTrialGuard: usage answered 1.5 for "urun"; expected a count of 0 or more'
    );
  });

  test("should refuse a rule for a channel that does not write, or one that is not a function", () => {
    expect(() => setup({ rules: { "products:list": () => null } })).toThrow(
      'createTrialGuard: "products:list" counts against the trial but is not one of the writes'
    );
    expect(() =>
      setup({ rules: { "products:save": "urun" as never } })
    ).toThrow(
      'createTrialGuard: the rule of "products:save" must be a function'
    );
  });
});
