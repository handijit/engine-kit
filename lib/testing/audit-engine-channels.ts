import type { EngineChannels } from "@handijitcom/engine-kit";

/** `operationTable`'s own mark of an operation it runs in no transaction: `/sqlite` is a bundle apart. */
const READ_MARK = Symbol.for("@handijitcom/engine-kit:read");

/** What `auditEngineChannels` compares. */
type ChannelAuditOptions = {
  /** The engine's list, the one its main and preload take (`engineChannels`). */
  readonly channels: EngineChannels;
  /** The operations the data process holds with every module on (`EngineWorld.ops`). */
  readonly operations: Readonly<Record<string, unknown>>;
  /**
   * The screens' source by path: `import.meta.glob("../lib/react/**\/*.{ts,tsx}", { query: "?raw",
   * import: "default", eager: true })`.
   */
  readonly pages?: Readonly<Record<string, string>>;
  /** Names in the screens that look like channels and are not: settings, events, outputs. */
  readonly names?: Iterable<string>;
};

/** A quoted dotted or colon-divided name: `"party.client:list"`, `"party.client"`. */
const NAME = /(["'`])([a-z][\w-]*(?:[.:][A-Za-z][\w-]*)+)\1/g;

/** Whether `operationTable` runs it as a read, outside any transaction. */
const isRead = (operation: unknown): boolean =>
  typeof operation === "function" && READ_MARK in operation;

const familyOf = (name: string): string => name.split(/[.:]/, 1)[0] as string;

/**
 * Finds the channels an engine's three parts disagree on, one line each: an operation the data
 * process holds and the list does not name (main refuses it, "Bu işlem bu programda yok."), one
 * listed that nothing answers, one a screen names that a page
 * may not call, and a write that runs as a read, so that a fault halfway leaves a part of it. A screen may name
 * a record without its verb (`channel="party.client"`). A channel built from parts is not seen.
 */
const auditEngineChannels = ({
  channels,
  operations,
  pages = {},
  names = [],
}: ChannelAuditOptions): readonly string[] => {
  const page = new Set(channels.all);
  const listed = new Set([...channels.all, ...channels.internal]);
  const findings = [
    ...Object.keys(operations)
      .filter((channel) => !listed.has(channel))
      .map((channel) => `${channel}: not in the channel list`),
    ...[...listed]
      .filter((channel) => !Object.hasOwn(operations, channel))
      .map((channel) => `${channel}: listed, no operation answers it`),
    ...channels.writes
      .filter((channel) => isRead(operations[channel]))
      .map(
        (channel) =>
          `${channel}: listed as a write, runs in no transaction (needs "write" or "undo")`
      ),
  ];
  const families = new Set([...listed].map(familyOf));
  const records = new Set(
    channels.all.map((channel) => channel.slice(0, channel.lastIndexOf(":")))
  );
  const others = new Set(names);
  for (const [path, source] of Object.entries(pages))
    for (const name of new Set(
      Array.from(source.matchAll(NAME), (found) => found[2] as string)
    ))
      if (
        families.has(familyOf(name)) &&
        !page.has(name) &&
        !records.has(name) &&
        !others.has(name)
      )
        findings.push(`${name}: no channel of a page (${path})`);
  return findings;
};

export type { ChannelAuditOptions };
export { auditEngineChannels };
