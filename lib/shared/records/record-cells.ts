import { isCalendarDate, searchText } from "@handijitcom/data";
import type { WireCell } from "@handijitcom/data";
import { fromNumber, parseDecimalText, toNumber } from "@handijitcom/decimal";
import {
  instantToZonedTime,
  isTimeOfDay,
  zonedTimeToInstant,
} from "@handijitcom/date";
import { formatPhone, parseDateTr } from "@handijitcom/tr";

import type { FieldDef, RowsRow, TextRef } from "../../types/records";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import { fieldDigits, normalizeValue } from "./record-values";
import type { StoredValue } from "./record-values";

/** A cell read for a field: the value to keep (with a warning when rounded), or the refusal. */
type CellResult =
  | {
      readonly ok: true;
      readonly value: StoredValue;
      readonly warning: string | null;
    }
  | { readonly ok: false; readonly message: string };

/** A reference field: what an import finds and an export names by its record's display text. */
type RefFieldDef = Extract<FieldDef, { kind: "ref" | "ref-list" }>;

/** What reading a cell needs besides the field. */
type ReadCellOptions = {
  /** A text as the user reads it: a term key resolved, Turkish text as it is. */
  text?: (ref: TextRef) => string;
  /**
   * The id of the live record a reference cell names (by its display text), or null; `field` is
   * the reference, a `rows` field's column among them.
   */
  findRef?: (text: string, field: RefFieldDef) => string | null;
  /** The company's time zone, for an instant's wall clock. Default Europe/Istanbul. */
  timeZone?: string;
  texts?: Partial<EngineKitTexts>;
};

/** What writing a cell needs besides the field. */
type WriteCellOptions = {
  text?: (ref: TextRef) => string;
  /** The display text of the record a reference names (none: not found). */
  refText?: (id: string, field: RefFieldDef) => string | null | undefined;
  /** The company's time zone, for an instant's wall clock. Default Europe/Istanbul. */
  timeZone?: string;
  texts?: Partial<EngineKitTexts>;
};

const TRUE_WORDS: ReadonlySet<string> = new Set([
  "evet",
  "e",
  "var",
  "x",
  "1",
  "true",
  "yes",
]);
const FALSE_WORDS: ReadonlySet<string> = new Set([
  "hayir",
  "h",
  "yok",
  "0",
  "false",
  "no",
]);

// parseDateTr answers the start of the day in Türkiye time (UTC+03:00, fixed since 2016).
const TURKIYE_OFFSET_MS = 3 * 60 * 60 * 1000;

