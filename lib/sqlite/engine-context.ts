import {
  createDataContext,
  savepointTransaction,
} from "@handijitcom/data/sqlite";
import type {
  DataContext,
  DataContextOptions,
  Journal,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";
import { createEventBus } from "@handijitcom/engine-kit";
import type { EngineEvent, EventBus } from "@handijitcom/engine-kit";

/** Options of `createEngineContext`: `@handijitcom/data`'s context options, and the event bus's. */
type EngineContextOptions = DataContextOptions & {
  /** How deep hooks may raise events from hooks before it is taken for a cycle. Default 8. */
  maxEventDepth?: number;
};

/**
 * What every service of an engine receives, for one open file: the connection, the data
 * context its stores write through, the file's clock, the signed-in user, the journal, the one
 * transaction helper and the in-transaction event hooks.
 */
type EngineContext<E extends EngineEvent = EngineEvent> = {
  readonly db: SqlConnection;
  /** `@handijitcom/data`'s context: stores, sequences, sample data, undo. */
  readonly data: DataContext;
  /** The file's clock: ISO 8601 UTC instants, never going back (data contract §5.3). */
  readonly now: () => string;
  /** The signed-in user's id (`@handijitcom/access`), or null for the system. */
  readonly actor: () => string | null;
  /** The audit trail (data contract §9.2). */
  readonly journal: Journal;
  /** Runs work in one transaction; nested calls join the open one. */
  readonly transaction: Transaction;
  /** Whether a transaction is open now. */
  readonly inTransaction: () => boolean;
  /** The same-transaction event hooks (data contract §3.2). */
  readonly events: EventBus<E>;
};

/**
 * The engine context of one open file, for the data process: `@handijitcom/data`'s context
 * (`migrateModules` must have run) over a transaction helper that knows when it is inside, so
 * that an event raised outside a transaction is refused instead of writing half a change.
 */
const createEngineContext = <E extends EngineEvent = EngineEvent>(
  db: SqlConnection,
  options: EngineContextOptions = {}
): EngineContext<E> => {
  const { maxEventDepth, ...dataOptions } = options;
  const base = options.transaction ?? savepointTransaction(db, "enginekit_tx");
  let depth = 0;
  const transaction: Transaction = (work) =>
    base(() => {
      depth += 1;
      try {
        return work();
      } finally {
        depth -= 1;
      }
    });
  const inTransaction = (): boolean =>
    depth > 0 || (db as { isTransaction?: unknown }).isTransaction === true;
  const data = createDataContext(db, { ...dataOptions, transaction });
  return Object.freeze({
    db,
    data,
    now: data.now,
    actor: data.actor,
    journal: data.journal,
    transaction,
    inTransaction,
    events: createEventBus<E>({
      inTransaction,
      ...(maxEventDepth === undefined ? {} : { maxDepth: maxEventDepth }),
    }),
  });
};

export type { EngineContext, EngineContextOptions };
export { createEngineContext };
