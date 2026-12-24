import { isServiceError } from "@handijitcom/data";
import { openDatabase } from "@handijitcom/data/node";
import { describe, expect, test } from "vitest";

import {
  checkRecordInput,
  defineRecord,
  isFieldVisible,
  recordImportFields,
  recordTable,
} from "../../../lib/index";
import type { FieldDef, RecordDefinition } from "../../../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";

const PREFIX = "test_";
const isCompany = { field: "type", is: "company" } as const;

/** A buyer: a company is asked its name and tax number, an abroad one its country. */
const BUYER = defineRecord({
  id: "buyer",
  module: "satis",
  class: "main",
  terms: { one: "buyer", many: "buyer.plural" },
  fields: {
    // Before the field that decides it: the order does not matter.
    company: {
      kind: "text",
      label: "Şirket adı",
      maxLength: 100,
      required: true,
      visibleWhen: isCompany,
    },
    name: { kind: "text", label: "Ad", required: true },
    type: {
      kind: "choice",
      label: "Tür",
      options: [
        { value: "person", label: "Bireysel" },
        { value: "company", label: "Kurumsal" },
        { value: "public", label: "Kamu" },
      ],
      default: "person",
    },
    abroad: { kind: "boolean", label: "Yurt dışında" },
    country: {
      kind: "text",
      label: "Ülke",
      visibleWhen: { field: "abroad", is: true },
    },
    city: {
      kind: "text",
      label: "İl",
      visibleWhen: { field: "abroad", is: false },
    },
    e_invoice: {
      kind: "boolean",
      label: "e-Fatura",
      default: true,
      visibleWhen: { field: "type", is: ["company", "public"] },
    },
    branches: {
      kind: "rows",
      label: "Şubeler",
      columns: { name: { kind: "text", label: "Ad" } },
      visibleWhen: isCompany,
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: {},
});

const open = () => {
  const definition = BUYER as unknown as RecordDefinition;
  const module = defineEngineModule({
    name: "test",
    layer: "engine",
    tables: [recordTable(definition, PREFIX)],
    steps: [recordModuleStep(definition, PREFIX)],
  });
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "records",
        up: (raw) => migrateModules(raw, [module]),
      },
    ],
  });
  const context = createEngineContext(db.raw, {
    transaction: db.transaction,
    actor: () => null,
    now: () => Date.UTC(2026, 11, 13, 9, 0, 0),
  });
  return createRecordRepository(context, BUYER, { prefix: PREFIX });
};

const fieldsOf = (work: () => unknown): string[] => {
  try {
    work();
  } catch (error) {
    if (!isServiceError(error)) throw error;
    return error.fields.map(({ field }) => field);
  }
  throw new Error("expected a refusal");
};

describe("a field that belongs to one answer of another", () => {
  test("is not required, and what came for it is not kept, while it is hidden", () => {
    const buyers = open();
    const person = buyers.save({
      name: "Ece",
      company: "x".repeat(5000),
      country: "Almanya",
      city: "Bursa",
      branches: [{ name: "Merkez" }],
    });
    expect(person).toMatchObject({
      type: "person",
      company: null,
      country: null,
      city: "Bursa",
      e_invoice: false,
      branches: [],
    });
  });

  test("is required and takes its default once it is asked", () => {
    const buyers = open();
    expect(
      fieldsOf(() => buyers.save({ name: "Ada", type: "company" }))
    ).toEqual(["company"]);
    expect(
      buyers.save({ name: "Ada", type: "company", company: "Ada Ltd" })
    ).toMatchObject({ company: "Ada Ltd", e_invoice: true });
    // One of several answers.
    expect(buyers.save({ name: "Okul", type: "public" })).toMatchObject({
      company: null,
      e_invoice: true,
    });
  });

  test("is emptied when a change hides it, and asked when a change shows it", () => {
    const buyers = open();
    const { id } = buyers.save({
      name: "Ada",
      type: "company",
      company: "Ada Ltd",
    });
    // A change that does not name the answer leaves the field as it is.
    expect(buyers.save({ id, version: 1, name: "Ada 2" }).company).toBe(
      "Ada Ltd"
    );
    expect(buyers.save({ id, version: 2, type: "person" }).company).toBeNull();
    expect(
      fieldsOf(() => buyers.save({ id, version: 3, type: "company" }))
    ).toEqual(["company"]);
    expect(
      buyers.save({ id, version: 3, type: "company", company: "Ada AŞ" })
    ).toMatchObject({ company: "Ada AŞ" });
    // Still the same answer: nothing to ask again.
    expect(
      buyers.save({ id, version: 4, type: "company", name: "Ada 3" }).company
    ).toBe("Ada AŞ");
  });

  test("waits for its answer to be right, and is no column a file must have", () => {
    expect(
      checkRecordInput(BUYER, {
        name: "Ada",
        type: "ortak",
        company: "Ada",
      }).issues.map(({ field }) => field)
    ).toEqual(["type"]);
    expect(
      checkRecordInput(
        BUYER,
        { type: "person" },
        { partial: true, only: ["type"] }
      ).values
    ).toMatchObject({ type: "person", company: null });
    expect(
      recordImportFields(BUYER as unknown as RecordDefinition)
        .filter(({ required }) => required)
        .map(({ key }) => key)
    ).toEqual(["name"]);
    expect(isFieldVisible(BUYER.fields.city as FieldDef, {})).toBe(true);
    expect(isFieldVisible(BUYER.fields.name as FieldDef, {})).toBe(true);
  });
});

