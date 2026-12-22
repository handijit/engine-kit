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
  ["assessment_revision", "template_id"],
  ["asset_countable", "object_id"],
  ["asset_meter_reading", "object_id"],
  ["asset_ownership", "object_id"],
  ["asset_plan_completion", "object_id"],
  ["asset_plan_rule", "object_id"],
  ["asset_type_revision", "type_id"],
  ["attachment_document", "entity_id"],
  ["attachment_version", "document_id"],
  ["billingschedule_accrual", "installment_id"],
  ["billingschedule_accrual", "plan_id"],
  ["billingschedule_accrual", "schedule_id"],
  ["billingschedule_accrual", "source_id"],
  ["billingschedule_installment", "plan_id"],
  ["billingschedule_plan_change", "plan_id"],
  ["budget_line", "version_id"],
  ["casefile_stage_plan", "file_id"],
  ["commercialdocument_event", "document_id"],
  ["commercialdocument_line", "document_id"],
  ["commercialdocument_tax", "document_id"],
  ["commission_extra_payment", "period_id"],
  ["commission_line", "period_id"],
  ["commission_multiplier", "revision_id"],
  ["commission_plan_revision", "plan_id"],
  ["commission_tier", "revision_id"],
  ["contract_obligation", "contract_id"],
  ["contract_revision", "contract_id"],
  ["contract_scope_line", "contract_id"],
  ["contract_visit", "contract_id"],
  ["costallocation_result", "run_id"],
  ["customerapproval_attempt", "request_id"],
  ["customerapproval_evidence", "result_id"],
  ["customerapproval_request", "subject_id"],
  ["customerapproval_request_line", "request_id"],
  ["customerapproval_result", "request_id"],
  ["customerapproval_result_line", "result_id"],
  ["customerapproval_withdrawal", "request_id"],
  ["dynamicform_answer", "response_id"],
  ["dynamicform_revision", "template_id"],
  ["employee_salary", "staff_id"],
  ["employee_staff_skill", "staff_id"],
  ["employee_team_member", "staff_id"],
  ["entitlement_movement", "package_id"],
  ["goal_target", "goal_id"],
  ["manufacturing_operation", "recipe_id"],
  ["manufacturing_recipe_line", "recipe_id"],
  ["opportunity_contact_role", "opportunity_id"],
  ["opportunity_opportunity", "file_id"],
  ["party_account", "contact_id"],
  ["party_account_member", "account_id"],
  ["party_allocation", "credit_id"],
  ["party_allocation", "debit_id"],
  ["party_contact_address", "contact_id"],
  ["party_contact_link", "contact_id"],
  ["party_contact_person", "contact_id"],
  ["party_contact_tag", "contact_id"],
  ["party_item_due", "movement_id"],
  ["party_movement", "source_id"],
  ["party_note", "contact_id"],
  ["pos_cart_line", "cart_id"],
  ["pos_payment", "cart_id"],
  ["pricing_rule_row", "revision_id"],
  ["pricing_tariff_revision", "tariff_id"],
  ["privacy_destruction_item", "destruction_id"],
  ["privacy_notice_revision", "notice_id"],
  ["product_axis_value", "axis_id"],
  ["product_barcode", "variant_id"],
  ["product_component", "product_id"],
  ["product_flag", "product_id"],
  ["product_price_list_line", "price_list_id"],
  ["product_price_list_line", "product_id"],
  ["product_product_axis", "product_id"],
  ["product_product_code", "product_id"],
  ["product_product_unit", "product_id"],
  ["product_supplier_item", "variant_id"],
  ["product_variant", "product_id"],
  ["promotion_applied", "subject_id"],
  ["promotion_rule_scope", "rule_id"],
  ["route_stop", "route_id"],
  ["safekeeping_custody", "item_id"],
  ["safekeeping_notice", "item_id"],
  ["safekeeping_period", "item_id"],
  ["scheduling_allocation", "owner_id"],
  ["scheduling_availability", "resource_id"],
  ["scheduling_calendar_exception", "calendar_id"],
  ["scheduling_resource", "subject_id"],
  ["scheduling_series", "group_id"],
  ["scheduling_session", "group_id"],
  ["scheduling_session", "series_id"],
  ["stock_item_policy", "variant_id"],
  ["stock_movement", "source_id"],
  ["stock_movement", "variant_id"],
  ["stock_reservation", "source_id"],
  ["stock_serial_event", "serial_id"],
  ["treasury_cheque_event", "cheque_id"],
  ["treasury_credit_detail", "account_id"],
  ["treasury_deposit", "source_id"],
  ["treasury_deposit_event", "deposit_id"],
  ["treasury_endorsement", "cheque_id"],
  ["treasury_expected_receipt", "source_id"],
  ["treasury_movement", "party_movement_id"],
  ["treasury_movement", "source_id"],
  ["vehicle_damage_mark", "object_id"],
  ["vehicle_profile", "object_id"],
  ["workflow_transition", "subject_id"],
  ["workorder_coverage", "work_order_id"],
  ["workorder_line", "work_order_id"],
];
/** Columns whose value the rows of one step share (a transfer's two legs): one keeps the others. */
const TOGETHER: readonly SamplePart[] = [["treasury_movement", "group_id"]];
/** The tables the program fills by itself, with the rows of each that are its own work. */
const FOLLOWERS: ReadonlyMap<string, string> = new Map([
  ["asset_plan_completion", "TRUE"],
  ["asset_plan_rule", "TRUE"],
  ["communication_interaction", "TRUE"],
  ["reminder_decision", "TRUE"],
  // A call the night wrote until somebody made it, wrote on it or closed it.
  [
    "reminder_followup",
    "t.rule_id IS NOT NULL AND t.last_outcome IS NULL AND t.result_note = '' AND t.status <> 'dismissed' AND t.close_reason IS NOT 'manual'",
  ],
  ["reminder_manual", "TRUE"],
  ["reminder_task", "TRUE"],
  ["workflow_transition", "TRUE"],
]);
const LOOSE: readonly string[] = [
  "stock_movement.source_id",
  "stock_movement.source_line_id",
];

