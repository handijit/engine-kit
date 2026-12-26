// A customer or a vehicle removed: what goes is gone for good, what stays only loses its tie.
import { describe, expect, test, vi } from "vitest";

import { readRemoval, removeRecord } from "../../../lib/sqlite";
import type { RemovalSubject, RemoveRecordOptions } from "../../../lib/sqlite";
import { garage, shop } from "../../support/removal";

type World = ReturnType<typeof shop>;

const all = (
  { db }: World,
  sql: string,
  ...values: string[]
): Record<string, unknown>[] =>
  db.prepare(sql).all(...values) as Record<string, unknown>[];
const ids = (world: World, table: string): unknown[] =>
  all(world, `SELECT id FROM ${table} ORDER BY id`).map((row) => row["id"]);
/** The kept papers whose record is in no table. */
const orphans = (world: World): unknown[] => {
  const known = new Set(
    all(
      world,
      `SELECT m.name AS name FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name = 'id'
        WHERE m.type = 'table' AND m.name <> 'doctemplate_print'`
    ).flatMap(({ name }) => ids(world, name as string))
  );
  return all(world, "SELECT id, record_id FROM doctemplate_print").filter(
    (row) => !known.has(row["record_id"])
  );
};
/** Every row of the file, to compare it before and after. */
const contents = (world: World): string =>
  JSON.stringify(
    all(world, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY 1")
      .map((row) => row["name"] as string)
      .map((name) => [name, all(world, `SELECT * FROM "${name}"`)])
  );

/** The two ledgers' own packages, as far as this file's rows go. */
const optionsOf = (
  world: World,
  more: Partial<RemoveRecordOptions> = {}
): RemoveRecordOptions => ({
  data: world.data,
  registry: world.registry,
  removeMoney: vi.fn(({ lines }) => {
    for (const { id, amount } of lines) {
      world.db
        .prepare(
          "UPDATE treasury_movement SET amount = amount - ? WHERE id = ?"
        )
        .run(amount, id);
      world.db
        .prepare("DELETE FROM treasury_movement WHERE id = ? AND amount = 0")
        .run(id);
    }
  }),
  removeLedger: vi.fn(({ movementIds }) => {
    const gone = JSON.stringify(movementIds);
    world.db
      .prepare(
        "DELETE FROM party_allocation WHERE debit_id IN (SELECT value FROM json_each(?1)) OR credit_id IN (SELECT value FROM json_each(?1))"
      )
      .run(gone);
    world.db
      .prepare(
        "DELETE FROM party_movement WHERE id IN (SELECT value FROM json_each(?))"
      )
      .run(gone);
  }),
  ...more,
  undo: { clear: vi.fn() },
});
const remove = (options: RemoveRecordOptions, subject: RemovalSubject) =>
  removeRecord(options, {
    ...subject,
    token: readRemoval(options, subject)?.token ?? "",
  });

describe("removeRecord (2.24)", () => {
  test("a customer goes whole: the rows, what was worked out from them and the words they were found by", () => {
    const world = garage();
    const { db, put } = world;
    put("workorder_total", { id: "wt1", work_order_id: "j1", net: 1000 });
    put("workorder_total", { id: "wt3", work_order_id: "j3", net: 700 });
    put("asset_search_row", { id: "r1", object_id: "car" });
    put("asset_search_row", { id: "r2", object_id: "van" });
    db.exec(
      `INSERT INTO asset_object_fts (rowid, words) VALUES (1, '34orn112'), (2, '41orn001');
       INSERT INTO data_sample (table_name, row_id, created_at) VALUES
         ('workorder_line', 'l1', ''), ('workorder_line', 'l3', '')`
    );
    const afterRemove = vi.fn<NonNullable<RemoveRecordOptions["afterRemove"]>>(
      ({ rowIds }) => {
        expect(rowIds("workorder_line")).toEqual(["l1", "l2"]);
        expect(rowIds("stock_movement")).toEqual([]);
      }
    );
    const options = optionsOf(world, { afterRemove });
    const reading = remove(options, { type: "contact", id: "merve" });

    expect(reading.name).toBe("Merve Koç");
    expect(options.removeMoney).toHaveBeenCalledWith({
      lines: [{ id: "t1", amount: 1300 }],
      partyAccountIds: ["a-merve"],
      reason: null,
    });
    expect(ids(world, "party_contact")).toEqual(["ali"]);
    expect(ids(world, "party_account")).toEqual(["a-ali"]);
    expect(ids(world, "party_movement")).toEqual(["m4"]);
    expect(ids(world, "asset_object")).toEqual(["van"]);
    expect(ids(world, "workorder_line")).toEqual(["l3"]);
    expect(ids(world, "commercialdocument_document")).toEqual(["d3"]);
    expect(ids(world, "workorder_total")).toEqual(["wt3"]);
    expect(ids(world, "asset_search_row")).toEqual(["r2"]);
    expect(
      all(world, "SELECT rowid AS id FROM asset_object_fts").map((r) => r["id"])
    ).toEqual([2]);
    expect(all(world, "SELECT row_id FROM data_sample")).toEqual([
      { row_id: "l3" },
    ]);
    expect(
      all(
        world,
        "SELECT op FROM data_journal WHERE table_name = 'party_contact' AND row_id = 'merve'"
      )
    ).toEqual([{ op: "purge" }]);
    expect(world.data.journal.verify().ok).toBe(true);
    expect(afterRemove).toHaveBeenCalledOnce();
    expect(options.undo.clear).toHaveBeenCalledOnce();
    expect(readRemoval(options, { type: "contact", id: "merve" })).toBeNull();
  });

  test("what stays loses its tie, with what is only there beside it", () => {
    const world = garage();
    const { db, put } = world;
    put("stock_movement", { id: "s1", source_id: "l1" });
    put("treasury_deposit", {
      id: "dep",
      source_type: "workorder.work_order",
      source_id: "j1",
    });
    put("workorder_work_order", {
      id: "j9",
      customer_account_id: "a-ali",
      object_id: "van",
      repeat_of_id: "j1",
      return_job: 1,
    });
    db.exec(
      "UPDATE asset_ownership SET second_type = 'party.contact', second_id = 'merve', second_role = 'user', second_name = 'Merve Koç' WHERE id = 'w2'"
    );
    put("shop_note", { id: "n", about_id: "merve", words: "arasın" });
    remove(
      optionsOf(world, {
        loose: ["shop_note.about_id"],
      }),
      {
        type: "contact",
        id: "merve",
      }
    );

    expect(all(world, "SELECT * FROM stock_movement")).toMatchObject([
      { id: "s1", source_id: null, version: 2 },
    ]);
    expect(all(world, "SELECT * FROM treasury_deposit")).toMatchObject([
      { id: "dep", source_type: null, source_id: null },
    ]);
    expect(
      all(world, "SELECT * FROM workorder_work_order WHERE id = 'j9'")
    ).toMatchObject([{ repeat_of_id: null, return_job: 0 }]);
    expect(
      all(world, "SELECT * FROM asset_ownership WHERE id = 'w2'")
    ).toMatchObject([
      {
        second_type: null,
        second_id: null,
        second_role: null,
        second_name: "",
      },
    ]);
    expect(all(world, "SELECT * FROM shop_note")).toMatchObject([
      { about_id: null, words: "arasın" },
    ]);
    expect(world.data.journal.verify().ok).toBe(true);
  });

  test("a vehicle takes the part of a payment set against its own debts", () => {
    const world = garage();
    const { put } = world;
    put("asset_object", { id: "bike", code: "34ORN900" });
    put("workorder_work_order", {
      id: "j4",
      customer_account_id: "a-merve",
      object_id: "bike",
    });
    put("party_movement", {
      id: "m5",
      account_id: "a-merve",
      side: "debit",
      amount: 100,
      currency: "TRY",
      source_id: "j4",
    });
    put("party_allocation", {
      id: "al3",
      account_id: "a-merve",
      debit_id: "m5",
      credit_id: "m3",
      amount: 100,
    });
    const options = optionsOf(world);
    remove(options, { type: "object", id: "bike" });
    expect(options.removeMoney).toHaveBeenCalledWith({
      lines: [{ id: "t1", amount: 100 }],
      partyAccountIds: [],
      reason: null,
    });
    expect(options.removeLedger).toHaveBeenCalledWith({
      movementIds: ["m5"],
      accountIds: [],
      reason: null,
    });
    expect(ids(world, "party_contact")).toEqual(["ali", "merve"]);
  });

  test("the kept papers and files of what goes go too, a shared receipt's stay", () => {
    const world = garage();
    const { put } = world;
    put("treasury_deposit", { id: "dep", movement_id: "t1" });
    put(
      "doctemplate_print",
      { id: "slip", record_id: "j1", data: "Merve Koç" },
      { id: "bill", record_id: "d1", data: "Merve Koç" },
      { id: "receipt", record_id: "t1", data: "Merve Koç" },
      { id: "deposit", record_id: "dep", data: "Merve Koç" },
      { id: "other", record_id: "d3", data: "Ali Kaya" }
    );
    put("attachment_document", { id: "scan", entity_id: "t1", current_no: 1 });
    const options = optionsOf(world);
    const reading = readRemoval(options, { type: "contact", id: "merve" });
    expect(reading?.blockers).toEqual([]);
    remove(options, { type: "contact", id: "merve" });
    expect(ids(world, "doctemplate_print")).toEqual(["other"]);
    expect(ids(world, "attachment_document")).toEqual([]);
    expect(orphans(world)).toEqual([]);

    // The car alone: 1.000 of the 1.300 receipt was for its work.
    const shared = garage();
    shared.put("asset_object", { id: "bike", code: "34ORN900" });
    shared.db.exec(
      "UPDATE workorder_work_order SET object_id = 'bike' WHERE id = 'j1'"
    );
    shared.put(
      "doctemplate_print",
      { id: "slip", record_id: "j1" },
      { id: "receipt", record_id: "t1" }
    );
    remove(optionsOf(shared), { type: "object", id: "bike" });
    expect(ids(shared, "doctemplate_print")).toEqual(["receipt"]);
    expect(orphans(shared)).toEqual([]);
    // Then the customer: the rest of the receipt goes, and its paper.
    remove(optionsOf(shared), { type: "contact", id: "merve" });
    expect(ids(shared, "doctemplate_print")).toEqual([]);
  });

  test("a reading that no longer holds, a held removal and a record that is gone are refused", () => {
    const world = garage();
    const options = optionsOf(world);
    const subject = { type: "contact", id: "merve" } as const;
    const token = readRemoval(options, subject)?.token ?? "";
    world.put("workorder_line", { id: "l9", work_order_id: "j1" });
    const before = contents(world);
    expect(() => removeRecord(options, { ...subject, token })).toThrow(
      expect.objectContaining({
        code: "CONFLICT",
        details: { reason: "removalChanged" },
      })
    );
    expect(() =>
      remove(
        {
          ...options,
          blockers: () => [{ reason: "onShelf", table: "shop_note", count: 1 }],
        },
        subject
      )
    ).toThrow(
      expect.objectContaining({
        code: "BLOCKED",
        details: {
          reason: "removalHeld",
          blockers: [{ reason: "onShelf", table: "shop_note", count: 1 }],
        },
      })
    );
    expect(() => remove(options, { type: "object", id: "yok" })).toThrow(
      expect.objectContaining({
        code: "NOT_FOUND",
        details: { reason: "recordNotFound" },
      })
    );
    expect(contents(world)).toBe(before);
    expect(options.undo.clear).not.toHaveBeenCalled();
  });

  // Every write is cut in a file of its own: in four parts, each a test's time.
  test.each([1, 2, 3, 4])(
    "cut at any write, the file is as it was (%i of 4)",
    (part) => {
      const subject = { type: "contact", id: "merve" } as const;
      const cutAt = (at: number): { writes: number; whole: boolean } => {
        const world = garage();
        world.put("stock_movement", { id: "s1", source_id: "l1" });
        const before = contents(world);
        const { db } = world;
        const prepare = db.prepare.bind(db);
        let writes = 0;
        const spy = vi.spyOn(db, "prepare").mockImplementation((sql) => {
          const statement = prepare(sql);
          if (/^\s*(?:INSERT|UPDATE|DELETE)/u.test(sql)) {
            const run = statement.run.bind(statement);
            statement.run = ((...values: string[]) => {
              writes += 1;
              if (writes === at) throw new Error("kesildi");
              return run(...values);
            }) as typeof statement.run;
          }
          return statement;
        });
        if (at > 0)
          expect(() => remove(optionsOf(world), subject)).toThrow("kesildi");
        else remove(optionsOf(world), subject);
        spy.mockRestore();
        return { writes, whole: contents(world) === before };
      };
      const { writes, whole } = cutAt(0);
      expect(whole).toBe(false);
      expect(writes).toBeGreaterThan(20);
      for (let at = part; at <= writes; at += 4)
        expect(cutAt(at), `write ${String(at)}`).toEqual({
          writes: at,
          whole: true,
        });
    }
  );

  test("a row left naming what went, and a ledger nobody takes out, stop it", () => {
    const world = garage();
    const { db } = world;
    db.exec(
      `CREATE TABLE shop_left (id TEXT PRIMARY KEY, contact_id TEXT REFERENCES party_contact (id));
       INSERT INTO shop_left VALUES ('x', 'merve')`
    );
    const before = contents(world);
    const subject = { type: "contact", id: "merve" } as const;
    expect(() => remove(optionsOf(world), subject)).toThrow(
      "shop_left names a row that went"
    );
    const { removeLedger, removeMoney, ...bare } = optionsOf(world);
    expect(() => remove(bare, subject)).toThrow("pass removeMoney");
    expect(() =>
      remove({ ...bare, removeMoney: removeMoney as never }, subject)
    ).toThrow("pass removeLedger");
    expect(removeLedger).not.toHaveBeenCalled();
    expect(contents(world)).toBe(before);
  });

  test("a vehicle nothing was done on asks the two ledgers for nothing", () => {
    const world = garage();
    world.put("asset_object", { id: "bike", code: "34ORN900" });
    const options = optionsOf(world);
    remove(options, { type: "object", id: "bike" });
    expect(ids(world, "asset_object")).toEqual(["car", "van"]);
    expect(options.removeMoney).not.toHaveBeenCalled();
    expect(options.removeLedger).not.toHaveBeenCalled();
  });

  test("a program without a till and a ledger removes what it has", () => {
    const world = shop(["party_contact", "party_account"]);
    world.put("party_contact", { id: "c", name: "Tek" });
    world.put("party_account", { id: "a", contact_id: "c", name: "Tek" });
    const { data, registry, undo } = optionsOf(world);
    remove({ data, registry, undo }, { type: "contact", id: "c" });
    expect(ids(world, "party_contact")).toEqual([]);
  });
});
