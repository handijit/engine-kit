import {
  createDataHost,
  createImportBatchStore,
  importBatchTableSql,
} from "@handijitcom/data/node";
import type {
  AttachmentRef,
  ImportBatchStore,
  TableDefinition,
} from "@handijitcom/data";
import type {
  Database,
  DataEngine,
  DataHost,
  RestoredData,
} from "@handijitcom/data/node";
import { createUndoStack } from "@handijitcom/data/sqlite";
import type { DataContextOptions, UndoStack } from "@handijitcom/data/sqlite";
import {
  createOpCaller,
  ENGINE_KIT_TEXTS,
  recordChannels,
  recordTable,
  recordTableName,
} from "@handijitcom/engine-kit";
import type {
  EngineKitTexts,
  FieldMap,
  RecordDefinition,
  RecordServiceImportStep,
  TextRef,
} from "@handijitcom/engine-kit";

import { companyOps } from "./company-ops";
import { createEngineContext } from "./engine-context";
import type { EngineContext } from "./engine-context";
import {
  defineEngineModule,
  migrateModules,
  moduleTables,
} from "./engine-modules";
import type { EngineModule } from "./engine-modules";
import type { RecordImportStep } from "./records/record-import";
import { sayInputFaults } from "./input-sentences";
import { recordModuleStep } from "./records/record-module-step";
import { recordOps } from "./records/record-ops";
import { createRecordRepository } from "./records/record-repository";
import type { RecordRepository } from "./records/record-repository";

/** An operation table of the data process: one operation per channel. */
type EngineOperations = Readonly<Record<string, (input?: unknown) => unknown>>;

/** The repositories of an engine's records, made once per open file. */
type RecordRepositories = {
  /** The repository of a record of the engine (`TypeError` for a record it does not have). */
  readonly of: <F extends FieldMap>(
    definition: RecordDefinition<F>
  ) => RecordRepository<F>;
  /** Every record's repository, in the order of the records. */
  readonly all: readonly RecordRepository[];
};

/** What the hand-written operations of an engine and of a sector are made over. */
type EngineWorld = {
  /** The open file. */
  readonly db: Database;
  readonly context: EngineContext;
  /** The file's undo stack: every record write is one step of it. */
  readonly undo: UndoStack;
  readonly repositories: RecordRepositories;
  /**
   * The file's import batches as `serviceRecordOps` keeps a service record's import (its
   * `batches`), beside the repositories' own in the same table.
   */
  readonly serviceImports: ImportBatchStore<RecordServiceImportStep>;
  /**
   * The data process's operation table, live: every record's channels and the company's, then the
   * hand-written ones once they are added. `sampleOps` and `transferOps` call the operations
   * from it (their `ops`) when they run.
   */
  readonly ops: EngineOperations;
  /**
   * Writes an encrypted file whole now, so that nothing of destroyed records is left in it: give
   * it to `createPrivacyService` as `afterPurge`. Outside a transaction; it has reached the disk
   * when it returns, and throws when it could not. A plain file: nothing to do.
   */
  readonly writeCopy: () => void;
};

/** A sector package's data part (`src/sector/data.ts`): its tables and its own operations. */
type SectorData = {
  /** Its migration modules (`defineSectorModule`), migrated after the engine's. */
  readonly modules?: readonly EngineModule[];
  /** Its own operations; a channel name the engine already has is refused. */
  readonly operations?: (world: EngineWorld) => EngineOperations;
};

/** Options of `createEngineDataHost`. */
type EngineDataHostOptions = {
  /** The engine (`ENGINE`): its catalog short name (the file `<name>.db`) and its tables' prefix. */
  engine: { readonly name: string; readonly prefix: string };
  /** The engine's migration modules (`defineRecordsModule` and its own). */
  modules: readonly EngineModule[];
  /** The engine's records (`defineRecord`); their tables are in `modules`. */
  records: readonly RecordDefinition[];
  /** The engine's hand-written operations. */
  operations?: (world: EngineWorld) => EngineOperations;
  /** The program's sector package, if it has one. */
  sector?: SectorData;
  /** Whether the program turned a module on (`isModuleOn`); a record of a module off is refused. */
  isModuleOn?: (module: string) => boolean;
  /** The database file's name in the data folder. Default `<engine.name>.db`. */
  databaseFile?: string;
  /** A text as the user reads it: a term key resolved (an export's headers, a print). */
  text?: (ref: TextRef) => string;
  /** The company's time zone, for an exported instant. Default Europe/Istanbul. */
  timeZone?: string;
  /** The clock in milliseconds; default `Date.now()`. */
  now?: () => number;
  /**
   * The files outside the database that the engine's own data refers to, beside those the modules name
   * (`EngineModule.files`), by name or with the name the user knows (`AttachmentRef`). Read from
   * the file a backup copies: `createBackupService` packs them with the database, whatever their
   * type, and says which one is missing. Default none.
   */
  attachments?: (db: Database) => readonly (string | AttachmentRef)[];
  /**
   * Runs before every write through the open file's context, and stops it by throwing: a locked
   * accounting period (`createPeriodLockGuard(db, { tables })` of `@handijitcom/data/sqlite`).
   * Given here, not to a store of the engine's own, it also guards the undo stack: "Geri al"
   * does not take back a row of a period locked since. Default none.
   */
  beforeWrite?: (
    db: Database
  ) => NonNullable<DataContextOptions["beforeWrite"]>;
  /**
   * The data file is encrypted (a health program): `init` must then carry a `dataKey`, which
   * app-kit's `startProgram({ encryption })` gives. Default false: a plain SQLite file.
   */
  encrypted?: boolean;
  /**
   * The channels whose writes a full encrypted file still takes (data 2.17): the day's start, and what
   * destroys records to make room. Any other write that would grow it is refused.
   */
  takenWhenFull?: readonly string[];
  /**
   * The data was restored from a backup: destroy again what `destroyed` names, through the
   * engine's own operations (`engine.ops[channel](input)`). Asked again at the next start until
   * it returns.
   */
  onRestored?: (engine: DataEngine, restored: RestoredData) => void;
  texts?: Partial<EngineKitTexts>;
};

