import type {
  RegistrationItem,
  RegistrationPoints,
  ResolvedSection,
  Sector,
  SectorScreen,
  SectorSection,
  SectorSetting,
  SectorSpec,
} from "../../types/sector";
import type { SectorTrialCounter, TrialCountQuery } from "../../types/trial";
import { isAddonId } from "../helpers/addon-id.helper";
import { isSettingValue } from "../helpers/setting-value.helper";
import { checkTrialCountQuery } from "../trial/check-trial-count";
import { checkTrialCounter, counterList } from "../trial/define-trial-counters";

// A sector's slug becomes the module `paket_<id>` (at most 40 characters, data's module names).
const SECTOR_ID = /^[a-z][a-z0-9]{0,33}$/;
const PART_ID = /^[a-z][a-z0-9-]{0,62}$/;
const SETTING_KEY = /^[a-z][a-z0-9_]{0,62}$/;
const KINDS: ReadonlySet<string> = new Set([
  "boolean",
  "number",
  "text",
  "choice",
]);

const fail = (message: string): never => {
  throw new TypeError(`defineSector: ${message}`);
};

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

const listOf = <T>(
  value: readonly T[] | undefined,
  what: string
): readonly T[] =>
  value === undefined
    ? []
    : Array.isArray(value)
      ? value
      : fail(`${what} must be a list`);

const recordOf = (
  value: Readonly<Record<string, string>> | undefined,
  what: string
): Readonly<Record<string, string>> => {
  if (value === undefined) return Object.freeze({});
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(`${what} must be an object of texts`);
  }
  for (const [key, text] of Object.entries(value)) {
    if (!isText(key) || !isText(text)) {
      fail(`${what} maps each key to a text; "${key}" does not`);
    }
  }
  return Object.freeze({ ...value });
};

const checkSections = (spec: SectorSpec<unknown>): readonly SectorSection[] => {
  const sections = listOf(spec.sections, "sections");
  if (sections.length === 0) return [{ id: spec.id, label: spec.label }];
  const seen = new Set<string>();
  for (const { id, label } of sections) {
    if (typeof id !== "string" || !PART_ID.test(id)) {
      fail(
        `a section id is lower-case letters, digits and - (like "saklama"), received ${JSON.stringify(id)}`
      );
    }
    if (seen.has(id)) fail(`the section "${id}" is declared twice`);
    if (!isText(label)) fail(`the section "${id}" needs a label`);
    seen.add(id);
  }
  return sections.map(({ id, label }) => ({ id, label }));
};

const checkScreens = <Component>(
  spec: SectorSpec<Component>,
  sections: readonly SectorSection[]
): readonly SectorScreen<Component>[] => {
  const seen = new Set<string>();
  return listOf(spec.screens, "screens").map((screen) => {
    const { id, label, permission } = screen;
    if (typeof id !== "string" || !PART_ID.test(id)) {
      fail(
        `a screen id is lower-case letters, digits and - (like "lastik-oteli"), received ${JSON.stringify(id)}`
      );
    }
    if (seen.has(id)) fail(`the screen "${id}" is declared twice`);
    seen.add(id);
    if (!isText(label)) fail(`the screen "${id}" needs a label`);
    if (permission !== undefined && !isText(permission)) {
      fail(`the screen "${id}" has an empty permission`);
    }
    const section =
      screen.section ??
      (sections.length === 1 ? (sections[0] as SectorSection).id : undefined);
    if (section === undefined) {
      return fail(
        `the screen "${id}" names no section, and the sector has ${String(sections.length)}`
      );
    }
    if (!sections.some((item) => item.id === section)) {
      fail(`the screen "${id}" names the unknown section "${section}"`);
    }
    return Object.freeze({ ...screen, section });
  });
};

const checkSetting = (setting: SectorSetting): SectorSetting => {
  const { key, label } = setting;
  if (typeof key !== "string" || !SETTING_KEY.test(key)) {
    fail(
      `a setting key is lower-case letters, digits and _ (like "raf_sayisi"), received ${JSON.stringify(key)}`
    );
  }
  if (!isText(label)) fail(`the setting "${key}" needs a label`);
  if (!KINDS.has(setting.kind)) {
    fail(
      `the setting "${key}" has the kind ${JSON.stringify(setting.kind)}; expected boolean, number, text or choice`
    );
  }
  if (setting.kind === "choice") {
    if (!Array.isArray(setting.choices) || setting.choices.length === 0) {
      fail(`the setting "${key}" needs its choices`);
    }
    const values = new Set<string>();
    for (const choice of setting.choices) {
      if (!isText(choice.value) || !isText(choice.label)) {
        fail(`a choice of "${key}" needs a value and a label`);
      }
      if (values.has(choice.value)) {
        fail(`the setting "${key}" offers "${choice.value}" twice`);
      }
      values.add(choice.value);
    }
  }
  if (!isSettingValue(setting, setting.default)) {
    fail(
      `the default of "${key}" (${JSON.stringify(setting.default)}) is not a value it accepts`
    );
  }
  return Object.freeze({ ...setting });
};

