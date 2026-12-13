import { isServiceError } from "@handijitcom/data";
import { openDatabase } from "@handijitcom/data/node";
import { describe, expect, test } from "vitest";

import { defineRecord, recordTable } from "../../../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";

const PREFIX = "test_";

/** An invoice: final once posted, its reversal and the reversal's note bonds. */
const INVOICE = defineRecord({
  id: "invoice",
  module: "fatura",
  class: "document",
  final: "posted_on",
  terms: { one: "invoice", many: "invoice.plural" },
  fields: {
    number: { kind: "text", label: "No", required: true, search: true },
    total: { kind: "number", label: "Tutar", scale: "kurus" },
    posted_on: { kind: "date", label: "Kesinleşme" },
    reversed_by: {
      kind: "ref",
      label: "Ters kayıt",
      record: "invoice",
      display: "number",
      bond: true,
    },
    reversal_note: { kind: "text", label: "Ters kayıt notu", bond: true },
  },
  title: "number",
  list: {
    columns: [{ field: "number" }, { field: "total" }],
    defaultSort: { field: "number", direction: "asc" },
  },
});

const MODULE = defineEngineModule({
  name: "test",
  layer: "engine",
  tables: [recordTable(INVOICE, PREFIX)],
  steps: [recordModuleStep(INVOICE, PREFIX)],
});

/** A fresh in-memory file with the invoices' repository. */
const openInvoices = () => {
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "records",
        up: (raw) => {
          migrateModules(raw, [MODULE]);
        },
      },
    ],
  });
  let clock = Date.UTC(2026, 11, 13, 9, 0, 0);
  const context = createEngineContext(db.raw, {
    transaction: db.transaction,
    actor: () => null,
    now: () => (clock += 1000),
  });
  return createRecordRepository(context, INVOICE, { prefix: PREFIX });
};

/** The code of what `work` threw. */
const refusal = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (!isServiceError(error)) throw error;
    return error.code;
  }
  throw new Error("expected a refusal");
};

/** A full form of a row as the record screen saves it: id, version and every field. */
const form = (row: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(row).filter(
      ([name]) => !["created_at", "updated_at", "deleted_at"].includes(name)
    )
  );

describe("createRecordRepository: bond fields", () => {
  test("should write a draft's bonds with the store's link, a version each", () => {
    const invoices = openInvoices();
    const first = invoices.save({ number: "F-1", total: 1000 });
    const second = invoices.save({
      number: "F-2",
      total: -1000,
      reversal_note: "İade",
    });
    expect(second).toMatchObject({ version: 1, reversal_note: "İade" });
    const changed = invoices.save({
      ...form(first),
      total: 2000,
      reversed_by: second.id,
    });
    // The update moves the version once, the bond once more (a bond written is a write).
    expect(changed).toMatchObject({
      version: 3,
      total: 2000,
      reversed_by: second.id,
    });
  });

  test("should change only the bonds of a final document, as the screen's full form", () => {
    const invoices = openInvoices();
    const reversal = invoices.save({ number: "F-2", total: -1000 });
    const posted = invoices.save({
      ...form(invoices.save({ number: "F-1", total: 1000 })),
      posted_on: "2026-12-13",
    });
    expect(posted).toMatchObject({ version: 2, posted_on: "2026-12-13" });
    // The same form again changes nothing and is not refused.
    expect(invoices.save(form(posted))).toEqual(posted);
    const reversed = invoices.save({
      ...form(posted),
      reversed_by: reversal.id,
      reversal_note: "Ters kayıt",
    });
    expect(reversed).toMatchObject({
      version: 4,
      number: "F-1",
      total: 1000,
      posted_on: "2026-12-13",
      reversed_by: reversal.id,
      reversal_note: "Ters kayıt",
    });
    // Its optimistic lock holds for a bond as for any field.
    expect(
      refusal(() => invoices.save({ ...form(posted), reversal_note: "Eski" }))
    ).toBe("VERSION_CONFLICT");
  });

  // Regression guard: the bond option must not open a final document's other fields.
  test("should still refuse a non-bond field of a final document, bonds of the same save unwritten", () => {
    const invoices = openInvoices();
    const posted = invoices.save({
      ...form(invoices.save({ number: "F-1", total: 1000 })),
      posted_on: "2026-12-13",
    });
    expect(
      refusal(() =>
        invoices.save({ ...form(posted), total: 1, reversal_note: "Not" })
      )
    ).toBe("DOCUMENT_FINAL");
    expect(
      refusal(() => invoices.save({ ...form(posted), posted_on: null }))
    ).toBe("DOCUMENT_FINAL");
    expect(invoices.get(posted.id)).toEqual(posted);
  });
});
