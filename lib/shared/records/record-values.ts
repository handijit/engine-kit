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

import type {
  FieldDef,
  FieldMap,
  RecordDefinition,
  RowsColumnDef,
  RowsRow,
} from "../../types/records";
import { EngineError } from "../errors/engine-error";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import {
  BASE_CURRENCY,
  inRecordCurrency,
  minorDigitsOf,
} from "./field-currency";
import type { RecordColumn } from "./record-columns";

/** A field's value as a row keeps it (a `ref-list`'s as its ids, a `rows` field's as its rows). */
type StoredValue =
  string | number | boolean | readonly string[] | readonly RowsRow[] | null;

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
  /** The questions answered with yes (`accept`), beside the fields and never kept; none: absent. */
  readonly accept?: readonly string[];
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
/** A wall clock: a day and a time of day (`2026-12-13T09:30`). */
const WALL_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;
/** The most ids a `ref-list` keeps. */
const MAX_REFS = 1000;
/** The most rows a `rows` field keeps when its definition does not say. */
const MAX_ROWS = 100;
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
  "wall-time": "bir tarih ve saat",
  choice: "listedeki seçeneklerden birini",
  ref: "listeden bir kayıt",
  "ref-list": "listeden kayıtlar",
  rows: "satırlar",
  phone: "geçerli bir telefon numarası",
  email: "geçerli bir e-posta adresi",
  iban: "geçerli bir IBAN",
  vkn: "geçerli bir vergi numarası",
  tckn: "geçerli bir T.C. kimlik numarası",
};

/**
 * The decimal digits a number field keeps: a `kurus` amount's are its currency's (TRY 2). One whose
 * currency the record chooses is resolved first (`inRecordCurrency`), else it counts as TRY.
 */
const fieldDigits = (field: FieldDef): number =>
  field.kind === "number"
    ? field.scale === "kurus"
      ? (minorDigitsOf(
          typeof field.currency === "string" ? field.currency : BASE_CURRENCY
        ) as number)
      : SCALE[field.scale]
    : 0;

/** A number field's bound as the user reads it (`1250` at scale 2 is `12,5`). */
const shownNumber = (field: FieldDef, value: number): string =>
  toDecimalText(value, fieldDigits(field)).replace(".", ",");

/** Whether `text` is a wall clock: a calendar day and a time of day (`@handijitcom/date`). */
const isWallTime = (text: string): boolean => {
  const parts = WALL_TIME.exec(text);
  return (
    parts !== null &&
    isCalendarDate(parts[1] as string) &&
    isTimeOfDay(parts[2] as string)
  );
};

/** A `ref-list`'s value: distinct ids in the order given, at most 1000. */
const normalizeRefs = (value: readonly unknown[]): readonly string[] | null => {
  const ids = [...new Set(value)];
  return ids.length <= MAX_REFS &&
    ids.every((id) => typeof id === "string" && isId(id))
    ? (ids as string[])
    : null;
};

/** The text of a column's label as written, a term key for a term (no resolution here). */
const labelText = (column: RowsColumnDef): string =>
  typeof column.label === "string" ? column.label : column.label.term;

/**
 * A `rows` field's value: at most `maxRows` rows, each an object of the field's columns only,
 * each cell checked as a field of the column's kind (a required one filled) and every column
 * kept (none: null, a boolean false). The first refused cell names its row and column.
 */
const normalizeRows = (
  field: Extract<FieldDef, { kind: "rows" }>,
  value: unknown,
  texts: Partial<EngineKitTexts>
): ValueResult => {
  const sentences = textsWith(texts);
  const refuse: ValueResult = {
    ok: false,
    message: sentences.fieldKind(KIND_WORDS.rows as string),
  };
  if (!Array.isArray(value)) return refuse;
  const max = field.maxRows ?? MAX_ROWS;
  if (value.length > max)
    return { ok: false, message: sentences.rowsTooMany(max) };
  const columns = Object.entries(field.columns);
  const rows: Record<string, unknown>[] = [];
  for (const [index, given] of value.entries()) {
    if (
      typeof given !== "object" ||
      given === null ||
      Array.isArray(given) ||
      Object.keys(given).some((name) => !Object.hasOwn(field.columns, name))
    )
      return refuse;
    const row: Record<string, unknown> = {};
    for (const [name, column] of columns) {
      const cell = (given as Record<string, unknown>)[name];
      const result = normalizeValue(column as FieldDef, cell, texts);
      const message = !result.ok
        ? result.message
        : column.required === true && result.value === null
          ? sentences.fieldRequired
          : null;
      if (message !== null)
        return {
          ok: false,
          message: sentences.rowsCell(index + 1, labelText(column), message),
        };
      row[name] = (result as { value: StoredValue }).value;
    }
    rows.push(row);
  }
  return { ok: true, value: rows as RowsRow[] };
};

/**
 * A field's value as a row keeps it, checked and normalised by its kind: text trimmed (empty is
 * no value), a whole number in its bounds, a day, an instant, a time of day, a wall clock, an
 * option, a reference's UUIDv7, a list of distinct references, a `rows` field's rows
 * (`normalizeRows`), a Turkish phone number in E.164 (`+905321234567`, data contract §6, read by
 * `@handijitcom/tr`'s `normalizePhone`), an e-mail in lower case, an IBAN without spaces, a VKN or
 * TCKN as digits. No value is null (false for a boolean, the empty list for a `ref-list` or `rows`); whether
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
    return {
      ok: true,
      value:
        field.kind === "boolean"
          ? false
          : field.kind === "ref-list" || field.kind === "rows"
            ? []
            : null,
    };
  if (field.kind === "rows") return normalizeRows(field, value, texts);
  if (field.kind === "ref-list") {
    const ids = Array.isArray(value) ? normalizeRefs(value) : null;
    return ids === null
      ? { ok: false, message: sentences.refMissing }
      : { ok: true, value: ids };
  }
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
    case "wall-time":
      return isWallTime(text) ? { ok: true, value: text } : refuse();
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
 * Whether a field is asked while the record has these values: always, or while the field its
 * `visibleWhen` names has one of its values (a boolean without one is false).
 */
