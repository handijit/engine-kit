import type { TableDefinition, TableRegistry } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";

/** What `auditSampleRemoval` clears and what it is told of the engine's own tables. */
type SampleRemovalAuditOptions = {
  readonly data: DataContext;
  /** Every table of the program's chain (`moduleTables`). */
  readonly registry: TableRegistry;
  /** Clears the sample: the engine's own `sample.clear`. */
  readonly clear: () => unknown;
  /**
   * The engine's records that stand without the amounts written for them (a customer, a staff
   * member): what the sample sold them goes, they stay. The shared packages' are known.
   */
  readonly holders?: Iterable<string>;
  /** Links ("table.column") of rows that may go though the record they name stays. */
  readonly apart?: Iterable<string>;
  /** Columns ("table.column") that only tell where a row came from (`SampleKeepOptions.loose`). */
  readonly loose?: Iterable<string>;
};

/** The shared packages' people, places and lists: amounts are written for them, none is their part. */
const HOLDERS: readonly string[] = [
  "asset_object",
  "asset_type",
  "billingschedule_late_rule",
  "billingschedule_revenue_item",
  "commercialdocument_series",
  "commission_plan",
  "commission_plan_revision",
  "commission_rule",
  "dynamicform_revision",
  "dynamicform_template",
  "employee_department",
  "employee_staff",
  "party_account",
  "party_contact",
  "party_group",
  "pricing_tariff",
  "product_group",
  "product_price_list",
  "product_product",
  "product_product_unit",
  "product_unit",
  "product_variant",
  "promotion_rule",
  "scheduling_resource",
  "stock_location",
  "stock_lot",
  "stock_reason",
  "stock_serial",
  "stock_warehouse",
  "treasury_account",
  "treasury_category",
  "treasury_cost_center",
  "treasury_project",
  "treasury_session",
  "workorder_type",
];
const LOOSE: readonly string[] = [
  "stock_movement.source_id",
  "stock_movement.source_line_id",
];

/** What the shared packages work out from their movements: the rows that differ from them. */
const TOTALS: readonly {
  readonly table: string;
  readonly from: string;
  readonly sql: string;
}[] = [
  {
    table: "party_balance",
    from: "party_movement",
    sql: `SELECT account_id AS id FROM (
        SELECT account_id, debit, credit FROM party_balance
        UNION ALL SELECT account_id, CASE side WHEN 'debit' THEN -amount ELSE 0 END,
          CASE side WHEN 'credit' THEN -amount ELSE 0 END FROM party_movement)
      GROUP BY account_id HAVING SUM(debit) <> 0 OR SUM(credit) <> 0`,
  },
  {
    table: "party_open_item",
    from: "party_movement",
    sql: `SELECT o.movement_id AS id FROM party_open_item o LEFT JOIN party_movement m ON m.id = o.movement_id
      WHERE o.open_amount IS NOT m.amount - (SELECT COALESCE(SUM(a.amount), 0) FROM party_allocation a
        WHERE (a.debit_id = m.id OR a.credit_id = m.id) AND a.reversal_of IS NULL AND a.reversed_by IS NULL)`,
  },
  {
    table: "treasury_balance",
    from: "treasury_movement",
    sql: `SELECT account_id AS id FROM (
        SELECT account_id, balance FROM treasury_balance
        UNION ALL SELECT account_id, -amount FROM treasury_movement)
      GROUP BY account_id HAVING SUM(balance) <> 0`,
  },
  {
    table: "stock_balance",
    from: "stock_movement",
    sql: `SELECT variant_id AS id FROM (
        SELECT variant_id, warehouse_id, quantity FROM stock_balance
        UNION ALL SELECT variant_id, warehouse_id, -direction * quantity FROM stock_movement)
      GROUP BY variant_id, warehouse_id HAVING SUM(quantity) <> 0`,
  },
];

const NAMES_A_ROW = /_(?:id|ref)$/u;
const TEXTS: ReadonlySet<string> = new Set(["hash", "id", "json", "text"]);

type Row = Readonly<Record<string, unknown>>;
type Kept = { readonly table: string; readonly row: Row };

/** The texts of a column's value: every one in a JSON column. */
const textsOf = (value: unknown, isJson: boolean): string[] => {
  if (typeof value !== "string") return [];
  if (!isJson) return [value];
  const texts: string[] = [];
  JSON.parse(value, (_key, item: unknown) => {
    if (typeof item === "string") texts.push(item);
    return item;
  });
  return texts;
};

/**
 * Clears the sample and finds what that broke, a sentence each; empty when nothing did (2.17.1).
 * Four things go wrong without a word when an engine leaves a table out of `keep.parts`: a row that
 * stays names one that went; a record that stays lost amounts written for it (a sale its payment);
 * a balance is not its movements' any more; a full-text index keeps the words of what went. Call it on a file where the business has used the sample.
 */
