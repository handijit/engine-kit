import type { TrialVerdict } from "../../types/trial";
import type { Refusal } from "../ops/answers";

/**
 * A refused trial verdict as an operation's refusal (`{ ok: false, code, message, … }`).
 * `details.reason` is `trialLimit` for a used-up counter and `readOnly` when no license is
 * in force (the read-only mode).
 */
const trialRefusal = (
  verdict: Extract<TrialVerdict, { ok: false }>
): Refusal<"NOT_ENTITLED" | "LIMIT_REACHED"> => ({
  ok: false,
  code: verdict.code,
  message: verdict.message,
  fields: [],
  details: {
    reason: verdict.code === "LIMIT_REACHED" ? "trialLimit" : "readOnly",
    counter: verdict.counter,
    max: verdict.max,
  },
});

export { trialRefusal };
