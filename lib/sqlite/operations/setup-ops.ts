import type { UndoStack } from "@handijitcom/data/sqlite";
import { EngineError, SETUP_CHANNELS } from "@handijitcom/engine-kit";
import { z } from "zod";

import type { CompanyClock } from "./company-clock";
import { sentencesOf } from "./operation-inputs";
import { operation, operationTable } from "./operation-table";
import type { OperationTable, OperationWorld } from "./operation-table";
import { scriptCall } from "./script-call";
import type { SampleCall } from "./script-call";
import type { SettingStore } from "./setting-store";

/**
 * What a program writes into a new file through the engine's own operations: its ready lists,
 * services and forms, for the kind of business that was chosen (ORTAK section 8).
 */
type SetupScript = (
  call: SampleCall,
  context: {
    /** The options chosen at the first start; empty in a program that asks none. */
    readonly chosen: readonly string[];
    readonly today: string;
    readonly has: (module: string) => boolean;
  }
) => void;

/** Options of `setupOps`. */
type SetupOpsOptions = {
  readonly settings: SettingStore;
  /** The data process's operations, read when the script calls one. */
  readonly ops: OperationTable;
  readonly clock: Pick<CompanyClock, "today">;
  /** Emptied after the script: a list the program wrote is no step "Geri al" would take back. */
  readonly undo: Pick<UndoStack, "clear">;
  readonly script: SetupScript;
  /** The options the first start offers; default none. */
  readonly options?: readonly string[];
  /** The setting that keeps what was chosen. Default `shell.setup`. */
  readonly marker?: string;
  /** The module the operation belongs to. Default `shell`. */
  readonly module?: string;
  readonly channels?: Partial<Record<keyof typeof SETUP_CHANNELS, string>>;
};

/**
 * `shell.setup` writes the program's ready lists into a new file, once: `{ chosen? }` is kept in
 * the settings with them, and a second call changes nothing (`{ done: false, chosen }`). The first
 * start calls it with the kind of business; an engine whose program asks none calls it as it opens
 * a new file. A script an operation refuses is `BLOCKED` and leaves nothing behind.
 */
const setupOps = (
  world: OperationWorld,
  {
    settings,
    ops,
    clock,
    undo,
    script,
    options = [],
    marker = "shell.setup",
    module = "shell",
    channels,
  }: SetupOpsOptions
): OperationTable => {
  const names = { ...SETUP_CHANNELS, ...channels };
  const sentences = sentencesOf(world.texts);
  const call = scriptCall(ops, {
    caller: "setupOps",
    sentence: sentences.setupRefused,
    reason: "setupRefused",
  });
  return operationTable(world, module, {
    [names.setup]: operation({
      input: z
        .object({ chosen: z.array(z.string().max(40)).max(20).default([]) })
        .default({ chosen: [] }),
      write: true,
      run: ({ chosen }) => {
        if (chosen.some((value) => !options.includes(value)))
          throw new EngineError(sentences.setupUnknown, "INVALID", {
            fields: [{ field: "chosen", message: sentences.setupUnknown }],
          });
        const { value, version } = settings.entry(marker);
        if (version !== null)
          return { done: false, chosen: value as readonly string[] };
        settings.save(marker, chosen);
        script(call, { chosen, today: clock.today(), has: world.isModuleOn });
        undo.clear();
        return { done: true, chosen };
      },
    }),
  });
};

export type { SetupOpsOptions, SetupScript };
export { setupOps };
