import type { TableDefinition, TableRegistry } from "@handijitcom/data";
import { isSampleable, markSample } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

/** A row's table and the column by which it belongs to another (`["party_account", "contact_id"]`). */
type SamplePart = readonly [table: string, column: string];

/** What an engine knows of its own tables; the shared packages' are known already. */
type SampleKeepOptions = {
  /** The rows a record is whole with, by the column naming it: they stay when it stays. */
  readonly parts?: readonly SamplePart[];
  /**
   * The tables the program fills by itself about a record (a reminder, a step's trace): their rows
   * hold on to nothing, and go with the sample record they are about.
   */
  readonly followers?: readonly string[];
  /** Columns ("table.column") that only tell where a row came from: it stands without that. */
  readonly loose?: readonly string[];
};

/** The shared packages' parts, for the tables a program has. */
const PARTS: readonly SamplePart[] = [
  ["asset_meter_reading", "object_id"],
  ["asset_ownership", "object_id"],
  ["asset_plan_completion", "object_id"],
  ["asset_plan_rule", "object_id"],
  ["asset_type_revision", "type_id"],
  ["attachment_version", "document_id"],
  ["billingschedule_installment", "plan_id"],
  ["commercialdocument_event", "document_id"],
  ["commercialdocument_line", "document_id"],
  ["commercialdocument_tax", "document_id"],
  ["contract_revision", "contract_id"],
  ["contract_scope_line", "contract_id"],
  ["dynamicform_answer", "response_id"],
  ["dynamicform_revision", "template_id"],
  ["employee_staff_skill", "staff_id"],
  ["entitlement_movement", "package_id"],
  ["party_account", "contact_id"],
  ["party_account_member", "account_id"],
  ["party_allocation", "credit_id"],
  ["party_allocation", "debit_id"],
  ["party_contact_address", "contact_id"],
  ["party_contact_link", "contact_id"],
  ["party_contact_person", "contact_id"],
  ["party_item_due", "movement_id"],
  ["pricing_rule_row", "revision_id"],
  ["privacy_notice_revision", "notice_id"],
  ["product_barcode", "variant_id"],
  ["product_flag", "product_id"],
  ["product_price_list_line", "price_list_id"],
  ["product_price_list_line", "product_id"],
  ["product_product_code", "product_id"],
  ["product_product_unit", "product_id"],
  ["product_supplier_item", "variant_id"],
  ["product_variant", "product_id"],
  ["safekeeping_custody", "item_id"],
  ["safekeeping_period", "item_id"],
  ["scheduling_allocation", "owner_id"],
  ["scheduling_availability", "resource_id"],
  ["scheduling_resource", "subject_id"],
  ["stock_movement", "variant_id"],
  ["treasury_movement", "party_movement_id"],
  ["vehicle_profile", "object_id"],
  ["workflow_transition", "subject_id"],
  ["workorder_coverage", "work_order_id"],
  ["workorder_line", "work_order_id"],
];
const FOLLOWERS: readonly string[] = [
  "asset_plan_completion",
  "asset_plan_rule",
  "communication_interaction",
  "reminder_decision",
  "reminder_manual",
  "reminder_task",
  "workflow_transition",
];
const LOOSE: readonly string[] = [
  "stock_movement.source_id",
  "stock_movement.source_line_id",
];

/** The classes whose rows are worked out from others: they hold on to nothing. */
const WORKED_OUT: ReadonlySet<string> = new Set(["auxiliary", "derived"]);
/** The number series: one of the sample's goes on when a record it numbered stays. */
const SERIES = "data_sequence";
const NAMES_A_ROW = /_(?:id|ref)$/u;
/** The length of a UUID: a plain text column names a row only by one (`discipline`), a code never. */
const ID_LENGTH = 36;

type Row = Readonly<Record<string, unknown>>;
type Link = {
  readonly column: string;
  readonly isJson: boolean;
  /** Whether nothing about the column says that it names a row: only a whole UUID counts there. */
  readonly isPlain: boolean;
};
type Table = {
  readonly name: string;
  readonly key: string;
  readonly links: readonly Link[];
  readonly isWorkedOut: boolean;
};
type Marked = { readonly table: string; readonly id: string };

/** Every text in a value read from a JSON column. */
const textsIn = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : typeof value === "object" && value !== null
      ? Object.values(value).flatMap(textsIn)
      : [];

/**
 * Settles what goes with the sample and what stays (2.17). A sample record that a row of the
 * business's own leans on (the customer it opened a job for, the till day its money is in) stays,
 * whole with its parts and with what it stands on in turn: its mark is taken off, and from then on
 * it is the business's. What the program wrote by itself about a record that goes is marked and goes
 * too. Many links have no foreign key (a line's part): ids are unique over the file, so a link is any
 * column, or any text in a JSON column, that names a sample row. Answers the rows that stay.
 */
