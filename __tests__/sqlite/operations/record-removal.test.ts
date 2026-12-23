// What would go with a customer or a vehicle: the shared packages' tables, written by hand.
import {
  createTableRegistry,
  DATA_TABLES,
  defineTable,
} from "@handijitcom/data";
import type { ColumnSpec } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { readRemoval } from "../../../lib/sqlite";
import type { RemovalOptions, RemovalReading } from "../../../lib/sqlite";
import { openOperationWorld } from "../../support/operations";

const STAMPS =
  "version INTEGER DEFAULT 1, created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '', deleted_at TEXT";

/** The tables with the columns the reading looks at: `_id` and `_of` name a row, `#` is a number. */
const TABLES: Readonly<Record<string, string>> = {
  party_contact: "name parent_id",
  party_account: "contact_id name",
  party_movement:
    "account_id side #amount currency source_id reversal_of reversed_by",
  party_allocation:
    "account_id debit_id credit_id #amount reversal_of reversed_by",
  employee_staff: "contact_id",
  asset_object: "code parent_id",
  asset_ownership: "object_id role party_id to_date",
  workorder_work_order: "customer_account_id object_id repeat_of_id",
  workorder_line: "work_order_id",
  workorder_coverage: "work_order_id payer_account_id",
  commercialdocument_document:
    "type direction status number date account_id currency #payable_amount origin_id party_name",
  commercialdocument_line: "document_id origin_id source_line_id description",
  treasury_account: "name currency",
  treasury_movement: "account_id #amount party_account_id party_movement_id",
  treasury_cheque:
    "serial_no status party_account_id location_party_account_id entry_party_movement_id",
  billingschedule_plan: "account_id currency status",
  billingschedule_installment: "plan_id status #amount",
  attachment_document: "entity_id #current_no",
  attachment_version: "document_id #no file_hash",
  attachment_file: "hash kind",
  stock_movement: "source_id",
  shop_note: "about_id words extra_json",
  shop_visit: "work_order_id",
};

const shop = (names: readonly string[] = Object.keys(TABLES)) => {
  const { data, db, registry: own } = openOperationWorld();
  const registry = createTableRegistry(
    ...own.list(),
    ...names.map((name) => {
      const columns = (TABLES[name] as string).split(" ");
      const isFile = name === "attachment_file";
      db.exec(
        `CREATE TABLE ${name} (${[
          ...(isFile ? [] : ["id TEXT PRIMARY KEY", STAMPS]),
          ...columns.map((column) =>
            column.startsWith("#")
              ? `${column.slice(1)} INTEGER`
              : `${column} TEXT`
          ),
        ].join(", ")})`
      );
      return defineTable({
        name,
        class: isFile ? "content" : "main",
        prefix: `${name.split("_")[0] as string}_`,
        columns: Object.fromEntries(
          columns.map((column): [string, ColumnSpec] =>
            column.startsWith("#")
              ? [column.slice(1), { type: "integer", nullable: true }]
              : [
                  column,
                  {
                    type: /_id$|_of$/u.test(column)
                      ? "id"
                      : column.endsWith("_json")
                        ? "json"
                        : column.endsWith("hash")
                          ? "hash"
                          : "text",
                    nullable: true,
                  },
                ]
          )
        ),
        ...(isFile ? { key: ["hash"] } : {}),
      } as never);
    })
  );
  const put = (
    table: string,
    ...rows: readonly Record<string, string | number>[]
  ): void => {
    for (const row of rows)
      db.prepare(
        `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(
          row
        )
          .map(() => "?")
          .join(", ")})`
      ).run(...Object.values(row));
  };
  const read = (
    type: "contact" | "object",
    id: string,
    options: Partial<RemovalOptions> = {}
  ): RemovalReading => {
    const reading = readRemoval({ data, registry, ...options }, { type, id });
    if (reading === null) throw new Error(`no ${type} ${id}`);
    return reading;
  };
  return { data, db, registry, put, read };
};

