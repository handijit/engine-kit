import type {
  NavGroupLike,
  NavItemLike,
  RegistrationItem,
  RegistrationPoints,
  ResolvedSection,
  Sector,
  SectorSettingsGroup,
} from "../../types/sector";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import { own } from "../helpers/own.helper";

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
};

/** A program: its engine with its sector package. */
type ComposedSector<Item extends NavItemLike, Component, Points> = {
  /** The sidebar: the engine's groups less the hidden sections, then the one "Sektör" group. */
  readonly groups: readonly NavGroupLike<Item>[];
  /** The sector's sections with their screens (the tabs). */
  readonly sections: readonly ResolvedSection<Component>[];
  /** Every registration point with the engine's items, then the sector's. */
  readonly points: Points;
  /** The sector's settings group; null when it adds none. */
  readonly settings: SectorSettingsGroup | null;
  /** A word of the engine as the sector says it; an unknown key throws `TypeError`. */
  readonly term: (key: string) => string;
};

const fail = (message: string): never => {
  throw new TypeError(`composeSector: ${message}`);
};

const mergePoints = <Points extends RegistrationPoints>(
  engine: Points | undefined,
  sector: Readonly<Record<string, readonly RegistrationItem[] | undefined>>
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
    merged[point] = Object.freeze(all);
  }
  return Object.freeze(merged) as Points;
};

/**
 * A program out of its engine and its sector package: the sidebar with the engine's sections
 * the sector hides left out and those it renames relabelled, and the sector's sections in one
 * "Sektör" group (stok G2); the registration points with both sides' items; the sector's
 * settings group; the terms. Everything the sector names must exist on the engine's side, so a typo fails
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
}: ComposeSectorOptions<Item, Component, Points>): ComposedSector<
  Item,
  Component,
  Points
> => {
  const sentences = textsWith(texts);
  if (typeof engine.sectorItem !== "function") {
    fail("the engine's sectorItem must be a function");
  }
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
  return Object.freeze({
    groups: Object.freeze(groups),
    sections,
    points: mergePoints(engine.points, sector?.points ?? {}),
    settings:
      settings.length === 0
        ? null
        : Object.freeze({
            id: engine.sectorGroup?.id ?? "sektor",
            label: sentences.sectorSettings,
            items: settings,
          }),
    term,
  });
};

export type { ComposedSector, ComposeSectorOptions, EngineShell };
export { composeSector };
