import { SCALE } from "@handijitcom/decimal";

import type {
  FieldDef,
  FieldMap,
  FilterKind,
  RecordDefinition,
  TextRef,
} from "../../types/records";
import { own } from "../helpers/own.helper";
import { minorDigitsOf } from "./field-currency";
import { isSortableKind, recordColumns } from "./record-columns";
import { checkDefault } from "./record-values";

const RECORD_ID = /^[a-z][a-z0-9_]{0,40}$/;
const FIELD_NAME = /^[a-z][a-z0-9_]{0,50}$/;
const PART_ID = /^[a-z][a-z0-9-]{0,62}$/;
// ORTAK §10: a record's channel is `module.record` (`party.account`); one part alone stays valid.
const CHANNEL_BASE = /^[a-z][a-z0-9-]{0,62}(?:\.[a-z][a-z0-9-]{0,62})?$/;
const TABLE_NAME = /^[a-z][a-z0-9_]{0,62}$/;
const RESERVED: ReadonlySet<string> = new Set([
  "id",
  "version",
  "created_at",
  "updated_at",
  "deleted_at",
  "search",
  // Beside a save's fields: the questions answered with yes.
  "accept",
  "firma",
  "firma_id",
]);
const KINDS: ReadonlySet<string> = new Set([
  "text",
  "code",
  "number",
  "integer",
  "boolean",
  "date",
  "instant",
  "time-of-day",
  "wall-time",
  "choice",
  "ref",
  "ref-list",
  "rows",
  "phone",
  "email",
  "iban",
  "vkn",
  "tckn",
]);
/** The kinds a `rows` field's column may be. */
const ROW_KINDS: ReadonlySet<string> = new Set([
  "text",
  "number",
  "integer",
  "boolean",
  "date",
  "time-of-day",
  "choice",
  "ref",
]);
const SCALES: ReadonlySet<string> = new Set(["kurus", ...Object.keys(SCALE)]);
/** The scales an amount of money is kept in. */
const MONEY_SCALES: ReadonlySet<string> = new Set(["kurus", "price4", "qty4"]);
/** The kinds whose text goes into the search column. */
const SEARCH_KINDS: ReadonlySet<string> = new Set([
  "text",
  "phone",
  "email",
  "iban",
  "vkn",
  "tckn",
  "code",
  "choice",
]);
/** The field kinds each filter kind reads. */
const FILTER_FIELDS: Readonly<Record<FilterKind, ReadonlySet<string>>> = {
  choice: new Set(["choice"]),
  ref: new Set(["ref", "ref-list"]),
  boolean: new Set(["boolean"]),
  range: new Set(["number", "integer"]),
  "date-range": new Set(["date"]),
};

const fail = (where: string, message: string): never => {
  throw new TypeError(`defineRecord(${where}): ${message}`);
};

const matches = (pattern: RegExp, value: unknown): boolean =>
  typeof value === "string" && pattern.test(value);

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

const isTextRef = (value: unknown): value is TextRef =>
  isText(value) ||
  (typeof value === "object" &&
    value !== null &&
    isText((value as { term?: unknown }).term));

const isWhole = (value: unknown): value is number =>
  Number.isSafeInteger(value);

const listOf = <T>(
  where: string,
  value: readonly T[] | undefined,
  what: string
): readonly T[] =>
  value === undefined
    ? []
    : Array.isArray(value)
      ? value
      : fail(where, `${what} must be a list`);

