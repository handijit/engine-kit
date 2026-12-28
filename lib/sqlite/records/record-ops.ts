import {
  ENGINE_KIT_TEXTS,
  EngineError,
  recordChannelNames,
  refusalOf,
} from "@handijitcom/engine-kit";
import type {
  EngineKitTexts,
  FieldMap,
  RecordAction,
  RecordPrintRequest,
  RecordQuery,
  RecordVersion,
  Refusal,
} from "@handijitcom/engine-kit";

import type { RecordRepository } from "./record-repository";

/** Options of `recordOps`. */
type RecordOpsOptions = {
  /** Whether a module is on in this program (`isModuleOn`); default every module. */
  isModuleOn?: (module: string) => boolean;
  texts?: Partial<EngineKitTexts>;
};

/** A record's operations by channel name, for the data process's operation table. */
type RecordOps = Readonly<Record<string, (input?: unknown) => unknown>>;

/** The actions that answer a refusal instead of throwing it (writes, a record, a print). */
const ANSWERING: ReadonlySet<RecordAction> = new Set<RecordAction>([
  "get",
  "save",
  "remove",
  "restore",
  "bulk-update",
  "bulk-remove",
  "import-commit",
  "print",
]);

/**
 * A record's operation table for the data process (`createDataHost`'s `ops`, `createOpCaller`),
 * one operation per channel of `recordChannels`. A write, a record's detail and a print answer
 * `{ ok: true, … }` or the refusal (`refusalOf`: a version conflict, a code taken, a field to
 * correct, a record not found); a list, an export, an import's dry run and its undo answer their
 * result and throw a refusal. When the program has the record's module off, every operation is
 * refused as `ENGINE_MODULE_OFF` (PLAN modules: the screen, the menu and the channel are gone).
 */
const recordOps = <F extends FieldMap>(
  repository: RecordRepository<F>,
  { isModuleOn = () => true, texts }: RecordOpsOptions = {}
): RecordOps => {
  const sentences: EngineKitTexts = { ...ENGINE_KIT_TEXTS, ...texts };
  const { definition } = repository;
  const work: Record<RecordAction, (input: unknown) => unknown> = {
    list: (input) => repository.list(input as RecordQuery),
    totals: (input) => repository.totals(input as RecordQuery),
    get: (input) => ({ ok: true, row: repository.get(input as string) }),
    save: (input) => ({ ok: true, row: repository.save(input) }),
    remove: (input) => ({
      ok: true,
      row: repository.remove(input as RecordVersion),
    }),
    restore: (input) => ({
      ok: true,
      row: repository.restore(input as RecordVersion),
    }),
    "bulk-update": (input) =>
      repository.bulkUpdate(
        input as Parameters<RecordRepository<F>["bulkUpdate"]>[0]
      ),
    "bulk-remove": (input) =>
      repository.bulkRemove(input as { items: readonly RecordVersion[] }),
    export: (input) => repository.exportTable(input as RecordQuery),
    "import-preview": (input) => repository.importPreview(input),
    "import-commit": (input) => repository.importCommit(input),
    "import-undo": (input) => repository.importUndo(input as number),
    print: (input) => repository.print(input as RecordPrintRequest),
  };
  const moduleOff = (): EngineError<"ENGINE_MODULE_OFF"> =>
    new EngineError(sentences.moduleOff, "ENGINE_MODULE_OFF");
  const ops: Record<string, (input?: unknown) => unknown> = {};
  for (const [action, channel] of Object.entries(
    recordChannelNames(definition as never)
  )) {
    const run = work[action as RecordAction];
    ops[channel] = ANSWERING.has(action as RecordAction)
      ? (input?: unknown): unknown => {
          try {
            if (!isModuleOn(definition.module)) throw moduleOff();
            return run(input);
          } catch (error) {
            return refusalOf(error) satisfies Refusal;
          }
        }
      : (input?: unknown): unknown => {
          if (!isModuleOn(definition.module)) throw moduleOff();
          return run(input);
        };
  }
  return Object.freeze(ops);
};

export type { RecordOps, RecordOpsOptions };
export { recordOps };