const invoice = (
  id: string,
  account: string,
  amount: number,
  rest: Record<string, string | number> = {}
) => ({
  id,
  type: "sales_invoice",
  direction: "sales",
  status: "final",
  number: `F-${id}`,
  date: "2026-12-01",
  account_id: account,
  currency: "TRY",
  payable_amount: amount,
  ...rest,
});

/** Merve with a car and two paid jobs, and Ali with a van. */
const garage = () => {
  const world = shop();
  const { put } = world;
  put(
    "party_contact",
    { id: "merve", name: "Merve Koç" },
    { id: "ali", name: "Ali Kaya" }
  );
  put(
    "party_account",
    { id: "a-merve", contact_id: "merve", name: "Merve Koç" },
    { id: "a-ali", contact_id: "ali", name: "Ali Kaya" }
  );
  put(
    "asset_object",
    { id: "car", code: "34ORN112" },
    { id: "van", code: "41ORN001" }
  );
  put(
    "asset_ownership",
    { id: "w1", object_id: "car", role: "owner", party_id: "a-merve" },
    { id: "w2", object_id: "van", role: "owner", party_id: "a-ali" }
  );
  put(
    "workorder_work_order",
    { id: "j1", customer_account_id: "a-merve", object_id: "car" },
    { id: "j2", customer_account_id: "a-merve", object_id: "car" },
    { id: "j3", customer_account_id: "a-ali", object_id: "van" }
  );
  put(
    "workorder_line",
    { id: "l1", work_order_id: "j1" },
    { id: "l2", work_order_id: "j2" },
    { id: "l3", work_order_id: "j3" }
  );
  put(
    "commercialdocument_document",
    invoice("d1", "a-merve", 1000, { origin_id: "j1" }),
    invoice("d2", "a-merve", 500, { origin_id: "j2" }),
    invoice("d3", "a-ali", 700, { origin_id: "j3" })
  );
  put(
    "commercialdocument_line",
    { id: "dl1", document_id: "d1", origin_id: "l1" },
    { id: "dl2", document_id: "d2", origin_id: "l2" },
    { id: "dl3", document_id: "d3", origin_id: "l3" }
  );
  const ledger = { currency: "TRY" };
  put(
    "party_movement",
    {
      id: "m1",
      account_id: "a-merve",
      side: "debit",
      amount: 1000,
      source_id: "j1",
      ...ledger,
    },
    {
      id: "m2",
      account_id: "a-merve",
      side: "debit",
      amount: 500,
      source_id: "j2",
      ...ledger,
    },
    {
      id: "m3",
      account_id: "a-merve",
      side: "credit",
      amount: 1300,
      ...ledger,
    },
    {
      id: "m4",
      account_id: "a-ali",
      side: "debit",
      amount: 700,
      source_id: "j3",
      ...ledger,
    }
  );
  put(
    "treasury_account",
    { id: "till", name: "Nakit kasa", currency: "TRY" },
    { id: "bank", name: "Banka", currency: "TRY" }
  );
  put(
    "treasury_movement",
    { id: "t0", account_id: "till", amount: 9000 },
    {
      id: "t1",
      account_id: "till",
      amount: 1300,
      party_account_id: "a-merve",
      party_movement_id: "m3",
    }
  );
  put(
    "party_allocation",
    {
      id: "al1",
      account_id: "a-merve",
      debit_id: "m1",
      credit_id: "m3",
      amount: 1000,
    },
    {
      id: "al2",
      account_id: "a-merve",
      debit_id: "m2",
      credit_id: "m3",
      amount: 200,
    }
  );
  return world;
};