/** Checks one field's kind, its options and its flags (a `rows` field's columns as fields). */
const checkField = (
  where: string,
  name: string,
  field: FieldDef,
  at = `the field "${name}"`
): void => {
  if (!FIELD_NAME.test(name) || RESERVED.has(name))
    fail(
      where,
      `a field name is snake_case and none of the common columns (like "unit_price"), received ${JSON.stringify(name)}`
    );
  if (typeof field !== "object" || field === null || !KINDS.has(field.kind))
    fail(where, `${at} has no known kind`);
  if (!isTextRef(field.label)) fail(where, `${at} needs a label`);
  if (field.help !== undefined && !isTextRef(field.help))
    fail(where, `${at} has a help that is not a text`);
  if (
    (field.kind === "text" || field.kind === "code") &&
    field.maxLength !== undefined &&
    (!isWhole(field.maxLength) || field.maxLength < 1)
  )
    fail(where, `${at} has a maxLength that is not a whole number from 1`);
  if (field.kind === "code" && field.sequence !== undefined) {
    const { key, prefix, width } = field.sequence;
    if (!matches(/^[a-z][a-z0-9_.:-]{0,79}$/, key))
      fail(where, `${at} has a sequence without a series key`);
    if (prefix !== undefined && typeof prefix !== "string")
      fail(where, `${at} has a sequence prefix that is not a text`);
    if (width !== undefined && (!isWhole(width) || width < 1 || width > 18))
      fail(where, `${at} has a sequence width outside 1 to 18`);
  }
  if (field.kind === "number" && !SCALES.has(field.scale))
    fail(where, `${at} has the scale ${JSON.stringify(field.scale)}`);
  if (field.kind === "number" && field.currency !== undefined) {
    const { currency } = field;
    if (!MONEY_SCALES.has(field.scale))
      fail(where, `${at} is a ${field.scale} and has no currency`);
    if (
      typeof currency === "string"
        ? minorDigitsOf(currency) === null
        : !matches(FIELD_NAME, (currency as { field?: unknown } | null)?.field)
    )
      fail(where, `${at} has the currency ${JSON.stringify(currency)}`);
  }
  if (field.kind === "number" || field.kind === "integer") {
    const { min, max } = field;
    if (min !== undefined && !isWhole(min))
      fail(where, `${at} has a min that is not a whole number`);
    if (max !== undefined && !isWhole(max))
      fail(where, `${at} has a max that is not a whole number`);
    if (min !== undefined && max !== undefined && min > max)
      fail(where, `${at} has a min above its max`);
  }
  if (
    field.kind === "integer" &&
    field.grouping !== undefined &&
    typeof field.grouping !== "boolean"
  )
    fail(where, `${at} has a grouping that is not true or false`);
  if (field.kind === "choice") {
    const options = listOf(where, field.options, `${at}'s options`);
    if (options.length === 0) fail(where, `${at} needs options`);
    const values = new Set<string>();
    for (const option of options) {
      if (!isText(option.value) || !isTextRef(option.label))
        fail(where, `${at} has an option without a value or a label`);
      if (values.has(option.value))
        fail(where, `${at} has the option "${option.value}" twice`);
      values.add(option.value);
    }
  }
  if (field.kind === "ref" || field.kind === "ref-list") {
    if (!matches(RECORD_ID, field.record))
      fail(where, `${at} refers to no record`);
    if (!matches(FIELD_NAME, field.display))
      fail(where, `${at} needs the display field of the record it refers to`);
    if (field.table !== undefined && !TABLE_NAME.test(field.table))
      fail(where, `${at} refers to the table ${JSON.stringify(field.table)}`);
  }
  if (field.kind === "rows") {
    const { columns, maxRows } = field;
    if (
      typeof columns !== "object" ||
      columns === null ||
      Array.isArray(columns) ||
      Object.keys(columns).length === 0
    )
      fail(where, `${at} needs its columns`);
    for (const [column, def] of Object.entries(columns)) {
      if (typeof def !== "object" || def === null || !ROW_KINDS.has(def.kind))
        fail(
          where,
          `${at} has the column "${column}" that is not a text, number, integer, boolean, date, time-of-day, choice or ref`
        );
      checkField(where, column, def as FieldDef, `${at}'s column "${column}"`);
      if (def.kind === "number" && typeof def.currency === "object")
        fail(where, `${at}'s column "${column}" takes a currency code only`);
    }
    if (
      maxRows !== undefined &&
      (!isWhole(maxRows) || maxRows < 1 || maxRows > 1000)
    )
      fail(where, `${at} keeps 1 to 1000 rows`);
  }
  if (field.search === true && !SEARCH_KINDS.has(field.kind))
    fail(where, `${at} is a ${field.kind} and cannot be searched`);
  if (field.default !== undefined && !checkDefault(field, field.default))
    fail(where, `${at} has a default that it would refuse`);
};

/** Each name of `names` must be a field of `fields` that `check` accepts. */
/** The kinds a duplicate hint compares by their stored form. */
const DUPLICATE_KINDS: ReadonlySet<string> = new Set([
  "code",
  "phone",
  "email",
  "iban",
  "vkn",
  "tckn",
]);

