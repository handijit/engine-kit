import { deleteFromSearchIndex } from "@handijitcom/data";
import type { TableDefinition, TableRegistry } from "@handijitcom/data";
import { isSampleable, purgeRecord } from "@handijitcom/data/sqlite";
import type { UndoStack } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";
import type { EngineKitTexts } from "@handijitcom/engine-kit";

import { sentencesOf } from "./operation-inputs";
import { WORKED_OUT } from "./record-links";
import { findRemoval, LEDGER_TABLES } from "./record-removal";
import type {
  FoundRemoval,
  RemovalOptions,
  RemovalReading,
  RemovalSubject,
} from "./record-removal";
import { SEARCH_TABLES } from "./search-tables";

/** What `removeRecord` needs besides what reads the removal. */
type RemoveRecordOptions = RemovalOptions & {
  /** Takes the till's lines out: `@handijitcom/domain-treasury`'s `removePartyMoney`. */
  readonly removeMoney?: (input: {
    readonly lines: FoundRemoval["lines"];
    readonly partyAccountIds: readonly string[];
    readonly reason: string | null;
  }) => void;
  /** Takes the debts out: `@handijitcom/domain-party`'s `removeLedger`. */
  readonly removeLedger?: (input: {
    readonly movementIds: readonly string[];
    readonly accountIds: readonly string[];
    readonly reason: string | null;
  }) => void;
  /**
   * Puts right what no row names once the rows are gone, in the same transaction: a stock's balances
   * built again without the reservations that went.
   */
  readonly afterRemove?: (removed: {
    readonly rowIds: (table: string) => readonly string[];
  }) => void;
  /** The file's undo stack, emptied: no earlier step may bring back a part of what went. */
  readonly undo: Pick<UndoStack, "clear">;
  readonly texts?: Partial<EngineKitTexts>;
};

type RemoveRecordInput = RemovalSubject & {
  /** The reading's token the user agreed to. */
  readonly token: string;
  readonly reason?: string | null;
};

/** The till's columns that only tell what the money was for: it stays without them. */
const MONEY_TIES: readonly (readonly [table: string, column: string])[] = [
  ["treasury_deposit", "source_id"],
  ["treasury_movement", "document_ref_id"],
  ["treasury_movement", "source_id"],
];
/** What else is emptied with a column, besides the type beside it. */
const WITH: Readonly<Record<string, Readonly<Record<string, string | null>>>> =
  {
    "asset_ownership.second_id": { second_role: null, second_name: "" },
    // The work it moved to is gone: it was not left open again.
    "workorder_line.moved_to_line_id": { deferred_outcome: "abandoned" },
  };
/** Emptied before `repeat_of_id`, which a return job must have. */
const RETURN_JOB = "workorder_work_order.repeat_of_id";

/** The tables with the ones naming others first. */
const byReference = (registry: TableRegistry): readonly TableDefinition[] => {
  const synced = [...registry.syncOrder()].reverse();
  const known = new Set(synced.map(({ name }) => name));
  return [...registry.list().filter(({ name }) => !known.has(name)), ...synced];
};

/**
 * Removes a customer or a vehicle with everything `readRemoval` counted, in one transaction: what
 * goes is deleted for good and nothing is written against it, what stays loses only its tie to
 * it. Refuses with `CONFLICT` when the records changed since the reading (`token`), and with
 * `BLOCKED` while something holds it; anything that fails on the way leaves the file as it was.
 * No undo takes it back. Answers the reading it carried out. The files of the pictures and papers are left to
 * `@handijitcom/domain-attachment`'s `pruneFiles`.
 */
