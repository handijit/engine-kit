import type {
  NavGroupLike,
  NavItemLike,
  RegistrationItem,
  RegistrationPoints,
  ResolvedSection,
  Sector,
  SectorSettingsGroup,
} from "../../types/sector";
import type { TrialCountDeclaration, TrialCounters } from "../../types/trial";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import { isAddonId } from "../helpers/addon-id.helper";
import { own } from "../helpers/own.helper";
import { composeWith } from "../trial/compose-trial-counters";

/** What the engine brings to the composition. */
type EngineShell<
  Item extends NavItemLike,
  Component,
  Points extends RegistrationPoints,
> = {
  /** The engine's sidebar groups, as `@handijitcom/app-kit`'s `AppShell` takes them. */
  readonly groups: readonly NavGroupLike<Item>[];
  /** The sidebar section of one of the sector's sections (its route opens the tabbed page). */
  readonly sectorItem: (section: ResolvedSection<Component>) => Item;
  /** The engine's registration points with its own items; a sector may add to these only. */
  readonly points?: Points;
  /** The engine's words by key; a sector may say any of these otherwise, and no other. */
  readonly terms?: Readonly<Record<string, string>>;
  /**
   * How many sections the "Sektör" group may hold (the engine specification's §14 rule as
   * decided in G2: one group; the number of entries in it is the engine's). Default: no limit.
   */
  readonly maxSections?: number;
  /** The "Sektör" group's id (default `sektor`) and the engine group it goes before (default: last). */
  readonly sectorGroup?: { readonly id?: string; readonly before?: string };
  /** The engine's trial counters (`defineTrialCounters`); a sector adds to these only. */
  readonly trialCounters?: TrialCounters;
};

/** Options of `composeSector`. */
type ComposeSectorOptions<
  Item extends NavItemLike,
  Component,
  Points extends RegistrationPoints,
> = {
  readonly engine: EngineShell<Item, Component, Points>;
  /** The program's sector package; none: the engine as it is. */
  readonly sector?: Sector<Component, Points>;
  /** Replaces any of the package's sentences (`sectorGroup`, `sectorSettings`). */
  readonly texts?: Partial<EngineKitTexts>;
  /**
   * Whether the license has an add-on (`@handijitcom/subscription` answers it): a registration
   * item tagged with that add-on is attached only when this says `true` (data contract §13).
   * None: no add-on item is attached.
   */
  readonly isAddonEnabled?: (addon: string) => boolean;
};

/** A program: its engine with its sector package. */
type ComposedSector<Item extends NavItemLike, Component, Points> = {
  /** The sidebar: the engine's groups less the hidden sections, then the one "Sektör" group. */
  readonly groups: readonly NavGroupLike<Item>[];
  /** The sector's sections with their screens (the tabs). */
  readonly sections: readonly ResolvedSection<Component>[];
  /**
   * Every registration point with the engine's items, then the sector's; an add-on's item only
   * when `isAddonEnabled` has it.
   */
  readonly points: Points;
  /** The sector's settings group; null when it adds none. */
  readonly settings: SectorSettingsGroup | null;
  /** A word of the engine as the sector says it; an unknown key throws `TypeError`. */
  readonly term: (key: string) => string;
  /** The engine's trial counters, then the sector's: main's guard and Settings use these. */
  readonly trialCounters: TrialCounters;
  /** The counts of the sector's counters the data process counts (`createTrialUsage`). */
  readonly trialCounts: readonly TrialCountDeclaration[];
};

const fail = (message: string): never => {
  throw new TypeError(`composeSector: ${message}`);
};

const mergePoints = <Points extends RegistrationPoints>(
  engine: Points | undefined,
  sector: Readonly<Record<string, readonly RegistrationItem[] | undefined>>,
  isAttached: (item: RegistrationItem) => boolean
): Points => {
  const offered: RegistrationPoints = engine ?? {};
  for (const point of Object.keys(sector)) {
    if (!Object.hasOwn(offered, point)) {
      fail(`the engine offers no registration point "${point}"`);
    }
  }
  const merged: Record<string, readonly RegistrationItem[]> = {};
  for (const [point, items] of Object.entries(offered)) {
    const all = [...items, ...(own(sector, point) ?? [])];
    const seen = new Set<string>();
    for (const item of all) {
      if (seen.has(item.id)) {
        fail(`"${item.id}" is registered twice at the point "${point}"`);
      }
      seen.add(item.id);
    }
    // Every item is checked above, attached or not, so a typo fails whatever the license.
    merged[point] = Object.freeze(all.filter(isAttached));
  }
  return Object.freeze(merged) as Points;
};

