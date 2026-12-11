import {
  hasTable,
  identifier,
  notSampleSql,
  readCompany,
} from "@handijitcom/data/sqlite";
import type { DataContext, SqlConnection } from "@handijitcom/data/sqlite";
import { trialPeriod } from "@handijitcom/engine-kit";
import type {
  TrialCountDeclaration,
  TrialCounters,
  TrialPeriod,
} from "@handijitcom/engine-kit";

/** What a custom count receives. */
type TrialCountScope = {
  readonly db: SqlConnection;
  /** The counter's month or day; null for a `total` or `structure` counter. */
  readonly period: TrialPeriod | null;
  /** The condition of a counted row of `table` under `alias` (`countedRowsSql`). */
  readonly counted: (table: string, alias: string) => string;
};

/**
 * How one counter is counted: the live rows of a table (with a condition, and for a monthly or
 * daily counter the column that dates them), or a count of the engine's own.
 */
type TrialCount =
  | TrialCountDeclaration
  | {
      readonly counter: string;
      readonly count: (scope: TrialCountScope) => number;
    };

/** Options of `createTrialUsage`. */
type TrialUsageOptions = {
  /**
   * The trial's limits (`defineTrialCounters`, or `composeSector`'s `trialCounters`); each the
   * data process counts needs exactly one count, one counted in main (`source: "main"`) none.
   */
  counters: TrialCounters;
  counts: readonly TrialCount[];
  /** The company's time zone; default the file's (`data_company.time_zone`), else Istanbul. */
  timeZone?: string | (() => string);
};

/** The trial counters' values in the data process (`createTrialUsage`). */
type TrialUsage = {
  /** The values of `keys` (default every counter the data process counts) at `at` (default now). */
  readonly usage: (
    keys?: readonly string[],
    at?: string
  ) => Record<string, number>;
  /** One counter's value at `at` (default now). */
  readonly count: (key: string, at?: string) => number;
};

const DEFAULT_TIME_ZONE = "Europe/Istanbul";

/**
 * The condition that leaves a row out of every trial counter for having come from another node
 * (data contract §11.9), as `notSampleSql` does for sample data: `NOT EXISTS (…)`.
 */
