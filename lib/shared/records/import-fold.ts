import { uniqueKey } from "@handijitcom/data";

import type { RecordDefinition } from "../../types/records";

/**
 * The form an import compares a field's texts in: the definition's own (`import.fold`: a plate
 * without its spaces) folded as a unique key, or the unique key alone.
 */
const importFold = (
  record: RecordDefinition,
  field: string
): { readonly isOwn: boolean; readonly of: (value: unknown) => string } => {
  const fold =
    record.import === false || record.import === undefined
      ? undefined
      : record.import.fold?.[field];
  return {
    isOwn: fold !== undefined,
    of: (value) => {
      const text = String(value);
      return uniqueKey(fold === undefined ? text : fold(text));
    },
  };
};

/** The ids of the live records by a field's folded text, read once for a run of an import. */
type FoldIndex = {
  readonly find: (field: string, value: unknown) => readonly string[];
  /** Forgets what was read: the next run reads the records as they are then. */
  readonly reset: () => void;
};

/** An index over every record, for a comparison no column or search of the owner's answers. */
const createFoldIndex = (
  record: RecordDefinition,
  read: (field: string) => Iterable<{ readonly id: string; value: unknown }>
): FoldIndex => {
  const fields = new Map<string, Map<string, string[]>>();
  const indexOf = (field: string): Map<string, string[]> => {
    const known = fields.get(field);
    if (known !== undefined) return known;
    const index = new Map<string, string[]>();
    const { of } = importFold(record, field);
    for (const { id, value } of read(field)) {
      if (value === null || value === undefined) continue;
      const key = of(value);
      const ids = index.get(key);
      if (ids === undefined) index.set(key, [id]);
      else ids.push(id);
    }
    fields.set(field, index);
    return index;
  };
  return {
    find: (field, value) =>
      indexOf(field).get(importFold(record, field).of(value)) ?? [],
    reset: () => fields.clear(),
  };
};

export type { FoldIndex };
export { createFoldIndex, importFold };
