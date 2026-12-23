// What would go with a customer or a vehicle: the shared packages' tables, written by hand.
import { DATA_TABLES } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { readRemoval } from "../../../lib/sqlite";
import { garage, invoice, shop } from "../../support/removal";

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