const removeRecord = (
  options: RemoveRecordOptions,
  { token, reason = null, ...subject }: RemoveRecordInput
): RemovalReading => {
  const { afterRemove, data, registry, undo } = options;
  const missing = (table: string, name: string) => (): void => {
    if (registry.has(table)) throw new TypeError(`removeRecord: pass ${name}`);
  };
  const {
    removeLedger = missing("party_movement", "removeLedger"),
    removeMoney = missing("treasury_movement", "removeMoney"),
  } = options;
  const { db } = data;
  const sentences = sentencesOf(options.texts);
  const run = (sql: string, ...params: (string | number | null)[]): void => {
    db.prepare(sql).run(...params);
  };

  /** Empties a column of records that stay, with what is only there beside it. */
  const untie = (
    table: string,
    column: string,
    ids: readonly string[]
  ): void => {
    const { columns } = registry.get(table);
    const type = column.replace(/_id$/u, "_type");
    const emptied: Record<string, string | number | null> = {
      [column]: null,
      ...(type !== column && Object.hasOwn(columns, type)
        ? { [type]: null }
        : {}),
      ...WITH[`${table}.${column}`],
    };
    if (`${table}.${column}` === RETURN_JOB) emptied["return_job"] = 0;
    const names = Object.keys(emptied).filter((name) =>
      Object.hasOwn(columns, name)
    );
    for (const id of ids) {
      run(
        `UPDATE "${table}" SET ${names.map((name) => `"${name}" = ?`).join(", ")}
           , version = version + 1, updated_at = ? WHERE id = ?`,
        ...names.map((name) => emptied[name] as string | number | null),
        data.now(),
        id
      );
      // A `purge` entry, not an update: no undo ties it again.
      data.journal.append({
        table,
        rowId: id,
        op: "purge",
        version: null,
        changes: { detached: names },
        reason,
      });
    }
  };

  return data.transaction(() => {
    const found = findRemoval(options, subject);
    if (found === null)
      throw new EngineError(sentences.recordNotFound, "NOT_FOUND", {
        details: { reason: "recordNotFound" },
      });
    const { accounts, claims, lines, money, reading, ties } = found;
    if (reading.token !== token)
      throw new EngineError(sentences.removalChanged, "CONFLICT", {
        details: { reason: "removalChanged" },
      });
    if (reading.blockers.length > 0)
      throw new EngineError(sentences.removalHeld, "BLOCKED", {
        details: { reason: "removalHeld", blockers: reading.blockers },
      });
    db.exec("PRAGMA defer_foreign_keys = ON");
    const idsOf = (table: string): readonly string[] => [
      ...(claims.get(table) ?? []),
    ];
    const gone = JSON.stringify([
      ...money,
      ...[...claims.values()].flatMap((ids) => [...ids]),
    ]);
    const IN = "IN (SELECT value FROM json_each(?))";

    if (lines.length > 0 || accounts.length > 0)
      removeMoney({ lines, partyAccountIds: accounts, reason });
    for (const [table, column] of MONEY_TIES)
      if (registry.has(table))
        untie(
          table,
          column,
          (
            db
              .prepare(`SELECT id FROM ${table} WHERE ${column} ${IN}`)
              .all(gone) as { id: string }[]
          ).map(({ id }) => id)
        );
    for (const { column, ids, table } of ties) untie(table, column, ids);
    if (idsOf("party_movement").length > 0 || accounts.length > 0)
      removeLedger({
        movementIds: idsOf("party_movement"),
        accountIds: accounts,
        reason,
      });

    const tables = byReference(registry);
    for (const table of tables) {
      if (LEDGER_TABLES.has(table.name)) continue;
      for (const id of idsOf(table.name))
        purgeRecord(data, { table, id, reason });
    }
    // What the program worked out from the rows that went, and the words they were found by.
    for (const { class: kind, columns, name } of tables) {
      if (!WORKED_OUT.has(kind) || name.startsWith("data_")) continue;
      const naming = Object.entries(columns)
        .filter(([column, { type }]) => type === "id" || column.endsWith("_id"))
        .map(([column]) => `"${column}" ${IN}`);
      if (naming.length === 0) continue;
      const where = naming.join(" OR ");
      const params = naming.map(() => gone);
      const index = SEARCH_TABLES.find(({ rows }) => rows === name)?.index;
      if (index !== undefined)
        deleteFromSearchIndex(
          (sql, ...values) => db.prepare(sql).all(...values),
          `DELETE FROM ${index} WHERE rowid IN (SELECT rowid FROM ${name} WHERE ${where})`,
          ...params
        );
      run(`DELETE FROM "${name}" WHERE ${where}`, ...params);
    }
    // The sample's marks of rows that are gone.
    for (const { key, name } of tables)
      if (key.length === 1 && isSampleable(name))
        run(
          `DELETE FROM data_sample WHERE table_name = ?
             AND row_id NOT IN (SELECT "${key[0] as string}" FROM "${name}")`,
          name
        );
    afterRemove?.({ rowIds: idsOf });
    const [left] = db.prepare("PRAGMA foreign_key_check").all() as {
      table: string;
    }[];
    if (left !== undefined)
      throw new TypeError(`removeRecord: ${left.table} names a row that went`);
    undo.clear();
    return reading;
  });
};

export type { RemoveRecordInput, RemoveRecordOptions };
export { removeRecord };