/** What a backup's manifest says about the data: each record's live rows. */
type EngineDataSummary = { counts: Readonly<Record<string, number>> };

/** What `defineRecordsModule` takes. */
type RecordsModuleSpec = {
  /** The engine's catalog short name; its tables' prefix is `<name>_`. */
  name: string;
  /** The records' table prefix, `<name>_`. */
  prefix: string;
  records: readonly RecordDefinition[];
  /**
   * The engine's other tables (`settingTable(prefix).table`), declared for the undo stack, the
   * sample data and the registry; `steps` make them.
   */
  tables?: readonly TableDefinition[];
  /** The forward steps after the first, in order. */
  steps?: readonly string[];
  /** The modules whose tables the records' tables reference, which migrate first. */
  after?: readonly string[];
};

/**
 * An engine's records as one migration module (`<prefix>…` tables): the records' tables, made
 * by the first step. A record or a column added later is a new step written by hand (data
 * contract §10: a migration only goes forward), so the steps given here come after the first.
 */
const defineRecordsModule = ({
  name,
  prefix,
  records,
  tables = [],
  steps = [],
  after,
}: RecordsModuleSpec): EngineModule =>
  defineEngineModule({
    name,
    layer: "engine",
    tables: [
      ...records.map((record) => recordTable(record, prefix)),
      ...tables,
    ],
    steps: [
      records.map((record) => recordModuleStep(record, prefix)).join("\n"),
      ...steps,
    ],
    ...(after === undefined ? {} : { after }),
  });

/** Adds a table's operations, refusing a channel name that is taken. */
const addOperations = (
  into: Record<string, (input?: unknown) => unknown>,
  operations: EngineOperations,
  source: string
): void => {
  for (const [channel, operation] of Object.entries(operations)) {
    if (Object.hasOwn(into, channel))
      throw new TypeError(
        `createEngineDataHost: the operation "${channel}" of ${source} is there already`
      );
    into[channel] = operation;
  }
};

const tableExists = (db: Database, table: string): boolean =>
  db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) !== undefined;

/**
 * An engine's data process (`serveDataProcess(process.parentPort, host)`): `@handijitcom/data`'s
 * data host, which owns the file (its checks, backups, restore, damage), over the engine's
 * migration chain, an engine context, one undo stack and one import batch store per open file,
 * a repository for each record and the operation table: every record's channels (each input
 * read by its channel's schema first), the company's (`COMPANY_CHANNELS`), the engine's
 * hand-written operations and the sector's.
 * What a zod schema refuses is said in the package's sentences (`texts`), not in zod's English.
 * With `attachments`, a backup's snapshot names the files the data refers to.
 *
 * The file's schema version counts the steps of the chain, so a step added to a module is a
 * schema change the host backs the file up before; the chain is also brought up to date at
 * every open (a step of `@handijitcom/data`'s own tables).
 */