const keepUsedSamples = (
  data: DataContext,
  registry: TableRegistry,
  { parts = [], followers = [], loose = [] }: SampleKeepOptions = {}
): readonly Marked[] => {
  const { db } = data;
  const follows = new Set([...FOLLOWERS, ...followers]);
  const isLoose = new Set([...LOOSE, ...loose]);
  const tableOf = ({
    class: kind,
    columns,
    key: [own],
    name,
  }: TableDefinition): Table => {
    const key = own as string;
    const enforced = new Set(
      (
        db
          .prepare(`SELECT "from" AS name FROM pragma_foreign_key_list(?)`)
          .all(name) as { name: string }[]
      ).map((column) => column.name)
    );
    return {
      name,
      key,
      isWorkedOut: WORKED_OUT.has(kind),
      links: Object.entries(columns)
        .filter(
          ([column, { type }]) =>
            column !== key &&
            !isLoose.has(`${name}.${column}`) &&
            (type === "id" || type === "json" || type === "text")
        )
        .map(([column, { references, type }]) => ({
          column,
          isJson: type === "json",
          isPlain: !(
            type === "id" ||
            type === "json" ||
            references !== undefined ||
            enforced.has(column) ||
            NAMES_A_ROW.test(column)
          ),
        })),
    };
  };
  const tables = new Map(
    registry
      .list()
      // The rows of a table of more keys are never marked, so they do not say whose they are.
      .filter(({ key, name }) => key.length === 1 && isSampleable(name))
      .map((table) => [table.name, tableOf(table)] as const)
  );

  /** The sample's rows by id: a balance has its account's. */
  const sample = new Map<string, Set<string>>();
  /** The ids of its records, what is worked out left out. */
  const records = new Set<string>();
  for (const { table, id } of db
    .prepare('SELECT table_name AS "table", row_id AS id FROM data_sample')
    .all() as Marked[]) {
    if (tables.get(table)?.isWorkedOut === false) records.add(id);
    const at = sample.get(id);
    if (at === undefined) sample.set(id, new Set([table]));
    else at.add(table);
  }

  const inSample = "IN (SELECT row_id FROM data_sample)";
  /** The rows of a table without the mark that name a marked one. */
  const leaning = ({ key, links, name }: Table): Row[] => {
    if (links.length === 0) return [];
    const named = links.map(({ column, isJson, isPlain }) =>
      isJson
        ? `EXISTS (SELECT 1 FROM json_tree(t."${column}") j WHERE j.type = 'text' AND j.atom ${inSample})`
        : `${isPlain ? `length(t."${column}") = ${String(ID_LENGTH)} AND ` : ""}t."${column}" ${inSample}`
    );
    return db
      .prepare(
        `SELECT t.* FROM "${name}" t WHERE (${named.join(" OR ")})
          AND NOT EXISTS (SELECT 1 FROM data_sample s WHERE s.table_name = '${name}' AND s.row_id = t."${key}")`
      )
      .all() as Row[];
  };
  const named = ({ links }: Table, row: Row): string[] =>
    links.flatMap(({ column, isJson, isPlain }) => {
      const value = row[column];
      return typeof value !== "string" ||
        (isPlain && value.length !== ID_LENGTH)
        ? []
        : isJson
          ? textsIn(JSON.parse(value))
          : [value];
    });

  const kept: Marked[] = [];
  /** Takes the row's mark off, once; the rows it needs are looked at in their turn. */
  const keep = (id: string): void => {
    for (const table of sample.get(id) ?? []) kept.push({ table, id });
    sample.delete(id);
  };
  for (const table of tables.values())
    if (!table.isWorkedOut && !follows.has(table.name))
      for (const row of leaning(table)) named(table, row).forEach(keep);

  const wholes = [
    ...[...PARTS, ...parts].flatMap(([name, column]) => {
      const table = tables.get(name);
      return table === undefined ? [] : [{ table, column }];
    }),
    // What is worked out about a record is always its part.
    ...[...tables.values()]
      .filter(({ isWorkedOut }) => isWorkedOut)
      .flatMap((table) =>
        table.links
          .filter(({ isJson, isPlain }) => !isJson && !isPlain)
          .map(({ column }) => ({ table, column }))
      ),
  ].map(({ table: { isWorkedOut, key, name }, column }) => ({
    isWorkedOut,
    rows: db.prepare(
      `SELECT t."${key}" AS id FROM "${name}" t WHERE t."${column}" = ?`
    ),
  }));
  // The list grows while it is walked, until nothing more is needed.
  for (const { table: name, id } of kept) {
    const table = tables.get(name) as Table;
    const row = db
      .prepare(`SELECT * FROM "${name}" WHERE "${table.key}" = ?`)
      .get(id) as Row | undefined;
    if (row !== undefined) named(table, row).forEach(keep);
    for (const whole of wholes)
      for (const part of whole.rows.all(id) as { id: string }[])
        // A worked-out row with a record's id (what is left of a debt) is that record's.
        if (!whole.isWorkedOut || !records.has(part.id)) keep(part.id);
  }

  const release = db.prepare(
    "DELETE FROM data_sample WHERE table_name = ? AND row_id = ?"
  );
  for (const { table, id } of kept) release.run(table, id);
  if (kept.length > 0)
    db.prepare("DELETE FROM data_sample WHERE table_name = ?").run(SERIES);

  for (let isMore = true; isMore;) {
    isMore = false;
    for (const table of tables.values()) {
      if (!follows.has(table.name)) continue;
      const rows = leaning(table);
      if (rows.length === 0) continue;
      isMore = true;
      markSample(
        data,
        table.name,
        rows.map((row) => String(row[table.key]))
      );
    }
  }
  return kept;
};

export type { SampleKeepOptions, SamplePart };
export { keepUsedSamples };
