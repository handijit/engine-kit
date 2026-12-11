import type {
  SectorTrialCounter,
  TrialCountDeclaration,
  TrialCounters,
} from "../../types/trial";
import { counterList } from "./define-trial-counters";

/** Options of `composeTrialCounters`. */
type ComposeTrialCountersOptions = {
  /** The engine's own counters (`defineTrialCounters`). */
  readonly counters?: TrialCounters;
  /** The program's sector package (`defineSector`); none: the engine's counters as they are. */
  readonly sector?: { readonly trialCounters: readonly SectorTrialCounter[] };
};

/** An engine's counters with its sector's. */
type ComposedTrialCounters = {
  /** The engine's counters, then the sector's: main's guard and Settings use these. */
  readonly counters: TrialCounters;
  /**
   * The counts of the sector's counters the data process counts; the engine passes them to
   * `createTrialUsage` after its own.
   */
  readonly counts: readonly TrialCountDeclaration[];
};

const composeWith = (
  { counters, sector }: ComposeTrialCountersOptions,
  fail: (message: string) => never
): ComposedTrialCounters => {
  const own = counters?.list ?? [];
  const added = sector?.trialCounters ?? [];
  for (const counter of added) {
    if (counters?.has(counter.key) === true) {
      fail(
        `the sector's trial counter "${counter.key}" is one of the engine's`
      );
    }
  }
  const counts: TrialCountDeclaration[] = [];
  for (const counter of added) {
    if (counter.source !== "main") {
      counts.push(Object.freeze({ counter: counter.key, ...counter.count }));
    }
  }
  return Object.freeze({
    counters: counterList(
      [
        ...own,
        ...added.map(({ key, label, window, source = "data" }) =>
          Object.freeze({ key, label, window, source })
        ),
      ],
      fail
    ),
    counts: Object.freeze(counts),
  });
};

/**
 * An engine's trial counters with the ones its sector package adds (SKT's `parti` and
 * `karar_aylik`, Barkodlu's `okutma_cihazi`): the list main's guard and Settings use, and the
 * sector's counts for `createTrialUsage`. `composeSector` answers the same; the data process,
 * which composes no sidebar, calls this. A sector key the engine already has is a `TypeError`.
 */
const composeTrialCounters = (
  options: ComposeTrialCountersOptions
): ComposedTrialCounters =>
  composeWith(options, (message) => {
    throw new TypeError(`composeTrialCounters: ${message}`);
  });

export type { ComposedTrialCounters, ComposeTrialCountersOptions };
export { composeTrialCounters, composeWith };
