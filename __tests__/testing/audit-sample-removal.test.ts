import { createTableRegistry, defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableClass } from "@handijitcom/data";
import { markSample } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { auditSampleRemoval } from "../../lib/testing";
import type { SampleRemovalAuditOptions } from "../../lib/testing";
import { openOperationWorld } from "../support/operations";

const id: ColumnSpec = { type: "id", nullable: true };
const text: ColumnSpec = { type: "text", nullable: true };
const amount: ColumnSpec = { type: "integer", scale: "kurus" };

/** A shop's tables, written by hand: a sale with its payment, an account and its movements. */
const shop = () => {
  const { db, data, registry: own } = openOperationWorld();
  const table = (
    name: string,
    columns: Record<string, ColumnSpec>,
    kind: TableClass = "main",
    key?: readonly string[]
  ) => {
    db.exec(
      `CREATE TABLE ${name} (${[
        ...(key === undefined ? ["id TEXT PRIMARY KEY"] : []),
        ...Object.entries(columns).map(
          ([column, { type }]) =>
            `${column} ${type === "integer" ? "INTEGER" : "TEXT"}`
        ),
      ].join(", ")})`
    );
    return defineTable({
      name,
      class: kind,
      prefix: `${name.split("_")[0] as string}_`,
      columns,
      ...(key === undefined ? {} : { key }),
    } as never);
  };
  const registry = createTableRegistry(
    ...own.list(),
    table("party_contact", { name: text }),
    table("party_account", { contact_id: id }),
    table("party_movement", { account_id: id, side: text, amount }),
    table("party_allocation", {
      debit_id: id,
      credit_id: id,
      amount,
      reversal_of: id,
      reversed_by: id,
    }),
    table(
      "party_balance",
      { account_id: id, debit: amount, credit: amount },
      "derived",
      ["account_id"]
    ),
    table(
      "party_open_item",
      { movement_id: id, open_amount: amount },
      "derived",
      ["movement_id"]
    ),
    table(
      "asset_search_row",
      { rowid: { type: "integer" }, object_id: id },
      "auxiliary",
      ["rowid"]
    ),
    table("shop_sale", { contact_id: id, extra_json: { type: "json" } }),
    table("shop_payment", { sale_id: id, tags: { type: "json" }, amount })
  );
  const put = (
    name: string,
    row: Record<string, string | number>,
    isSample = true
  ): void => {
    const columns = Object.keys(row);
    db.prepare(
      `INSERT INTO ${name} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
    ).run(...Object.values(row));
    if (isSample) markSample(data, name, [String(Object.values(row)[0])]);
  };
  put("party_contact", { id: "c1", name: "Örnek" });
  put("party_account", { id: "a1", contact_id: "c1" });
  put("party_movement", {
    id: "m1",
    account_id: "a1",
    side: "debit",
    amount: 50,
  });
  put("party_balance", { account_id: "a1", debit: 50, credit: 0 });
  put("party_open_item", { movement_id: "m1", open_amount: 50 });
  put("shop_sale", { id: "s1", contact_id: "c1", extra_json: '{"n":[1]}' });
  put("shop_payment", { id: "p1", sale_id: "s1", tags: '["x"]', amount: 50 });
  const audit = (
    removal: string,
    options: Partial<SampleRemovalAuditOptions> = {}
  ) =>
    auditSampleRemoval({
      data,
      registry,
      clear: () => db.exec(removal),
      ...options,
    });
  return { db, put, audit };
};
const ALL = `DELETE FROM shop_payment; DELETE FROM shop_sale; DELETE FROM party_open_item;
  DELETE FROM party_balance; DELETE FROM party_movement; DELETE FROM party_account; DELETE FROM party_contact`;

describe("auditSampleRemoval (2.17.1)", () => {
  test("should find nothing when the sample goes whole, or stays", () => {
    expect(shop().audit(ALL)).toEqual([]);
    expect(shop().audit("SELECT 1")).toEqual([]);
  });

  test("should let a person's amounts go while the person stays", () => {
    expect(
      shop().audit(
        "DELETE FROM shop_payment; DELETE FROM shop_sale; DELETE FROM party_movement; DELETE FROM party_open_item; UPDATE party_balance SET debit = 0"
      )
    ).toEqual([]);
  });

  test("should name a link to a row that went, in a column or in JSON", () => {
    const { audit, put } = shop();
    put("shop_sale", { id: "mine", contact_id: "c1" }, false);
    put("shop_sale", { id: "his", contact_id: "c1" }, false);
    put("shop_sale", { id: "hers", extra_json: '{"for":["c1"]}' }, false);
    expect(audit(ALL.replace("DELETE FROM shop_sale;", ""))).toEqual([
      "shop_sale.contact_id names a party_contact that went (3 times)",
      "shop_sale.extra_json names a party_contact that went",
      "shop_sale stayed without its shop_payment (shop_payment.sale_id): add it to keep.parts",
    ]);
  });

  test("should name the amounts a record that stays has lost, unless they may go", () => {
    const lost =
      "shop_sale stayed without its shop_payment (shop_payment.sale_id): add it to keep.parts";
    const removal = "DELETE FROM shop_payment";
    expect(shop().audit(removal)).toEqual([lost]);
    expect(shop().audit(removal, { holders: ["shop_sale"] })).toEqual([]);
    expect(shop().audit(removal, { apart: ["shop_payment.sale_id"] })).toEqual(
      []
    );
  });

  test("should pass a column that only tells where a row came from", () => {
    const { audit } = shop();
    expect(
      audit("DELETE FROM shop_sale", { loose: ["shop_payment.sale_id"] })
    ).toEqual([]);
  });

  test("should name a balance that is not its movements'", () => {
    const { audit, put } = shop();
    put("party_movement", {
      id: "m2",
      account_id: "a1",
      side: "credit",
      amount: 20,
    });
    put("party_allocation", {
      id: "x1",
      debit_id: "m1",
      credit_id: "m2",
      amount: 20,
    });
    expect(
      audit(
        "UPDATE party_balance SET credit = 20; DELETE FROM party_allocation"
      )
    ).toEqual([
      "party_movement stayed without its party_allocation (party_allocation.debit_id): add it to keep.parts",
      "party_movement stayed without its party_allocation (party_allocation.credit_id): add it to keep.parts",
    ]);
    const second = shop();
    expect(
      second.audit(
        "UPDATE party_balance SET debit = 70; UPDATE party_open_item SET open_amount = 5"
      )
    ).toEqual([
      "party_balance is not the sum of party_movement for a1",
      "party_open_item is not the sum of party_movement for m1",
    ]);
  });

  test("should name an index that is not its rows', and never read a number as a name", () => {
    const { audit, db, put } = shop();
    for (const row of [1, 2, 3])
      put("asset_search_row", { rowid: row, object_id: `o${String(row)}` });
    db.exec(`CREATE VIRTUAL TABLE asset_object_fts USING fts5 (text, content = '', contentless_delete = 1);
      INSERT INTO asset_object_fts (rowid, text) VALUES (1, 'bir'), (2, 'iki');
      CREATE TABLE other_search_row (rowid INTEGER PRIMARY KEY)`);
    put("party_contact", { id: "c2", name: "1" }, false);
    expect(
      audit(`${ALL.replace(/; DELETE FROM party_contact$/, "")};
      DELETE FROM asset_search_row WHERE rowid = 1`)
    ).toEqual([
      "asset_object_fts keeps the words of a record that went",
      "asset_object_fts lost the words of a record that stays",
    ]);
  });
});