/**
 * A program out of its engine and its sector package: the sidebar with the engine's sections
 * the sector hides left out and those it renames relabelled, and the sector's sections in one
 * "Sektör" group (stok G2); the registration points with both sides' items, an add-on's only
 * when the license has it; the sector's settings group; the terms; the trial counters with the
 * sector's added. Everything the sector names must exist on the engine's side, so a typo fails
 * here, at start-up, not as a missing screen.
 */
const composeSector = <
  Item extends NavItemLike,
  Component,
  Points extends RegistrationPoints = RegistrationPoints,
>({
  engine,
  sector,
  texts,
  isAddonEnabled,
}: ComposeSectorOptions<Item, Component, Points>): ComposedSector<
  Item,
  Component,
  Points
> => {
  const sentences = textsWith(texts);
  if (typeof engine.sectorItem !== "function") {
    fail("the engine's sectorItem must be a function");
  }
  if (isAddonEnabled !== undefined && typeof isAddonEnabled !== "function") {
    fail("isAddonEnabled must be a function");
  }
  // One answer per add-on, asked once: the license does not change within a composition.
  const enabled = new Map<string, boolean>();
  const isAttached = ({ addon }: RegistrationItem): boolean => {
    if (addon === undefined) return true;
    if (!isAddonId(addon)) {
      fail(
        `an add-on id is lower-case letters, digits and - (like "e-fatura"), received ${JSON.stringify(addon)}`
      );
    }
    let isOn = enabled.get(addon);
    if (isOn === undefined) {
      isOn = isAddonEnabled?.(addon) === true;
      enabled.set(addon, isOn);
    }
    return isOn;
  };
  const coreIds = new Set(
    engine.groups.flatMap((group) => group.items.map((item) => item.id))
  );
  const hide = new Set(sector?.hide ?? []);
  const rename = sector?.rename ?? {};
  for (const id of [...hide, ...Object.keys(rename)]) {
    if (!coreIds.has(id)) fail(`the engine has no sidebar section "${id}"`);
  }
  const groups: NavGroupLike<Item>[] = engine.groups
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => !hide.has(item.id))
        .map((item) =>
          Object.hasOwn(rename, item.id)
            ? { ...item, label: rename[item.id] as string }
            : item
        ),
    }))
    .filter((group) => group.items.length > 0);

  const sections = sector?.sections ?? [];
  const limit = engine.maxSections ?? Number.POSITIVE_INFINITY;
  if (sections.length > limit) {
    fail(
      `the sector has ${String(sections.length)} sections; the engine allows ${String(limit)} in its "Sektör" group`
    );
  }
  if (sections.length > 0) {
    const groupId = engine.sectorGroup?.id ?? "sektor";
    if (engine.groups.some((group) => group.id === groupId)) {
      fail(`the engine already has a group "${groupId}"`);
    }
    const items = sections.map((section) => {
      const item = engine.sectorItem(section);
      if (coreIds.has(item.id)) {
        fail(
          `the sector's section "${item.id}" has the id of an engine section`
        );
      }
      return item;
    });
    if (new Set(items.map((item) => item.id)).size !== items.length) {
      fail("sectorItem gave two sections the same id");
    }
    const group: NavGroupLike<Item> = {
      id: groupId,
      label: sentences.sectorGroup,
      items,
    };
    const before = engine.sectorGroup?.before;
    const at =
      before === undefined
        ? groups.length
        : groups.findIndex((item) => item.id === before);
    if (at < 0) fail(`the engine has no group "${String(before)}"`);
    groups.splice(at, 0, group);
  }

  const words = engine.terms ?? {};
  const sectorWords = sector?.terms ?? {};
  for (const key of Object.keys(sectorWords)) {
    if (!Object.hasOwn(words, key)) fail(`the engine has no term "${key}"`);
  }
  const term = (key: string): string => {
    if (Object.hasOwn(sectorWords, key)) return sectorWords[key] as string;
    if (Object.hasOwn(words, key)) return words[key] as string;
    throw new TypeError(`term: the engine has no term "${key}"`);
  };

  const settings = sector?.settings ?? [];
  const trial = composeWith(
    {
      ...(engine.trialCounters === undefined
        ? {}
        : { counters: engine.trialCounters }),
      ...(sector === undefined ? {} : { sector }),
    },
    fail
  );
  return Object.freeze({
    groups: Object.freeze(groups),
    sections,
    points: mergePoints(engine.points, sector?.points ?? {}, isAttached),
    settings:
      settings.length === 0
        ? null
        : Object.freeze({
            id: engine.sectorGroup?.id ?? "sektor",
            label: sentences.sectorSettings,
            items: settings,
          }),
    term,
    trialCounters: trial.counters,
    trialCounts: trial.counts,
  });
};

export type { ComposedSector, ComposeSectorOptions, EngineShell };
export { composeSector };
