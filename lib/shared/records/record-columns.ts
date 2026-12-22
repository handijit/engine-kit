import type { ColumnSpec } from "@handijitcom/data";

import type { FieldDef, FieldMap, RecordDefinition } from "../../types/records";

/**
 * What a column of a record's table holds: a field's value, the folded key of a code field
 * (`<field>_key`, data contract §8.4), the E.164 form of a phone (`<field>_e164`, §8.2) or the
 * Turkish sort key of a sortable text (`<field>_sort`, §8.3).
 */
type RecordColumnRole = "value" | "key" | "e164" | "sort";

/** One column of a record's table besides the common ones and `search`. */
type RecordColumn = {
  readonly name: string;
  /** The field it comes from. */
  readonly field: string;
  readonly role: RecordColumnRole;
  readonly spec: ColumnSpec;
};

/** The kinds kept as text whose list order is their Turkish sort key. */
const SORT_KEYED: ReadonlySet<string> = new Set(["text", "code"]);

/** Whether a field of this kind can order a list (a reference's id orders nothing). */
const isSortableKind = (field: FieldDef): boolean =>
  field.kind !== "ref" && field.kind !== "ref-list" && field.kind !== "rows";

/** The fields a list may be ordered by: its sortable columns and its default order. */
const sortFields = (definition: RecordDefinition): ReadonlySet<string> => {
  const fields = new Set<string>([definition.list.defaultSort.field]);
  for (const column of definition.list.columns) {
    const field = definition.fields[column.field] as FieldDef;
    if (column.sortable !== false && isSortableKind(field))
      fields.add(column.field);
  }
  return fields;
};

/** Whether every row has a value: a required field another one never hides. */
const isAlwaysFilled = (field: FieldDef): boolean =>
  field.required === true && field.visibleWhen === undefined;

/** The SQL type and scale of a field's value column. */
const valueSpec = (field: FieldDef, table: string | null): ColumnSpec => {
  const base: ColumnSpec =
    field.kind === "number"
      ? { type: "integer", scale: field.scale }
      : field.kind === "integer"
        ? { type: "integer" }
        : field.kind === "boolean"
          ? { type: "boolean" }
          : field.kind === "date"
            ? { type: "date" }
            : field.kind === "instant"
              ? { type: "instant" }
              : field.kind === "time-of-day"
                ? { type: "time-of-day" }
                : field.kind === "wall-time"
                  ? { type: "wall-time" }
                  : field.kind === "ref"
                    ? { type: "id", references: table as string }
                    : field.kind === "ref-list" || field.kind === "rows"
                      ? { type: "json" }
                      : { type: "text" };
  return {
    ...base,
    ...(isAlwaysFilled(field) || field.kind === "boolean"
      ? {}
      : { nullable: true }),
    ...(field.local === true ? { local: true } : {}),
    ...(field.bond === true ? { link: true } : {}),
    ...(field.specName === undefined ? {} : { specName: field.specName }),
  };
};

/** The table a reference field points at: another record's of the engine, or its own `table`. */
const refTable = (field: FieldDef, prefix: string): string | null =>
  field.kind === "ref" || field.kind === "ref-list"
    ? (field.table ?? `${prefix}${field.record}`)
    : null;

/** The table of a record: the engine's prefix and the record's id (`stocksales_product`). */
const recordTableName = (
  definition: Pick<RecordDefinition, "id">,
  prefix: string
): string => `${prefix}${definition.id}`;

/**
 * Every column of a record's table besides the common ones and `search`, in field order: each
 * field's value column, then the key, E.164 or sort column it has.
 */
const recordColumns = <F extends FieldMap>(
  definition: RecordDefinition<F>,
  prefix: string
): readonly RecordColumn[] => {
  const sorted = sortFields(definition as unknown as RecordDefinition);
  const columns: RecordColumn[] = [];
  for (const [name, field] of Object.entries(definition.fields)) {
    columns.push({
      name,
      field: name,
      role: "value",
      spec: valueSpec(field, refTable(field, prefix)),
    });
    if (field.kind === "code")
      columns.push({
        name: `${name}_key`,
        field: name,
        role: "key",
        spec: {
          type: "text",
          businessKey: name,
          ...(isAlwaysFilled(field) ? {} : { nullable: true }),
        },
      });
    if (field.kind === "phone")
      columns.push({
        name: `${name}_e164`,
        field: name,
        role: "e164",
        spec: {
          type: "text",
          nullable: true,
          ...(field.local === true ? { local: true } : {}),
        },
      });
    if (SORT_KEYED.has(field.kind) && sorted.has(name))
      columns.push({
        name: `${name}_sort`,
        field: name,
        role: "sort",
        spec: {
          type: "text",
          nullable: true,
          ...(field.local === true ? { local: true } : {}),
        },
      });
  }
  return columns;
};

/** The column a list orders a field by: its sort key for a text or a code, itself otherwise. */
const sortColumn = (definition: RecordDefinition, field: string): string =>
  SORT_KEYED.has((definition.fields[field] as FieldDef).kind)
    ? `${field}_sort`
    : field;

export type { RecordColumn, RecordColumnRole };
export {
  isSortableKind,
  recordColumns,
  recordTableName,
  refTable,
  sortColumn,
  sortFields,
};
