import type { SqlConnection } from "@handijitcom/data/sqlite";

import { dataTables } from "./data-tables";

/** The open file's connection (`EngineWorld.db.raw`, node:sqlite's `DatabaseSync`). */
type WatchedConnection = SqlConnection & {
  readonly isTransaction: boolean;
  function: (name: string, work: () => null) => void;
};

/** The watch over an open file (`watchTransactions`). */
type TransactionWatch = {
  /** Runs one operation; throws when it wrote outside a transaction or in two of them. */
  readonly measure: <T>(name: string, work: () => T) => T;
};

/**
 * Watches the rows an open file is given, however they are written, so that a fault or a power cut
 * halfway through an operation leaves nothing of it. For an engine's test world: every operation a
 * test calls goes through `measure`. The file keeps nothing of the watch (temporary triggers).
 */
const watchTransactions = (db: WatchedConnection): TransactionWatch => {
  /** How many transactions of the running operation were kept with something written. */
  let written = 0;
  let outside = new Set<string>();
  let isWritten = false;
  for (const [index, name] of dataTables(db).entries()) {
    db.function(`watched_write_${String(index)}`, () => {
      if (!db.isTransaction) outside.add(name);
      else isWritten = true;
      return null;
    });
    for (const event of ["INSERT", "UPDATE", "DELETE"])
      db.exec(
        `CREATE TEMP TRIGGER "watched_${event}_${name}" AFTER ${event} ON main."${name}"
         BEGIN SELECT watched_write_${String(index)}(); END`
      );
  }
  const exec = db.exec.bind(db);
  db.exec = (sql) => {
    exec(sql);
    if (db.isTransaction) return;
    // What was rolled back left nothing (a dry run).
    if (isWritten && !/^\s*ROLLBACK/iu.test(sql)) written += 1;
    isWritten = false;
  };
  return {
    measure: (name, work) => {
      written = 0;
      outside = new Set();
      const result = work();
      if (outside.size > 0)
        throw new Error(
          `${name} writes outside a transaction: ${[...outside].join(", ")}`
        );
      if (written > 1)
        throw new Error(`${name} writes in ${String(written)} transactions`);
      return result;
    },
  };
};

export type { TransactionWatch, WatchedConnection };
export { watchTransactions };
