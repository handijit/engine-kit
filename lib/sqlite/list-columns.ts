import type { DataContext } from "@handijitcom/data/sqlite";
import type {
  RecordService,
  RecordServiceQuery,
  RecordServiceRow,
} from "@handijitcom/engine-kit";

/** What a list says of one of its rows beside the record itself. */
type ListColumnRow = Readonly<Record<string, unknown>> & {
  /** The row it is said of (`ListColumns.of`). */
  readonly id: string;
};

/** Reads the columns of a page's rows, asked once with their ids as a JSON list. */
type ListColumnReader = (ids: string) => readonly ListColumnRow[];

/** The columns a list has beside its record (`withColumns`). */
type ListColumns = {
  /** Their fields, each one of the record's definition; a row nothing is read for has null. */
  readonly columns: readonly string[];
  readonly read: ListColumnReader;
  /** What `read` is asked by; default the row's id. A room's row asks by its booking. */
  readonly of?: (row: RecordServiceRow) => unknown;
  /** The columns the record's own list orders by, over every row (`TableViewSpec.sorts`). */
  readonly sorted?: readonly string[];
};

/** How many names a cell of work done says before it counts the rest. */
const WORK_NAMES = 3;

/**
 * "Kesim, Fön, Boya +2": what was done, in one line. `names` is a list or an SQL
 * `json_group_array`; a name said twice stands once, an empty one not at all.
 */
const workText = (
  names: string | readonly (string | null)[] | null | undefined,
  most = WORK_NAMES
): string => {
  const given = (
    typeof names === "string" ? JSON.parse(names) : (names ?? [])
  ) as readonly (string | null)[];
  const all = [
    ...new Set(given.map((name) => (name ?? "").trim()).filter(Boolean)),
  ];
  const rest = all.length - most;
  return `${all.slice(0, most).join(", ")}${rest > 0 ? ` +${String(rest)}` : ""}`;
};

/**
 * A reader over one query: `?1` is the page's ids
 * (`WHERE w.client_id IN (SELECT value FROM json_each(?1)) GROUP BY w.client_id`), `id` the row
 * each answer is of. `shown` gives the columns the program words itself (`workText`).
 */
const columnReader =
  (
    { db }: Pick<DataContext, "db">,
    sql: string | (() => string),
    shown: (
      row: ListColumnRow
    ) => Readonly<Record<string, unknown>> = () => ({})
  ): ListColumnReader =>
  (ids) =>
    (
      db
        .prepare(typeof sql === "string" ? sql : sql())
        .all(ids) as ListColumnRow[]
    ).map((row) => ({ ...row, ...shown(row) }));

/**
 * A record whose rows say more than the record holds (a customer's last work and what is left to
 * pay). The more is read once for the page that is drawn, never for each row and never for the
 * whole table, in the list, the card and every page of an export alike.
 *
 * An added column is known only for its page, so a list is not ordered by it: asking to is a
 * `TypeError`, never one page put in order as if it were all of them. Give the column
 * `sortable: false` in the definition, or order by it in the record's own list and name it in
 * `sorted`.
 */
const withColumns = <Service extends Pick<RecordService, "get" | "list">>(
  record: Service,
  { columns, of = ({ id }) => id, read, sorted = [] }: ListColumns
): Service => {
  const none = Object.fromEntries(columns.map((name) => [name, null]));
  const told = (rows: readonly RecordServiceRow[]): RecordServiceRow[] => {
    const ids = [...new Set(rows.map(of))].filter(
      (id) => id !== null && id !== undefined
    );
    const more = new Map<unknown, Readonly<Record<string, unknown>>>(
      ids.length === 0
        ? []
        : read(JSON.stringify(ids)).map((row) => [
            row.id,
            // Only what it is asked for: a query's helper column stays out of the record.
            Object.fromEntries(
              columns.map((name) => [name, row[name] ?? null])
            ),
          ])
    );
    return rows.map((row) => ({ ...row, ...(more.get(of(row)) ?? none) }));
  };
  return {
    ...record,
    list: (query: RecordServiceQuery) => {
      const { field } = query.sort;
      if (columns.includes(field) && !sorted.includes(field))
        throw new TypeError(
          `withColumns: "${field}" is read for the page alone, the list cannot be ordered by it; give its column \`sortable: false\` or order by it in the record's own list and name it in \`sorted\``
        );
      const page = record.list(query);
      return { ...page, rows: told(page.rows) };
    },
    get: (id: string) => {
      const row = record.get(id);
      return row === null ? null : (told([row])[0] as RecordServiceRow);
    },
  };
};

export type { ListColumnReader, ListColumnRow, ListColumns };
export { columnReader, withColumns, workText };