const checkPoints = (
  points: SectorSpec<unknown>["points"]
): Readonly<Record<string, readonly RegistrationItem[]>> => {
  if (points === undefined) return Object.freeze({});
  if (typeof points !== "object" || points === null || Array.isArray(points)) {
    return fail("points must be an object of lists");
  }
  const checked: Record<string, readonly RegistrationItem[]> = {};
  for (const [point, items] of Object.entries(points)) {
    const seen = new Set<string>();
    for (const item of listOf(items, `the point "${point}"`)) {
      if (!isText((item as RegistrationItem | null)?.id)) {
        fail(`every item of the point "${point}" needs an id`);
      }
      if (seen.has(item.id)) {
        fail(`the point "${point}" receives "${item.id}" twice`);
      }
      if (item.addon !== undefined && !isAddonId(item.addon)) {
        fail(
          `the item "${item.id}" of the point "${point}" names the add-on ${JSON.stringify(item.addon)}; an add-on id is lower-case letters, digits and -`
        );
      }
      seen.add(item.id);
    }
    checked[point] = Object.freeze([...(items as RegistrationItem[])]);
  }
  return Object.freeze(checked);
};

const checkTrialCounters = (
  counters: SectorSpec<unknown>["trialCounters"]
): readonly SectorTrialCounter[] => {
  const checked = listOf(counters, "trialCounters").map(
    (spec): SectorTrialCounter => {
      const counter = checkTrialCounter(spec, fail);
      const count = (spec as { count?: unknown }).count;
      if (counter.source === "main") {
        if (count !== undefined) {
          fail(`"${counter.key}" is counted in main; it takes no count`);
        }
        return Object.freeze({ ...counter, source: "main" as const });
      }
      return Object.freeze({
        ...counter,
        source: "data" as const,
        count: checkTrialCountQuery(counter, count as TrialCountQuery, fail),
      });
    }
  );
  // Each key once.
  counterList(
    checked.map((counter) => checkTrialCounter(counter, fail)),
    fail
  );
  return Object.freeze(checked);
};

/**
 * A sector package, checked once: the screens it adds (each a tab of a section of the one
 * "Sektör" sidebar group, stok G2), its settings, the engine's words it changes, the engine's
 * sidebar sections it hides or renames, what it registers at the engine's registration
 * points (each item tagged with the add-on it belongs to, if any) and the trial counters it adds
 * to the engine's. Its tables are `paket_<id>_…` and migrate from `defineSectorModule` in the
 * data process.
 */
const defineSector = <
  Component = unknown,
  Points extends RegistrationPoints = RegistrationPoints,
>(
  spec: SectorSpec<Component, Points>
): Sector<Component, Points> => {
  if (typeof spec !== "object" || spec === null) {
    return fail("expected the sector's declaration");
  }
  if (typeof spec.id !== "string" || !SECTOR_ID.test(spec.id)) {
    fail(
      `the id is lower-case letters and digits, at most 34 (like "lastik"), received ${JSON.stringify(spec.id)}`
    );
  }
  if (!isText(spec.label)) fail(`the sector "${spec.id}" needs a label`);
  const declared = listOf(spec.sections, "sections").length > 0;
  const sections = checkSections(spec as SectorSpec<unknown>);
  const screens = checkScreens(spec, sections);
  const resolved: ResolvedSection<Component>[] = sections.map((section) => {
    const own = screens.filter((screen) => screen.section === section.id);
    if (own.length === 0 && (screens.length > 0 || declared)) {
      fail(`the section "${section.id}" has no screen`);
    }
    return Object.freeze({ ...section, screens: Object.freeze(own) });
  });
  const settings = listOf(spec.settings, "settings").map(checkSetting);
  const keys = new Set<string>();
  for (const { key } of settings) {
    if (keys.has(key)) fail(`the setting "${key}" is declared twice`);
    keys.add(key);
  }
  const hide = listOf(spec.hide, "hide");
  for (const id of hide) {
    if (!isText(id)) fail("hide names sidebar sections by their ids");
  }
  if (new Set(hide).size !== hide.length) fail("hide names a section twice");
  const rename = recordOf(spec.rename, "rename");
  for (const id of Object.keys(rename)) {
    if (hide.includes(id)) fail(`"${id}" is both hidden and renamed`);
  }
  return Object.freeze({
    id: spec.id,
    label: spec.label,
    prefix: `paket_${spec.id}_`,
    // A sector without screens has no section to show.
    sections: Object.freeze(screens.length === 0 ? [] : resolved),
    screens: Object.freeze(screens),
    settings: Object.freeze(settings),
    terms: recordOf(spec.terms, "terms"),
    hide: Object.freeze([...hide]),
    rename,
    points: checkPoints(spec.points) as Sector<Component, Points>["points"],
    trialCounters: checkTrialCounters(spec.trialCounters),
  });
};

export { defineSector };
