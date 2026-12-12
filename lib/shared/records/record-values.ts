import { isCalendarDate, isId, isInstant, uniqueKey } from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";
import { isTimeOfDay } from "@handijitcom/date";
import { SCALE, toDecimalText } from "@handijitcom/decimal";
import {
  isIban,
  isTckn,
  isVkn,
  normalizePhone,
  sortKeyTr,
} from "@handijitcom/tr";

import type { FieldDef, FieldMap, RecordDefinition } from "../../types/records";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import type { RecordColumn } from "./record-columns";

/** A field's value as a row keeps it. */
type StoredValue = string | number | boolean | null;

/** A value read for a field: what to keep, or the sentence that refuses it. */
type ValueResult =
  | { readonly ok: true; readonly value: StoredValue }
  | { readonly ok: false; readonly message: string };

/** What `checkRecordInput` read from a save's input. */
type CheckedInput = {
  /** The record's id; null for a new record. */
  readonly id: string | null;
  /** The version the record was read at; null for a new record. */
  readonly version: number | null;
  /** Each given field's value as kept (a new record's defaults filled in). */
  readonly values: Readonly<Record<string, StoredValue>>;
  /** What keeps the input out, each with its field. */
  readonly issues: readonly FieldIssue[];
};

/** Options of `checkRecordInput`. */
type CheckInputOptions = {
  /** The only fields the input may set (a bulk update's); default every writable one. */
  only?: readonly string[];
  /** Whether a missing field is left as it is (a patch) even on a new record. Default false. */
  partial?: boolean;
  texts?: Partial<EngineKitTexts>;
};

const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const WHITESPACE = /\s+/g;
/** The words a refusal says a field takes. */
const KIND_WORDS: Readonly<Record<string, string>> = {
  text: "bir metin",
  code: "bir kod",
  number: "bir sayı",
  integer: "bir tam sayı",
  boolean: "evet ya da hayır",
  date: "bir tarih",
  instant: "bir tarih ve saat",
  "time-of-day": "SS:DD biçiminde bir saat",
  choice: "listedeki seçeneklerden birini",
  ref: "listeden bir kayıt",
  phone: "geçerli bir telefon numarası",
  email: "geçerli bir e-posta adresi",
  iban: "geçerli bir IBAN",
  vkn: "geçerli bir vergi numarası",
  tckn: "geçerli bir T.C. kimlik numarası",
};

/** The decimal digits a number field keeps: a `kurus` amount is TRY's 2. */
const fieldDigits = (field: FieldDef): number =>
  field.kind === "number"
    ? field.scale === "kurus"
      ? 2
      : SCALE[field.scale]
    : 0;

/** A number field's bound as the user reads it (`1250` at scale 2 is `12,5`). */
const shownNumber = (field: FieldDef, value: number): string =>
  toDecimalText(value, fieldDigits(field)).replace(".", ",");

/**
 * A field's value as a row keeps it, checked and normalised by its kind: text trimmed (empty is
 * no value), a whole number in its bounds, a day, an instant, a time of day, an option, a
 * reference's UUIDv7, a Turkish phone number in E.164 (`+905321234567`, data contract §6, read by
 * `@handijitcom/tr`'s `normalizePhone`), an e-mail in lower case, an IBAN without spaces, a VKN or
 * TCKN as digits. No value is null (false for a boolean); whether
 * the field may be empty is the caller's question.
 */
const normalizeValue = (
  field: FieldDef,
  value: unknown,
  texts: Partial<EngineKitTexts> = {}
): ValueResult => {
  const sentences = textsWith(texts);
  const refuse = (): ValueResult => ({
    ok: false,
    message: sentences.fieldKind(KIND_WORDS[field.kind] as string),
  });
  if (value === undefined || value === null)
    return { ok: true, value: field.kind === "boolean" ? false : null };
  if (field.kind === "boolean")
    return typeof value === "boolean" ? { ok: true, value } : refuse();
  if (field.kind === "number" || field.kind === "integer") {
    if (!Number.isSafeInteger(value)) return refuse();
    const number = value as number;
    if (field.min !== undefined && number < field.min)
      return {
        ok: false,
        message: sentences.fieldBelow(shownNumber(field, field.min)),
      };
    if (field.max !== undefined && number > field.max)
      return {
        ok: false,
        message: sentences.fieldAbove(shownNumber(field, field.max)),
      };
    return { ok: true, value: number };
  }
  if (typeof value !== "string") return refuse();
  const text = value.trim();
  if (text === "") return { ok: true, value: null };
  switch (field.kind) {
    case "text":
    case "code": {
      if (field.maxLength !== undefined && [...text].length > field.maxLength)
        return { ok: false, message: sentences.fieldTooLong(field.maxLength) };
      return { ok: true, value: text };
    }
    case "date":
      return isCalendarDate(text) ? { ok: true, value: text } : refuse();
    case "instant":
      return isInstant(text) ? { ok: true, value: text } : refuse();
    case "time-of-day":
      return isTimeOfDay(text) ? { ok: true, value: text } : refuse();
    case "choice":
      return field.options.some((option) => option.value === text)
        ? { ok: true, value: text }
        : refuse();
    case "ref":
      return isId(text)
        ? { ok: true, value: text }
        : { ok: false, message: sentences.refMissing };
    case "phone": {
      // "0532 123 45 67", "+90 532 …", "532 …" and "0090 532 …" are all "+905321234567".
      const e164 = normalizePhone(text);
      return e164 === undefined ? refuse() : { ok: true, value: e164 };
    }
    case "email": {
      const email = text.toLowerCase();
      return EMAIL.test(email) ? { ok: true, value: email } : refuse();
    }
    case "iban":
      // The storage form: no spaces, upper case (isIban accepts both as typed).
      return isIban(text)
        ? { ok: true, value: text.replace(WHITESPACE, "").toUpperCase() }
        : refuse();
    case "vkn":
    case "tckn": {
      const digits = text.replace(/\s/g, "");
      const valid = field.kind === "vkn" ? isVkn : isTckn;
      return valid(digits) ? { ok: true, value: digits } : refuse();
    }
  }
};