const checkNames = (
  where: string,
  fields: FieldMap,
  names: readonly string[],
  what: string,
  check: (field: FieldDef) => string | null = () => null
): void => {
  for (const name of names) {
    const field = own(fields, name);
    if (field === undefined) fail(where, `${what} names no field "${name}"`);
    const reason = check(field as FieldDef);
    if (reason !== null) fail(where, `${what}: "${name}" ${reason}`);
  }
};

const checkList = (where: string, definition: RecordDefinition): void => {
  const { fields, list } = definition;
  if (typeof list !== "object" || list === null)
    fail(where, "a record needs its list");
  const columns = listOf(where, list.columns, "list.columns");
  if (columns.length === 0) fail(where, "the list needs at least one column");
  const seen = new Set<string>();
  for (const column of columns) {
    const field = own(fields, column.field);
    if (field === undefined)
      fail(where, `a list column names no field "${column.field}"`);
    if (seen.has(column.field))
      fail(where, `the list shows "${column.field}" twice`);
    seen.add(column.field);
    if (column.sortable === true && !isSortableKind(field as FieldDef))
      fail(where, `the list cannot sort by "${column.field}"`);
    if (
      column.width !== undefined &&
      (!isWhole(column.width) || column.width < 1)
    )
      fail(where, `the column "${column.field}" has a width that is not whole`);
    if (
      column.priority !== undefined &&
      (!isWhole(column.priority) || column.priority < 1)
    )
      fail(
        where,
        `the column "${column.field}" has a priority that is not a whole number from 1`
      );
  }
  const sort = list.defaultSort;
  const sortField =
    typeof sort === "object" && sort !== null
      ? own(fields, sort.field)
      : undefined;
  if (sortField === undefined || !isSortableKind(sortField))
    fail(where, "the list needs a default order by a sortable field");
  if (sort.direction !== "asc" && sort.direction !== "desc")
    fail(where, "the default order goes asc or desc");
  if (
    list.pageSize !== undefined &&
    (!isWhole(list.pageSize) || list.pageSize < 1 || list.pageSize > 1000)
  )
    fail(where, "a page holds 1 to 1000 rows");
  for (const name of listOf(where, list.totals, "list.totals")) {
    const kind = own(fields, name)?.kind;
    if (kind !== "number" && kind !== "integer")
      fail(where, `the list cannot add up "${name}"`);
  }
  const ids = new Set<string>();
  for (const filter of listOf(where, list.filters, "list.filters")) {
    if (!matches(PART_ID, filter.id))
      fail(where, `a filter id is lower-case letters, digits and -`);
    if (ids.has(filter.id)) fail(where, `the filter "${filter.id}" is twice`);
    ids.add(filter.id);
    if (!isTextRef(filter.label))
      fail(where, `the filter "${filter.id}" needs a label`);
    const field = own(fields, filter.field);
    const kinds = FILTER_FIELDS[filter.kind] as ReadonlySet<string> | undefined;
    if (field === undefined || kinds === undefined || !kinds.has(field.kind))
      fail(
        where,
        `the filter "${filter.id}" (${String(filter.kind)}) cannot read the field "${filter.field}"`
      );
  }
};

