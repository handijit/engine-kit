import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";

import type { FieldMap, RecordDefinition } from "../../types/records";
import { recordColumns, recordTableName } from "./record-columns";

/**
 * A record's table declaration for `@handijitcom/data` (`defineTable`): the engine's prefix and
 * the record's id as its name, its class, a column for each field with its type, scale,
 * reference, sensitivity, local and bond flags, the folded key of each code (a business key), the
 * E.164 form of each phone and the sort key of each sortable text, the searched fields and a
 * document's final field. What the store, the undo stack, the sync and the contract gate read.
 */
const recordTable = <F extends FieldMap>(
  definition: RecordDefinition<F>,
  prefix: string
): TableDefinition => {
  const columns: Record<string, ColumnSpec> = {};
  for (const column of recordColumns(definition, prefix))
    columns[column.name] = column.spec;
  const search = Object.entries(definition.fields)
    .filter(([, field]) => field.search === true)
    .map(([name]) => name);
  return defineTable({
    name: recordTableName(definition, prefix),
    prefix,
    class: definition.class,
    columns,
    ...(search.length === 0 ? {} : { search }),
    ...(definition.final === undefined ? {} : { final: definition.final }),
    description: `The ${definition.id.replaceAll("_", " ")} records (defineRecord).`,
  });
};

export { recordTable };
