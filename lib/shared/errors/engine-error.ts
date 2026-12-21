import { isServiceError, ServiceError } from "@handijitcom/data";
import type { ServiceErrorOptions } from "@handijitcom/data";

/**
 * The refusals every engine shares (ORTAK §10): a bad input, a record that is not there, a write
 * that collides with the record's state or another write, a missing permission, an operation of a
 * module the program has turned off, a rule that stops the work (`BLOCKED`), a closed period
 * (`PERIOD_LOCKED`), a record something else holds (`LOCKED`). `@handijitcom/data`'s
 * `VERSION_CONFLICT`, `DELETED`, `NOT_DELETED` and `DOCUMENT_FINAL` pass through as they are.
 * (A write while the program is read-only is refused in main by app-kit's guard with
 * `@handijitcom/license`'s `READ_ONLY`.)
 */
const ENGINE_ERROR_CODES = Object.freeze([
  "INVALID",
  "NOT_FOUND",
  "CONFLICT",
  "WRONG_STATUS",
  "FORBIDDEN",
  "ENGINE_MODULE_OFF",
  "BLOCKED",
  "PERIOD_LOCKED",
  "LOCKED",
] as const);

type EngineErrorCode = (typeof ENGINE_ERROR_CODES)[number];

/**
 * A refusal an engine service throws instead of answering: a sentence for the user, a code for
 * the program, the fields to correct. `@handijitcom/data`'s `ServiceError` underneath, so it crosses
 * the data process and IPC with its code and fields intact. An engine with codes of its own
 * widens `Code` (`EngineError<EngineErrorCode | "NEGATIVE_STOCK">`).
 */
class EngineError<
  Code extends string = EngineErrorCode,
> extends ServiceError<Code> {
  constructor(message: string, code: Code, options: ServiceErrorOptions = {}) {
    super(message, code, options);
    this.name = "EngineError";
  }
}

/** Whether `value` is an `EngineError`, also one rebuilt after a process boundary. */
const isEngineError = (value: unknown): value is EngineError<string> =>
  isServiceError(value, "EngineError");

export type { EngineErrorCode };
export { ENGINE_ERROR_CODES, EngineError, isEngineError };