const checkActions = (where: string, definition: RecordDefinition): void => {
  const { fields } = definition;
  for (const group of listOf(where, definition.unique, "unique")) {
    if (!Array.isArray(group) || group.length === 0)
      fail(where, "a unique group names at least one field");
    checkNames(where, fields, group, "a unique group", (field) =>
      field.kind === "ref-list" || field.kind === "rows" ? "is a list" : null
    );
  }
  if (definition.import !== undefined && definition.import !== false) {
    const { key, headers = {}, duplicates, fold = {} } = definition.import;
    if (key !== undefined)
      checkNames(where, fields, [key], "the import key", (field) =>
        field.kind === "boolean"
          ? "is a boolean"
          : field.kind === "ref-list" || field.kind === "rows"
            ? "is a list"
            : null
      );
    checkNames(where, fields, Object.keys(headers), "the import headers");
    for (const name of Object.keys(fold))
      if (name !== key && duplicates?.includes(name) !== true)
        fail(
          where,
          `import.fold: "${name}" is neither the import key nor a duplicate hint`
        );
    checkNames(
      where,
      fields,
      listOf(where, duplicates, "import.duplicates"),
      "the duplicate hint",
      (field) =>
        !DUPLICATE_KINDS.has(field.kind)
          ? "is not a code, a phone, an e-mail, an IBAN, a VKN or a TCKN"
          : field.readOnly === true
            ? "is read-only"
            : null
    );
    for (const [name, texts] of Object.entries(headers)) {
      if (!Array.isArray(texts) || !texts.every(isText))
        fail(where, `the import headers of "${name}" must be texts`);
    }
  }
  if (definition.export !== undefined && definition.export !== false)
    checkNames(
      where,
      fields,
      listOf(where, definition.export.columns, "export.columns"),
      "the export"
    );
  if (definition.print !== undefined && definition.print !== false) {
    const { detail, label } = definition.print;
    if (detail !== undefined && !isText(detail.template))
      fail(where, "the detail print needs a template");
    if (label !== undefined) {
      if (!isText(label.template))
        fail(where, "the label print needs a template");
      checkNames(
        where,
        fields,
        listOf(where, label.fields, "label"),
        "a label"
      );
    }
  }
  if (definition.bulk !== undefined) {
    const unique = new Set((definition.unique ?? []).flat());
    checkNames(
      where,
      fields,
      listOf(where, definition.bulk.update, "bulk.update"),
      "a bulk update",
      (field) =>
        field.readOnly === true
          ? "is read-only"
          : field.kind === "code"
            ? "is a code, unique to each record"
            : null
    );
    for (const name of definition.bulk.update ?? []) {
      if (unique.has(name))
        fail(where, `a bulk update: "${name}" is unique to each record`);
    }
  }
  if (definition.permissions !== undefined) {
    const { read, write, remove } = definition.permissions;
    if (
      !isText(read) ||
      !isText(write) ||
      (remove !== undefined && !isText(remove))
    )
      fail(where, "permissions name a read and a write key (and a remove key)");
  }
};

/**
 * Each bond field against the bond column `@handijitcom/data` keeps (data contract §2.1): a
 * document's field, one nullable synced column that is empty until it is written and that the
 * store's `link` writes alone (no search text, key, E.164 or sort column moves with it).
 */
const checkBonds = (where: string, definition: RecordDefinition): void => {
  // The prefix only names a reference's table; a column's count does not depend on it.
  const columns = recordColumns(definition, "x_");
  for (const [name, field] of Object.entries(definition.fields)) {
    if (field.bond !== true) continue;
    const at = `the bond "${name}"`;
    if (definition.class !== "document")
      fail(where, `${at}: only a document's field is a bond`);
    if (name === definition.final) fail(where, `${at} is the final field`);
    if (
      field.required === true ||
      field.default !== undefined ||
      field.kind === "boolean"
    )
      fail(
        where,
        `${at} is empty until it is written: not required, no default, not a boolean`
      );
    if (field.local === true) fail(where, `${at} is synced, never local`);
    if (field.search === true) fail(where, `${at} cannot be searched`);
    if (columns.filter((column) => column.field === name).length > 1)
      fail(
        where,
        `${at} is one column: not a code, a phone or a text the list orders by`
      );
  }
};

/** Each `visibleWhen` against the field it asks: one of the record, always asked itself. */
const checkConditions = (where: string, definition: RecordDefinition): void => {
  const fields = definition.fields as FieldMap;
  for (const [name, field] of Object.entries(fields)) {
    const { visibleWhen, bond } = field;
    if (visibleWhen === undefined) continue;
    const at = `visibleWhen of "${name}"`;
    const control = own(fields, visibleWhen.field);
    const isNumber = control?.kind === "number" || control?.kind === "integer";
    if (
      control === undefined ||
      (control.kind !== "choice" && control.kind !== "boolean" && !isNumber)
    )
      return fail(
        where,
        `${at} names a choice, a boolean or a number field of the record`
      );
    if (control.visibleWhen !== undefined)
      fail(where, `${at} names a field that is always asked`);
    if (field.kind === "code" && field.sequence !== undefined)
      fail(where, `${at}: a code the program numbers is always asked`);
    if (control.readOnly === true || control.bond === true || bond === true)
      fail(where, `${at}: neither field may be read-only or a bond`);
    if (name === definition.title || name === definition.final)
      fail(where, `${at}: the title and the final field are always asked`);
    const values: readonly unknown[] = Array.isArray(visibleWhen.is)
      ? visibleWhen.is
      : [visibleWhen.is];
    const options: readonly unknown[] =
      control.kind === "choice"
        ? control.options.map(({ value }) => value)
        : [true, false];
    const canHave = (value: unknown): boolean =>
      isNumber ? Number.isSafeInteger(value) : options.includes(value);
    if (values.length === 0 || !values.every(canHave))
      fail(where, `${at} asks for a value "${visibleWhen.field}" can have`);
  }
};

