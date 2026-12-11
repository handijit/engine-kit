import type { TrialCounters, TrialUsageRow } from "../../types/trial";
import { own } from "../helpers/own.helper";

/** Options of `describeTrialUsage`. */
type DescribeTrialUsageOptions = {
  counters: TrialCounters;
  /** The counters' values (`createTrialUsage().usage()`); a missing one reads as 0. */
  usage: Readonly<Record<string, number>>;
  /** The license's limits (`subscription.getState().limits`); a missing one is unlimited. */
  limits: Readonly<Record<string, number>>;
};

/** The trial's usage as Settings lists it: each counter with its use, limit and what is left. */
const describeTrialUsage = ({
  counters,
  usage,
  limits,
}: DescribeTrialUsageOptions): TrialUsageRow[] =>
  counters.list.map(({ key, label, window }) => {
    const used = own(usage, key) ?? 0;
    const max = own(limits, key) ?? null;
    return {
      key,
      label,
      window,
      used,
      max,
      remaining: max === null ? null : Math.max(0, max - used),
      isReached: max !== null && used >= max,
    };
  });

export type { DescribeTrialUsageOptions };
export { describeTrialUsage };
