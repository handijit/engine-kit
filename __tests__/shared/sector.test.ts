import { describe, expect, test, vi } from "vitest";

import {
  checkSectorSettings,
  composeSector,
  defineSector,
  readSectorSettings,
  sectorSettingDefaults,
} from "../../lib/index";
import type {
  NavItemLike,
  RegistrationItem,
  SectorSetting,
  SectorSpec,
} from "../../lib/index";

type Points = {
  reports: readonly (RegistrationItem & { title?: string })[];
  tourStops: readonly RegistrationItem[];
};

const SETTINGS: readonly SectorSetting[] = [
  {
    key: "raf_sayisi",
    label: "Raf sayısı",
    kind: "number",
    default: 4,
    min: 1,
    max: 40,
    integer: true,
  },
  { key: "oran", label: "Oran", kind: "number", default: 0.5 },
  {
    key: "etkin",
    label: "Etkin",
    kind: "boolean",
    default: true,
    description: "Açık mı",
  },
  { key: "not", label: "Not", kind: "text", default: "", maxLength: 5 },
  { key: "serbest", label: "Serbest", kind: "text", default: "x" },
  {
    key: "tur",
    label: "Tür",
    kind: "choice",
    default: "yaz",
    choices: [
      { value: "yaz", label: "Yaz" },
      { value: "kis", label: "Kış" },
    ],
  },
];

const LASTIK: SectorSpec<string, Points> = {
  id: "lastik",
  label: "Lastikçi",
  sections: [
    { id: "saklama", label: "Lastik oteli" },
    { id: "ebat", label: "Ebatlar" },
  ],
  screens: [
    {
      id: "lastik-oteli",
      label: "Otel",
      section: "saklama",
      component: "Otel",
    },
    {
      id: "ebat-listesi",
      label: "Ebat",
      section: "ebat",
      component: "Ebat",
      permission: "lastik.ebat",
    },
  ],
  settings: SETTINGS,
  terms: { product: "Lastik" },
  hide: ["kasa"],
  rename: { stok: "Depo" },
  points: {
    reports: [
      { id: "otel-doluluk" },
      { id: "efatura-ozet", addon: "e-fatura" },
    ],
  },
};

const engine = (overrides: Record<string, unknown> = {}) => ({
  groups: [
    {
      id: "ana",
      label: "Ana",
      items: [
        { id: "stok", label: "Stok" },
        { id: "satis", label: "Satış" },
      ],
    },
    { id: "para", label: "Para", items: [{ id: "kasa", label: "Kasa" }] },
    { id: "ayarlar", items: [{ id: "ayar", label: "Ayarlar" }] },
  ],
  sectorItem: (section: { id: string; label: string }): NavItemLike => ({
    id: `sektor-${section.id}`,
    label: section.label,
  }),
  points: {
    reports: [{ id: "satis-ozet" }, { id: "sms-raporu", addon: "sms" }],
    tourStops: [{ id: "giris" }],
  } satisfies Points,
  terms: { product: "Ürün", customer: "Müşteri" },
  ...overrides,
});