/** The column types a row is named by; a stored file by the hash of its content. */
const LINKS: ReadonlySet<string> = new Set(["hash", "id", "json", "text"]);
/** The classes whose rows are worked out from others: they hold on to nothing. */
const WORKED_OUT: ReadonlySet<string> = new Set(["auxiliary", "derived"]);
/** The number series: one of the sample's goes on when a record it numbered stays. */
const SERIES = "data_sequence";
const NAMES_A_ROW = /_(?:id|ref)$/u;
/** The length of a UUID: a plain text column names a row only by one (`discipline`), a code never. */
const ID_LENGTH = 36;
/** What names a row in a JSON column, among words and numbers of any kind: a UUID, or a file's hash. */
const JSON_LENGTHS: readonly number[] = [ID_LENGTH, 64];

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
  readonly columns: ReadonlySet<string>;
  readonly links: readonly Link[];
  readonly isWorkedOut: boolean;
};
type Marked = { readonly table: string; readonly id: string };

/** Every text in a value read from a JSON column that may name a row. */
const textsIn = (value: unknown): string[] =>
  typeof value === "string"
    ? JSON_LENGTHS.includes(value.length)
      ? [value]
      : []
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
  const follows = new Map([
    ...FOLLOWERS,
    ...followers.map((name) => [name, "TRUE"] as const),
  ]);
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
      columns: new Set(Object.keys(columns)),
      isWorkedOut: WORKED_OUT.has(kind),
      links: Object.entries(columns)
        .filter(
          ([column, { type }]) =>
            column !== key &&
            !isLoose.has(`${name}.${column}`) &&
            LINKS.has(type)
        )
        .map(([column, { references, type }]) => ({
          column,
          isJson: type === "json",
          isPlain: !(
            type === "id" ||
            type === "json" ||
            type === "hash" ||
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

  // A search row's key is a small number, which a record's own text may be as well: nothing is
  // named by the key of a row that is worked out.
  const workedOut = [...tables.values()]
    .filter(({ isWorkedOut }) => isWorkedOut)
    .map(({ name }) => `'${name}'`);
  const inSample = `IN (SELECT row_id FROM data_sample WHERE table_name NOT IN (${workedOut.join(", ")}))`;
  /** The rows of a table without the mark that name a marked one; `only` narrows them. */
  const leaning = ({ key, links, name }: Table, only: string): Row[] => {
    if (links.length === 0) return [];
    const named = links.map(({ column, isJson, isPlain }) =>
      isJson
        ? `EXISTS (SELECT 1 FROM json_tree(t."${column}") j WHERE j.type = 'text' AND length(j.atom) IN (${JSON_LENGTHS.join(", ")}) AND j.atom ${inSample})`
        : `${isPlain ? `length(t."${column}") = ${String(ID_LENGTH)} AND ` : ""}t."${column}" ${inSample}`
    );
    return db
      .prepare(
        `SELECT t.* FROM "${name}" t WHERE (${named.join(" OR ")}) AND (${only})
          AND NOT EXISTS (SELECT 1 FROM data_sample s WHERE s.table_name = '${name}' AND s.row_id = t."${key}")`
      )
      .all() as Row[];
  };
  const named = ({ links }: Table, row: Row): string[] =>
    links
      .flatMap(({ column, isJson, isPlain }) => {
        const value = row[column];
        return typeof value !== "string" ||
          (isPlain && value.length !== ID_LENGTH)
          ? []
          : isJson
            ? textsIn(JSON.parse(value))
            : [value];
      })
      .filter((id) => records.has(id));

  const kept: Marked[] = [];
  /** Takes the row's mark off, once; the rows it needs are looked at in their turn. */
  const keep = (id: string): void => {
    for (const table of sample.get(id) ?? []) kept.push({ table, id });
    sample.delete(id);
  };
  for (const table of tables.values())
    if (!table.isWorkedOut)
      for (const row of leaning(
        table,
        `NOT (${follows.get(table.name) ?? "FALSE"})`
      ))
        named(table, row).forEach(keep);

  const wholes = [
    ...[
      // A program's version of a shared package may not have the column yet.
      ...PARTS.filter(([name, column]) =>
        tables.get(name)?.columns.has(column)
      ),
      ...parts,
    ].flatMap(([name, column]) => {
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
  const together = TOGETHER.flatMap(([name, column]) =>
    tables.has(name)
      ? [
          {
            name,
            column,
            rows: db.prepare(`SELECT id FROM "${name}" WHERE "${column}" = ?`),
          },
        ]
      : []
  );
  // The list grows while it is walked, until nothing more is needed.
  for (const { table: name, id } of kept) {
    const table = tables.get(name) as Table;
    const row = db
      .prepare(`SELECT * FROM "${name}" WHERE "${table.key}" = ?`)
      .get(id) as Row | undefined;
    if (row !== undefined) named(table, row).forEach(keep);
    for (const step of together)
      if (step.name === name)
        for (const leg of step.rows.all(
          (row?.[step.column] ?? null) as string | null
        ) as { id: string }[])
          keep(leg.id);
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
    for (const [name, own] of follows) {
      const table = tables.get(name);
      if (table === undefined) continue;
      const rows = leaning(table, own);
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
