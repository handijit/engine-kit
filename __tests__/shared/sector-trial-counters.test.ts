import { describe, expect, test } from "vitest";

import {
  composeSector,
  composeTrialCounters,
  createTrialGuard,
  defineSector,
  defineTrialCounters,
  describeTrialUsage,
} from "../../lib/index";
import type { AccessCheckLike, LicenseLike } from "../../lib/index";

// The engine's own counters (stock extraction §5.3) and two sectors' additions: SKT counts lots
// and the month's batch decisions in the data process, Barkodlu counts paired devices in main.
const ENGINE_COUNTERS = defineTrialCounters([
  { key: "urun", label: "ürün", window: "total" },
  { key: "depo", label: "depo", window: "structure" },
  { key: "belge_aylik", label: "belge", window: "monthly" },
]);

const SKT = defineSector({
  id: "skt",
  label: "Tarih takibi",
  trialCounters: [
    {
      key: "parti",
      label: "parti",
      window: "total",
      count: { table: "stock_lot" },
    },
    {
      key: "karar_aylik",
      label: "parti kararı",
      window: "monthly",
      count: {
        table: "stocksales_batch_decision",
        where: "t.kind IN ('return', 'discount', 'destroy')",
        time: { column: "created_at", kind: "instant" },
        includeDeleted: true,
      },
    },
  ],
});

const BARKODLU = defineSector({
  id: "barkodlu",
  label: "Okutma",
  trialCounters: [
    {
      key: "okutma_cihazi",
      label: "okutma cihazı",
      window: "structure",
      source: "main",
    },
  ],
});

const shell = {
  groups: [{ id: "work", items: [{ id: "products", label: "Ürünler" }] }],
  sectorItem: (section: { id: string; label: string }) => section,
  trialCounters: ENGINE_COUNTERS,
};