const createEngineDataHost = ({
  engine,
  modules,
  records,
  operations,
  sector,
  isModuleOn,
  databaseFile = `${engine.name}.db`,
  text,
  timeZone,
  now,
  attachments,
  beforeWrite,
  encrypted,
  takenWhenFull,
  onRestored,
  texts,
}: EngineDataHostOptions): DataHost => {
  sayInputFaults(texts);
  const chain = [...modules, ...(sector?.modules ?? [])];
  const ids = new Set<string>();
  for (const record of records) {
    if (ids.has(record.id))
      throw new TypeError(
        `createEngineDataHost: the record "${record.id}" is listed twice`
      );
    ids.add(record.id);
  }
  // Version 1 is data's own tables (the import batches), then one version per module step.
  const steps = chain.reduce((count, module) => count + module.steps.length, 1);
  const migrations = Array.from({ length: steps }, (_, index) => ({
    version: index + 1,
    name: `${engine.name}-${String(index + 1)}`,
    up: (raw: Database["raw"]): void => {
      migrateModules(raw, chain);
      if (index === 0) raw.exec(importBatchTableSql());
    },
  }));
  const tables = records.map((record) => ({
    id: record.id,
    table: recordTableName(record, engine.prefix),
  }));

  return createDataHost<EngineDataSummary>({
    databaseFile,
    migrations,
    createEngine: ({ db, actor, writeCopy }) => {
      migrateModules(db.raw, chain, { transaction: db.transaction });
      const context = createEngineContext(db.connection, {
        transaction: db.transaction,
        actor: () => {
          const id = actor();
          return id === null ? null : String(id);
        },
        ...(now === undefined ? {} : { now }),
        ...(beforeWrite === undefined ? {} : { beforeWrite: beforeWrite(db) }),
      });
      const undo = createUndoStack(context.data, {
        tables: moduleTables(chain),
      });
      const batches = createImportBatchStore<RecordImportStep>(db);
      const made = new Map<string, RecordRepository>(
        records.map((record) => [
          record.id,
          createRecordRepository(context, record, {
            prefix: engine.prefix,
            undo,
            batches,
            ...(text === undefined ? {} : { text }),
            ...(timeZone === undefined ? {} : { timeZone }),
            ...(texts === undefined ? {} : { texts }),
          }) as unknown as RecordRepository,
        ])
      );
      const repositories: RecordRepositories = {
        of: <F extends FieldMap>(definition: RecordDefinition<F>) => {
          const repository = made.get(definition.id);
          if (repository === undefined)
            throw new TypeError(
              `createEngineDataHost: the engine has no record "${definition.id}"`
            );
          return repository as unknown as RecordRepository<F>;
        },
        all: [...made.values()],
      };
      const ops: Record<string, (input?: unknown) => unknown> = {};
      const world: EngineWorld = {
        db,
        context,
        undo,
        repositories,
        serviceImports: createImportBatchStore<RecordServiceImportStep>(db),
        ops,
        writeCopy,
      };
      // Every engine's company (COMPANY_CHANNELS, 1.9): the file set up as the registry's
      // company before the first window, and Ayarlar > Firma.
      addOperations(
        ops,
        companyOps(context.data, { ...ENGINE_KIT_TEXTS, ...texts }, undo.track),
        "the company"
      );
      for (const repository of repositories.all) {
        const channels = recordChannels(repository.definition, texts);
        const call = createOpCaller(
          channels,
          recordOps(repository, {
            ...(isModuleOn === undefined ? {} : { isModuleOn }),
            ...(texts === undefined ? {} : { texts }),
          }),
          texts === undefined ? {} : { texts }
        );
        addOperations(
          ops,
          Object.fromEntries(
            Object.keys(channels).map((channel) => [
              channel,
              (input?: unknown) => call(channel, input),
            ])
          ),
          `the record "${repository.definition.id}"`
        );
      }
      addOperations(ops, operations?.(world) ?? {}, "the engine");
      addOperations(ops, sector?.operations?.(world) ?? {}, "the sector");
      return { ops };
    },
    summarize: (db) => ({
      counts: Object.fromEntries(
        tables.map(({ id, table }) => [
          id,
          tableExists(db, table)
            ? (
                db
                  .prepare(
                    `SELECT COUNT(*) AS count FROM "${table}" WHERE deleted_at IS NULL`
                  )
                  .get() as { count: number }
              ).count
            : 0,
        ])
      ),
    }),
    emptySummary: { counts: {} },
    // A newer version's tables refuse the backup here, while the data is still in place.
    checkCandidate: (db) => {
      migrateModules(db.raw, chain, { transaction: db.transaction });
    },
    // The modules' first: they know the user's name of a file the engine may name as well.
    attachments: (db) => [
      ...chain.flatMap((module) => module.files?.(db.raw) ?? []),
      ...(attachments?.(db) ?? []),
    ],
    ...(encrypted === undefined ? {} : { encrypted }),
    ...(takenWhenFull === undefined ? {} : { takenWhenFull }),
    ...(onRestored === undefined ? {} : { onRestored }),
    ...(now === undefined ? {} : { now }),
  });
};

export type {
  EngineDataHostOptions,
  EngineDataSummary,
  EngineOperations,
  EngineWorld,
  RecordRepositories,
  RecordsModuleSpec,
  SectorData,
};
export { createEngineDataHost, defineRecordsModule };
