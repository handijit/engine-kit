import { describe, expect, test } from "vitest";

import {
  checkRecordInput,
  columnValues,
  ENGINE_KIT_TEXTS,
  fieldDigits,
  normalizeValue,
  recordColumns,
} from "../../../lib/index";
import type { FieldDef } from "../../../lib/index";
import { CATEGORY, PREFIX, PRODUCT } from "../../support/records";

const ok = (value: unknown) => ({ ok: true, value });
const refused = (message: string) => ({ ok: false, message });

describe("normalizeValue", () => {
  const take = (field: FieldDef, value: unknown) =>
    normalizeValue(field, value);

  test.each<[string, FieldDef, unknown, unknown]>([
    ["text trimmed", { kind: "text", label: "A" }, "  Şişe  ", ok("Şişe")],
    ["empty text", { kind: "text", label: "A" }, "   ", ok(null)],
    ["no value", { kind: "text", label: "A" }, undefined, ok(null)],
    [
      "a long text",
      { kind: "text", label: "A", maxLength: 3 },
      "Şişe",
      refused("En çok 3 karakter girin."),
    ],
    [
      "a text in limits",
      { kind: "code", label: "A", maxLength: 4 },
      "Şişe",
      ok("Şişe"),
    ],
    [
      "text of a number",
      { kind: "text", label: "A" },
      3,
      refused("Bu alana bir metin girin."),
    ],
    ["a boolean", { kind: "boolean", label: "A" }, true, ok(true)],
    ["no boolean", { kind: "boolean", label: "A" }, null, ok(false)],
    [
      "a boolean of text",
      { kind: "boolean", label: "A" },
      "evet",
      refused("Bu alana evet ya da hayır girin."),
    ],
    [
      "a number",
      { kind: "number", label: "A", scale: "kurus" },
      1250,
      ok(1250),
    ],
    [
      "a fraction",
      { kind: "number", label: "A", scale: "kurus" },
      12.5,
      refused("Bu alana bir sayı girin."),
    ],
    [
      "below",
      { kind: "number", label: "A", scale: "kurus", min: 1250 },
      1,
      refused("En az 12,5 girin."),
    ],
    [
      "above",
      { kind: "number", label: "A", scale: "qty4", max: 10000 },
      10001,
      refused("En çok 1 girin."),
    ],
    [
      "an integer above",
      { kind: "integer", label: "A", max: 9 },
      10,
      refused("En çok 9 girin."),
    ],
    ["an integer", { kind: "integer", label: "A", min: 1 }, 1, ok(1)],
    ["a day", { kind: "date", label: "A" }, "2026-02-28", ok("2026-02-28")],
    [
      "no day",
      { kind: "date", label: "A" },
      "2026-02-30",
      refused("Bu alana bir tarih girin."),
    ],
    [
      "an instant",
      { kind: "instant", label: "A" },
      "2026-11-14T09:00:00.000Z",
      ok("2026-11-14T09:00:00.000Z"),
    ],
    [
      "no instant",
      { kind: "instant", label: "A" },
      "2026-11-14",
      refused("Bu alana bir tarih ve saat girin."),
    ],
    ["a time", { kind: "time-of-day", label: "A" }, "09:30", ok("09:30")],
    [
      "no time",
      { kind: "time-of-day", label: "A" },
      "24:00",
      refused("Bu alana SS:DD biçiminde bir saat girin."),
    ],
    [
      "an option",
      { kind: "choice", label: "A", options: [{ value: "a", label: "A" }] },
      "a",
      ok("a"),
    ],
    [
      "no option",
      { kind: "choice", label: "A", options: [{ value: "a", label: "A" }] },
      "b",
      refused("Bu alana listedeki seçeneklerden birini girin."),
    ],
    [
      "a reference",
      { kind: "ref", label: "A", record: "x", display: "y" },
      "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71",
      ok("0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71"),
    ],
    [
      "no reference",
      { kind: "ref", label: "A", record: "x", display: "y" },
      "x",
      refused(ENGINE_KIT_TEXTS.refMissing),
    ],
    [
      "a phone",
      { kind: "phone", label: "A" },
      "0532 123 45 67",
      ok("+905321234567"),
    ],
    [
      "no phone",
      { kind: "phone", label: "A" },
      "123",
      refused("Bu alana geçerli bir telefon numarası girin."),
    ],
    [
      "a foreign phone",
      { kind: "phone", label: "A" },
      "+1 202 555 0100",
      refused("Bu alana geçerli bir telefon numarası girin."),
    ],
    [
      "an e-mail",
      { kind: "email", label: "A" },
      "Ali@Ornek.com.tr",
      ok("ali@ornek.com.tr"),
    ],
    [
      "no e-mail",
      { kind: "email", label: "A" },
      "ali@ornek",
      refused("Bu alana geçerli bir e-posta adresi girin."),
    ],
    [
      "an IBAN",
      { kind: "iban", label: "A" },
      "tr33 0006 1005 1978 6457 8413 26",
      ok("TR330006100519786457841326"),
    ],
    [
      "no IBAN",
      { kind: "iban", label: "A" },
      "TR33 0006 1005 1978 6457 8413 27",
      refused("Bu alana geçerli bir IBAN girin."),
    ],
    [
      "no IBAN at all",
      { kind: "iban", label: "A" },
      "DE89",
      refused("Bu alana geçerli bir IBAN girin."),
    ],
    ["a VKN", { kind: "vkn", label: "A" }, "1234 567 890", ok("1234567890")],
    [
      "no VKN",
      { kind: "vkn", label: "A" },
      "1234567891",
      refused("Bu alana geçerli bir vergi numarası girin."),
    ],
    ["a TCKN", { kind: "tckn", label: "A" }, "10000000146", ok("10000000146")],
    [
      "no TCKN",
      { kind: "tckn", label: "A" },
      "10000000147",
      refused("Bu alana geçerli bir T.C. kimlik numarası girin."),
    ],
  ])("should read %s", (_name, field, value, expected) => {
    expect(take(field, value)).toEqual(expected);
  });

  test("should take replaced sentences", () => {
    expect(
      normalizeValue({ kind: "text", label: "A" }, 1, {
        fieldKind: (kind) => `kind:${kind}`,
      })
    ).toEqual(refused("kind:bir metin"));
  });

  test("should know each number field's digits", () => {
    expect(fieldDigits({ kind: "number", label: "A", scale: "kurus" })).toBe(2);
    expect(fieldDigits({ kind: "number", label: "A", scale: "rate6" })).toBe(6);
    expect(fieldDigits({ kind: "integer", label: "A" })).toBe(0);
  });
});

