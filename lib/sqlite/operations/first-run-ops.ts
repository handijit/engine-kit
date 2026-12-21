import { readCompany } from "@handijitcom/data/sqlite";
import type { CompanyRow, DataContext } from "@handijitcom/data/sqlite";
import { FIRST_RUN_CHANNELS } from "@handijitcom/engine-kit";

import { noInput } from "./operation-inputs";
import { operation, operationTable } from "./operation-table";
import type { OperationTable, OperationWorld } from "./operation-table";
import type { SettingStore } from "./setting-store";

/** Options of `firstRunOps`. */
type FirstRunOpsOptions = {
  readonly data: DataContext;
  readonly settings: SettingStore;
  /** Whether the file has records of its own (a customer): it is then no new file. */
  readonly hasRecords: () => boolean;
  /** The setting that says the first start is done. Default `shell.started`. */
  readonly marker?: string;
  /** The module the operations belong to. Default `shell`. */
  readonly module?: string;
  readonly channels?: Partial<Record<keyof typeof FIRST_RUN_CHANNELS, string>>;
};

/** What `shell.firstRun` answers. */
type FirstRunState = {
  /** The first start's screen is to be shown. */
  readonly due: boolean;
  readonly company: CompanyRow | null;
};

/**
 * A new file's first start: `shell.firstRun` says whether its screen is due (nobody has started
 * the file yet and it has no record of its own) with the company to fill it, `shell.firstRun.done`
 * marks it done (`{ done: false }` when it was already).
 */
const firstRunOps = (
  world: OperationWorld,
  {
    data,
    settings,
    hasRecords,
    marker = "shell.started",
    module = "shell",
    channels,
  }: FirstRunOpsOptions
): OperationTable => {
  const names = { ...FIRST_RUN_CHANNELS, ...channels };
  return operationTable(world, module, {
    [names.get]: operation({
      input: noInput(world.texts),
      run: (): FirstRunState => ({
        due: settings.read(marker) !== true && !hasRecords(),
        company: readCompany(data),
      }),
    }),
    [names.done]: operation({
      input: noInput(world.texts),
      write: true,
      run: () => {
        const { value, version } = settings.entry(marker);
        if (value === true) return { done: false };
        settings.save(marker, true, version ?? undefined);
        return { done: true };
      },
    }),
  });
};

export type { FirstRunOpsOptions, FirstRunState };
export { firstRunOps };
