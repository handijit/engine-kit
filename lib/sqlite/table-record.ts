import { uniqueKey } from "@handijitcom/data";
import type { Row, TableDefinition } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type {
  FilterValue,
  RecordService,
  RecordServiceQuery,
  RecordServiceRow,
} from "@handijitcom/engine-kit";

import { allOf, flagClause, readPage, readTotals, searchClause } from "./read";
import type { Clause } from "./read";
import { fieldOf } from "./values";

/** A filter's column, or its clause. */
type TableFilters = Readonly<
  Record<string, string | ((value: FilterValue) => Clause)>
>;

/** How a record's rows are read from a table (`t`). */
type TableViewSpec = {
  /** The table, an engine's own (`schema.table.client`) or a package's. */
  readonly table: TableDefinition;
  /** The record's fields as columns, beside the common ones; a function is asked at every read. */
  readonly select: string | (() => string);
  /** Joins after `<table> t`. */
  readonly joins?: string;
  /** What every row of the record passes. */
  readonly where?: string;
  /** The fields kept as 0 and 1 that are read as yes and no. */
  readonly booleans?: readonly string[];
  /** The fields read beside the row (its child rows). */
  readonly read?: (row: RecordServiceRow) => Readonly<Record<string, unknown>>;
  readonly sorts?: Readonly<Record<string, string>>;
  /** 2.32: the numbers of the definition's `list.totals`, each as SQL over the row. */
  readonly totals?: Readonly<Record<string, string>>;
  readonly filters?: TableFilters;
  /** The folded search column. Default `t.search`. */
  readonly search?: string;
  /** The order after the one asked for. Default `t.name_sort`. */
  readonly name?: string;
  /** The folded, indexed columns an import finds a field's value in (`{ code: "code_key" }`). */
  readonly keys?: Readonly<Record<string, string>>;
};

/** A save as a table record's own part sees it. */
type TableChange = {
  /** A field after the save: the value given, else the stored one, else null. */
  readonly value: (field: string) => unknown;
  readonly previous: RecordServiceRow | null;
};

/** The same, written from its form. */
type TableRecordSpec = TableViewSpec & {
  /** The row's columns after a save. */
  readonly write: (change: TableChange) => Row;
  /** Writes what stands beside the row, in the save's transaction. */
  readonly saved?: (id: string, change: TableChange) => void;
  /** Throws when the record is in use. */
  readonly canRemove?: (row: RecordServiceRow) => void;
  /** What goes with the row, in the removal's transaction. */
  readonly removed?: (row: RecordServiceRow) => void;
};

type TableView = Required<
  Pick<RecordService, "find" | "get" | "list" | "pageSize">
> &
  Pick<RecordService, "totals">;

/**
 * An order with the direction asked for on its first term, a comma inside brackets not taken for
 * its end. A term that says its own direction (the newest first) keeps it.
 */
const directed = (order: string, direction: "ASC" | "DESC"): string => {
  let depth = 0;
  let end = 0;
  for (; end < order.length; end += 1) {
    const letter = order[end];
    if (letter === "(") depth += 1;
    else if (letter === ")") depth -= 1;
    else if (letter === "," && depth === 0) break;
  }
  const first = order.slice(0, end).trimEnd();
  return /\s(?:asc|desc)(?:\s+nulls\s+(?:first|last))?$/i.test(first)
    ? order
    : `${first} ${direction}${order.slice(end)}`;
};

/**
 * An export's page. Each page sorts the whole list again, so it is as large as a caller can still
 * ask for by its ids (`IN (?, …)`: SQLite binds 32 766 at most).
 */
const PAGE_SIZE = 30_000;

/**
 * A page up to this long is found by its ids first, and its columns are worked out for its own rows
 * alone: SQLite works out every column of every row found before it sorts them. A longer one (an
 * export's) shows most of what is found, so finding it first only adds a read.
 */
const SHORT_PAGE = 1_000;

/** The parts of a SELECT's columns: at its commas, those inside brackets and quotes not taken. */
const columnsOf = (select: string): string[] => {
  const columns: string[] = [];
  let depth = 0;
  let start = 0;
  // A quote, a comment, a bracket or a comma; a quote or a comment is passed as a whole.
  for (const { 0: found, index } of select.matchAll(
    /'[^']*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/|[(),]/g
  )) {
    if (found === "(") depth += 1;
    else if (found === ")") depth -= 1;
    else if (found === "," && depth === 0) {
      columns.push(select.slice(start, index));
      start = index + 1;
    }
  }
  return [...columns, select.slice(start)];
};

/**
 * The columns of `select` that a WHERE or an ORDER BY calls by their own name (`state = ?`, where
 * `t.state` is the table's): a page found by its ids has to work these out too. A column whose
 * name is not read is taken for one of them.
 */
const namedIn = (select: string, sql: string): string[] =>
  columnsOf(select).filter((column) => {
    const [, name] = /(?:^|[\s.])"?(\w+)"?\s*$/.exec(column) ?? [];
    return (
      name === undefined ||
      new RegExp(`(?<![\\w.])"?${name}(?!\\w)`, "i").test(sql)
    );
  });