describe("defineSector", () => {
  test("should check and freeze the sector with its sections, screens and settings", () => {
    const sector = defineSector(LASTIK);
    expect(sector.prefix).toBe("paket_lastik_");
    expect(
      sector.sections.map((section) => [
        section.id,
        section.screens.map((s) => s.id),
      ])
    ).toEqual([
      ["saklama", ["lastik-oteli"]],
      ["ebat", ["ebat-listesi"]],
    ]);
    expect(sector.points.reports?.[1]).toEqual({
      id: "efatura-ozet",
      addon: "e-fatura",
    });
    expect(Object.isFrozen(sector)).toBe(true);
    expect(Object.isFrozen(sector.points)).toBe(true);
    expect(Object.isFrozen(sector.screens[0])).toBe(true);
    expect(sector.terms).toEqual({ product: "Lastik" });
  });

  test("should give a sector one section named after it, or none without screens", () => {
    const one = defineSector({
      id: "kuafor",
      label: "Kuaför",
      screens: [{ id: "randevu", label: "Randevu", component: 1 }],
    });
    expect(one.sections).toEqual([
      {
        id: "kuafor",
        label: "Kuaför",
        screens: [
          { id: "randevu", label: "Randevu", component: 1, section: "kuafor" },
        ],
      },
    ]);
    const bare = defineSector({ id: "bos", label: "Boş" });
    expect(bare).toMatchObject({
      sections: [],
      screens: [],
      settings: [],
      hide: [],
      rename: {},
      points: {},
      trialCounters: [],
    });
  });

  const base = { id: "lastik", label: "Lastikçi" } as SectorSpec;
  test.each([
    ["no declaration", null, /expected the sector's declaration/],
    [
      "an id",
      { ...base, id: "Lastik" },
      /the id is lower-case letters and digits/,
    ],
    ["a long id", { ...base, id: "a".repeat(35) }, /at most 34/],
    ["a label", { ...base, label: " " }, /needs a label/],
    [
      "sections not a list",
      { ...base, sections: {} },
      /sections must be a list/,
    ],
    [
      "a section id",
      { ...base, sections: [{ id: "Saklama", label: "x" }] },
      /a section id/,
    ],
    [
      "a section twice",
      {
        ...base,
        sections: [
          { id: "a", label: "A" },
          { id: "a", label: "B" },
        ],
      },
      /declared twice/,
    ],
    [
      "a section label",
      { ...base, sections: [{ id: "a", label: "" }] },
      /needs a label/,
    ],
    [
      "a section without screens",
      { ...base, sections: [{ id: "a", label: "A" }] },
      /the section "a" has no screen/,
    ],
    [
      "a screen id",
      { ...base, screens: [{ id: "Otel", label: "x", component: 1 }] },
      /a screen id/,
    ],
    [
      "a screen twice",
      {
        ...base,
        screens: [
          { id: "a", label: "A", component: 1 },
          { id: "a", label: "A", component: 1 },
        ],
      },
      /declared twice/,
    ],
    [
      "a screen label",
      { ...base, screens: [{ id: "a", label: "", component: 1 }] },
      /needs a label/,
    ],
    [
      "a screen permission",
      {
        ...base,
        screens: [{ id: "a", label: "A", component: 1, permission: " " }],
      },
      /empty permission/,
    ],
    [
      "a screen with no section",
      {
        ...base,
        sections: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
        screens: [{ id: "x", label: "X", component: 1 }],
      },
      /names no section, and the sector has 2/,
    ],
    [
      "a screen in an unknown section",
      {
        ...base,
        screens: [{ id: "x", label: "X", section: "zz", component: 1 }],
      },
      /unknown section "zz"/,
    ],
    ["screens not a list", { ...base, screens: "x" }, /screens must be a list/],
    [
      "a setting key",
      {
        ...base,
        settings: [{ key: "Raf", label: "R", kind: "boolean", default: true }],
      },
      /a setting key/,
    ],
    [
      "a setting label",
      {
        ...base,
        settings: [{ key: "r", label: "", kind: "boolean", default: true }],
      },
      /needs a label/,
    ],
    [
      "a setting kind",
      {
        ...base,
        settings: [{ key: "r", label: "R", kind: "date", default: "x" }],
      },
      /expected boolean, number, text or choice/,
    ],
    [
      "no choices",
      {
        ...base,
        settings: [
          { key: "r", label: "R", kind: "choice", default: "a", choices: [] },
        ],
      },
      /needs its choices/,
    ],
    [
      "choices not a list",
      {
        ...base,
        settings: [
          { key: "r", label: "R", kind: "choice", default: "a", choices: {} },
        ],
      },
      /needs its choices/,
    ],
    [
      "a choice",
      {
        ...base,
        settings: [
          {
            key: "r",
            label: "R",
            kind: "choice",
            default: "a",
            choices: [{ value: "a", label: "" }],
          },
        ],
      },
      /needs a value and a label/,
    ],
    [
      "a choice twice",
      {
        ...base,
        settings: [
          {
            key: "r",
            label: "R",
            kind: "choice",
            default: "a",
            choices: [
              { value: "a", label: "A" },
              { value: "a", label: "B" },
            ],
          },
        ],
      },
      /offers "a" twice/,
    ],
    [
      "a default",
      {
        ...base,
        settings: [
          { key: "r", label: "R", kind: "number", default: 50, max: 40 },
        ],
      },
      /is not a value it accepts/,
    ],
    [
      "a setting twice",
      { ...base, settings: [SETTINGS[2], SETTINGS[2]] },
      /the setting "etkin" is declared twice/,
    ],
    ["hide", { ...base, hide: [""] }, /hide names sidebar sections/],
    ["hide twice", { ...base, hide: ["a", "a"] }, /hide names a section twice/],
    ["rename", { ...base, rename: [] }, /rename must be an object of texts/],
    [
      "rename a text",
      { ...base, rename: { a: "" } },
      /maps each key to a text; "a" does not/,
    ],
    [
      "hidden and renamed",
      { ...base, hide: ["a"], rename: { a: "A" } },
      /"a" is both hidden and renamed/,
    ],
    ["terms", { ...base, terms: null }, /terms must be an object of texts/],
    ["points", { ...base, points: [] }, /points must be an object of lists/],
    [
      "a point",
      { ...base, points: { reports: "x" } },
      /the point "reports" must be a list/,
    ],
    [
      "an item id",
      { ...base, points: { reports: [{ id: "" }] } },
      /needs an id/,
    ],
    ["an item", { ...base, points: { reports: [null] } }, /needs an id/],
    [
      "an item twice",
      { ...base, points: { reports: [{ id: "a" }, { id: "a" }] } },
      /receives "a" twice/,
    ],
    [
      "an add-on id",
      { ...base, points: { reports: [{ id: "a", addon: "E-Fatura" }] } },
      /names the add-on "E-Fatura"; an add-on id is lower-case letters, digits and -/,
    ],
  ])("should refuse %s", (_name, spec, message) => {
    expect(() => defineSector(spec as SectorSpec)).toThrow(message);
    expect(() => defineSector(spec as SectorSpec)).toThrow(TypeError);
  });
});

describe("composeSector", () => {
  test("should put the sector's sections in one Sektör group and rename and hide the engine's", () => {
    const composed = composeSector({
      engine: engine({ sectorGroup: { before: "ayarlar" }, maxSections: 2 }),
      sector: defineSector(LASTIK),
    });
    expect(
      composed.groups.map((group) => [
        group.id,
        group.label,
        group.items.map((item) => `${item.id}:${item.label}`),
      ])
    ).toEqual([
      ["ana", "Ana", ["stok:Depo", "satis:Satış"]],
      [
        "sektor",
        "Sektör",
        ["sektor-saklama:Lastik oteli", "sektor-ebat:Ebatlar"],
      ],
      ["ayarlar", undefined, ["ayar:Ayarlar"]],
    ]);
    expect(composed.sections.map((section) => section.id)).toEqual([
      "saklama",
      "ebat",
    ]);
    expect(composed.settings).toEqual({
      id: "sektor",
      label: "Sektör",
      items: SETTINGS,
    });
    expect(composed.term("product")).toBe("Lastik");
    expect(composed.term("customer")).toBe("Müşteri");
    expect(() => composed.term("nope")).toThrow(
      'term: the engine has no term "nope"'
    );
    expect(Object.isFrozen(composed.points.reports)).toBe(true);
  });

  test("should answer the engine as it is without a sector, the group last by default", () => {
    const composed = composeSector({
      engine: engine({ points: undefined, terms: undefined }),
    });
    expect(composed.groups.map((group) => group.id)).toEqual([
      "ana",
      "para",
      "ayarlar",
    ]);
    expect(composed).toMatchObject({
      sections: [],
      settings: null,
      points: {},
    });
    expect(composed.trialCounters.list).toEqual([]);
    const sector = defineSector({
      ...LASTIK,
      settings: [],
      hide: [],
      rename: {},
      points: {},
      terms: {},
    });
    const placed = composeSector({
      engine: engine({ sectorGroup: { id: "sek" } }),
      sector,
      texts: { sectorGroup: "Lastik" },
    });
    expect(placed.groups.at(-1)).toMatchObject({ id: "sek", label: "Lastik" });
    expect(placed.settings).toBeNull();
  });

  test("should attach an add-on's registration items only when the license has the add-on", () => {
    const sector = defineSector(LASTIK);
    const ids = (points: Points) => [
      points.reports.map((item) => item.id),
      points.tourStops.map((item) => item.id),
    ];
    // No predicate: no add-on item is attached, the rest are.
    expect(ids(composeSector({ engine: engine(), sector }).points)).toEqual([
      ["satis-ozet", "otel-doluluk"],
      ["giris"],
    ]);
    const isAddonEnabled = vi.fn((addon: string) => addon === "e-fatura");
    expect(
      ids(composeSector({ engine: engine(), sector, isAddonEnabled }).points)
    ).toEqual([["satis-ozet", "otel-doluluk", "efatura-ozet"], ["giris"]]);
    // Asked once per add-on, whatever the number of its items.
    expect(isAddonEnabled.mock.calls).toEqual([["sms"], ["e-fatura"]]);
    // Only a strict `true` attaches an item.
    expect(
      ids(
        composeSector({
          engine: engine(),
          sector,
          isAddonEnabled: () => 1 as never,
        }).points
      )[0]
    ).toEqual(["satis-ozet", "otel-doluluk"]);
    expect(
      ids(
        composeSector({ engine: engine(), sector, isAddonEnabled: () => true })
          .points
      )[0]
    ).toEqual(["satis-ozet", "sms-raporu", "otel-doluluk", "efatura-ozet"]);
  });

  test("should check every item, attached or not, so a typo fails whatever the license", () => {
    const twice = engine({
      points: {
        reports: [{ id: "a" }, { id: "a", addon: "sms" }],
        tourStops: [],
      },
    });
    expect(() => composeSector({ engine: twice })).toThrow(
      '"a" is registered twice at the point "reports"'
    );
    const badAddon = engine({
      points: { reports: [{ id: "a", addon: "SMS" }], tourStops: [] },
    });
    expect(() =>
      composeSector({ engine: badAddon, isAddonEnabled: () => true })
    ).toThrow(
      'composeSector: an add-on id is lower-case letters, digits and - (like "e-fatura"), received "SMS"'
    );
    expect(() =>
      composeSector({ engine: engine(), isAddonEnabled: "sms" as never })
    ).toThrow("composeSector: isAddonEnabled must be a function");
    const failing = () => {
      throw new Error("license unreadable");
    };
    expect(() =>
      composeSector({ engine: engine(), isAddonEnabled: failing })
    ).toThrow("license unreadable");
  });

  test.each([
    [
      "a sectorItem that is not a function",
      { sectorItem: 1 },
      {},
      /sectorItem must be a function/,
    ],
    [
      "a hidden section the engine lacks",
      {},
      { hide: ["nope"], rename: {} },
      /the engine has no sidebar section "nope"/,
    ],
    [
      "a renamed section the engine lacks",
      {},
      { hide: [], rename: { nope: "x" } },
      /no sidebar section "nope"/,
    ],
    [
      "too many sections",
      { maxSections: 1 },
      {},
      /the sector has 2 sections; the engine allows 1/,
    ],
    [
      "a group id taken",
      { sectorGroup: { id: "ana" } },
      {},
      /the engine already has a group "ana"/,
    ],
    [
      "a section with an engine id",
      { sectorItem: () => ({ id: "stok", label: "x" }) },
      {},
      /has the id of an engine section/,
    ],
    [
      "two sections with one id",
      { sectorItem: () => ({ id: "ayni", label: "x" }) },
      {},
      /sectorItem gave two sections the same id/,
    ],
    [
      "a group to go before that is not there",
      { sectorGroup: { before: "nope" } },
      {},
      /the engine has no group "nope"/,
    ],
    [
      "a term the engine lacks",
      {},
      { terms: { nope: "x" } },
      /the engine has no term "nope"/,
    ],
    [
      "a point the engine lacks",
      {},
      { points: { nope: [{ id: "x" }] } },
      /the engine offers no registration point "nope"/,
    ],
    [
      "an item twice across both sides",
      {},
      { points: { reports: [{ id: "satis-ozet" }] } },
      /"satis-ozet" is registered twice/,
    ],
  ])("should refuse %s", (_name, engineOverrides, sectorOverrides, message) => {
    expect(() =>
      composeSector({
        engine: engine(engineOverrides),
        sector: defineSector({ ...LASTIK, ...sectorOverrides } as SectorSpec<
          string,
          Points
        >),
      })
    ).toThrow(message);
  });

  test("should leave out a group whose every section is hidden", () => {
    const composed = composeSector({
      engine: engine(),
      sector: defineSector({ id: "x", label: "X", hide: ["kasa"] }),
    });
    expect(composed.groups.map((group) => group.id)).toEqual([
      "ana",
      "ayarlar",
    ]);
  });
});

describe("sector settings", () => {
  test("should give every default", () => {
    expect(sectorSettingDefaults(SETTINGS)).toEqual({
      raf_sayisi: 4,
      oran: 0.5,
      etkin: true,
      not: "",
      serbest: "x",
      tur: "yaz",
    });
  });

  test("should read stored values leniently", () => {
    expect(
      readSectorSettings(SETTINGS, {
        raf_sayisi: 41,
        oran: Number.NaN,
        etkin: "true",
        not: "abcdef",
        tur: "kis",
        baska: 1,
      })
    ).toEqual({
      raf_sayisi: 4,
      oran: 0.5,
      etkin: true,
      not: "",
      serbest: "x",
      tur: "kis",
    });
    expect(
      readSectorSettings(SETTINGS, {
        raf_sayisi: 2.5,
        oran: -3,
        etkin: false,
        not: "ab",
        serbest: 5,
        tur: 1,
      })
    ).toMatchObject({
      raf_sayisi: 4,
      oran: -3,
      etkin: false,
      not: "ab",
      serbest: "x",
      tur: "yaz",
    });
    expect(readSectorSettings(SETTINGS, { raf_sayisi: 0 }).raf_sayisi).toBe(4);
    expect(readSectorSettings(SETTINGS, null)).toEqual(
      sectorSettingDefaults(SETTINGS)
    );
    expect(readSectorSettings(SETTINGS, [1])).toEqual(
      sectorSettingDefaults(SETTINGS)
    );
    expect(
      readSectorSettings(SETTINGS, Object.create({ etkin: false })).etkin
    ).toBe(true);
  });

  test("should check a change strictly, one field per problem", () => {
    expect(
      checkSectorSettings(SETTINGS, { raf_sayisi: 10, tur: "kis" })
    ).toEqual([]);
    expect(
      checkSectorSettings(SETTINGS, { raf_sayisi: 100, nope: 1, tur: "bahar" })
    ).toEqual([
      { field: "raf_sayisi", message: "Bu ayar için geçerli bir değer seçin." },
      { field: "nope", message: "Bu ayar bu programda yok." },
      { field: "tur", message: "Bu ayar için geçerli bir değer seçin." },
    ]);
    expect(checkSectorSettings(SETTINGS, "x")).toEqual([
      { field: "", message: "Bu ayar için geçerli bir değer seçin." },
    ]);
    expect(
      checkSectorSettings(SETTINGS, { nope: 1 }, { unknownSetting: "Yok." })
    ).toEqual([{ field: "nope", message: "Yok." }]);
  });
});