const auditSampleRemoval = ({
  data: { db },
  registry,
  clear,
  holders = [],
  apart = [],
  loose = [],
}: SampleRemovalAuditOptions): readonly string[] => {
  const found = db
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
    .all() as { name: string }[];
  const present = new Set(found.map(({ name }) => name));
  // data's own tables (journal, marks, tombstones) name rows that went on purpose.
  const tables = registry
    .list()
    .filter(({ name }) => !name.startsWith("data_") && present.has(name));
  const isLoose = new Set([...LOOSE, ...loose]);
  const isApart = new Set(apart);
  const holds = new Set([...HOLDERS, ...holders]);
  const keyOf = ({ key }: TableDefinition): string => key[0] as string;
  // A number ("1") would be found in every name that is one: a search row's key names nothing.
  const isRecord = (table: TableDefinition): boolean =>
    table.class !== "derived" &&
    table.columns[keyOf(table)]?.type !== "integer";
  const linksOf = (
    { columns, key, name }: TableDefinition,
    isNaming: boolean
  ): { column: string; isJson: boolean }[] =>
    Object.entries(columns)
      .filter(
        ([column, { references, type }]) =>
          TEXTS.has(type) &&
          !(key.length === 1 && key[0] === column) &&
          !isLoose.has(`${name}.${column}`) &&
          (!isNaming ||
            type === "id" ||
            references !== undefined ||
            NAMES_A_ROW.test(column))
      )
      .map(([column, { type }]) => ({ column, isJson: type === "json" }));
  const rowsOf = (name: string): Row[] =>
    db.prepare(`SELECT * FROM "${name}"`).all() as Row[];
  const marked = new Map<string, Set<string>>();
  for (const { name, id } of db
    .prepare("SELECT table_name AS name, row_id AS id FROM data_sample")
    .all() as { name: string; id: string }[])
    marked.set(name, (marked.get(name) ?? new Set()).add(id));
  const before = new Map<string, Kept>();
  for (const table of tables) {
    const ids = marked.get(table.name);
    if (ids === undefined || !isRecord(table)) continue;
    for (const row of rowsOf(table.name)) {
      const id = String(row[keyOf(table)]);
      if (ids.has(id)) before.set(id, { table: table.name, row });
    }
  }

  clear();

  const now = new Map(tables.map((table) => [table.name, rowsOf(table.name)]));
  const stays = new Set<string>();
  for (const table of tables)
    for (const row of now.get(table.name) as Row[])
      if (isRecord(table)) stays.add(String(row[keyOf(table)]));
  const counts = new Map<string, number>();
  const find = (sentence: string): void => {
    counts.set(sentence, (counts.get(sentence) ?? 0) + 1);
  };
  for (const table of tables) {
    const links = linksOf(table, false);
    for (const row of now.get(table.name) as Row[])
      for (const { column, isJson } of links)
        for (const id of textsOf(row[column], isJson)) {
          const gone = stays.has(id) ? undefined : before.get(id);
          if (gone !== undefined)
            find(`${table.name}.${column} names a ${gone.table} that went`);
        }
  }
  for (const table of tables) {
    const isAmount = Object.values(table.columns).some(
      ({ scale }) => scale !== undefined
    );
    if (!isAmount) continue;
    const links = linksOf(table, true);
    for (const [id, { row, table: name }] of before) {
      if (name !== table.name || stays.has(id)) continue;
      for (const { column, isJson } of links)
        for (const owner of textsOf(row[column], isJson)) {
          const whole = stays.has(owner) ? before.get(owner) : undefined;
          if (
            whole !== undefined &&
            !holds.has(whole.table) &&
            !isApart.has(`${name}.${column}`)
          )
            find(
              `${whole.table} stayed without its ${name} (${name}.${column}): add it to keep.parts`
            );
        }
    }
  }
  for (const { from, sql, table } of TOTALS)
    if (present.has(table) && present.has(from))
      for (const { id } of db.prepare(sql).all() as { id: string }[])
        find(`${table} is not the sum of ${from} for ${id}`);
  // `product_search_row` numbers the rows of `product_product_fts`: one index a prefix.
  for (const rows of present) {
    if (!rows.endsWith("_search_row")) continue;
    const prefix = rows.slice(0, rows.indexOf("_") + 1);
    const [index, another] = [...present].filter(
      (name) => name.startsWith(prefix) && name.endsWith("_fts")
    );
    if (index === undefined || another !== undefined) continue;
    for (const { side } of db
      .prepare(
        `SELECT 'words' AS side FROM ${index} WHERE rowid NOT IN (SELECT rowid FROM ${rows})
         UNION ALL SELECT 'row' FROM ${rows} WHERE rowid NOT IN (SELECT rowid FROM ${index})`
      )
      .all() as { side: string }[])
      find(
        side === "words"
          ? `${index} keeps the words of a record that went`
          : `${index} lost the words of a record that stays`
      );
  }
  return [...counts].map(([sentence, count]) =>
    count === 1 ? sentence : `${sentence} (${String(count)} times)`
  );
};

export type { SampleRemovalAuditOptions };
export { auditSampleRemoval };