describe("a field that belongs to a number", () => {
  const GOODS = {
    ...BUYER,
    fields: {
      name: BUYER.fields.name,
      vat: { kind: "number", label: "KDV", scale: "pct2" },
      reason: {
        kind: "text",
        label: "Neden",
        required: true,
        visibleWhen: { field: "vat", is: [0] },
      },
    },
  } as unknown as RecordDefinition;
  const reasonOf = (values: Record<string, unknown>) =>
    checkRecordInput(defineRecord(GOODS), { name: "Külçe", ...values });

  test("is asked only at the value it names, never at none", () => {
    expect(reasonOf({ vat: 0 }).issues).toMatchObject([{ field: "reason" }]);
    expect(reasonOf({ vat: 0, reason: "230" }).values.reason).toBe("230");
    expect(reasonOf({ vat: 2_000, reason: "230" })).toMatchObject({
      issues: [],
      values: { reason: null },
    });
    expect(reasonOf({ reason: "230" }).values.reason).toBeNull();
  });
});

describe("a condition the record cannot keep", () => {
  type Fields = Record<string, FieldDef>;
  const withFields = (fields: Record<string, unknown>) => () =>
    defineRecord({
      ...(BUYER as unknown as RecordDefinition),
      fields: { ...BUYER.fields, ...fields } as Fields,
    });
  const text = (visibleWhen: unknown, more = {}) => ({
    kind: "text",
    label: "X",
    visibleWhen,
    ...more,
  });

  test.each<[string, Record<string, unknown>, RegExp]>([
    [
      "no such field",
      { x: text({ field: "yok", is: true }) },
      /a choice, a boolean or a number/,
    ],
    [
      "a text field",
      { x: text({ field: "name", is: "a" }) },
      /a choice, a boolean or a number/,
    ],
    [
      "a field that is hidden itself",
      { x: text({ field: "e_invoice", is: true }) },
      /always asked/,
    ],
    [
      "a value it cannot have",
      { x: text({ field: "type", is: "ortak" }) },
      /can have/,
    ],
    ["no value", { x: text({ field: "type", is: [] }) }, /can have/],
    [
      "a number's value in words",
      {
        x: text({ field: "rate", is: ["0"] }),
        rate: { kind: "integer", label: "Oran" },
      },
      /can have/,
    ],
    ["the title", { name: text(isCompany) }, /the title/],
    [
      "a read-only answer",
      {
        x: text({ field: "ro", is: true }),
        ro: { kind: "boolean", label: "RO", readOnly: true },
      },
      /read-only/,
    ],
    [
      "a numbered code",
      {
        x: {
          kind: "code",
          label: "Kod",
          sequence: { key: "satis.buyer", prefix: "K" },
          visibleWhen: isCompany,
        },
      },
      /numbers/,
    ],
  ])("is refused: %s", (_, fields, message) => {
    expect(withFields(fields)).toThrow(message);
  });
});