describe("checkRecordInput", () => {
  test("should fill a new record's defaults and ask for its required fields", () => {
    expect(
      checkRecordInput(PRODUCT, { name: "Ayran", stock_value: 9 })
    ).toEqual({
      id: null,
      version: null,
      values: { name: "Ayran", active: true, kind: "goods" },
      issues: [{ field: "code", message: "Bu alanı doldurun." }],
    });
    // A sequenced code may stay empty: the series numbers it.
    expect(checkRecordInput(CATEGORY, { name: "A" }).issues).toEqual([]);
    expect(
      checkRecordInput(CATEGORY, { name: "A" }, { partial: true }).values
    ).toEqual({
      name: "A",
    });
  });

  test("should read an existing record's id and version and leave missing fields alone", () => {
    const id = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";
    expect(checkRecordInput(PRODUCT, { id, version: 2, price: 5 })).toEqual({
      id,
      version: 2,
      values: { price: 5 },
      issues: [],
    });
    expect(
      checkRecordInput(PRODUCT, { id, version: 2, name: null }).issues
    ).toEqual([{ field: "name", message: "Bu alanı doldurun." }]);
    expect(
      checkRecordInput(CATEGORY, { id, version: 2, code: "" }).issues
    ).toEqual([{ field: "code", message: "Bu alanı doldurun." }]);
    expect(
      checkRecordInput(PRODUCT, {
        id: null,
        version: null,
        code: "A",
        name: "B",
      }).issues
    ).toEqual([]);
  });

  test("should refuse what is not a record's input", () => {
    for (const input of [null, "x", [1]])
      expect(checkRecordInput(PRODUCT, input).issues).toEqual([
        { field: "", message: ENGINE_KIT_TEXTS.invalidInput },
      ]);
    expect(
      checkRecordInput(PRODUCT, { id: "x", version: 0, code: "A", name: "B" })
        .issues
    ).toEqual([
      { field: "id", message: ENGINE_KIT_TEXTS.recordNotFound },
      { field: "version", message: ENGINE_KIT_TEXTS.invalidInput },
    ]);
    expect(checkRecordInput(PRODUCT, { version: 1 }).issues[0]).toEqual({
      field: "id",
      message: ENGINE_KIT_TEXTS.invalidInput,
    });
    expect(
      checkRecordInput(PRODUCT, { id: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71" })
        .issues[0]
    ).toEqual({ field: "version", message: ENGINE_KIT_TEXTS.invalidInput });
    expect(
      checkRecordInput(PRODUCT, {
        code: "A",
        name: "B",
        colour: "red",
        toString: 1,
      }).issues
    ).toEqual([
      { field: "colour", message: ENGINE_KIT_TEXTS.fieldUnknown },
      { field: "toString", message: ENGINE_KIT_TEXTS.fieldUnknown },
    ]);
    expect(checkRecordInput(PRODUCT, { code: 1, name: "B" }).issues).toEqual([
      { field: "code", message: "Bu alana bir kod girin." },
    ]);
  });

  test("should read the answers beside the fields, never as one of them", () => {
    const save = (accept: unknown, options = {}) =>
      checkRecordInput(PRODUCT, { code: "A", name: "B", accept }, options);
    const read = save(["insufficient_balance"]);
    expect(read.issues).toEqual([]);
    expect(read.accept).toEqual(["insufficient_balance"]);
    expect(read.values).not.toHaveProperty("accept");
    expect(save([])).not.toHaveProperty("accept");
    for (const wrong of ["insufficient_balance", null, [1], [""], {}])
      expect(save(wrong).issues).toEqual([
        { field: "accept", message: ENGINE_KIT_TEXTS.invalidInput },
      ]);
    // A bulk update's patch is asked nothing.
    expect(
      checkRecordInput(
        PRODUCT,
        { price: 1, accept: ["x"] },
        { only: ["price"], partial: true }
      ).issues
    ).toEqual([{ field: "accept", message: ENGINE_KIT_TEXTS.fieldUnknown }]);
  });

  test("should take only the fields a bulk update may set", () => {
    expect(
      checkRecordInput(
        PRODUCT,
        { price: 1, name: "X" },
        { only: ["price"], partial: true }
      )
    ).toEqual({
      id: null,
      version: null,
      values: { price: 1 },
      issues: [{ field: "name", message: ENGINE_KIT_TEXTS.fieldUnknown }],
    });
  });
});

describe("columnValues", () => {
  test("should write each value with its key, E.164 and sort columns", () => {
    const columns = recordColumns(PRODUCT, PREFIX);
    expect(
      columnValues(columns, {
        code: "su-1",
        name: "Işık",
        phone: "0532 123 45 67",
        active: false,
      })
    ).toEqual({
      code: "su-1",
      code_key: "SU-1",
      code_sort: expect.any(String),
      name: "Işık",
      name_sort: expect.any(String),
      active: 0,
      phone: "0532 123 45 67",
      phone_e164: "+905321234567",
    });
    expect(
      columnValues(columns, { code: null, phone: null, active: true })
    ).toEqual({
      code: null,
      code_key: null,
      code_sort: null,
      active: 1,
      phone: null,
      phone_e164: null,
    });
  });
});

describe("normalizeValue: a phone in E.164 (data contract §6)", () => {
  const PHONE: FieldDef = { kind: "phone", label: "Telefon" };

  test.each([
    "0532 123 45 67",
    "+90 532 123 45 67",
    "532 123 45 67",
    "0090 532 123 45 67",
    "(0532) 123-45-67",
    "0532.123.45.67",
    " +905321234567 ",
  ])("should keep %j as +905321234567", (typed) => {
    expect(normalizeValue(PHONE, typed)).toEqual(ok("+905321234567"));
  });

  test("should refuse a number tr does not read, in the package's or the caller's words", () => {
    expect(normalizeValue(PHONE, "1-2-3-4-5-6-7")).toEqual(
      refused("Bu alana geçerli bir telefon numarası girin.")
    );
    expect(
      normalizeValue(PHONE, "444 1 444", {
        fieldKind: (kind) => `Kontrol edin: ${kind}.`,
      })
    ).toEqual(refused("Kontrol edin: geçerli bir telefon numarası."));
  });

  test("should give a save its phone in E.164 and refuse an unreadable one on its field", () => {
    expect(
      checkRecordInput(PRODUCT, {
        code: "A",
        name: "A",
        phone: "0090 532 123 45 67",
      }).values.phone
    ).toBe("+905321234567");
    expect(
      checkRecordInput(PRODUCT, { code: "A", name: "A", phone: "12" }).issues
    ).toEqual([
      {
        field: "phone",
        message: "Bu alana geçerli bir telefon numarası girin.",
      },
    ]);
  });
});
