import { deleteFromSearchIndex } from "@handijitcom/data";
import type { TableDefinition, TableRegistry } from "@handijitcom/data";
import {
  countSamples,
  isSampleable,
  markSample,
  removeSampleData,
} from "@handijitcom/data/sqlite";
import type { DataContext, UndoStack } from "@handijitcom/data/sqlite";
import {
  EngineError,
  isForeignKeyError,
  refusalOf,
  SAMPLE_CHANNELS,
} from "@handijitcom/engine-kit";

import type { CompanyClock } from "./company-clock";
import { noInput, sentencesOf } from "./operation-inputs";
import { operation, operationTable } from "./operation-table";
import { keepUsedSamples } from "./sample-kept";
import type { SampleKeepOptions } from "./sample-kept";
import { SEARCH_TABLES } from "./search-tables";
import type { OperationTable, OperationWorld } from "./operation-table";

/**
 * Calls one of the engine's operations from a sample script: its value, or its refusal thrown
 * (the whole load is then undone).
 */
type SampleCall = <T = Record<string, unknown>>(
  channel: string,
  input?: unknown
) => T;

/** What every sample script is told; an engine adds its own (`SampleOpsOptions.extra`). */
type SampleScriptContext = {
  /** The company's day of the load; the sample's dates are counted back from it. */
  readonly today: string;
  /**
   * Runs `work` at a moment of the company's past, `day` at `time` (local, "HH:MM", default
   * "09:00"): what a service dates by the company's clock is dated then.
   */
  readonly on: (day: string, work: () => void, time?: string) => void;
  /** Whether the program has a module: a script writes only through the modules it has. */
  readonly has: (module: string) => boolean;
};

/**
 * A program's sample script: it writes through the engine's operations, never by SQL, so every
 * rule and hook holds for sample rows too.
 */
type SampleScript<Extra extends object = object> = (
  call: SampleCall,
  context: SampleScriptContext & Extra
) => void;

/** The sample rows a clearing removed and left (`SampleOpsOptions.afterClear`). */
type ClearedSample = {
  /** The keys of the removed sample rows of a table (`product_variant`); empty when none. */
  readonly rowIds: (table: string) => readonly string[];
  /** The keys of the sample rows of a table that stay: a record of the business's own needs them. */
  readonly keptIds: (table: string) => readonly string[];
};

/** Options of `sampleOps`. */
type SampleOpsOptions<Extra extends object = object> = {
  readonly data: DataContext;
  readonly script: SampleScript<Extra>;
  /** The data process's operations, read when the script calls one. */
  readonly ops: OperationTable;
  /** The registry of every table of the file (`moduleTables(chain)`). */
  readonly registry: TableRegistry;
  /** The company's clock the engine's services read, moved while the script writes its past. */
  readonly clock: CompanyClock;
  /**
   * The file's undo stack (`EngineWorld.undo`), emptied by a load and by a clearing: a step the
   * script's own operations left must never be taken back on its own.
   */
  readonly undo: Pick<UndoStack, "clear">;
  /** What the engine's own scripts are told besides (`{ stageSet }`). */
  readonly extra?: Extra;
  /**
   * The rows written for the sample's people since it was loaded (a night's reminders), as keys by
   * table: they go with it. Read first in the clearing's transaction.
   */
  readonly alsoCleared?: () => Readonly<Record<string, readonly string[]>>;
  /**
   * What the engine's own tables add to how a clearing tells what stays (2.17): a sample record a row
   * of the business's own leans on stays, whole with its parts. The shared packages' are known.
   */
  readonly keep?: SampleKeepOptions;
  /**
   * Puts right what no mark covers once the rows are gone, in the same transaction: a derived
   * table keyed by several columns (a stock's balances) built again from its ledger, and the
   * balances of the accounts that stay.
   */
  readonly afterClear?: (cleared: ClearedSample) => void;
  /** The module the operations belong to. Default `sample`. */
  readonly module?: string;
  readonly channels?: Partial<Record<keyof typeof SAMPLE_CHANNELS, string>>;
};

/**
 * The tables whose rows a sample load may write, each with its key column: every registered table
 * of one key column (a derived one too; a number series, which starts again at 1 when the sample
 * goes unless a number was drawn from it after) but data's own bookkeeping, so the journal stays
 * whole.
 */
const keyedTables = (
  registry: TableRegistry
): { table: string; key: string }[] =>
  registry
    .list()
    .filter((table) => table.key.length === 1 && isSampleable(table.name))
    .map((table) => ({ table: table.name, key: table.key[0] as string }));

/** The classes whose rows are the program's own: a number series, a total, a code list. */
const TECHNICAL: ReadonlySet<TableDefinition["class"]> = new Set([
  "auxiliary",
  "derived",
  "reference",
]);

/**
 * Whether a table's rows are records a person would count: not the program's own rows, not its
 * settings (`<engine>_setting` with `value_json`, ORTAK §10).
 */
const isCounted = ({ class: kind, name, columns }: TableDefinition): boolean =>
  !TECHNICAL.has(kind) &&
  !(name.endsWith("_setting") && Object.hasOwn(columns, "value_json"));