const notExemptSql = (table: string, idColumn = "id"): string => {
  identifier(table, "table name");
  if (!/^(?:[a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*$/.test(idColumn)) {
    throw new TypeError(
      `notExemptSql: ${JSON.stringify(idColumn)} is not a column`
    );
  }
  return `NOT EXISTS (SELECT 1 FROM enginekit_trial_exempt e WHERE e.table_name = '${table}' AND e.row_id = ${idColumn})`;
};

/**
 * The condition of a row a trial counter counts: live, not sample data, not applied by a sync
 * package. `alias` is how the query names the table (`t`).
 */
const countedRowsSql = (table: string, alias: string): string => {
  identifier(alias, "alias");
  return `${alias}.deleted_at IS NULL AND ${notSampleSql(table, `${alias}.id`)} AND ${notExemptSql(table, `${alias}.id`)}`;
};

/**
 * Leaves rows out of every trial counter: what a sync package applied from another node (the
 * engine passes this to the sync's apply hook). In the caller's transaction; a row left out
 * twice stays left out once.
 */
const exemptFromTrial = (
  context: DataContext,
  table: string,
  rowIds: readonly string[]
): void => {
  identifier(table, "table name");
  context.transaction(() => {
    const at = context.now();
    const insert = context.db.prepare(
      "INSERT INTO enginekit_trial_exempt (table_name, row_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
    );
    for (const id of rowIds) insert.run(table, id, at);
  });
};

/** Whether a row is left out of the trial counters. */
const isTrialExempt = (
  db: SqlConnection,
  table: string,
  rowId: string
): boolean =>
  db
    .prepare(
      "SELECT 1 AS found FROM enginekit_trial_exempt WHERE table_name = ? AND row_id = ?"
    )
    .get(table, rowId) !== undefined;

const fail = (message: string): never => {
  throw new TypeError(`createTrialUsage: ${message}`);
};

/** The query of a declared count, checked once. */
const declaredQuery = (
  count: Extract<TrialCount, { table: string }>,
  hasPeriod: boolean
): string => {
  const table = identifier(count.table, "table name");
  if (count.time !== undefined) identifier(count.time.column, "column");
  if (hasPeriod && count.time === undefined) {
    fail(`"${count.counter}" counts by month or day and needs the time column`);
  }
  if (!hasPeriod && count.time !== undefined) {
    fail(`"${count.counter}" counts without a period; it takes no time column`);
  }
  if (
    count.where !== undefined &&
    (typeof count.where !== "string" || count.where.includes(";"))
  ) {
    fail(`the condition of "${count.counter}" must be one SQL expression`);
  }
  const terms = [
    count.includeDeleted === true
      ? `${notSampleSql(table, "t.id")} AND ${notExemptSql(table, "t.id")}`
      : countedRowsSql(table, "t"),
  ];
  if (count.time !== undefined) {
    terms.push(`t.${count.time.column} >= ? AND t.${count.time.column} < ?`);
  }
  if (count.where !== undefined) terms.push(`(${count.where})`);
  return `SELECT COUNT(*) AS total FROM ${table} t WHERE ${terms.join(" AND ")}`;
};

/**
 * The trial counters' values for main's guard and for Settings: the live rows each counter
 * counts, sample data (`data_sample`) and rows a sync applied (`exemptFromTrial`) left out,
 * monthly and daily counters within the company's current month or day. Local network writes
 * are rows like any other and count. A counter counted in main (`source: "main"`) is not here.
 */
const createTrialUsage = (
  context: DataContext,
  { counters, counts, timeZone }: TrialUsageOptions
): TrialUsage => {
  if (!hasTable(context.db, "enginekit_trial_exempt")) {
    fail(
      "the file has no enginekit_trial_exempt table; run migrateModules first"
    );
  }
  const byKey = new Map<string, (period: TrialPeriod | null) => number>();
  for (const count of counts) {
    const counter = counters.get(count.counter);
    if (counter.source === "main") {
      fail(
        `"${counter.key}" is counted in main; the data process has no count of it`
      );
    }
    if (byKey.has(counter.key)) fail(`"${counter.key}" is counted twice`);
    const hasPeriod =
      counter.window === "monthly" || counter.window === "daily";
    if ("count" in count) {
      if (typeof count.count !== "function") {
        fail(`the count of "${counter.key}" must be a function`);
      }
      byKey.set(counter.key, (period) => {
        const value = count.count({
          db: context.db,
          period,
          counted: countedRowsSql,
        });
        if (!Number.isInteger(value) || value < 0) {
          fail(`the count of "${counter.key}" answered ${String(value)}`);
        }
        return value;
      });
      continue;
    }
    const sql = declaredQuery(count, hasPeriod);
    const kind = count.time?.kind;
    byKey.set(counter.key, (period) => {
      // A counter with a period has a time column (checked above), one without has neither.
      const bounds =
        period === null
          ? []
          : kind === "date"
            ? [period.fromDate, period.toDate]
            : [period.from, period.to];
      const row = context.db.prepare(sql).get(...bounds) as { total: number };
      return Number(row.total);
    });
  }
  const counted = counters.list
    .filter((counter) => counter.source !== "main")
    .map((counter) => counter.key);
  for (const key of counted) {
    if (!byKey.has(key)) fail(`"${key}" has no count`);
  }

  const zone = (): string => {
    if (typeof timeZone === "function") return timeZone();
    if (timeZone !== undefined) return timeZone;
    return readCompany(context)?.time_zone ?? DEFAULT_TIME_ZONE;
  };

  const valueOf = (key: string, at: string, timeZoneName: string): number => {
    const counter = counters.get(key);
    if (counter.source === "main") {
      fail(`"${key}" is counted in main; ask main's guard`);
    }
    const measure = byKey.get(key) as (period: TrialPeriod | null) => number;
    return measure(trialPeriod(counter.window, at, timeZoneName));
  };

  return {
    usage: (keys = counted, at = context.now()) => {
      const timeZoneName = zone();
      return Object.fromEntries(
        keys.map((key) => [key, valueOf(key, at, timeZoneName)])
      );
    },
    count: (key, at = context.now()) => valueOf(key, at, zone()),
  };
};

export type { TrialCount, TrialCountScope, TrialUsage, TrialUsageOptions };
export {
  countedRowsSql,
  createTrialUsage,
  exemptFromTrial,
  isTrialExempt,
  notExemptSql,
};
