import type {
  LicenseLike,
  TrialCounters,
  TrialVerdict,
} from "../../types/trial";
import { own } from "../helpers/own.helper";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";

/** The counters a call adds to, decided from its input (a new record, not an edit). */
type TrialRule = (
  input: unknown
) =>
  | string
  | readonly string[]
  | null
  | Promise<string | readonly string[] | null>;

/** Options of `createTrialGuard`. */
type TrialGuardOptions<Channel extends string> = {
  /** The trial's limits (`defineTrialCounters`). */
  counters: TrialCounters;
  /** The program's subscription (`@handijitcom/subscription/main`), or anything with its shape. */
  license: LicenseLike;
  /** Every channel that writes: a lapsed license refuses them; every other channel stays open. */
  writes: Iterable<Channel>;
  /** The counted writes: which counters a call adds to. A channel without one counts nothing. */
  rules?: Partial<Record<Channel, TrialRule>>;
  /**
   * The current values of the counters the data process counts, read from it
   * (`createTrialUsage().usage`). Asked only for those keys.
   */
  usage: (keys: readonly string[]) => Promise<Readonly<Record<string, number>>>;
  /**
   * The counters counted in main (`source: "main"`), each by its own function: the devices
   * paired over the local network (`okutma_cihazi`). Every such counter needs one.
   */
  mainCounts?: Readonly<Record<string, () => number | Promise<number>>>;
  /** Replaces any of the package's sentences (`notEntitled`, `limitReached`). */
  texts?: Partial<EngineKitTexts>;
};

/** The trial's guard in main (`createTrialGuard`). */
type TrialGuard<Channel extends string> = {
  /** Whether a call may go ahead; reads always may, also after the trial. */
  readonly check: (channel: Channel, input?: unknown) => Promise<TrialVerdict>;
  /** Whether the channel writes. */
  readonly isWrite: (channel: Channel) => boolean;
  /**
   * The values of `keys` (default every counter), from the data process and from main's counts
   * alike: what `describeTrialUsage` takes for Settings.
   */
  readonly usage: (
    keys?: readonly string[]
  ) => Promise<Readonly<Record<string, number>>>;
};

const ALLOWED: TrialVerdict = Object.freeze({ ok: true });

const keysOf = (
  answer: string | readonly string[] | null
): readonly string[] =>
  answer === null ? [] : typeof answer === "string" ? [answer] : answer;

/**
 * The trial in main, against the verified license, before anything is written: a lapsed
 * license refuses every write and nothing else (reading, backups and exports stay open, PLAN
 * §8.6); a counted write is refused once its counter has reached the license's limit, its value
 * read from the data process or, for a counter counted in main, from main's own count. Local
 * network devices' writes pass the same guard (they count, data contract §11.9); writes a sync
 * package applies do not come through main and never count.
 */
const createTrialGuard = <Channel extends string>({
  counters,
  license,
  writes,
  rules = {},
  usage,
  mainCounts = {},
  texts,
}: TrialGuardOptions<Channel>): TrialGuard<Channel> => {
  const sentences = textsWith(texts);
  for (const [key, count] of Object.entries(mainCounts)) {
    if (!counters.has(key) || counters.get(key).source !== "main") {
      throw new TypeError(
        `createTrialGuard: "${key}" has a count in main but is not a counter counted in main`
      );
    }
    if (typeof count !== "function") {
      throw new TypeError(
        `createTrialGuard: the count of "${key}" in main must be a function`
      );
    }
  }
  for (const counter of counters.list) {
    if (counter.source === "main" && !Object.hasOwn(mainCounts, counter.key)) {
      throw new TypeError(
        `createTrialGuard: "${counter.key}" is counted in main and needs its count in mainCounts`
      );
    }
  }
  const writing = new Set<string>(writes);
  for (const channel of Object.keys(rules)) {
    if (!writing.has(channel)) {
      throw new TypeError(
        `createTrialGuard: "${channel}" counts against the trial but is not one of the writes`
      );
    }
    if (typeof (rules as Record<string, unknown>)[channel] !== "function") {
      throw new TypeError(
        `createTrialGuard: the rule of "${channel}" must be a function`
      );
    }
  }

  /** Every key's value, data's in one request, main's from its counts; each checked. */
  const valuesOf = async (
    keys: readonly string[]
  ): Promise<Readonly<Record<string, number>>> => {
    const inMain = keys.filter((key) => counters.get(key).source === "main");
    const inData = keys.filter((key) => !inMain.includes(key));
    const values: Record<string, unknown> =
      inData.length === 0 ? {} : { ...(await usage(inData)) };
    for (const key of inMain) {
      values[key] = await (mainCounts[key] as () => number | Promise<number>)();
    }
    const checked: Record<string, number> = {};
    for (const key of keys) {
      const used = own(values, key);
      if (typeof used !== "number" || !Number.isInteger(used) || used < 0) {
        throw new TypeError(
          `createTrialGuard: ${inMain.includes(key) ? "main's count" : "usage"} answered ${JSON.stringify(used)} for "${key}"; expected a count of 0 or more`
        );
      }
      checked[key] = used;
    }
    return checked;
  };

  const notEntitled = (): TrialVerdict => ({
    ok: false,
    code: "NOT_ENTITLED",
    message: sentences.notEntitled,
    counter: null,
    max: null,
  });

  const check = async (
    channel: Channel,
    input?: unknown
  ): Promise<TrialVerdict> => {
    if (!writing.has(channel)) return ALLOWED;
    if (!license.isEntitled()) return notEntitled();
    const rule = own(rules as Record<string, TrialRule | undefined>, channel);
    if (rule === undefined) return ALLOWED;
    const keys = keysOf(await rule(input));
    for (const key of keys) counters.get(key);
    if (keys.length === 0) return ALLOWED;
    const values = await valuesOf(keys);
    for (const key of keys) {
      const verdict = license.check(key, values[key] as number);
      if (verdict.isAllowed) continue;
      if (verdict.reason === "not-entitled") return notEntitled();
      const counter = counters.get(key);
      const max = verdict.max ?? 0;
      return {
        ok: false,
        code: "LIMIT_REACHED",
        message: sentences.limitReached(counter.label, counter.window, max),
        counter: key,
        max,
      };
    }
    return ALLOWED;
  };

  return {
    check,
    isWrite: (channel: Channel) => writing.has(channel),
    usage: async (keys = counters.keys) => {
      for (const key of keys) counters.get(key);
      return valuesOf(keys);
    },
  };
};

export type { TrialGuard, TrialGuardOptions, TrialRule };
export { createTrialGuard };
