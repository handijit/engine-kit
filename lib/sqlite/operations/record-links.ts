import type { TableDefinition } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";

/** A row's table and the column by which it belongs to another (`["party_account", "contact_id"]`). */
type RecordPart = readonly [table: string, column: string];

/** The shared packages' parts, for the tables a program has. */
const PARTS: readonly RecordPart[] = [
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
  ["doctemplate_print", "record_id"],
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

/** The column types a row is named by; a stored file by the hash of its content. */
const LINKS: ReadonlySet<string> = new Set(["hash", "id", "json", "text"]);
/** The classes whose rows are worked out from others: they hold on to nothing. */
const WORKED_OUT: ReadonlySet<string> = new Set(["auxiliary", "derived"]);
const NAMES_A_ROW = /_(?:id|ref)$/u;
/** The length of a UUID: a plain text column names a row only by one (`discipline`), a code never. */
const ID_LENGTH = 36;
/** What names a row in a JSON column, among words and numbers of any kind: a UUID, or a file's hash. */
const JSON_LENGTHS: readonly number[] = [ID_LENGTH, 64];

type Link = {
  readonly column: string;
  readonly isJson: boolean;
  /** Whether nothing about the column says that it names a row: only a whole UUID counts there. */
  readonly isPlain: boolean;
};
type LinkedTable = {
  readonly name: string;
  readonly key: string;
  readonly columns: ReadonlySet<string>;
  readonly links: readonly Link[];
  readonly isWorkedOut: boolean;
};

/** A table and what its columns name; `loose` columns ("table.column") are left out. */
const linkedTable = (
  db: DataContext["db"],
  { class: kind, columns, key: [own], name }: TableDefinition,
  loose: ReadonlySet<string> = new Set()
): LinkedTable => {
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
          column !== key && !loose.has(`${name}.${column}`) && LINKS.has(type)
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

export type { LinkedTable, RecordPart };
export { ID_LENGTH, JSON_LENGTHS, linkedTable, PARTS, WORKED_OUT };