/** `GG.AA.YYYY` as the calendar day `YYYY-MM-DD`, or null when it names no day. */
const dottedDay = (text: string): string | null => {
  const start = parseDateTr(text);
  if (start === undefined) return null;
  const day = new Date(start.getTime() + TURKIYE_OFFSET_MS);
  return `${String(day.getUTCFullYear()).padStart(4, "0")}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
};

// A sheet's own moment has seconds (`2026-03-05T14:30:00`, data's `wireRows`); a field keeps minutes.
const SECONDS = "(?::\\d{2})?";
const MOMENT = new RegExp(`^(\\S+?)[\\sT]+(\\d{1,2}):(\\d{2})${SECONDS}$`);
const TIME = new RegExp(`^(\\d{1,2}):(\\d{2})${SECONDS}$`);

/**
 * `GG.AA.YYYY SS:DD` or `YYYY-MM-DD SS:DD`, with or without seconds, as the wall clock
 * `YYYY-MM-DDTHH:MM` (a one-digit hour taken); anything else as it is, for `normalizeValue` to
 * refuse.
 */
const wallClock = (text: string): string => {
  const parts = MOMENT.exec(text);
  if (parts === null) return text;
  const [, day, hour, minute] = parts as unknown as [
    string,
    string,
    string,
    string,
  ];
  return `${dottedDay(day) ?? day}T${hour.padStart(2, "0")}:${minute}`;
};

/** The day of a day cell: a sheet's column with a time in one of its cells gives every cell one. */
const dayOf = (text: string): string => {
  const wall = wallClock(text);
  return wall === text ? (dottedDay(text) ?? text) : wall.slice(0, -6);
};

/** `9:05` or `14:30:00` as `SS:DD`; anything else as it is. */
const clockOf = (text: string): string =>
  text.replace(
    TIME,
    (_all, hour: string, minute: string) => `${hour.padStart(2, "0")}:${minute}`
  );

/** A moment as people write it, in the company's time zone, as the instant kept (UTC). */
const instantOf = (text: string, timeZone: string): string => {
  const [day = "", time = ""] = wallClock(text).split("T");
  return isCalendarDate(day) && isTimeOfDay(time) && MOMENT.test(text)
    ? new Date(zonedTimeToInstant(day, time, { timeZone })).toISOString()
    : text;
};

/** The text of a `TextRef` as written, a term key for a term (no resolution given). */
const plainText = (ref: TextRef): string =>
  typeof ref === "string" ? ref : ref.term;

/** Whole digits grouped by three with one mark, as a person writes thousands. */
const DOT_THOUSANDS = /^[-+]?[1-9]\d{0,2}(\.\d{3})+$/;
const COMMA_THOUSANDS = /^[-+]?[1-9]\d{0,2}(,\d{3})+$/;

/** An amount of money kept in a currency's two minor digits. */
const isMoney = (field: FieldDef): boolean =>
  field.kind === "number" &&
  field.scale === "kurus" &&
  fieldDigits(field) === 2;

/**
 * Turkish number text as machine text (data contract §4.3): the comma is the decimal mark and a
 * dot groups thousands (`1.234,56` → `1234.56`, `1.250` → `1250`), spaces dropped; a dot that
 * groups nothing is the decimal mark (`12.5`). In money a comma before exactly three digits
 * groups thousands too (`1,500` → `1500`), as the fields of the screens read it.
 */
const machineText = (text: string, isMoneyText: boolean): string => {
  const cleaned = text.replace(/\s/g, "");
  if (isMoneyText && COMMA_THOUSANDS.test(cleaned))
    return cleaned.replaceAll(",", "");
  return cleaned.includes(",") || DOT_THOUSANDS.test(cleaned)
    ? cleaned.replaceAll(".", "").replace(",", ".")
    : cleaned;
};

/** A number cell at the field's scale, rounded past it with the rounded warning. */
const readNumber = (
  field: FieldDef,
  cell: number | string,
  sentences: EngineKitTexts
): CellResult => {
  const digits = fieldDigits(field);
  let value: number;
  let rounded: boolean;
  if (typeof cell === "number") {
    try {
      value = fromNumber(cell, digits);
    } catch {
      return { ok: false, message: sentences.fieldKind("bir sayı") };
    }
    rounded = toNumber(value, digits) !== cell;
  } else {
    const parsed = parseDecimalText(machineText(cell, isMoney(field)), digits);
    if (parsed === null)
      return { ok: false, message: sentences.fieldKind("bir sayı") };
    value = parsed.value;
    rounded = parsed.rounded;
  }
  const checked = normalizeValue(field, value, sentences);
  return checked.ok
    ? {
        ok: true,
        value: checked.value,
        warning: rounded ? sentences.importRounded : null,
      }
    : checked;
};

/** A `rows` field. */
type RowsFieldDef = Extract<FieldDef, { kind: "rows" }>;

/**
 * A `rows` cell's rows: JSON as the field keeps it (`[{"stage":"kabul","share":2000}]`), or the
 * text form, rows separated by `;` and a row's cells by `|` in the columns' order (`kabul | 20;
 * onarim | 80`), each cell read as a cell of its column (a missing trailing cell is empty).
 */
const readRows = (
  field: RowsFieldDef,
  raw: string,
  options: ReadCellOptions,
  sentences: EngineKitTexts
): CellResult => {
  const { text = plainText, texts } = options;
  const checked = (
    rows: unknown,
    warning: string | null = null
  ): CellResult => {
    const result = normalizeValue(field, rows, texts);
    return result.ok ? { ...result, warning } : result;
  };
  if (raw.startsWith("[")) {
    try {
      return checked(JSON.parse(raw));
    } catch {
      return checked(raw);
    }
  }
  const columns = Object.entries(field.columns);
  const rows: Record<string, StoredValue>[] = [];
  let warning: string | null = null;
  const lines = raw
    .split(";")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  for (const [index, line] of lines.entries()) {
    const parts = line.split("|");
    if (parts.length > columns.length) return checked(raw);
    const row: Record<string, StoredValue> = {};
    for (const [at, [name, column]] of columns.entries()) {
      const result = readCell(column as FieldDef, parts[at] ?? null, options);
      if (!result.ok)
        return {
          ok: false,
          message: sentences.rowsCell(
            index + 1,
            text(column.label),
            result.message
          ),
        };
      row[name] = result.value;
      warning ??= result.warning;
    }
    rows.push(row);
  }
  return checked(rows, warning);
};

/**
 * A spreadsheet cell as a field's value (data contract §4.3, §4.4): a number at the field's
 * scale from a real number or Turkish text (rounded past the scale, with a warning), a boolean
 * from Evet/Hayır and their kin, a day from `GG.AA.YYYY` or `YYYY-MM-DD`, an option by its value
 * or its label, a reference by the display text of the record it names, a `ref-list` by the
 * display texts of its records separated by commas or semicolons, a wall clock from
 * `GG.AA.YYYY SS:DD` or `YYYY-MM-DD SS:DD` (seconds dropped; a sheet's own moments come so), an
 * instant from the same in `timeZone`, a `rows` field's rows as JSON or in the text form
 * (`readRows`); every other kind as text through `normalizeValue`.
 * An empty cell is no value.
 */
const readCell = (
  field: FieldDef,
  cell: WireCell,
  {
    text = plainText,
    findRef,
    timeZone = "Europe/Istanbul",
    texts,
  }: ReadCellOptions = {}
): CellResult => {
  const sentences = textsWith(texts);
  const done = (result: ReturnType<typeof normalizeValue>): CellResult =>
    result.ok ? { ...result, warning: null } : result;
  if (cell === null || (typeof cell === "string" && cell.trim() === ""))
    return done(normalizeValue(field, null, texts));
  if (field.kind === "number" || field.kind === "integer")
    return typeof cell === "boolean"
      ? { ok: false, message: sentences.fieldKind("bir sayı") }
      : readNumber(field, cell, sentences);
  if (field.kind === "boolean") {
    if (typeof cell === "boolean") return done({ ok: true, value: cell });
    const word = searchText(String(cell));
    return TRUE_WORDS.has(word)
      ? done({ ok: true, value: true })
      : FALSE_WORDS.has(word)
        ? done({ ok: true, value: false })
        : done(normalizeValue(field, String(cell), texts));
  }
  const raw = String(cell).trim();
  if (field.kind === "rows")
    return readRows(field, raw, { text, findRef, timeZone, texts }, sentences);
  if (field.kind === "date")
    return done(normalizeValue(field, dayOf(raw), texts));
  if (field.kind === "time-of-day")
    return done(normalizeValue(field, clockOf(raw), texts));
  if (field.kind === "instant")
    return done(normalizeValue(field, instantOf(raw, timeZone), texts));
  if (field.kind === "wall-time")
    return done(normalizeValue(field, wallClock(raw), texts));
  if (field.kind === "choice") {
    const folded = searchText(raw);
    const option = field.options.find(
      (candidate) =>
        candidate.value === raw ||
        searchText(candidate.value) === folded ||
        searchText(text(candidate.label)) === folded
    );
    return done(normalizeValue(field, option?.value ?? raw, texts));
  }
  if (field.kind === "ref") {
    const id = findRef?.(raw, field) ?? null;
    return id === null
      ? { ok: false, message: sentences.refMissing }
      : done(normalizeValue(field, id, texts));
  }
  if (field.kind === "ref-list") {
    const ids = raw
      .split(/[,;]/)
      .map((name) => name.trim())
      .filter((name) => name !== "")
      .map((name) => findRef?.(name, field) ?? null);
    return ids.includes(null)
      ? { ok: false, message: sentences.refMissing }
      : done(normalizeValue(field, ids, texts));
  }
  return done(normalizeValue(field, raw, texts));
};

/**
 * An exported column's kind (`@handijitcom/data/sheet`'s number format): an amount always kept to
 * more than two digits (fine gold) is a number, which a money format would round.
 */
const exportKind = (
  field: FieldDef
): "text" | "number" | "integer" | "money" | "date" | "datetime" =>
  field.kind === "number"
    ? isMoney(field)
      ? "money"
      : "number"
    : field.kind === "integer"
      ? field.grouping === false
        ? "text"
        : "integer"
      : field.kind === "date"
        ? "date"
        : field.kind === "instant" || field.kind === "wall-time"
          ? "datetime"
          : "text";

/**
 * A `rows` cell's text in the text form: a number with a decimal comma, a day as `GG.AA.YYYY`,
 * a boolean as Evet (false: empty, which reads back as false).
 */
const rowsCellText = (
  column: FieldDef,
  value: StoredValue | undefined,
  options: WriteCellOptions
): string => {
  if (column.kind === "boolean" && value !== true) return "";
  const cell = writeCell(column, value ?? null, options);
  return cell === null
    ? ""
    : cell instanceof Date
      ? `${String(cell.getUTCDate()).padStart(2, "0")}.${String(cell.getUTCMonth() + 1).padStart(2, "0")}.${String(cell.getUTCFullYear()).padStart(4, "0")}`
      : String(cell).replace(".", ",");
};

/**
 * A `rows` field's rows in the text form `readRows` reads (`Kabul | 20; Onarım | 80`); as JSON
 * when a cell's text has a `;` or a `|`, a row is all empty or the text would start with `[`,
 * so it reads back the same. No rows: no value.
 */
const writeRows = (
  field: RowsFieldDef,
  rows: readonly RowsRow[],
  options: WriteCellOptions
): string | null => {
  if (rows.length === 0) return null;
  const columns = Object.entries(field.columns);
  const cells = rows.map((row) =>
    columns.map(([name, column]) =>
      rowsCellText(column as FieldDef, row[name], options)
    )
  );
  // `a | | c`: an empty cell keeps its place; trailing empty cells are left out.
  const lines = cells.map((row) =>
    row
      .reduce(
        (line, cell, index) =>
          index === 0 ? cell : `${line} |${cell === "" ? "" : ` ${cell}`}`,
        ""
      )
      .replace(/[\s|]+$/, "")
  );
  const written = lines.join("; ");
  return cells.some((row) => row.some((cell) => /[;|]/.test(cell))) ||
    lines.includes("") ||
    written.startsWith("[")
    ? JSON.stringify(rows)
    : written;
};

/**
 * A field's value as an exported cell (data contract §4.4): a scaled number as the real number
 * it means, a day as a date, an instant as the company's wall clock, a boolean as Evet or Hayır,
 * an option as its label, a reference as the display text of its record, a `ref-list` as its
 * records' display texts joined by commas (none: no value), a wall clock as it reads, a `rows`
 * field's rows in the text form (`writeRows`), a phone as people write it (`0532 123 45 67`, which
 * the import reads back); text as it is.
 */
const writeCell = (
  field: FieldDef,
  value: StoredValue,
  {
    text = plainText,
    refText,
    timeZone = "Europe/Istanbul",
    texts,
  }: WriteCellOptions = {}
): string | number | Date | null => {
  if (field.kind === "boolean")
    return value === true ? textsWith(texts).yes : textsWith(texts).no;
  if (value === null) return null;
  if (field.kind === "number")
    return toNumber(value as number, fieldDigits(field));
  // An ungrouped integer (a year) is written as it reads, a text cell the import reads back.
  if (field.kind === "integer" && field.grouping === false)
    return String(value as number);
  if (field.kind === "date") return new Date(`${value as string}T00:00:00Z`);
  if (field.kind === "instant") {
    const wall = instantToZonedTime(new Date(value as string), { timeZone });
    return new Date(`${wall.date}T${wall.time}Z`);
  }
  if (field.kind === "wall-time") return new Date(`${value as string}Z`);
  if (field.kind === "rows")
    return writeRows(field, value as readonly RowsRow[], {
      text,
      refText,
      timeZone,
      texts,
    });
  if (field.kind === "ref-list") {
    const names = (value as readonly string[])
      .map((id) => refText?.(id, field) ?? null)
      .filter((name): name is string => name !== null);
    return names.length === 0 ? null : names.join(", ");
  }
  if (field.kind === "choice") {
    const option = field.options.find((candidate) => candidate.value === value);
    return option === undefined ? (value as string) : text(option.label);
  }
  if (field.kind === "ref") return refText?.(value as string, field) ?? null;
  if (field.kind === "phone")
    return formatPhone(value as string) ?? (value as string);
  return value as string | number;
};

export type { RefFieldDef, CellResult, ReadCellOptions, WriteCellOptions };
export { exportKind, plainText, readCell, writeCell };