/** A record's list, card and import search over one table, for a record written elsewhere. */
const tableView = (
  { db }: Pick<DataContext, "db">,
  {
    table,
    select,
    joins = "",
    where = "",
    booleans = [],
    read = () => ({}),
    sorts = {},
    totals,
    filters = {},
    name = "t.name_sort",
    search: searched = "t.search",
    keys = {},
  }: TableViewSpec
): TableView => {
  const from = `${table.name} t ${joins}`;
  const columns = (): string =>
    `t.id AS id, t.version AS version, t.created_at AS created_at, t.updated_at AS updated_at, t.deleted_at AS deleted_at, ${typeof select === "string" ? select : select()}`;
  const live = allOf([
    { sql: "t.deleted_at IS NULL", params: [] },
    { sql: where, params: [] },
  ]);
  const asRow = (raw: RecordServiceRow): RecordServiceRow => {
    const row = {
      ...raw,
      ...Object.fromEntries(booleans.map((field) => [field, raw[field] === 1])),
    };
    return { ...row, ...read(row) };
  };
  const found = ({
    filters: asked,
    search,
  }: Pick<RecordServiceQuery, "filters" | "search">): Clause =>
    allOf([
      live,
      searchClause(searched, search),
      ...Object.entries(asked).map(([id, value]) => {
        const filter = filters[id] as TableFilters[string];
        return typeof filter === "string"
          ? flagClause(filter, value)
          : filter(value);
      }),
    ]);
  return {
    ...(totals === undefined
      ? {}
      : {
          totals: (query) => {
            const { params, sql } = found(query);
            return readTotals(db, `${from} WHERE ${sql}`, params, totals);
          },
        }),
    pageSize: PAGE_SIZE,
    list: ({ search, filters: asked, sort, offset, limit, countLimit }) => {
      const direction = sort.direction === "desc" ? "DESC" : "ASC";
      const sorted = sorts[sort.field];
      const query: Omit<Parameters<typeof readPage>[1], "select"> = {
        from,
        where: found({ search, filters: asked }),
        orderBy:
          sorted === undefined
            ? `${directed(name, direction)}, t.id`
            : `${sorted} ${direction}, ${name}, t.id`,
        offset,
        limit,
        ...(countLimit === undefined ? {} : { countLimit }),
      };
      const select = columns();
      if (limit <= SHORT_PAGE) {
        const page = readPage<{ page_id: string }>(db, {
          ...query,
          select: [
            "t.id AS page_id",
            ...namedIn(select, `${query.where.sql} ${query.orderBy}`),
          ].join(", "),
        });
        const places = new Map(
          page.rows.map(({ page_id: id }, at) => [id, at])
        );
        const shown =
          places.size === 0
            ? []
            : (db
                .prepare(
                  `SELECT ${select} FROM ${from} WHERE t.id IN (SELECT value FROM json_each(?))`
                )
                .all(JSON.stringify([...places.keys()])) as RecordServiceRow[]);
        // A join that repeats a row is not told apart by its ids: such a page is read as it is.
        if (places.size === page.rows.length && places.size === shown.length) {
          const rows: RecordServiceRow[] = [];
          for (const raw of shown)
            rows[places.get(raw.id) as number] = asRow(raw);
          return { ...page, rows };
        }
      }
      const page = readPage<RecordServiceRow>(db, { ...query, select });
      return { ...page, rows: page.rows.map(asRow) };
    },
    get: (id) => {
      const raw = db
        .prepare(
          `SELECT ${columns()} FROM ${from} WHERE ${live.sql} AND t.id = ?`
        )
        .get(id) as RecordServiceRow | undefined;
      return raw === undefined ? null : asRow(raw);
    },
    find: (field, value) =>
      keys[field] === undefined
        ? undefined
        : (
            db
              .prepare(
                `SELECT t.id AS id FROM ${from} WHERE ${live.sql} AND t.${keys[field]} = ?`
              )
              .all(uniqueKey(value)) as { id: string }[]
          ).map(({ id }) => id),
  };
};

/**
 * The record service (`serviceRecordOps`) of an engine's own table: its list, card, save, removal
 * and restore, from the SQL of its fields and the row a save writes.
 */
const tableRecord = (
  data: DataContext,
  {
    write,
    saved = () => undefined,
    canRemove = () => undefined,
    removed = () => undefined,
    ...view
  }: TableRecordSpec
): Required<Omit<RecordService, "asks" | "totals" | "undoInsert">> &
  Pick<RecordService, "totals"> => {
  const store = createStore(data, view.table);
  const seen = tableView(data, view);
  return {
    ...seen,
    save: ({ id, version, values }, previous) => {
      const change = { value: fieldOf(values, previous), previous };
      const row = write(change);
      const savedId = (
        id === null
          ? store.insert(row)
          : store.update(id, version as number, row)
      ).id as string;
      saved(savedId, change);
      return savedId;
    },
    remove: ({ id, version }, previous) => {
      canRemove(previous);
      store.remove(id, version);
      removed(previous);
    },
    restore: ({ id, version }) => {
      store.restore(id, version);
      return seen.get(id) as RecordServiceRow;
    },
  };
};

/**
 * Makes a record's child rows those given and answers their ids in order: a row whose `keys` are
 * kept keeps its id (a step an appointment refers to), the others are added and removed.
 */
const replaceChildren = (
  data: DataContext,
  table: TableDefinition,
  parent: Readonly<Record<string, string>>,
  keys: readonly string[],
  rows: readonly Row[]
): string[] => {
  const store = createStore(data, table);
  const keyOf = (row: Row): string =>
    keys.map((name) => String(row[name])).join("\u0000");
  const stored = new Map(
    store
      .list({
        where: Object.keys(parent)
          .map((column) => `${column} = ?`)
          .join(" AND "),
        params: Object.values(parent),
      })
      .map((row) => [keyOf(row), row])
  );
  const wanted = new Set(rows.map(keyOf));
  for (const [key, row] of stored)
    if (!wanted.has(key)) store.remove(row.id as string, row.version as number);
  return rows.map((row) => {
    const kept = stored.get(keyOf(row));
    return (
      kept === undefined
        ? store.insert({ ...row, ...parent })
        : store.update(kept.id as string, kept.version as number, row)
    ).id as string;
  });
};

export type { TableChange, TableRecordSpec, TableView, TableViewSpec };
export { replaceChildren, tableRecord, tableView };
