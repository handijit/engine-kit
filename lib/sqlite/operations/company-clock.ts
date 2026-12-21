import type { DataContext } from "@handijitcom/data/sqlite";
import { instantToZonedTime, zonedTimeToInstant } from "@handijitcom/date";

/**
 * The company's moment in one open file. Every date and instant kept as a business fact (an
 * opening, an invoice, a payment) is read from it, so a sample load can write its past at the
 * past's own moments; a row's stamps and the journal stay the file's clock, which only goes
 * forward.
 */
type CompanyClock = {
  /** The company's moment now (ISO 8601 UTC). */
  readonly now: () => string;
  /** The company's day now (`YYYY-MM-DD`) in its time zone, never the computer's (ORTAK §5). */
  readonly today: () => string;
  /** The milliseconds the moment is moved by now; 0 outside `shifted`. */
  readonly offset: () => number;
  /** Runs `work` with the moment moved by `by` milliseconds, then puts it back. */
  readonly shifted: <T>(by: number, work: () => T) => T;
  /** Runs `work` as if it were `day` at `time` ("HH:MM", the company's local time). */
  readonly at: <T>(day: string, time: string, work: () => T) => T;
};

/** The company's clock over the file's (`createDataContext`'s `now`). */
const createCompanyClock = (
  data: Pick<DataContext, "now">,
  { timeZone = "Europe/Istanbul" }: { readonly timeZone?: string } = {}
): CompanyClock => {
  let moved = 0;
  const fileNow = (): number => Date.parse(data.now());
  const shifted = <T>(by: number, work: () => T): T => {
    const previous = moved;
    moved = by;
    try {
      return work();
    } finally {
      moved = previous;
    }
  };
  return Object.freeze({
    now: () =>
      moved === 0 ? data.now() : new Date(fileNow() + moved).toISOString(),
    today: () => instantToZonedTime(fileNow() + moved, { timeZone }).date,
    offset: () => moved,
    shifted,
    at: (day, time, work) =>
      shifted(zonedTimeToInstant(day, time, { timeZone }) - fileNow(), work),
  } satisfies CompanyClock);
};

export type { CompanyClock };
export { createCompanyClock };
