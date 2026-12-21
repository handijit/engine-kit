import type { RecordDefinition } from "../../types/records";
import { recordChannelRules } from "../records/record-channels";

/** Whether a channel reads or writes; a read-only program refuses the writes (ORTAK §10, §11). */
type ChannelAccess = "read" | "write";

/** What `engineChannels` takes. */
type EngineChannelsSpec = {
  /** The engine's records: their channels and accesses come from their definitions. */
  readonly records?: readonly RecordDefinition[];
  /**
   * The hand-written operations by channel, each its access or a specification that has one (an
   * engine's own list, with its module beside it).
   */
  readonly operations?: Readonly<
    Record<string, ChannelAccess | { readonly access: ChannelAccess }>
  >;
  /** The channels between main and the data process, never a page's. */
  readonly internal?: readonly string[];
};

/** An engine's channels (`engineChannels`). */
type EngineChannels = {
  /** Every channel a page may call: the records', then the operations'. */
  readonly all: readonly string[];
  /** Those that write: main's license guard refuses them in read-only mode (ORTAK §11). */
  readonly writes: readonly string[];
  /** Those only main calls. */
  readonly internal: readonly string[];
  /** Each page channel's access. */
  readonly access: Readonly<Record<string, ChannelAccess>>;
};

/**
 * An engine's channel list with the access of each, from its records and its hand-written
 * operations: one list for the preload, the license guard and the tests. A channel named twice
 * is a `TypeError`.
 */
const engineChannels = ({
  records = [],
  operations = {},
  internal = [],
}: EngineChannelsSpec): EngineChannels => {
  const access = new Map<string, ChannelAccess>();
  const add = (channel: string, value: ChannelAccess): void => {
    if (access.has(channel))
      throw new TypeError(`engineChannels: "${channel}" is listed twice`);
    access.set(channel, value);
  };
  for (const record of records)
    for (const [channel, rule] of Object.entries(recordChannelRules(record)))
      add(channel, rule.access);
  for (const [channel, spec] of Object.entries(operations))
    add(channel, typeof spec === "string" ? spec : spec.access);
  internal.forEach((channel, index) => {
    if (access.has(channel) || internal.indexOf(channel) !== index)
      throw new TypeError(`engineChannels: "${channel}" is listed twice`);
  });
  const all = [...access.keys()];
  return Object.freeze({
    all: Object.freeze(all),
    writes: Object.freeze(
      all.filter((channel) => access.get(channel) === "write")
    ),
    internal: Object.freeze([...internal]),
    access: Object.freeze(Object.fromEntries(access)),
  });
};

export type { ChannelAccess, EngineChannels, EngineChannelsSpec };
export { engineChannels };
