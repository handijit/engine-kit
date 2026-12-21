import { SEARCH_CHANNELS } from "@handijitcom/engine-kit";
import type { SearchHit } from "@handijitcom/engine-kit";

import { textInput } from "./operation-inputs";
import { operation, operationTable } from "./operation-table";
import type { OperationTable, OperationWorld } from "./operation-table";

/** Where the global search looks for one kind of record; the engine writes its query. */
type SearchSource = {
  /** The module whose records it finds: off, it is not asked. */
  readonly module: string;
  /** What `text` finds, best first; more than `limit` are cut. */
  readonly find: (text: string, limit: number) => readonly SearchHit[];
};

/** How a scanned code leads to a record. */
type ScanRoute = {
  /** The module whose codes it knows: off, it is not asked. */
  readonly module: string;
  /** The one record the code names, or null when it is not one of its codes. */
  readonly find: (code: string) => SearchHit | null;
};

/** Options of `searchOps`. */
type SearchOpsOptions = {
  /** The sources in the order their hits are listed. */
  readonly sources: readonly SearchSource[];
  /** The routes in the order they are asked; the first that knows the code answers. */
  readonly scan?: readonly ScanRoute[];
  /** The most hits of one source. Default 5. */
  readonly perSource?: number;
  /** The module the operations belong to. Default `shell`. */
  readonly module?: string;
  readonly channels?: Partial<Record<keyof typeof SEARCH_CHANNELS, string>>;
};

/** The most characters a search and a scanned code (a data matrix) take. */
const MAX_TEXT = 100;
const MAX_CODE = 500;

/**
 * The global search of Ctrl+K and the scanner's: `shell.search` (`{ text }`) answers what every
 * source of a module that is on finds, source after source; `shell.scan.route` (`{ code }`) the
 * record the first route that knows the code names, or null.
 */
const searchOps = (
  world: OperationWorld,
  {
    sources,
    scan = [],
    perSource = 5,
    module = "shell",
    channels,
  }: SearchOpsOptions
): OperationTable => {
  const names = { ...SEARCH_CHANNELS, ...channels };
  return operationTable(world, module, {
    [names.search]: operation({
      input: textInput("text", MAX_TEXT, world.texts),
      run: ({ text }): SearchHit[] =>
        sources
          .filter((source) => world.isModuleOn(source.module))
          .flatMap((source) =>
            source.find(text, perSource).slice(0, perSource)
          ),
    }),
    [names.scan]: operation({
      input: textInput("code", MAX_CODE, world.texts),
      run: ({ code }): SearchHit | null => {
        for (const route of scan) {
          if (!world.isModuleOn(route.module)) continue;
          const hit = route.find(code);
          if (hit !== null) return hit;
        }
        return null;
      },
    }),
  });
};

export type { ScanRoute, SearchOpsOptions, SearchSource };
export { searchOps };
