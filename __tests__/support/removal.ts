// The shared packages' tables with the columns a removal looks at, written by hand.
import { createTableRegistry, defineTable } from "@handijitcom/data";
import type { ColumnSpec } from "@handijitcom/data";

import { readRemoval } from "../../lib/sqlite";
import type { RemovalOptions, RemovalReading } from "../../lib/sqlite";
import { openOperationWorld } from "./operations";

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
  asset_ownership:
    "object_id role party_id to_date second_type second_id second_role second_name",
  workorder_work_order:
    "customer_account_id object_id repeat_of_id #return_job",
  workorder_line: "work_order_id",
  workorder_coverage: "work_order_id payer_account_id",
  commercialdocument_document:
    "type direction status number date account_id currency #payable_amount origin_id party_name",
  commercialdocument_line: "document_id origin_id source_line_id description",
  treasury_account: "name currency",
  treasury_movement:
    "account_id #amount party_account_id party_movement_id source_id document_ref_id",
  treasury_cheque:
    "serial_no status party_account_id location_party_account_id entry_party_movement_id",
  billingschedule_plan: "account_id currency status",
  billingschedule_installment: "plan_id status #amount",
  attachment_document: "entity_id #current_no",
  attachment_version: "document_id #no file_hash",
  attachment_file: "hash kind",
  stock_movement: "source_id",
  treasury_deposit: "source_type source_id movement_id party_account_id",
  doctemplate_print: "record_id data",
  workorder_total: "work_order_id #net",
  asset_search_row: "object_id",
  shop_note: "about_id words extra_json",
  shop_visit: "work_order_id",
};

const CLASSES: Readonly<Record<string, string>> = {
  attachment_file: "content",
  asset_search_row: "auxiliary",
  workorder_total: "derived",
};

export const shop = (names: readonly string[] = Object.keys(TABLES)) => {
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
        class: CLASSES[name] ?? "main",
        prefix: `${name.split("_")[0] as string}_`,
        columns: Object.fromEntries(
          [
            ...(CLASSES[name] === undefined || isFile ? [] : ["id"]),
            ...columns,
          ].map((column): [string, ColumnSpec] =>
            column.startsWith("#")
              ? [column.slice(1), { type: "integer", nullable: true }]
              : [
                  column,
                  {
                    type: /^id$|_id$|_of$/u.test(column)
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
        ...(CLASSES[name] === undefined
          ? {}
          : { key: [isFile ? "hash" : "id"] }),
      } as never);
    })
  );
  if (names.includes("asset_search_row"))
    db.exec("CREATE VIRTUAL TABLE asset_object_fts USING fts5(words)");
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

export const invoice = (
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
export const garage = () => {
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
