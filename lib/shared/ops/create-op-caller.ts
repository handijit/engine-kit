import type { FieldIssue } from "@handijitcom/data";

import type {
  ChannelMap,
  OpResult,
  OpsOf,
  StandardIssue,
  StandardResult,
} from "../../types/ops";
import { EngineError } from "../errors/engine-error";
import { own } from "../helpers/own.helper";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";

/** Options of `createOpCaller`. */
type OpCallerOptions = {
  /** Replaces any of the package's sentences (`invalidInput`). */
  texts?: Partial<EngineKitTexts>;
};

/** Calls a channel's operation with an input its schema has parsed first. */
type OpCaller<C extends ChannelMap> = <K extends keyof C & string>(
  channel: K,
  input?: unknown
) => OpResult<C[K]>;

/** `items.0.code` for the path `["items", 0, "code"]`; the form's field name. */
const fieldOf = (issue: StandardIssue): string =>
  (issue.path ?? [])
    .map((segment) =>
      String(typeof segment === "object" ? segment.key : segment)
    )
    .join(".");

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null)?.then === "function";

/**
 * The way into an operation table that every caller other than IPC takes: a local network
 * device's write, a test, a script. The input goes through the channel's schema first, exactly
 * as `@handijitcom/electron` parses it before main forwards a call; a refused input throws an
 * `EngineError` (`INVALID`) with each issue as a field. Operations the channels do not name (the
 * ones only main calls) are not reachable through it.
 */
const createOpCaller = <C extends ChannelMap>(
  channels: C,
  ops: OpsOf<C>,
  { texts }: OpCallerOptions = {}
): OpCaller<C> => {
  const sentences = textsWith(texts);
  for (const channel of Object.keys(channels)) {
    if (typeof own(ops as Record<string, unknown>, channel) !== "function") {
      throw new TypeError(
        `createOpCaller: the channel "${channel}" has no operation`
      );
    }
  }
  return <K extends keyof C & string>(channel: K, input?: unknown) => {
    if (!Object.hasOwn(channels, channel)) {
      throw new TypeError(`createOpCaller: no channel named "${channel}"`);
    }
    const spec = channels[channel];
    const op = ops[channel] as (input?: unknown) => OpResult<C[K]>;
    if (spec?.input === undefined) return op();
    const result = spec.input["~standard"].validate(input);
    if (isThenable(result)) {
      throw new TypeError(
        `createOpCaller: the input schema of "${channel}" is asynchronous; an operation runs in one synchronous transaction`
      );
    }
    const parsed = result as StandardResult<unknown>;
    if (parsed.issues !== undefined) {
      const fields: FieldIssue[] = parsed.issues.map((issue) => ({
        field: fieldOf(issue),
        message: issue.message,
      }));
      throw new EngineError(sentences.invalidInput, "INVALID", { fields });
    }
    return op(parsed.value);
  };
};

export type { OpCaller, OpCallerOptions };
export { createOpCaller };
