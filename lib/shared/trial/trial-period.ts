import { isInstant, toInstant } from "@handijitcom/data";
import {
  addDays,
  getDaysInMonth,
  instantToZonedTime,
  zonedTimeToInstant,
} from "@handijitcom/date";

import type { TrialPeriod, TrialWindow } from "../../types/trial";

const periodOf = (
  fromDate: string,
  toDate: string,
  timeZone: string
): TrialPeriod => ({
  from: toInstant(zonedTimeToInstant(fromDate, "00:00", { timeZone })),
  to: toInstant(zonedTimeToInstant(toDate, "00:00", { timeZone })),
  fromDate,
  toDate,
});

/**
 * The company's current month (`monthly`) or day (`daily`) at the instant `at`, in its time
 * zone (data contract §5.2; the day is read by `@handijitcom/date`, the one owner of calendar
 * arithmetic); null for a window without a period (`total`, `structure`).
 */
const trialPeriod = (
  window: TrialWindow,
  at: string,
  timeZone: string
): TrialPeriod | null => {
  if (window === "total" || window === "structure") return null;
  if (!isInstant(at)) {
    throw new TypeError(
      `trialPeriod: expected an instant like "2026-11-12T07:05:31.123Z", received ${JSON.stringify(at)}`
    );
  }
  const today = instantToZonedTime(Date.parse(at), { timeZone }).date;
  if (window === "daily") return periodOf(today, addDays(today, 1), timeZone);
  if (window !== "monthly") {
    throw new TypeError(
      `trialPeriod: expected the window total, structure, monthly or daily, received ${JSON.stringify(window)}`
    );
  }
  const first = `${today.slice(0, 7)}-01`;
  const days = getDaysInMonth(
    Number(first.slice(0, 4)),
    Number(first.slice(5, 7))
  );
  return periodOf(first, addDays(first, days), timeZone);
};

export { trialPeriod };
