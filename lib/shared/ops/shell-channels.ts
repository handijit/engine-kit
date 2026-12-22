import { COMPANY_CHANNELS } from "../company/company-channels";
import type { ChannelAccess } from "./engine-channels";

/** The settings and the terms (`settingsOps`), under ORTAK §10's common names. */
const SETTINGS_CHANNELS = Object.freeze({
  get: "core.settings.get",
  save: "core.settings.save",
  terms: "core.terms.get",
} as const);

/** A new file's first start (`firstRunOps`). */
const FIRST_RUN_CHANNELS = Object.freeze({
  get: "shell.firstRun",
  done: "shell.firstRun.done",
} as const);

/** A new file's ready lists (`setupOps`); an engine that answers it lists its access itself. */
const SETUP_CHANNELS = Object.freeze({ setup: "shell.setup" } as const);

/** The global search of Ctrl+K and a scanned code's way to its record (`searchOps`). */
const SEARCH_CHANNELS = Object.freeze({
  search: "shell.search",
  scan: "shell.scan.route",
} as const);

/** The export, the kinds an import takes and the integrity check (`transferOps`). */
const TRANSFER_CHANNELS = Object.freeze({
  tables: "transfer.export.tables",
  kinds: "transfer.import.kinds",
  integrity: "transfer.integrity",
} as const);

/** The sample data (`sampleOps`). */
const SAMPLE_CHANNELS = Object.freeze({
  status: "sample.status",
  load: "sample.load",
  clear: "sample.clear",
} as const);

/**
 * The access of every channel engine-kit's own operations answer under their common names, for an
 * engine's list (`engineChannels({ operations: { ...ENGINE_KIT_OPERATIONS, … } })`).
 */
const ENGINE_KIT_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    [COMPANY_CHANNELS.get]: "read",
    [COMPANY_CHANNELS.save]: "write",
    [COMPANY_CHANNELS.logo]: "read",
    [COMPANY_CHANNELS.saveLogo]: "write",
    [SETTINGS_CHANNELS.get]: "read",
    [SETTINGS_CHANNELS.save]: "write",
    [SETTINGS_CHANNELS.terms]: "read",
    [FIRST_RUN_CHANNELS.get]: "read",
    [FIRST_RUN_CHANNELS.done]: "write",
    [SEARCH_CHANNELS.search]: "read",
    [SEARCH_CHANNELS.scan]: "read",
    [TRANSFER_CHANNELS.tables]: "read",
    [TRANSFER_CHANNELS.kinds]: "read",
    [TRANSFER_CHANNELS.integrity]: "read",
    [SAMPLE_CHANNELS.status]: "read",
    [SAMPLE_CHANNELS.load]: "write",
    [SAMPLE_CHANNELS.clear]: "write",
  });

/** The channels of engine-kit only main calls, never a page (`engineChannels`' `internal`). */
const ENGINE_KIT_INTERNAL_CHANNELS: readonly string[] = Object.freeze([
  COMPANY_CHANNELS.ensure,
]);

export {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  FIRST_RUN_CHANNELS,
  SAMPLE_CHANNELS,
  SEARCH_CHANNELS,
  SETTINGS_CHANNELS,
  SETUP_CHANNELS,
  TRANSFER_CHANNELS,
};
