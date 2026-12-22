import type { FieldMap } from "../../types/records";
import type { StoredValue } from "./record-values";

/** The row a new record will be, for its `rules`: every field, no id or version yet. */
const draftRow = (
  fields: FieldMap,
  values: Readonly<Record<string, StoredValue>>
): Record<string, unknown> => {
  const row: Record<string, unknown> = {
    id: "",
    version: 0,
    created_at: "",
    updated_at: "",
    deleted_at: null,
  };
  for (const [name, field] of Object.entries(fields))
    // Own values only: `constructor` must not find Object's member.
    row[name] =
      (Object.hasOwn(values, name) ? values[name] : null) ??
      (field.kind === "boolean"
        ? false
        : field.kind === "ref-list" || field.kind === "rows"
          ? []
          : null);
  return row;
};

export { draftRow };
