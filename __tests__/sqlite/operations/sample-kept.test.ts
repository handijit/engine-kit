// What stays when the sample goes: a small shop of its own tables, written by hand.
import { createTableRegistry, defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableClass } from "@handijitcom/data";
import { countSamples, markSample } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { keepUsedSamples } from "../../../lib/sqlite/operations/sample-kept";
import { sampleOps } from "../../../lib/sqlite";
import type { SampleKeepOptions } from "../../../lib/sqlite";
import { openOperationWorld, valueOf } from "../../support/operations";

const STAMPS =
  "version INTEGER DEFAULT 1, created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '', deleted_at TEXT";
const text: ColumnSpec = { type: "text", nullable: true };
const id: ColumnSpec = { type: "id", nullable: true };

/** A row is named in a JSON column by a whole id only. */
const OIL = "0193a3c4-7e21-7a3b-9c4d-000000000001";

const shop = (keep?: SampleKeepOptions) => {
  const file = openOperationWorld();
  const { db, data } = file;
  const table = (
    name: string,
    columns: Record<string, ColumnSpec>,
    kind: TableClass = "main",
    key?: readonly string[]
  ) => {
    const spec = defineTable({
      name,
      class: kind,
      prefix: `${name.split("_")[0] as string}_`,
      columns,
      ...(key === undefined ? {} : { key }),
    } as never);
    const own = key === undefined ? ["id TEXT PRIMARY KEY", STAMPS] : [];
    db.exec(
      `CREATE TABLE ${name} (${[
        ...own,
        ...Object.keys(columns).map((column) => `${column} TEXT`),
        ...(key === undefined ? [] : [`PRIMARY KEY (${key.join(", ")})`]),
      ].join(", ")})`
    );
    return spec;
  };
  const registry = createTableRegistry(
    ...file.registry.list(),
    table("party_contact", { name: text }),
    table("party_account", { contact_id: id }),
    table("shop_balance", { account_id: id, amount: text }, "derived", [
      "account_id",
    ]),
    table("shop_total", { account_id: id, day: text }, "derived", [
      "account_id",
      "day",
    ]),
    table(
      "shop_find",
      { row_id: id, contact_id: id, words: text },
      "auxiliary",
      ["row_id"]
    ),
    table("shop_job", { contact_id: id, parts_json: { type: "json" } }),
    table("shop_job_line", { job_id: id, item_ref: text }),
    table("shop_item", { name: text }),
    table("reminder_task", { subject_id: id }),
    table("shop_note", { from_id: id }),
    table("attachment_file", { hash: { type: "hash" } }, "content"),
    table("attachment_document", { entity_id: id }),
    table("attachment_version", {
      document_id: id,
      file_hash: { type: "hash" },
    }),
    table(
      "attachment_file_search_row",
      { rowid: { type: "integer" }, hash: { type: "hash" } },
      "auxiliary",
      ["rowid"]
    ),
    table("treasury_movement", { group_id: text }),
    table("reminder_followup", {
      subject_id: id,
      rule_id: id,
      last_outcome: text,
      result_note: text,
      status: text,
      close_reason: text,
    })
  );
  /** Writes a row; the sample's are marked. */
  const put = (
    name: string,
    row: Record<string, string>,
    isSample = true
  ): void => {
    const columns = Object.keys(row);
    db.prepare(
      `INSERT INTO ${name} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
    ).run(...Object.values(row));
    if (isSample) markSample(data, name, [Object.values(row)[0] as string]);
  };
  put("party_contact", { id: "c1", name: "Örnek bir" });
  put("party_account", { id: "a1", contact_id: "c1" });
  put("shop_balance", { account_id: "a1", amount: "100" });
  put("shop_find", { row_id: "f1", contact_id: "c1", words: "ornek" });
  put("party_contact", { id: "c2", name: "Örnek iki" });
  put("shop_item", { id: OIL, name: "Yağ" });
  put("shop_item", { id: "i2", name: "Süzgeç" });
  put("shop_job", {
    id: "j1",
    contact_id: "c1",
    parts_json: JSON.stringify({ used: [OIL] }),
  });
  put("shop_job_line", { id: "l1", job_id: "j1", item_ref: "i2" });
  put("reminder_task", { id: "r1", subject_id: "c1" });
  const settle = () =>
    data.transaction(() => keepUsedSamples(data, registry, keep));
  return { ...file, registry, put, settle };
};
const JOB_PARTS: SampleKeepOptions = {
  // The second is of a module this program does not have.
  parts: [
    ["shop_job_line", "job_id"],
    ["shop_absent", "job_id"],
  ],
};

describe("keepUsedSamples (2.17)", () => {
  test("should keep nothing when nobody used the sample", () => {
    const { settle, put, db } = shop();
    put("party_contact", { id: "mine", name: "Gerçek" }, false);
    const before = countSamples(db);
    expect(settle()).toEqual([]);
    expect(countSamples(db)).toEqual(before);
  });

  test("should keep a customer whole when the business opened a job for them", () => {
    const { settle, put } = shop(JOB_PARTS);
    put("shop_job", { id: "mine", contact_id: "c1" }, false);
    expect(settle()).toEqual([
      { table: "party_contact", id: "c1" },
      { table: "party_account", id: "a1" },
      // The account's balance, which has its key.
      { table: "shop_balance", id: "a1" },
      // Its line in the search, which is worked out from it.
      { table: "shop_find", id: "f1" },
    ]);
  });

  test("should keep the stored file of a kept record's document, and its search row", () => {
    const { put, settle } = shop();
    const hash = "a".repeat(64);
    put("attachment_file", { hash });
    put("attachment_file", { hash: "b".repeat(64) });
    put("attachment_file_search_row", { rowid: "1", hash });
    put("attachment_document", { id: "d1", entity_id: "c2" });
    put("attachment_version", { id: "v1", document_id: "d1", file_hash: hash });
    put("shop_job", { id: "mine", contact_id: "c2" }, false);
    expect(settle()).toEqual([
      { table: "party_contact", id: "c2" },
      { table: "attachment_document", id: "d1" },
      { table: "attachment_version", id: "v1" },
      { table: "attachment_file", id: hash },
      { table: "attachment_file_search_row", id: "1" },
    ]);
  });

  test("should keep a record with its lines and what they stand on in turn", () => {
    const { settle, put, db } = shop(JOB_PARTS);
    put("shop_job_line", { id: "mine", job_id: "j1" }, false);
    expect(
      settle()
        .map(({ id: row }) => row)
        .sort()
    ).toEqual(["a1", "a1", "c1", "f1", "i2", "j1", "l1", OIL].sort());
    // The second customer and the program's own reminder.
    expect(countSamples(db)).toEqual({ party_contact: 1, reminder_task: 1 });
  });

  test("should leave a record whose worked-out row alone names the kept one", () => {
    const { settle, put } = shop();
    // A debt nobody touched: its rest is worked out under the debt's own id.
    put("shop_note", { id: "debt", from_id: "c1" });
    put("shop_find", { row_id: "debt", contact_id: "c1" });
    put("shop_job", { id: "mine", contact_id: "c1" }, false);
    expect(settle().map(({ id: row }) => row)).not.toContain("debt");
  });

  test("should read a plain column as a link only by a whole id", () => {
    const uuid = "0193f0aa-0000-7000-8000-000000000001";
    const { settle, put } = shop();
    put("shop_item", { id: uuid, name: "Conta" });
    put("shop_item", { id: "m1", name: "i2" }, false);
    expect(settle()).toEqual([]);
    put("shop_item", { id: "m2", name: uuid }, false);
    expect(settle()).toEqual([{ table: "shop_item", id: uuid }]);
  });

  test("should find a use in a list and in a column that only names a row", () => {
    const { settle, put } = shop();
    put(
      "shop_job",
      {
        id: "m1",
        parts_json: JSON.stringify([{ item: OIL, unit: "lt" }, 2, null]),
      },
      false
    );
    put("shop_job_line", { id: "m2", item_ref: "i2" }, false);
    expect(settle()).toEqual([
      { table: "shop_item", id: OIL },
      { table: "shop_item", id: "i2" },
    ]);
  });

  test("should not take a number of the business's own for the key of a search row", () => {
    const { settle, put } = shop();
    const hash = "a".repeat(64);
    put("attachment_file", { hash });
    put("attachment_file_search_row", { rowid: "14", hash });
    put(
      "shop_job",
      { id: "m1", parts_json: JSON.stringify({ carat: "14", kind: "i2" }) },
      false
    );
    put("shop_job_line", { id: "m2", item_ref: "14" }, false);
    expect(settle()).toEqual([]);
  });

  test("should let what the program wrote about the sample go with it", () => {
    const { settle, put, db } = shop({ followers: ["shop_note"] });
    put("reminder_task", { id: "night", subject_id: "c2" }, false);
    // Written about the reminder that goes, in its turn.
    put("shop_note", { id: "trace", from_id: "night" }, false);
    expect(settle()).toEqual([]);
    expect(countSamples(db)).toMatchObject({ reminder_task: 2, shop_note: 1 });
  });

  test("should keep both legs of a transfer", () => {
    const { settle, put } = shop();
    put("treasury_movement", { id: "out", group_id: "g" });
    put("treasury_movement", { id: "in", group_id: "g" });
    put("treasury_movement", { id: "other", group_id: "h" });
    put("treasury_movement", { id: "alone" });
    put("shop_note", { id: "m1", from_id: "out" }, false);
    put("shop_note", { id: "m2", from_id: "alone" }, false);
    expect(
      settle()
        .map(({ id: row }) => row)
        .sort()
    ).toEqual(["alone", "in", "out"]);
  });

  test("should let an untouched call go and keep whom somebody called", () => {
    const { settle, put, db } = shop();
    const call = {
      rule_id: "rule",
      result_note: "",
      status: "open",
      subject_id: "c2",
    };
    put("reminder_followup", { ...call, id: "night" }, false);
    expect(settle()).toEqual([]);
    expect(countSamples(db)).toMatchObject({ reminder_followup: 1 });
    put(
      "reminder_followup",
      { ...call, id: "made", last_outcome: "reached" },
      false
    );
    expect(settle()).toEqual([{ table: "party_contact", id: "c2" }]);
  });

  test("should not hold a record for a column that only tells where a row came from", () => {
    const { settle, put } = shop({ loose: ["shop_note.from_id"] });
    put("shop_note", { id: "mine", from_id: "j1" }, false);
    expect(settle()).toEqual([]);
  });

  test("should pass a mark whose row was deleted for good", () => {
    const { settle, put, data } = shop();
    markSample(data, "shop_item", ["gone"]);
    put("shop_job_line", { id: "mine", item_ref: "gone" }, false);
    expect(settle()).toEqual([{ table: "shop_item", id: "gone" }]);
  });

  test("should let a number series go on when a record it numbered stays", () => {
    const { settle, put, db, data } = shop();
    db.prepare("INSERT INTO data_sequence (key, value) VALUES ('is', 3)").run();
    markSample(data, "data_sequence", ["is"]);
    put("shop_job", { id: "mine", contact_id: "c2" }, false);
    settle();
    expect(countSamples(db)).not.toHaveProperty("data_sequence");
  });
});

describe("sample.clear with a record of the business's own on the sample", () => {
  test("should remove the rest and tell how many stay", () => {
    const file = shop(JOB_PARTS);
    const left: (readonly string[])[] = [];
    const sample = sampleOps(file.world, {
      data: file.data,
      script: () => undefined,
      ops: {},
      registry: file.registry,
      clock: file.clock,
      undo: file.undo,
      keep: JOB_PARTS,
      afterClear: ({ keptIds, rowIds }) =>
        left.push(keptIds("party_contact"), rowIds("party_contact")),
    });
    file.put("shop_job", { id: "mine", contact_id: "c1" }, false);
    // The balance is worked out: nobody entered it.
    expect(valueOf(sample["sample.status"]?.())).toEqual({ rows: 8 });
    expect(valueOf(sample["sample.clear"]?.())).toEqual({ rows: 6, kept: 2 });
    expect(left).toEqual([["c1"], ["c2"]]);
    expect(
      file.db.prepare("SELECT id FROM party_contact ORDER BY id").all()
    ).toEqual([{ id: "c1" }]);
    // What stays is the business's from now on.
    expect(valueOf(sample["sample.status"]?.())).toEqual({ rows: 0 });
    expect(file.context.journal.verify().ok).toBe(true);
  });
});