describe("defineSector's trial counters", () => {
  test("should keep each counter with its source and its count, frozen", () => {
    expect(SKT.trialCounters).toEqual([
      {
        key: "parti",
        label: "parti",
        window: "total",
        source: "data",
        count: { table: "stock_lot" },
      },
      {
        key: "karar_aylik",
        label: "parti kararı",
        window: "monthly",
        source: "data",
        count: {
          table: "stocksales_batch_decision",
          where: "t.kind IN ('return', 'discount', 'destroy')",
          time: { column: "created_at", kind: "instant" },
          includeDeleted: true,
        },
      },
    ]);
    expect(BARKODLU.trialCounters).toEqual([
      {
        key: "okutma_cihazi",
        label: "okutma cihazı",
        window: "structure",
        source: "main",
      },
    ]);
    expect(Object.isFrozen(SKT.trialCounters)).toBe(true);
    expect(Object.isFrozen(SKT.trialCounters[1])).toBe(true);
    expect(defineSector({ id: "yok", label: "Yok" }).trialCounters).toEqual([]);
  });

  const base = { id: "skt", label: "SKT" };
  const lot = { table: "stock_lot" };
  test.each([
    [{ trialCounters: "x" }, /trialCounters must be a list/],
    [
      {
        trialCounters: [
          { key: "Parti", label: "p", window: "total", count: lot },
        ],
      },
      /lower-case letters/,
    ],
    [
      {
        trialCounters: [
          { key: "parti", label: "", window: "total", count: lot },
        ],
      },
      /needs a label/,
    ],
    [
      {
        trialCounters: [
          { key: "parti", label: "p", window: "weekly", count: lot },
        ],
      },
      /expected total, structure/,
    ],
    [
      {
        trialCounters: [
          {
            key: "parti",
            label: "p",
            window: "total",
            source: "lan",
            count: lot,
          },
        ],
      },
      /expected data or main/,
    ],
    [
      {
        trialCounters: [
          { key: "parti", label: "p", window: "total", count: lot },
          { key: "parti", label: "p", window: "total", count: lot },
        ],
      },
      /"parti" is defined twice/,
    ],
    [
      {
        trialCounters: [
          {
            key: "cihaz",
            label: "c",
            window: "structure",
            source: "main",
            count: lot,
          },
        ],
      },
      /counted in main; it takes no count/,
    ],
    [
      { trialCounters: [{ key: "parti", label: "p", window: "total" }] },
      /"parti" needs its count/,
    ],
    [
      {
        trialCounters: [
          { key: "parti", label: "p", window: "total", count: null },
        ],
      },
      /"parti" needs its count/,
    ],
    [
      {
        trialCounters: [
          {
            key: "parti",
            label: "p",
            window: "total",
            count: { table: "stock lot" },
          },
        ],
      },
      /names the table "stock lot"/,
    ],
    [
      {
        trialCounters: [
          { key: "parti", label: "p", window: "total", count: { table: 1 } },
        ],
      },
      /names the table 1/,
    ],
    [
      {
        trialCounters: [
          {
            key: "parti",
            label: "p",
            window: "total",
            count: { table: "t", where: "1; DROP TABLE t" },
          },
        ],
      },
      /one SQL expression/,
    ],
    [
      {
        trialCounters: [
          {
            key: "parti",
            label: "p",
            window: "total",
            count: { table: "t", where: 1 },
          },
        ],
      },
      /one SQL expression/,
    ],
    [
      {
        trialCounters: [
          { key: "k", label: "k", window: "monthly", count: { table: "t" } },
        ],
      },
      /needs the time column/,
    ],
    [
      {
        trialCounters: [
          {
            key: "k",
            label: "k",
            window: "total",
            count: { table: "t", time: { column: "c", kind: "instant" } },
          },
        ],
      },
      /takes no time column/,
    ],
    [
      {
        trialCounters: [
          {
            key: "k",
            label: "k",
            window: "daily",
            count: { table: "t", time: { column: "c", kind: "week" } },
          },
        ],
      },
      /is \{ column, kind/,
    ],
    [
      {
        trialCounters: [
          {
            key: "k",
            label: "k",
            window: "daily",
            count: { table: "t", time: { column: "c d", kind: "date" } },
          },
        ],
      },
      /is \{ column, kind/,
    ],
    [
      {
        trialCounters: [
          {
            key: "k",
            label: "k",
            window: "daily",
            count: { table: "t", time: { kind: "date" } },
          },
        ],
      },
      /is \{ column, kind/,
    ],
    [
      {
        trialCounters: [
          {
            key: "k",
            label: "k",
            window: "daily",
            count: { table: "t", time: null },
          },
        ],
      },
      /is \{ column, kind/,
    ],
    [
      {
        trialCounters: [
          {
            key: "k",
            label: "k",
            window: "total",
            count: { table: "t", includeDeleted: "yes" },
          },
        ],
      },
      /true or false/,
    ],
  ])("should refuse a mistaken counter (%#)", (spec, message) => {
    expect(() => defineSector({ ...base, ...spec } as never)).toThrow(message);
  });

  test("should name defineSector in its refusals", () => {
    expect(() =>
      defineSector({
        ...base,
        trialCounters: [{ key: "", label: "x", window: "total" }],
      } as never)
    ).toThrow(/^defineSector: /);
  });
});

describe("composeTrialCounters", () => {
  test("should add the sector's counters after the engine's and give the data process their counts", () => {
    const composed = composeTrialCounters({
      counters: ENGINE_COUNTERS,
      sector: SKT,
    });
    expect(composed.counters.keys).toEqual([
      "urun",
      "depo",
      "belge_aylik",
      "parti",
      "karar_aylik",
    ]);
    expect(composed.counters.get("parti")).toEqual({
      key: "parti",
      label: "parti",
      window: "total",
      source: "data",
    });
    expect(composed.counts).toEqual([
      { counter: "parti", table: "stock_lot" },
      {
        counter: "karar_aylik",
        table: "stocksales_batch_decision",
        where: "t.kind IN ('return', 'discount', 'destroy')",
        time: { column: "created_at", kind: "instant" },
        includeDeleted: true,
      },
    ]);
    expect(Object.isFrozen(composed.counts)).toBe(true);
  });

  test("should give a counter counted in main no count", () => {
    const composed = composeTrialCounters({
      counters: ENGINE_COUNTERS,
      sector: BARKODLU,
    });
    expect(composed.counters.get("okutma_cihazi").source).toBe("main");
    expect(composed.counts).toEqual([]);
  });

  test("should work without the engine's counters or a sector", () => {
    expect(composeTrialCounters({}).counters.keys).toEqual([]);
    expect(composeTrialCounters({ sector: SKT }).counters.keys).toEqual([
      "parti",
      "karar_aylik",
    ]);
    expect(
      composeTrialCounters({ counters: ENGINE_COUNTERS }).counters.keys
    ).toEqual(["urun", "depo", "belge_aylik"]);
    // A sector declared by hand, its source left out, is counted in the data process.
    expect(
      composeTrialCounters({
        sector: {
          trialCounters: [
            {
              key: "parti",
              label: "parti",
              window: "total",
              count: { table: "stock_lot" },
            },
          ],
        },
      }).counters.get("parti").source
    ).toBe("data");
  });

  test("should refuse a sector counter the engine already has", () => {
    const sector = defineSector({
      id: "x",
      label: "X",
      trialCounters: [
        {
          key: "urun",
          label: "ürün",
          window: "total",
          count: { table: "product_product" },
        },
      ],
    });
    expect(() =>
      composeTrialCounters({ counters: ENGINE_COUNTERS, sector })
    ).toThrow(
      "composeTrialCounters: the sector's trial counter \"urun\" is one of the engine's"
    );
    expect(() => composeSector({ engine: shell, sector })).toThrow(
      /^composeSector: the sector's trial counter "urun"/
    );
  });
});

describe("composeSector's trial counters", () => {
  test("should answer the engine's counters with the sector's and the sector's counts", () => {
    const program = composeSector({ engine: shell, sector: SKT });
    expect(program.trialCounters.keys).toEqual([
      "urun",
      "depo",
      "belge_aylik",
      "parti",
      "karar_aylik",
    ]);
    expect(program.trialCounts.map((count) => count.counter)).toEqual([
      "parti",
      "karar_aylik",
    ]);
  });

  test("should answer the engine's counters without a sector, and none without either", () => {
    expect(composeSector({ engine: shell }).trialCounters.keys).toEqual([
      "urun",
      "depo",
      "belge_aylik",
    ]);
    const bare = { ...shell, trialCounters: undefined };
    expect(composeSector({ engine: bare }).trialCounters.keys).toEqual([]);
    expect(composeSector({ engine: bare }).trialCounts).toEqual([]);
  });
});

const licenseOf = (limits: Record<string, number>): LicenseLike => ({
  isEntitled: () => true,
  check: (limit?: string, used = 0): AccessCheckLike => {
    if (limit === undefined || !Object.hasOwn(limits, limit))
      return { isAllowed: true };
    const max = limits[limit] as number;
    return used < max
      ? { isAllowed: true }
      : { isAllowed: false, reason: "limit-reached", limit, max };
  },
});

describe("createTrialGuard with a counter counted in main", () => {
  const counters = composeTrialCounters({
    counters: ENGINE_COUNTERS,
    sector: BARKODLU,
  }).counters;
  type Channel = "lan:pair" | "documents:approve" | "products:save";

  const setup = (devices: number | (() => Promise<number>)) => {
    const asked: (readonly string[])[] = [];
    const guard = createTrialGuard<Channel>({
      counters,
      license: licenseOf({ okutma_cihazi: 1, belge_aylik: 30 }),
      writes: ["lan:pair", "documents:approve", "products:save"],
      rules: {
        "lan:pair": () => "okutma_cihazi",
        "documents:approve": () => ["belge_aylik", "okutma_cihazi"],
        "products:save": () => "urun",
      },
      usage: async (keys) => {
        asked.push(keys);
        return { urun: 3, depo: 1, belge_aylik: 4 };
      },
      mainCounts: {
        okutma_cihazi: typeof devices === "number" ? () => devices : devices,
      },
    });
    return { guard, asked };
  };

  test("should read the counter from main, never from the data process", async () => {
    const { guard, asked } = setup(1);
    expect(await guard.check("lan:pair")).toEqual({
      ok: false,
      code: "LIMIT_REACHED",
      message:
        "Deneme sürümünde en çok 1 okutma cihazı kullanılabilir. Sınırsız kullanım için abone olun.",
      counter: "okutma_cihazi",
      max: 1,
    });
    expect(asked).toEqual([]);
    expect(await setup(0).guard.check("lan:pair")).toEqual({ ok: true });
  });

  test("should ask the data process only for its own keys when a call counts both", async () => {
    const { guard, asked } = setup(async () => 0);
    expect(await guard.check("documents:approve")).toEqual({ ok: true });
    expect(await guard.check("products:save")).toEqual({ ok: true });
    expect(asked).toEqual([["belge_aylik"], ["urun"]]);
  });

  test("should give Settings every counter's value from both sides", async () => {
    const { guard, asked } = setup(1);
    const usage = await guard.usage();
    expect(usage).toEqual({
      urun: 3,
      depo: 1,
      belge_aylik: 4,
      okutma_cihazi: 1,
    });
    expect(asked).toEqual([["urun", "depo", "belge_aylik"]]);
    expect(await guard.usage(["okutma_cihazi"])).toEqual({ okutma_cihazi: 1 });
    expect(asked).toHaveLength(1);
    expect(
      describeTrialUsage({
        counters,
        usage,
        limits: { okutma_cihazi: 1 },
      }).find((row) => row.key === "okutma_cihazi")
    ).toEqual({
      key: "okutma_cihazi",
      label: "okutma cihazı",
      window: "structure",
      used: 1,
      max: 1,
      remaining: 0,
      isReached: true,
    });
    await expect(guard.usage(["yok"])).rejects.toThrow(
      'no counter named "yok"'
    );
  });

  test("should refuse a count of main that is not a count", async () => {
    await expect(setup(-1).guard.check("lan:pair")).rejects.toThrow(
      `createTrialGuard: main's count answered -1 for "okutma_cihazi"; expected a count of 0 or more`
    );
  });

  test("should refuse main's counts that do not match the counters", () => {
    const options = {
      counters,
      license: licenseOf({}),
      writes: [] as string[],
      usage: async () => ({}),
    };
    expect(() => createTrialGuard(options)).toThrow(
      'createTrialGuard: "okutma_cihazi" is counted in main and needs its count in mainCounts'
    );
    expect(() =>
      createTrialGuard({
        ...options,
        mainCounts: { okutma_cihazi: () => 0, urun: () => 0 },
      })
    ).toThrow(
      'createTrialGuard: "urun" has a count in main but is not a counter counted in main'
    );
    expect(() =>
      createTrialGuard({
        ...options,
        mainCounts: { okutma_cihazi: () => 0, yok: () => 0 },
      })
    ).toThrow('"yok" has a count in main but is not a counter counted in main');
    expect(() =>
      createTrialGuard({
        ...options,
        mainCounts: { okutma_cihazi: 1 as never },
      })
    ).toThrow(
      'createTrialGuard: the count of "okutma_cihazi" in main must be a function'
    );
  });
});
