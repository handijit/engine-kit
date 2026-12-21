import { createSequences } from "@handijitcom/data/sqlite";
import type { DataContext, SequenceFormat } from "@handijitcom/data/sqlite";

/** Options of `createDailyCounter`: the series and how its numbers read. */
type DailyCounterOptions = SequenceFormat & {
  /** The series' key (`practice.queue`); each day counts under `<key>.<day>`. */
  readonly key: string;
  /** The company's day (`CompanyClock.today`). */
  readonly today: () => string;
};

/** A number of a day (`DailyCounter`). */
type DailyNumber = {
  readonly day: string;
  readonly value: number;
  readonly text: string;
};

/** Numbers that start at 1 every day (`createDailyCounter`). */
type DailyCounter = {
  /**
   * The day's next number, in the caller's transaction: a write that fails gives its number back,
   * so a day has no gaps.
   */
  readonly next: () => DailyNumber;
  /** The last number given on a day (default today); 0 when none. */
  readonly last: (day?: string) => number;
};

/**
 * A number that starts again every day (a clinic's queue, a till's receipt) over
 * `@handijitcom/data`'s series: the company's day is part of the series' key, so an earlier day's
 * numbers stay as they were and no job resets anything at midnight.
 */
const createDailyCounter = (
  data: DataContext,
  { key, today, ...format }: DailyCounterOptions
): DailyCounter => {
  const sequences = createSequences(data);
  const seriesOf = (day: string): string => `${key}.${day}`;
  // A key the series refuses is found at the start, not at the day's first number.
  sequences.peek(seriesOf("2000-01-01"));
  return Object.freeze({
    next: () => {
      const day = today();
      return { day, ...sequences.next(seriesOf(day), format) };
    },
    last: (day = today()) => sequences.peek(seriesOf(day)),
  } satisfies DailyCounter);
};

export type { DailyCounter, DailyCounterOptions, DailyNumber };
export { createDailyCounter };