describe("readRemoval (2.24)", () => {
  test("a customer goes with the car, the work, the invoices and what was paid", () => {
    const { put, read } = garage();
    put(
      "attachment_file",
      { hash: "h1", kind: "image" },
      { hash: "h2", kind: "pdf" }
    );
    put(
      "attachment_document",
      { id: "p1", entity_id: "j1", current_no: 1 },
      { id: "p2", entity_id: "car", current_no: 1 },
      { id: "p3", entity_id: "merve", current_no: 1 },
      { id: "p4", entity_id: "j3", current_no: 1 }
    );
    put(
      "attachment_version",
      { id: "v1", document_id: "p1", no: 1, file_hash: "h1" },
      { id: "v2", document_id: "p2", no: 1, file_hash: "h1" },
      { id: "v3", document_id: "p3", no: 1, file_hash: "h2" },
      { id: "v4", document_id: "p4", no: 1, file_hash: "h1" }
    );
    // The part left the shelf: its row stays, untied.
    put("stock_movement", { id: "s1", source_id: "l1" });
    put("shop_visit", { id: "visit", work_order_id: "j1" });
    const reading = read("contact", "merve", {
      parts: [["shop_visit", "work_order_id"]],
    });
    expect(reading).toMatchObject({
      name: "Merve Koç",
      objects: [{ id: "car", name: "34ORN112" }],
      photos: 2,
      files: 1,
      documents: [
        {
          type: "sales_invoice",
          count: 2,
          issued: 2,
          totals: [{ currency: "TRY", amount: 1500 }],
        },
      ],
      payments: { count: 1, totals: [{ currency: "TRY", amount: 1300 }] },
      otherCustomers: [],
      stays: [],
      blockers: [],
    });
    expect(reading.counts).toEqual({
      party_contact: 1,
      party_account: 1,
      party_movement: 3,
      party_allocation: 2,
      asset_object: 1,
      asset_ownership: 1,
      workorder_work_order: 2,
      workorder_line: 2,
      commercialdocument_document: 2,
      commercialdocument_line: 2,
      attachment_document: 3,
      attachment_version: 3,
      shop_visit: 1,
    });
  });

  test("a car takes only what was set against its own debts; the rest stays the customer's", () => {
    const { put, read } = garage();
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
    const { counts, payments, blockers } = read("object", "car");
    expect(payments).toEqual({
      count: 1,
      totals: [{ currency: "TRY", amount: 1200 }],
    });
    // The two debts and what paid them; the collection and the bike's debt stay.
    expect(counts).toMatchObject({ party_movement: 2, party_allocation: 2 });
    expect(counts).not.toHaveProperty("party_contact");
    expect(blockers).toEqual([]);
  });

  test("another customer's work keeps the car, and goes when the car goes", () => {
    const { put, read } = garage();
    put("workorder_work_order", {
      id: "j5",
      customer_account_id: "a-ali",
      object_id: "car",
      repeat_of_id: "j1",
    });
    const customer = read("contact", "merve");
    expect(customer.objects).toEqual([]);
    expect(customer.stays).toEqual([
      {
        reason: "otherWork",
        table: "asset_object",
        id: "car",
        name: "34ORN112",
      },
    ]);
    expect(customer.counts).toMatchObject({ workorder_work_order: 2 });
    expect(customer.blockers).toEqual([]);

    const car = read("object", "car");
    expect(car.counts).toMatchObject({ workorder_work_order: 3 });
    expect(car.otherCustomers).toEqual([
      { id: "a-ali", name: "Ali Kaya", workOrders: 1 },
    ]);
  });

  test("the payer's invoice and debt stay, and say whether the name is still on them", () => {
    const { put, read } = garage();
    put("workorder_coverage", {
      id: "c1",
      work_order_id: "j1",
      payer_account_id: "a-ali",
    });
    put(
      "commercialdocument_document",
      invoice("d4", "a-ali", 900, { origin_id: "j1", date: "2026-12-02" }),
      invoice("d5", "a-ali", 50, { date: "2026-12-03" }),
      { ...invoice("d6", "a-ali", 50, { origin_id: "j2" }), status: "draft" }
    );
    put(
      "commercialdocument_line",
      { id: "dl4", document_id: "d4", origin_id: "l1", description: "Tampon" },
      {
        id: "dl5",
        document_id: "d5",
        origin_id: "j2",
        description: "MERVE KOÇ, 34 ORN 112",
      }
    );
    put("party_movement", {
      id: "m6",
      account_id: "a-ali",
      side: "debit",
      amount: 900,
      currency: "TRY",
      source_id: "j1",
    });
    const reading = read("contact", "merve");
    expect(reading.stays).toEqual([
      {
        reason: "otherDocument",
        table: "commercialdocument_document",
        id: "d4",
        number: "F-d4",
        isNamed: false,
      },
      {
        reason: "otherDocument",
        table: "commercialdocument_document",
        id: "d5",
        number: "F-d5",
        isNamed: true,
      },
    ]);
    expect(reading.counts).toMatchObject({ party_movement: 3 });
    expect(reading.blockers).toEqual([]);

    // Ali pays for somebody else's work: the card stays, and so does what it paid for.
    const payer = read("contact", "ali");
    expect(payer.stays).toContainEqual({ reason: "role", role: "payer" });
    expect(payer.counts).not.toHaveProperty("party_contact");
    expect(payer.counts).toMatchObject({
      asset_object: 1,
      workorder_work_order: 1,
      commercialdocument_document: 1,
      party_movement: 1,
    });
  });

  test("a payer of their own work only is a customer like any other", () => {
    const { put, read } = garage();
    put("workorder_coverage", {
      id: "c1",
      work_order_id: "j1",
      payer_account_id: "a-merve",
    });
    expect(read("contact", "merve").stays).toEqual([]);
  });

  test("an invoice that also has work that stays holds the removal", () => {
    const { put, read } = garage();
    put("asset_object", { id: "bike", code: "34ORN900" });
    put("workorder_work_order", {
      id: "j4",
      customer_account_id: "a-merve",
      object_id: "bike",
    });
    put("commercialdocument_document", invoice("d7", "a-merve", 60));
    put(
      "commercialdocument_line",
      { id: "dl7", document_id: "d7", origin_id: "j1" },
      { id: "dl8", document_id: "d7", origin_id: "j4" }
    );
    expect(read("object", "car").blockers).toEqual([
      {
        reason: "sharedDocument",
        table: "commercialdocument_document",
        id: "d7",
        number: "F-d7",
      },
    ]);
    expect(read("contact", "merve").blockers).toEqual([]);
  });

  test("a card with another duty stays with its own rows; only the customer's side goes", () => {
    const { put, read } = garage();
    put("employee_staff", { id: "e1", contact_id: "merve" });
    put("commercialdocument_document", {
      ...invoice("d8", "a-merve", 40),
      type: "purchase_invoice",
      direction: "purchase",
    });
    put("party_movement", {
      id: "m8",
      account_id: "a-merve",
      side: "credit",
      amount: 40,
      currency: "TRY",
      source_id: "d8",
    });
    put("shop_note", { id: "n1", about_id: "a-merve" });
    const reading = read("contact", "merve", {
      roles: [{ role: "brand", column: ["shop_note", "about_id"] }],
    });
    expect(reading.stays).toEqual([
      { reason: "role", role: "brand" },
      { reason: "role", role: "staff" },
      { reason: "role", role: "supplier" },
    ]);
    expect(reading.counts).toMatchObject({
      asset_object: 1,
      workorder_work_order: 2,
      commercialdocument_document: 2,
      party_movement: 2,
    });
    expect(reading.counts).not.toHaveProperty("party_account");
    expect(reading.payments.totals).toEqual([
      { currency: "TRY", amount: 1200 },
    ]);
  });

  test("a merged card, a plan still to be billed and the customer's own columns go too", () => {
    const { data, db, put, read } = garage();
    put(
      "party_contact",
      { id: "old", name: "Merve K." },
      { id: "older", name: "M. K." }
    );
    db.exec(
      "UPDATE party_contact SET deleted_at = 'x' WHERE id IN ('old', 'older')"
    );
    const merged = createStore(data, DATA_TABLES.mergeMap);
    for (const [old_id, new_id] of [
      ["old", "merve"],
      ["older", "old"],
    ] as const)
      merged.insert({ table_name: "party_contact", old_id, new_id });
    put("shop_note", { id: "n1", about_id: "older" });
    put("billingschedule_plan", {
      id: "pl",
      account_id: "a-merve",
      currency: "TRY",
      status: "active",
    });
    put(
      "billingschedule_installment",
      { id: "i1", plan_id: "pl", status: "accrued", amount: 10 },
      { id: "i2", plan_id: "pl", status: "planned", amount: 30 }
    );
    const reading = read("contact", "merve", {
      customer: [["shop_note", "about_id"]],
    });
    expect(reading.remaining).toEqual([{ currency: "TRY", amount: 30 }]);
    // The live card is counted, the merged ones are not.
    expect(reading.counts).toMatchObject({ party_contact: 1, shop_note: 1 });
    expect(reading.blockers).toEqual([]);
  });

  test("a row no rule knows holds the removal; a loose one lets go; an engine adds its own", () => {
    const { put, read } = garage();
    const long = "0193a3c4-7e21-7a3b-9c4d-000000000001";
    put("workorder_work_order", {
      id: long,
      customer_account_id: "a-merve",
      object_id: "car",
    });
    put(
      "shop_note",
      { id: "n1", about_id: "j1" },
      { id: "n2", words: long },
      { id: "n3", extra_json: JSON.stringify({ job: long }) }
    );
    expect(read("contact", "merve").blockers).toEqual([
      { reason: "other", table: "shop_note", count: 1 },
      { reason: "other", table: "shop_note", count: 1 },
      { reason: "other", table: "shop_note", count: 1 },
    ]);
    expect(
      read("contact", "merve", {
        loose: [
          "shop_note.about_id",
          "shop_note.words",
          "shop_note.extra_json",
        ],
        blockers: ({ idsOf }) =>
          idsOf("workorder_work_order").map((id) => ({
            reason: "tyresOnShelf",
            table: "workorder_work_order",
            id,
          })),
      }).blockers
    ).toHaveLength(3);
  });

  test("each till says how much less it has, refunds counted out, below zero too", () => {
    const { put, read } = garage();
    put("party_movement", {
      id: "m9",
      account_id: "a-merve",
      side: "debit",
      amount: 300,
      currency: "TRY",
    });
    put(
      "treasury_movement",
      { id: "t2", account_id: "till", amount: -300, party_movement_id: "m9" },
      // A deposit of hers at the bank, given back whole, and one the bank has moved on.
      { id: "t3", account_id: "bank", amount: 50, party_account_id: "a-merve" },
      { id: "t4", account_id: "bank", amount: -50, party_account_id: "a-merve" }
    );
    expect(read("contact", "merve").accounts).toEqual([
      {
        id: "till",
        name: "Nakit kasa",
        currency: "TRY",
        amount: 1000,
        balance: 9000,
      },
    ]);
    put(
      "treasury_movement",
      { id: "t5", account_id: "bank", amount: 80, party_account_id: "a-merve" },
      { id: "t6", account_id: "bank", amount: -60 }
    );
    const { accounts, payments } = read("contact", "merve");
    expect(accounts.find(({ id }) => id === "bank")).toMatchObject({
      amount: 80,
      balance: -60,
    });
    // The refund is no collection.
    expect(payments).toEqual({
      count: 1,
      totals: [{ currency: "TRY", amount: 1300 }],
    });
  });

  test("a payment shared with a debt that stays leaves the till only in part", () => {
    const { db, put, read } = garage();
    expect(read("object", "car").accounts).toMatchObject([
      { id: "till", amount: 1200, balance: 9100 },
    ]);
    // Paid in dollars: the till's line goes in the share its lira was set against the debts.
    put("treasury_account", {
      id: "usd",
      name: "Dolar kasası",
      currency: "USD",
    });
    db.exec(
      "UPDATE treasury_movement SET account_id = 'usd', amount = 130 WHERE id = 't1'"
    );
    expect(read("object", "car").accounts).toEqual([
      {
        id: "usd",
        name: "Dolar kasası",
        currency: "USD",
        amount: 120,
        balance: 10,
      },
    ]);
  });

  test("a cheque that left the portfolio, or pays only in part, holds the removal", () => {
    const { db, put, read } = garage();
    put("treasury_cheque", {
      id: "q1",
      serial_no: "0042",
      status: "in_portfolio",
      party_account_id: "a-merve",
      entry_party_movement_id: "m3",
    });
    expect(read("contact", "merve").blockers).toEqual([]);
    const cheque = {
      reason: "cheque",
      table: "treasury_cheque",
      id: "q1",
      number: "0042",
    };
    expect(read("object", "car").blockers).toEqual([cheque]);
    db.exec("UPDATE treasury_cheque SET status = 'endorsed'");
    expect(read("contact", "merve").blockers).toEqual([cheque]);
  });

  test("the token changes with what goes, and only with it", () => {
    const { put, read } = garage();
    const { token } = read("contact", "merve");
    put("party_contact", { id: "new", name: "Yeni" });
    expect(read("contact", "merve").token).toBe(token);
    put("workorder_line", { id: "l9", work_order_id: "j1" });
    expect(read("contact", "merve").token).not.toBe(token);
  });

  test("documents of two currencies are added up apart", () => {
    const { put, read } = garage();
    put("commercialdocument_document", {
      ...invoice("d9", "a-merve", 70),
      currency: "EUR",
      status: "draft",
    });
    expect(read("contact", "merve").documents).toEqual([
      {
        type: "sales_invoice",
        count: 3,
        issued: 2,
        totals: [
          { currency: "EUR", amount: 70 },
          { currency: "TRY", amount: 1500 },
        ],
      },
    ]);
  });

  test("a record that is not there answers null; a program without the packages reads what it has", () => {
    const { data, registry, put, read } = shop([
      "party_contact",
      "party_account",
    ]);
    put("party_contact", { id: "c", name: "Tek" });
    put("party_account", { id: "a", contact_id: "c", name: "Tek" });
    expect(
      readRemoval({ data, registry }, { type: "contact", id: "x" })
    ).toBeNull();
    expect(
      readRemoval({ data, registry }, { type: "object", id: "x" })
    ).toBeNull();
    expect(read("contact", "c")).toMatchObject({
      counts: { party_contact: 1, party_account: 1 },
      objects: [],
      documents: [],
      payments: { count: 0, totals: [] },
    });
    const seller = shop([
      "party_contact",
      "party_account",
      "commercialdocument_document",
      "commercialdocument_line",
      "attachment_file",
    ]);
    seller.put("party_contact", { id: "c", name: "Tek" });
    seller.put("party_account", { id: "a", contact_id: "c", name: "Tek" });
    seller.put("commercialdocument_document", invoice("d", "a", 5));
    // A table without the shared columns counts every row.
    seller.put("attachment_file", { hash: "h", kind: "c" });
    expect(
      seller.read("contact", "c", { parts: [["attachment_file", "kind"]] })
        .counts
    ).toEqual({
      party_contact: 1,
      party_account: 1,
      commercialdocument_document: 1,
      attachment_file: 1,
    });
    const objects = shop(["asset_object"]);
    objects.put("asset_object", { id: "o", code: "X" });
    expect(objects.read("object", "o").otherCustomers).toEqual([]);
  });
});
