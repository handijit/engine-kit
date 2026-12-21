import type { ChannelMap, OpResult, OpsOf } from "../../types/ops";
import { own } from "../helpers/own.helper";
import { parseInput } from "./input-schema";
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
    return op(
      parseInput(spec.input, input, {
        owner: `createOpCaller: the input schema of "${channel}"`,
        ...(texts === undefined ? {} : { texts }),
      })
    );
  };
};

export type { OpCaller, OpCallerOptions };
export { createOpCaller };