/**
 * The sample data's operations (ORTAK §11): `sample.load` runs the program's script in one
 * transaction and marks every row it wrote, `sample.clear` removes those rows but for what a row
 * of the business's own leans on, which stays whole and is the business's from then on (2.17): it
 * answers `{ rows, kept? }`, the records removed and, when any, left. The
 * `rows` each answers, and `sample.status`, count the records among them: the number series, a
 * derived total or a setting the script left goes with the sample too, but nobody entered it. A
 * script an operation refuses is `BLOCKED` (`sampleRefused` followed by the operation's own sentence;
 * its channel and code in `details`) and leaves nothing behind. A link the clearing does not know
 * (a table the registry lacks) still refuses it whole: `CONFLICT`, `sampleUsed`.
 */
const sampleOps = <Extra extends object = object>(
  world: OperationWorld,
  {
    data,
    script,
    ops,
    registry,
    clock,
    undo,
    extra,
    alsoCleared,
    keep,
    afterClear,
    module = "sample",
    channels,
  }: SampleOpsOptions<Extra>
): OperationTable => {
  const names = { ...SAMPLE_CHANNELS, ...channels };
  const sentences = sentencesOf(world.texts);
  const call: SampleCall = <T>(channel: string, input?: unknown): T => {
    const run = ops[channel];
    if (run === undefined)
      throw new TypeError(`sampleOps: no operation "${channel}"`);
    const answer = run(input) as {
      ok?: boolean;
      value?: unknown;
      code?: string;
      message?: string;
    } | null;
    if (answer?.ok === false)
      throw new EngineError(
        `${sentences.sampleRefused} ${answer.message as string}`,
        "BLOCKED",
        {
          details: {
            reason: "sampleRefused",
            channel,
            code: answer.code as string,
            message: answer.message as string,
          },
        }
      );
    return (
      answer?.ok === true && "value" in answer ? answer.value : answer
    ) as T;
  };
  const counted = new Set(
    registry
      .list()
      .filter(isCounted)
      .map((table) => table.name)
  );
  const marks = (): [string, number][] => Object.entries(countSamples(data.db));
  const total = (): number =>
    marks().reduce(
      (sum, [table, count]) => (counted.has(table) ? sum + count : sum),
      0
    );
  const keysOf = ({ table, key }: { table: string; key: string }): string[] =>
    (
      data.db.prepare(`SELECT "${key}" AS key FROM "${table}"`).all() as {
        key: string | number;
      }[]
    ).map((row) => String(row.key));

  const table = operationTable(world, module, {
    [names.status]: operation({
      input: noInput(world.texts),
      run: () => ({ rows: total() }),
    }),
    [names.load]: operation({
      input: noInput(world.texts),
      write: true,
      run: () => {
        if (marks().length > 0)
          throw new EngineError(sentences.sampleLoaded, "CONFLICT", {
            details: { reason: "sampleLoaded" },
          });
        const tables = keyedTables(registry);
        const before = new Map(
          tables.map((table) => [table.table, new Set(keysOf(table))])
        );
        script(call, {
          ...(extra as Extra),
          today: clock.today(),
          on: (day, work, time = "09:00") => {
            clock.at(day, time, work);
          },
          has: world.isModuleOn,
        });
        undo.clear();
        for (const keyed of tables) {
          const seen = before.get(keyed.table) as Set<string>;
          const added = keysOf(keyed).filter((id) => !seen.has(id));
          if (added.length === 0) continue;
          markSample(data, keyed.table, added);
        }
        return { rows: total() };
      },
    }),
    [names.clear]: operation({
      input: noInput(world.texts),
      write: true,
      run: () => {
        const loaded = total();
        for (const [name, ids] of Object.entries(alsoCleared?.() ?? {}))
          markSample(data, name, ids);
        const left = keepUsedSamples(data, registry, keep);
        const kept = left.filter(({ table }) => counted.has(table)).length;
        const marked = data.db
          .prepare("SELECT table_name, row_id FROM data_sample")
          .all() as { table_name: string; row_id: string }[];
        removeSampleData(data, registry);
        // The words of what went: a later record that takes the number would be found by them.
        for (const { rows, index } of SEARCH_TABLES)
          for (const mark of marked)
            if (mark.table_name === rows)
              deleteFromSearchIndex(
                (sql, ...params) => data.db.prepare(sql).all(...params),
                `DELETE FROM ${index} WHERE rowid = ?`,
                Number(mark.row_id)
              );
        afterClear?.({
          rowIds: (table) =>
            marked
              .filter((mark) => mark.table_name === table)
              .map((mark) => mark.row_id),
          keptIds: (table) =>
            left.filter((row) => row.table === table).map(({ id }) => id),
        });
        undo.clear();
        return {
          rows: Math.max(loaded - kept, 0),
          ...(kept === 0 ? {} : { kept }),
        };
      },
    }),
  });
  const clear = table[names.clear] as OperationTable[string];
  return {
    ...table,
    [names.clear]: (input) => {
      try {
        return clear(input);
      } catch (error) {
        // The keys are checked as the transaction ends, so it is caught around the operation.
        if (!isForeignKeyError(error)) throw error;
        return refusalOf(
          new EngineError(sentences.sampleUsed, "CONFLICT", {
            details: { reason: "sampleUsed" },
          })
        );
      }
    },
  };
};

export type {
  ClearedSample,
  SampleCall,
  SampleOpsOptions,
  SampleScript,
  SampleScriptContext,
};
export { sampleOps };