const isFieldVisible = (
  field: Pick<FieldDef, "visibleWhen">,
  values: Readonly<Record<string, unknown>>
): boolean => {
  if (field.visibleWhen === undefined) return true;
  const { field: control, is } = field.visibleWhen;
  const value = values[control] ?? null;
  return typeof is === "boolean"
    ? (value ?? false) === is
    : (typeof is === "string" ? [is] : is).includes(value as string);
};

/** What a field that is not asked is kept as. */
const emptyValue = ({ kind }: FieldDef): StoredValue =>
  kind === "boolean"
    ? false
    : kind === "ref-list" || kind === "rows"
      ? []
      : null;

/**
 * Whether saving a record may be asked back (`details.accept`), and what is wrong with many rows of
 * an import that ask it, by its word: "kasada yeterli para yok" is asked as "12 satırda kasada
 * yeterli para yok. Yine de alınsın mı?".
 */
type RecordAsks = boolean | Readonly<Record<string, string>>;
const asksBack = (asks: RecordAsks | undefined): boolean =>
  asks !== undefined && asks !== false;

/** Whether a value is a list of words: what `accept` holds. */
const isWordList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) &&
  value.every((word) => typeof word === "string" && word !== "");

/**
 * Refuses a yes nobody reads: a service that asks no question is never given one, and one that
 * drops it would ask for ever.
 */
const refuseUnreadAnswers = (
  { accept }: Pick<CheckedInput, "accept">,
  asks: RecordAsks | undefined,
  sentences: EngineKitTexts
): void => {
  if (accept !== undefined && !asksBack(asks))
    throw new EngineError(sentences.acceptUnread, "INVALID", {
      fields: [{ field: "accept", message: sentences.acceptUnread }],
    });
};

/**
 * Reads a save's input against a record's fields: its id and version (both or neither), each
 * field's value normalised (`normalizeValue`), a field the record does not have refused, a
 * read-only field left out; on a new record the defaults filled in and every required field
 * asked for (a code with a sequence may stay empty: the next number fills it). A field its
 * `visibleWhen` hides is emptied, whatever came for it. `accept` (words) is read beside the
 * fields. Never throws for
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
  let accept: readonly string[] = [];
  for (const [name, value] of Object.entries(given)) {
    if (name === "id" || name === "version") continue;
    // Only a whole record's save is asked back; a bulk update's patch has no such question.
    if (name === "accept" && allowed === null) {
      if (isWordList(value)) accept = value;
      else issues.push({ field: name, message: sentences.invalidInput });
      continue;
    }
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined;
    if (field === undefined || (allowed !== null && !allowed.has(name))) {
      issues.push({ field: name, message: sentences.fieldUnknown });
      continue;
    }
    if (!isWritable(field)) continue;
    const result = normalizeValue(
      inRecordCurrency(field, fields, given),
      value,
      texts
    );
    if (!result.ok) issues.push({ field: name, message: result.message });
    else values[name] = result.value;
  }
  const isNew = id === null && version === null;
  // The fields that are always asked come first: whether another is asked is read from them.
  const inOrder = Object.entries(fields).sort(
    ([, one], [, other]) =>
      Number(one.visibleWhen !== undefined) -
      Number(other.visibleWhen !== undefined)
  );
  for (const [name, field] of inOrder) {
    if (!isWritable(field)) continue;
    // What a change leaves out is not known here; the field that hides this one then stays as it is.
    const control = field.visibleWhen?.field;
    const isKnown =
      control !== undefined &&
      !issues.some((issue) => issue.field === control) &&
      (Object.hasOwn(values, control) || (isNew && !partial));
    if (isKnown && !isFieldVisible(field, values)) {
      values[name] = emptyValue(field);
      const problem = issues.findIndex((issue) => issue.field === name);
      if (problem >= 0) issues.splice(problem, 1);
      continue;
    }
    if (allowed !== null && !allowed.has(name)) continue;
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
      ? values[name] === null ||
        (Array.isArray(values[name]) && (values[name] as []).length === 0)
      : isNew && !partial;
    const numbered = field.kind === "code" && field.sequence !== undefined;
    if (missing && !(numbered && isNew))
      issues.push({ field: name, message: sentences.fieldRequired });
  }
  return {
    id,
    version,
    values,
    ...(accept.length === 0 ? {} : { accept }),
    issues,
  };
};

/**
 * A column's value as SQLite keeps it: text (a `ref-list` or `rows` as JSON text, the empty list as
 * null), a whole number (a boolean as 0 or 1), or null.
 */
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
          : Array.isArray(value)
            ? value.length === 0
              ? null
              : JSON.stringify(value)
            : (value as string | number | null)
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
  RecordAsks,
  StoredValue,
  ValueResult,
};
export {
  asksBack,
  checkDefault,
  checkRecordInput,
  columnValues,
  fieldDigits,
  isFieldVisible,
  isWordList,
  isWritable,
  normalizeValue,
  refuseUnreadAnswers,
};
