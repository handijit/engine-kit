import type { FieldIssue } from "@handijitcom/data";
import { describe, expect, expectTypeOf, test } from "vitest";

import {
  composeSector,
  createOpCaller,
  defineRecord,
  defineSector,
  EngineError,
  refusalOf,
  saved,
} from "../lib/index";
import type {
  ChannelMap,
  ComposeSectorOptions,
  EngineErrorCode,
  OpInput,
  OpResult,
  OpsOf,
  RecordDefinition,
  Refusal,
  RegistrationItem,
  RowInput,
  RowOf,
  StandardSchema,
} from "../lib/index";
import { createRecordRepository } from "../lib/sqlite";
import type { EngineContext, RecordRepository } from "../lib/sqlite";
import { generateSteps } from "../lib/testing";
import type { WorldStep } from "../lib/testing";

const NOTE = defineRecord({
  id: "note",
  module: "notes",
  class: "main",
  terms: { one: "note", many: "note.plural" },
  fields: {
    title: { kind: "text", label: "Başlık", required: true },
    count: { kind: "integer", label: "Sayı" },
    done: { kind: "boolean", label: "Bitti" },
    tags: { kind: "ref-list", label: "Etiket", record: "tag", display: "name" },
    due: { kind: "wall-time", label: "Saat" },
    shares: {
      kind: "rows",
      label: "Paylar",
      columns: {
        stage: { kind: "text", label: "Aşama", required: true },
        percent: { kind: "number", label: "Yüzde", scale: "pct2" },
        paid: { kind: "boolean", label: "Ödendi" },
      },
    },
  },
  title: "title",
  list: {
    columns: [{ field: "title" }],
    defaultSort: { field: "title", direction: "asc" },
  },
});

describe("type surface", () => {
  test("should type a record's row and input from its fields", () => {
    type Row = RowOf<typeof NOTE.fields>;
    expectTypeOf<Row["title"]>().toEqualTypeOf<string>();
    expectTypeOf<Row["count"]>().toEqualTypeOf<number | null>();
    expectTypeOf<Row["done"]>().toEqualTypeOf<boolean>();
    expectTypeOf<Row["tags"]>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<Row["due"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Row["shares"][number]["stage"]>().toEqualTypeOf<string>();
    expectTypeOf<Row["shares"][number]["percent"]>().toEqualTypeOf<
      number | null
    >();
    expectTypeOf<Row["shares"][number]["paid"]>().toEqualTypeOf<boolean>();
    expectTypeOf<RowInput<typeof NOTE.fields>["tags"]>().toEqualTypeOf<
      readonly string[] | null | undefined
    >();
    expectTypeOf<RowInput<typeof NOTE.fields>["count"]>().toEqualTypeOf<
      number | null | undefined
    >();
    expectTypeOf(NOTE).toEqualTypeOf<
      Readonly<RecordDefinition<typeof NOTE.fields>>
    >();
    expect(NOTE.id).toBe("note");
  });

  test("should name a record's fields only where the definition takes field names", () => {
    expect(() =>
      defineRecord({
        ...NOTE,
        // @ts-expect-error the title must be one of the fields
        title: "nope",
      })
    ).toThrow(TypeError);
  });

  test("should type the operations of a channel map by its schemas", () => {
    type Count = StandardSchema<{ n: number }, { n: number }>;
    type Channels = {
      "items:count": { input: Count; output: Count };
      "items:ping": object;
    };
    expectTypeOf<OpInput<Channels["items:count"]>>().toEqualTypeOf<{
      n: number;
    }>();
    expectTypeOf<OpResult<Channels["items:ping"]>>().toEqualTypeOf<void>();
    expectTypeOf<OpsOf<Channels>["items:ping"]>().toEqualTypeOf<() => void>();
    expectTypeOf(createOpCaller<ChannelMap>).returns.toBeFunction();
  });

  test("should keep the refusal codes and the refusal shape", () => {
    expectTypeOf<EngineErrorCode>().toEqualTypeOf<
      | "INVALID"
      | "NOT_FOUND"
      | "CONFLICT"
      | "WRONG_STATUS"
      | "FORBIDDEN"
      | "NOT_ENTITLED"
      | "LIMIT_REACHED"
      | "ENGINE_MODULE_OFF"
    >();
    expectTypeOf<EngineError["code"]>().toEqualTypeOf<EngineErrorCode>();
    expectTypeOf(
      new EngineError<EngineErrorCode | "NEGATIVE_STOCK">("x", "NEGATIVE_STOCK")
        .code
    ).toEqualTypeOf<EngineErrorCode | "NEGATIVE_STOCK">();
    expectTypeOf(refusalOf).returns.toEqualTypeOf<Refusal>();
    expectTypeOf<Refusal["fields"]>().toEqualTypeOf<readonly FieldIssue[]>();
    expectTypeOf(saved(() => 1)).toEqualTypeOf<
      { readonly ok: true; readonly id: 1 } | Refusal
    >();
    // @ts-expect-error a code outside the record's codes needs the widened type
    expect(new EngineError<EngineErrorCode>("x", "NEGATIVE_STOCK").code).toBe(
      "NEGATIVE_STOCK"
    );
  });

  test("should take an add-on id on a registration item and the license's predicate on the composition", () => {
    expectTypeOf<RegistrationItem["addon"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<
      ComposeSectorOptions<
        { id: string; label: string },
        unknown,
        { reports: readonly RegistrationItem[] }
      >["isAddonEnabled"]
    >().toEqualTypeOf<((addon: string) => boolean) | undefined>();
    const sector = defineSector<
      string,
      { reports: readonly RegistrationItem[] }
    >({
      id: "lastik",
      label: "Lastikçi",
      points: { reports: [{ id: "otel", addon: "e-fatura" }] },
    });
    const composed = composeSector({
      engine: {
        groups: [],
        sectorItem: (section) => section,
        points: { reports: [] },
      },
      sector,
      isAddonEnabled: () => true,
    });
    expectTypeOf(composed.points.reports).toEqualTypeOf<
      readonly RegistrationItem[]
    >();
    expect(composed.points.reports.map((item) => item.id)).toEqual(["otel"]);
  });

  test("should type a repository by its record and the worlds' steps", () => {
    expectTypeOf(
      createRecordRepository<typeof NOTE.fields>
    ).returns.toEqualTypeOf<RecordRepository<typeof NOTE.fields>>();
    expectTypeOf<
      RecordRepository<typeof NOTE.fields>["get"]
    >().returns.toEqualTypeOf<RowOf<typeof NOTE.fields>>();
    expectTypeOf<EngineContext["now"]>().toEqualTypeOf<() => string>();
    expectTypeOf(
      generateSteps({ seed: 1, length: 1, ops: ["a"] })
    ).toEqualTypeOf<WorldStep[]>();
  });
});
