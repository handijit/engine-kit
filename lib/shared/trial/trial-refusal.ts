import type { TrialVerdict } from "../../types/trial";
import type { Refusal } from "../ops/answers";

/** A refused trial verdict as an operation's refusal (`{ ok: false, code, message, … }`). */
const trialRefusal = (
  verdict: Extract<TrialVerdict, { ok: false }>
): Refusal<"NOT_ENTITLED" | "LIMIT_REACHED"> => ({
  ok: false,
  code: verdict.code,
  message: verdict.message,
  fields: [],
  details: { counter: verdict.counter, max: verdict.max },
});

export { trialRefusal };
