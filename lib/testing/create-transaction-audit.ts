import type {
  SqlConnection,
  SqlStatement,
  SqlValue,
  Transaction,
} from "@handijitcom/data/sqlite";

/** A connection that says whether a transaction is open (node:sqlite's `DatabaseSync`). */
type AuditedConnection = SqlConnection & { readonly isTransaction: boolean };

/** The transaction audit of a test (`createTransactionAudit`). */
type TransactionAudit = {
  /** The connection to build the engine on: its writes are watched. */
  readonly connection: SqlConnection;
  /** Wraps the transaction helper to build the engine with: its outermost calls are counted. */
  readonly transaction: (base: Transaction) => Transaction;
  /** Runs one operation and records it when it wrote outside a transaction or opened two. */
  readonly measure: <T>(name: string, work: () => T) => T;
  /** One line per operation that broke the rule: `<name>: outside=<n> top=<n>`. */
  readonly findings: readonly string[];
};

const WRITE = /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

/**
 * Watches that every operation writes in exactly one transaction, so a failure never leaves
 * half a change behind: a write while no transaction is open, or a second outermost
 * transaction in one operation, is a finding.
 */
const createTransactionAudit = (db: AuditedConnection): TransactionAudit => {
  let outside = 0;
  let top = 0;
  const findings: string[] = [];

  const watch = (sql: string): void => {
    if (WRITE.test(sql) && !db.isTransaction) outside += 1;
  };

  const connection: SqlConnection = {
    prepare: (sql) => {
      const statement = db.prepare(sql);
      const watched: SqlStatement = {
        run: (...params: SqlValue[]) => {
          watch(sql);
          return statement.run(...params);
        },
        get: (...params: SqlValue[]) => {
          watch(sql);
          return statement.get(...params);
        },
        all: (...params: SqlValue[]) => {
          watch(sql);
          return statement.all(...params);
        },
      };
      return watched;
    },
    exec: (sql) => {
      watch(sql);
      db.exec(sql);
    },
  };

  const transaction =
    (base: Transaction): Transaction =>
    (work) => {
      if (!db.isTransaction) top += 1;
      return base(work);
    };

  const measure = <T>(name: string, work: () => T): T => {
    outside = 0;
    top = 0;
    try {
      return work();
    } finally {
      if (outside > 0 || top > 1) {
        findings.push(`${name}: outside=${String(outside)} top=${String(top)}`);
      }
    }
  };

  return { connection, transaction, measure, findings };
};

export type { AuditedConnection, TransactionAudit };
export { createTransactionAudit };
