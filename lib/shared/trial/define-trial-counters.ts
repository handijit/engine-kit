import type {
  TrialCounter,
  TrialCounters,
  TrialCounterSource,
  TrialCounterSpec,
  TrialWindow,
} from "../../types/trial";

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const WINDOWS: ReadonlySet<string> = new Set<TrialWindow>([
  "total",
  "structure",
  "monthly",
  "daily",
]);
const SOURCES: ReadonlySet<string> = new Set<TrialCounterSource>([
  "data",
  "main",
]);

/** One counter checked and frozen; `fail` says who refuses it. */
const checkTrialCounter = (
  counter: TrialCounterSpec,
  fail: (message: string) => never
): TrialCounter => {
  const { key, label, window, source = "data" } = counter;
  if (typeof key !== "string" || !KEY.test(key)) {
    fail(
      `a key is lower-case letters, digits and _ (like "belge_aylik"), received ${JSON.stringify(key)}`
    );
  }
  if (typeof label !== "string" || label.trim() === "") {
    fail(`"${key}" needs a label`);
  }
  if (!WINDOWS.has(window)) {
    fail(
      `"${key}" has the window ${JSON.stringify(window)}; expected total, structure, monthly or daily`
    );
  }
  if (!SOURCES.has(source)) {
    fail(
      `"${key}" has the source ${JSON.stringify(source)}; expected data or main`
    );
  }
  return Object.freeze({ key, label, window, source });
};

/** A checked list as `TrialCounters`. */
const counterList = (
  counters: readonly TrialCounter[],
  fail: (message: string) => never
): TrialCounters => {
  const byKey = new Map<string, TrialCounter>();
  for (const counter of counters) {
    if (byKey.has(counter.key)) fail(`"${counter.key}" is defined twice`);
    byKey.set(counter.key, counter);
  }
  const list = Object.freeze([...byKey.values()]);
  return Object.freeze({
    list,
    keys: Object.freeze(list.map((counter) => counter.key)),
    has: (key: string) => byKey.has(key),
    get: (key: string) => {
      const counter = byKey.get(key);
      if (counter === undefined) {
        throw new TypeError(`trial counters: no counter named "${key}"`);
      }
      return counter;
    },
  });
};

/**
 * The trial's limits of an engine or a program, checked once: each key is a license limit name
 * (lower-case letters, digits, `_`), given once, with a label, a window and where its value
 * comes from (`data`, the default, or `main`). The same list feeds the counting in the data
 * process and the guard in main.
 */
const defineTrialCounters = (
  counters: readonly TrialCounterSpec[]
): TrialCounters => {
  const fail = (message: string): never => {
    throw new TypeError(`defineTrialCounters: ${message}`);
  };
  if (!Array.isArray(counters)) fail("expected a list of counters");
  return counterList(
    counters.map((counter) => checkTrialCounter(counter, fail)),
    fail
  );
};

export { checkTrialCounter, counterList, defineTrialCounters };