/** Whether a field accepts its own default: a value of its kind, not empty. */
const checkDefault = (field: FieldDef, value: unknown): boolean => {
  const result = normalizeValue(field, value);
  return result.ok && result.value !== null;
};

/** Whether a field takes no value from a save: read-only, or kept by its service. */
const isWritable = (field: FieldDef): boolean => field.readOnly !== true;

/**
 * Reads a save's input against a record's fields: its id and version (both or neither), each
 * field's value normalised (`normalizeValue`), a field the record does not have refused, a
 * read-only field left out; on a new record the defaults filled in and every required field
 * asked for (a code with a sequence may stay empty: the next number fills it). Never throws for
 * the input: what is wrong comes back as issues, each with its field.
 */
const checkRecordInput = <F extends FieldMap>(
  definition: RecordDefinition<F>,
  input: unknown,
  { only, partial = false, texts }: CheckInputOptions = {}
): CheckedInput => {
  const sentences = textsWith(texts);
  const issues: FieldIssue[] = [];
  const values: Record<string, StoredValue> = {};
  if (typeof input !== "object" || input === null || Array.isArray(input))
    return {
      id: null,
      version: null,
      values,
      issues: [{ field: "", message: sentences.invalidInput }],
    };
  const given = input as Record<string, unknown>;
  const fields = definition.fields as FieldMap;
  const allowed = only === undefined ? null : new Set(only);
  let id: string | null = null;
  let version: number | null = null;
  if (given.id !== undefined && given.id !== null) {
    if (typeof given.id === "string" && isId(given.id)) id = given.id;
    else issues.push({ field: "id", message: sentences.recordNotFound });
  }
  if (given.version !== undefined && given.version !== null) {
    if (Number.isSafeInteger(given.version) && (given.version as number) >= 1)
      version = given.version as number;
    else issues.push({ field: "version", message: sentences.invalidInput });
  }
  if ((id === null) !== (version === null) && issues.length === 0)
    issues.push({
      field: id === null ? "id" : "version",
      message: sentences.invalidInput,
    });
  for (const [name, value] of Object.entries(given)) {
    if (name === "id" || name === "version") continue;
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined;
    if (field === undefined || (allowed !== null && !allowed.has(name))) {
      issues.push({ field: name, message: sentences.fieldUnknown });
      continue;
    }
    if (!isWritable(field)) continue;
    const result = normalizeValue(field, value, texts);
    if (!result.ok) issues.push({ field: name, message: result.message });
    else values[name] = result.value;
  }
  const isNew = id === null && version === null;
  for (const [name, field] of Object.entries(fields)) {
    if (!isWritable(field) || (allowed !== null && !allowed.has(name)))
      continue;
    if (
      isNew &&
      !partial &&
      !Object.hasOwn(values, name) &&
      field.default !== undefined
    )
      values[name] = field.default;
    if (field.required !== true || issues.some((i) => i.field === name))
      continue;
    const missing = Object.hasOwn(values, name)
      ? values[name] === null
      : isNew && !partial;
    const numbered = field.kind === "code" && field.sequence !== undefined;
    if (missing && !(numbered && isNew))
      issues.push({ field: name, message: sentences.fieldRequired });
  }
  return { id, version, values, issues };
};

/** A column's value as SQLite keeps it: text, a whole number (a boolean as 0 or 1), or null. */
type ColumnValue = string | number | null;

/**
 * The columns a row's field values are written to: each value (a boolean as 0 or 1), and for a
 * code its folded key, for a phone its E.164 form, for a sortable text its Turkish sort key.
 * Only the given fields.
 */
const columnValues = (
  columns: readonly RecordColumn[],
  values: Readonly<Record<string, StoredValue>>
): Record<string, ColumnValue> => {
  const written: Record<string, ColumnValue> = {};
  for (const column of columns) {
    if (!Object.hasOwn(values, column.field)) continue;
    const value = values[column.field] as StoredValue;
    const text = typeof value === "string" ? value : null;
    written[column.name] =
      column.role === "value"
        ? typeof value === "boolean"
          ? Number(value)
          : value
        : text === null
          ? null
          : column.role === "key"
            ? uniqueKey(text)
            : column.role === "e164"
              ? (normalizePhone(text) ?? null)
              : sortKeyTr(text);
  }
  return written;
};

export type {
  CheckedInput,
  CheckInputOptions,
  ColumnValue,
  StoredValue,
  ValueResult,
};
export {
  checkDefault,
  checkRecordInput,
  columnValues,
  fieldDigits,
  isWritable,
  normalizeValue,
};