/** An amount whose currency the record chooses names the field that chooses it. */
const checkCurrencies = (where: string, definition: RecordDefinition): void => {
  const fields = definition.fields as FieldMap;
  for (const [name, field] of Object.entries(fields)) {
    if (field.kind !== "number" || typeof field.currency !== "object") continue;
    const chooser = own(fields, field.currency.field);
    if (chooser?.kind !== "choice" && chooser?.kind !== "text")
      fail(
        where,
        `the currency of "${name}" names a choice or a text field of the record`
      );
  }
};

/**
 * Checks and freezes a record's declaration (HIZLI_URETIM §3.3): the id, module, class, terms
 * and channel; each field's kind and options (a scale of the data contract, choices without
 * repeats, a search only over text kinds, a default the field accepts);
 * the title, children, unique groups, list columns, default order, filters, import, export,
 * print, bulk actions and permissions against the fields; each bond against its
 * column (`checkBonds`). A declaration that
 * breaks a rule throws `TypeError` naming it, so a typo fails when the engine loads.
 */
const defineRecord = <const F extends FieldMap>(
  definition: RecordDefinition<F>
): Readonly<RecordDefinition<F>> => {
  const where = JSON.stringify(definition?.id);
  if (typeof definition !== "object" || definition === null)
    fail(where, "a record is declared by an object");
  const record = definition as unknown as RecordDefinition;
  if (!matches(RECORD_ID, record.id))
    fail(
      where,
      'an id is lower-case letters, digits and _ (like "product"), at most 41 characters'
    );
  if (!matches(PART_ID, record.module))
    fail(where, "a record belongs to a module (lower-case letters, digits, -)");
  if (record.class !== "main" && record.class !== "document")
    fail(where, "a record's class is main or document");
  if (record.channel !== undefined && !matches(CHANNEL_BASE, record.channel))
    fail(
      where,
      'a channel base is lower-case letters, digits and -, or two such parts joined by one dot (like "party.account")'
    );
  if (
    typeof record.terms !== "object" ||
    record.terms === null ||
    !isText(record.terms.one) ||
    !isText(record.terms.many)
  )
    fail(where, "a record names its term keys for one and for many");
  if (
    typeof record.fields !== "object" ||
    record.fields === null ||
    Object.keys(record.fields).length === 0
  )
    fail(where, "a record needs at least one field");
  for (const [name, field] of Object.entries(record.fields))
    checkField(where, name, field);
  const names = new Set(Object.keys(record.fields));
  for (const name of names) {
    for (const suffix of ["_key", "_e164", "_sort"]) {
      if (name.endsWith(suffix) && names.has(name.slice(0, -suffix.length)))
        fail(where, `the field "${name}" would share a column of another`);
    }
  }
  if (!names.has(record.title)) fail(where, "the title names no field");
  if (record.class === "document") {
    if (record.final === undefined || !names.has(record.final))
      fail(where, "a document names the field that makes it final");
  } else if (record.final !== undefined) {
    fail(where, "only a document has a final field");
  }
  for (const child of listOf(where, record.children, "children")) {
    if (
      !matches(RECORD_ID, child.record) ||
      !matches(FIELD_NAME, child.via) ||
      !isTextRef(child.label)
    )
      fail(where, "a child names its record, its reference field and a label");
  }
  if (record.rules !== undefined && typeof record.rules !== "function")
    fail(where, "rules is a function");
  if (record.sample !== undefined && typeof record.sample !== "function")
    fail(where, "sample is a function");
  checkList(where, record);
  checkBonds(where, record);
  checkConditions(where, record);
  checkCurrencies(where, record);
  checkActions(where, record);
  return Object.freeze({ ...definition });
};

/** A record's channel base: its `channel`, or its id with `-` for `_`. */
const channelBase = (
  definition: Pick<RecordDefinition, "id" | "channel">
): string => definition.channel ?? definition.id.replaceAll("_", "-");

export { channelBase, defineRecord };
