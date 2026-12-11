import type { TrialCounter, TrialCountQuery } from "../../types/trial";

const NAME = /^[a-z_][a-z0-9_]*$/;
const KINDS: ReadonlySet<string> = new Set(["instant", "date"]);

/**
 * A declared count checked against its counter, without a database: a table and column name,
 * one SQL expression as the condition, a time column exactly when the counter has a month or a
 * day. `createTrialUsage` checks the same once more against the file.
 */
const checkTrialCountQuery = (
  counter: TrialCounter,
  query: TrialCountQuery,
  fail: (message: string) => never
): TrialCountQuery => {
  const { key } = counter;
  if (typeof query !== "object" || query === null) {
    return fail(
      `"${key}" needs its count (a table, a condition, a time column)`
    );
  }
  const { table, where, time, includeDeleted } = query;
  if (typeof table !== "string" || !NAME.test(table)) {
    fail(`the count of "${key}" names the table ${JSON.stringify(table)}`);
  }
  if (
    where !== undefined &&
    (typeof where !== "string" || where.includes(";"))
  ) {
    fail(`the condition of "${key}" must be one SQL expression`);
  }
  const hasPeriod = counter.window === "monthly" || counter.window === "daily";
  if (time === undefined) {
    if (hasPeriod)
      fail(`"${key}" counts by month or day and needs the time column`);
  } else {
    if (!hasPeriod)
      fail(`"${key}" counts without a period; it takes no time column`);
    if (
      typeof time !== "object" ||
      time === null ||
      typeof time.column !== "string" ||
      !NAME.test(time.column) ||
      !KINDS.has(time.kind)
    ) {
      fail(
        `the time column of "${key}" is { column, kind: "instant" | "date" }`
      );
    }
  }
  if (includeDeleted !== undefined && typeof includeDeleted !== "boolean") {
    fail(`includeDeleted of "${key}" is true or false`);
  }
  return Object.freeze({
    table,
    ...(where === undefined ? {} : { where }),
    ...(time === undefined
      ? {}
      : { time: Object.freeze({ column: time.column, kind: time.kind }) }),
    ...(includeDeleted === undefined ? {} : { includeDeleted }),
  });
};

export { checkTrialCountQuery };
