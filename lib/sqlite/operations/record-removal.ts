import type { TableRegistry } from "@handijitcom/data";
import { isSampleable, sha256Hex } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

import { ID_LENGTH, JSON_LENGTHS, linkedTable, PARTS } from "./record-links";
import type { LinkedTable, RecordPart } from "./record-links";

/** Whose removal is asked: a customer's card, or a vehicle or device. */
type RemovalSubject = {
  readonly type: "contact" | "object";
  readonly id: string;
};

/** Money of one currency, in its smallest unit. */
type RemovalAmount = { readonly currency: string; readonly amount: number };

/** The live documents of a type that go. */
type RemovedDocuments = {
  /** The engine's document type (`sales_invoice`). */
  readonly type: string;
  readonly count: number;
  /** How many of them were issued (final): what the law has kept is among these. */
  readonly issued: number;
  readonly totals: readonly RemovalAmount[];
};

/** Why the card itself stays when its customer's side goes. */
type RemovalRole = "supplier" | "staff" | "payer" | (string & {});

/** A record that stays, and what the window says of it. */
type RemovalStay =
  /** The card keeps its other duty: only its customer's side goes. */
  | { readonly reason: "role"; readonly role: RemovalRole }
  /** A vehicle another customer's work was done on. */
  | {
      readonly reason: "otherWork";
      readonly table: string;
      readonly id: string;
      readonly name: string;
    }
  /** An issued document of somebody else that loses its tie to the work that goes. */
  | {
      readonly reason: "otherDocument";
      readonly table: string;
      readonly id: string;
      readonly number: string | null;
      /** Whether the removed customer's name is still written on it. */
      readonly isNamed: boolean;
    };

/** What holds the removal: nothing is removed while there is one. */
type RemovalBlocker = {
  /**
   * `sharedDocument`: a document of the customer also has work that stays. `cheque`: a cheque or
   * note of the customer that is not simply in the portfolio (endorsed, at the bank, paid), or
   * that pays only in part for what goes. `other`: rows nobody said go or may let go; an engine's
   * own blockers have its own reasons.
   */
  readonly reason: "sharedDocument" | "cheque" | "other" | (string & {});
  /** The record to open, or the table the rows are in. */
  readonly table: string;
  readonly id?: string;
  readonly number?: string | null;
  readonly count?: number;
};

/** What would be removed with a customer or a vehicle (program-docs ORTAK.md section 7). */
type RemovalReading = {
  readonly name: string;
  /** The live rows of every table that go (`workorder_work_order`: 4). */
  readonly counts: Readonly<Record<string, number>>;
  readonly objects: readonly { readonly id: string; readonly name: string }[];
  /** Pictures and other files on the records that go. */
  readonly photos: number;
  readonly files: number;
  readonly documents: readonly RemovedDocuments[];
  /** Collections of the debts that go, with what of them was set against those debts. */
  readonly payments: {
    readonly count: number;
    readonly totals: readonly RemovalAmount[];
  };
  /**
   * The tills and bank accounts what goes was paid into: how much less each has (a refund and a
   * returned deposit counted out) and what is left in it, below zero too.
   */
  readonly accounts: readonly {
    readonly id: string;
    readonly name: string;
    readonly currency: string;
    /** Taken off the balance: negative when more was paid out than in. */
    readonly amount: number;
    readonly balance: number;
  }[];
  /** What is still to be billed of the payment plans that go. */
  readonly remaining: readonly RemovalAmount[];
  /** The other customers whose work goes with a vehicle. */
  readonly otherCustomers: readonly {
    readonly id: string;
    readonly name: string;
    readonly workOrders: number;
  }[];
  readonly stays: readonly RemovalStay[];
  readonly blockers: readonly RemovalBlocker[];
  /** Changes when what goes, stays or holds changes: the removal is asked with it. */
  readonly token: string;
};

/** The rows a reading found, for an engine's own blockers. */
type RemovalScope = {
  readonly idsOf: (table: string) => readonly string[];
};

/** What an engine knows of its own tables; the shared packages' are known already. */
type RemovalOptions = {
  readonly data: DataContext;
  readonly registry: TableRegistry;
  /** The rows a record is whole with, by the column naming it: they go when it goes. */
  readonly parts?: readonly RecordPart[];
  /** Columns ("table.column") emptied when what they name goes: the row stands without that. */
  readonly loose?: readonly string[];
  /** The columns naming the customer whose rows are the customer's side of the card. */
  readonly customer?: readonly RecordPart[];
  /** The columns that give the card another duty when a row names it. */
  readonly roles?: readonly {
    readonly role: RemovalRole;
    readonly column: RecordPart;
  }[];
  /** An engine's own blockers (a set of tyres still on the shelf). */
  readonly blockers?: (scope: RemovalScope) => readonly RemovalBlocker[];
};

const CONTACT = "party_contact";
const ACCOUNT = "party_account";
const LEDGER = "party_movement";
const OBJECT = "asset_object";
const JOB = "workorder_work_order";
const JOB_LINE = "workorder_line";
const DOCUMENT = "commercialdocument_document";
const DOCUMENT_LINE = "commercialdocument_line";
const CHEQUE = "treasury_cheque";
/** The till's own tables: read for what goes from each account, apart from the other rows. */
const MONEY = "treasury_";

/** The ledger's rows, which only its own package takes out. */
const LEDGER_TABLES: ReadonlySet<string> = new Set([
  LEDGER,
  "party_allocation",
  "party_item_due",
]);

/** What the sample's removal does not need and a customer's does. */
const MORE_PARTS: readonly RecordPart[] = [
  ["casefile_file", "party_id"],
  ["commercialdocument_document", "revision_of"],
  ["commercialdocument_link", "source_id"],
  ["commercialdocument_link", "target_id"],
  ["communication_interaction", "subject_id"],
  ["communication_satisfaction", "subject_id"],
  ["contract_scope_line", "subject_id"],
  ["contract_visit", "scope_line_id"],
  ["customerapproval_request", "supersedes_id"],
  ["dynamicform_response", "owner_id"],
  ["dynamicform_response", "target_id"],
  ["party_allocation", "reversal_of"],
  ["party_contact_link", "related_id"],
  ["party_movement", "reversal_of"],
  ["party_movement", "reversed_by"],
  ["print_job", "source_id"],
  ["reminder_decision", "target_id"],
  ["reminder_followup", "subject_id"],
  ["reminder_manual", "target_id"],
  ["reminder_task", "target_id"],
  ["safekeeping_item", "asset_id"],
  ["scheduling_appointment", "subject_id"],
];
/** Parts of the sample that stand on their own here: somebody else may be in the same row. */
const NOT_PARTS: ReadonlySet<string> = new Set([
  // The part left the shelf whoever it was for.
  "stock_movement.source_id",
  // The payer's debt for the work is the payer's.
  "party_movement.source_id",
]);
/** The customer's side of a card. */
const CUSTOMER: readonly RecordPart[] = [
  ["asset_ownership", "party_id"],
  ["billingschedule_accrual", "account_id"],
  ["billingschedule_plan", "account_id"],
  ["billingschedule_recurring", "account_id"],
  ["billingschedule_schedule", "account_id"],
  ["commission_share", "customer_id"],
  ["communication_interaction", "party_id"],
  ["communication_satisfaction", "party_id"],
  ["contract_contract", "account_id"],
  ["customerapproval_request", "party_id"],
  ["safekeeping_item", "account_id"],
  ["scheduling_appointment", "account_id"],
  ["workorder_work_order", "customer_account_id"],
];
/** The ledger of a card that goes whole. */
const WHOLE: readonly RecordPart[] = [
  ["data_merge_map", "new_id"],
  ["data_merge_map", "old_id"],
  [LEDGER, "account_id"],
  ["party_allocation", "account_id"],
  ["party_account_member", "contact_id"],
];
const ROLES: NonNullable<RemovalOptions["roles"]> = [
  { role: "staff", column: ["employee_staff", "contact_id"] },
  { role: "supplier", column: ["product_barcode", "supplier_id"] },
  { role: "supplier", column: ["product_supplier_item", "supplier_id"] },
  { role: "supplier", column: ["stock_item_policy", "supplier_id"] },
];
const LOOSE: readonly string[] = [
  "asset_meter_reading.source_id",
  "asset_object.parent_id",
  "asset_object.place_id",
  "asset_ownership.second_id",
  "asset_plan_completion.source_id",
  "commercialdocument_document.origin_id",
  "commercialdocument_line.origin_id",
  "commercialdocument_line.source_line_id",
  "commission_line.job_id",
  "commission_line.ref_id",
  "commission_line.source_id",
  "contract_visit.work_order_id",
  "employee_ledger_entry.source_id",
  "party_account.responsible_id",
  "party_contact.parent_id",
  "party_movement.source_id",
  "stock_movement.source_id",
  "stock_movement.source_line_id",
  "workorder_line.moved_to_line_id",
  "workorder_work_order.location_id",
  "workorder_work_order.origin_id",
  "workorder_work_order.parent_id",
  "workorder_work_order.repeat_of_id",
];

/** A till's or bank account's line of a debt that goes. */
type TillLine = {
  readonly id: string;
  readonly account: string;
  readonly amount: number;
  readonly movement: string;
  /** Of the customer's account, with the line's whole amount there and what goes of it. */
  readonly currency: string;
  readonly whole: number;
  readonly paid: number;
  readonly isCollection: number;
  /** What the till has less, in its own currency. */
  readonly part: number;
};

const nameOf = ([table, column]: RecordPart): string => `${table}.${column}`;

/** A reading with the rows behind it, which the removal takes (`removeRecord`). */
type FoundRemoval = {
  readonly reading: RemovalReading;
  /** The rows that go, by table; the till's own are in `lines`. */
  readonly claims: ReadonlyMap<string, ReadonlySet<string>>;
  /** The rows that stay without what a column of theirs names. */
  readonly ties: readonly {
    readonly table: string;
    readonly column: string;
    readonly ids: readonly string[];
  }[];
  /** The till's lines that go, or the part of them that does. */
  readonly lines: readonly { readonly id: string; readonly amount: number }[];
  /** The till's rows that go whole, with the cheques and deposits. */
  readonly money: readonly string[];
  /** The party accounts that go whole. */
  readonly accounts: readonly string[];
};

/** `readRemoval` with the rows behind it. */
const findRemoval = (
  {
    data,
    registry,
    parts = [],
    loose = [],
    customer = [],
    roles = [],
    blockers: ownBlockers = () => [],
  }: RemovalOptions,
  { id: subject, type }: RemovalSubject
): FoundRemoval | null => {
  const { db } = data;
  const tables = new Map<string, LinkedTable>(
    registry
      .list()
      .filter(({ key, name }) => key.length === 1 && isSampleable(name))
      .map((table) => [table.name, linkedTable(db, table)] as const)
  );
  const all = <R>(sql: string, ...values: string[]): R[] =>
    db.prepare(sql).all(...values) as R[];
  const has = ([table, column]: RecordPart): boolean =>
    tables.get(table)?.columns.has(column) === true;
  const list = (ids: Iterable<string>): string => JSON.stringify([...ids]);
  /** The rows of a table whose column names one of `ids`. */
  const naming = (part: RecordPart, ids: Iterable<string>): string[] => {
    if (!has(part)) return [];
    const { key, name } = tables.get(part[0]) as LinkedTable;
    return all<{ id: string }>(
      `SELECT "${key}" AS id FROM "${name}" WHERE "${part[1]}" IN (SELECT value FROM json_each(?))`,
      list(ids)
    ).map((row) => row.id);
  };

  const [root] = tables.has(type === "contact" ? CONTACT : OBJECT)
    ? all<{ id: string; name: string }>(
        type === "contact"
          ? `SELECT id, name FROM ${CONTACT} WHERE id = ? AND deleted_at IS NULL`
          : `SELECT id, code AS name FROM ${OBJECT} WHERE id = ? AND deleted_at IS NULL`,
        subject
      )
    : [];
  if (root === undefined) return null;

  const claims = new Map<string, Set<string>>();
  const idsOf = (table: string): ReadonlySet<string> =>
    claims.get(table) ?? new Set();
  const fresh: string[] = [];
  const claim = (table: string, ids: Iterable<string>): void => {
    const claimed = claims.get(table) ?? new Set<string>();
    for (const id of ids)
      if (!claimed.has(id)) {
        claimed.add(id);
        fresh.push(id);
      }
    if (claimed.size > 0) claims.set(table, claimed);
  };
  const wholes = [...PARTS, ...MORE_PARTS, ...parts].filter(
    (part) =>
      !NOT_PARTS.has(nameOf(part)) && !part[0].startsWith(MONEY) && has(part)
  );
  /** Takes the parts of what was claimed, and theirs, until nothing more is one. */
  const close = (): void => {
    while (fresh.length > 0) {
      const ids = fresh.splice(0);
      for (const part of wholes) claim(part[0], naming(part, ids));
    }
  };

  const stays: RemovalStay[] = [];
  const cards = new Set<string>();
  if (type === "contact") {
    // The cards merged into this one are its own past.
    cards.add(subject);
    for (const card of cards)
      for (const old of all<{ id: string }>(
        "SELECT old_id AS id FROM data_merge_map WHERE table_name = ? AND new_id = ?",
        CONTACT,
        card
      ))
        cards.add(old.id);
  }
  const accounts = new Set(naming([ACCOUNT, "contact_id"], cards));
  /** The work that is another customer's, among these orders. */
  const others = (
    orders: Iterable<string>
  ): { id: string; account: string }[] =>
    tables.has(JOB)
      ? all(
          `SELECT id, customer_account_id AS account FROM ${JOB}
            WHERE id IN (SELECT value FROM json_each(?)) AND customer_account_id IS NOT NULL
              AND customer_account_id NOT IN (SELECT value FROM json_each(?))`,
          list(orders),
          list(accounts)
        )
      : [];

  /** The work a document is for, by its own origin and its lines'. */
  const ordersOf = (document: string): string[] =>
    tables.has(JOB)
      ? all<{ id: string }>(
          `SELECT id FROM ${JOB} WHERE id IN (
             SELECT origin_id FROM ${DOCUMENT} WHERE id = ?1
             UNION SELECT origin_id FROM ${DOCUMENT_LINE} WHERE document_id = ?1
             UNION SELECT w.work_order_id FROM ${DOCUMENT_LINE} l JOIN ${JOB_LINE} w ON w.id = l.origin_id
                WHERE l.document_id = ?1) ORDER BY id`,
          document
        ).map((row) => row.id)
      : [];

  if (type === "contact") {
    const names = [...cards, ...accounts];
    const duties = new Set<RemovalRole>(
      [...ROLES, ...roles]
        .filter(({ column }) => naming(column, names).length > 0)
        .map(({ role }) => role)
    );
    if (
      tables.has(DOCUMENT) &&
      all(
        `SELECT 1 FROM ${DOCUMENT} WHERE direction = 'purchase'
            AND account_id IN (SELECT value FROM json_each(?)) LIMIT 1`,
        list(accounts)
      ).length > 0
    )
      duties.add("supplier");
    const paid = naming(["workorder_coverage", "payer_account_id"], accounts);
    if (
      paid.length > 0 &&
      others(
        all<{ id: string }>(
          "SELECT work_order_id AS id FROM workorder_coverage WHERE id IN (SELECT value FROM json_each(?))",
          list(paid)
        ).map((row) => row.id)
      ).length > 0
    )
      duties.add("payer");
    for (const role of [...duties].sort()) stays.push({ reason: "role", role });

    // The vehicles owned today, unless somebody else's work was done on them.
    if (has(["asset_ownership", "party_id"]))
      for (const { id, name } of all<{ id: string; name: string }>(
        `SELECT DISTINCT o.id AS id, o.code AS name
           FROM asset_ownership w JOIN ${OBJECT} o ON o.id = w.object_id
          WHERE w.role = 'owner' AND w.to_date IS NULL AND w.deleted_at IS NULL
            AND w.party_id IN (SELECT value FROM json_each(?)) ORDER BY o.code, o.id`,
        list(names)
      ))
        if (others(naming([JOB, "object_id"], [id])).length === 0)
          claim(OBJECT, [id]);
        else stays.push({ reason: "otherWork", table: OBJECT, id, name });

    if (duties.size === 0) {
      claim(CONTACT, cards);
      claim(ACCOUNT, accounts);
      for (const part of WHOLE) claim(part[0], naming(part, names));
    }
    for (const part of [...CUSTOMER, ...customer])
      claim(part[0], naming(part, names));
  } else {
    claim(OBJECT, [subject]);
    claim(JOB, naming([JOB, "object_id"], [subject]));
  }
  close();

  // Whose documents and debts go: the customer's, or those of the customers of a vehicle's work.
  const owners =
    type === "contact"
      ? accounts
      : new Set(others(idsOf(JOB)).map(({ account }) => account));
  /** The rows of a document or ledger table that are of these customers and of what goes. */
  const owned = (table: string, ids: readonly string[]): string[] =>
    all<{ id: string }>(
      `SELECT id FROM ${table} WHERE id IN (SELECT value FROM json_each(?))
          AND account_id IN (SELECT value FROM json_each(?))`,
      list(ids),
      list(owners)
    ).map((row) => row.id);
  const named = (): string[] => [
    ...idsOf(JOB),
    ...idsOf(JOB_LINE),
    ...idsOf(DOCUMENT),
    ...idsOf(DOCUMENT_LINE),
    ...idsOf("contract_contract"),
    ...idsOf("contract_visit"),
    ...idsOf("billingschedule_accrual"),
  ];
  const documentsOf = (lines: readonly string[]): string[] =>
    all<{ id: string }>(
      `SELECT document_id AS id FROM ${DOCUMENT_LINE} WHERE id IN (SELECT value FROM json_each(?))`,
      list(lines)
    ).map((row) => row.id);
  if (type === "contact" && tables.has(DOCUMENT))
    claim(
      DOCUMENT,
      all<{ id: string }>(
        `SELECT id FROM ${DOCUMENT} WHERE direction = 'sales'
            AND account_id IN (SELECT value FROM json_each(?))`,
        list(accounts)
      )
        .map((row) => row.id)
        // What the card pays of somebody else's work is not its customer's side.
        .filter((id) => {
          const orders = ordersOf(id);
          return (
            others(orders).length === 0 ||
            orders.some((order) => idsOf(JOB).has(order))
          );
        })
    );
  close();
  for (let size = -1; size !== named().length;) {
    size = named().length;
    if (tables.has(DOCUMENT)) {
      claim(
        DOCUMENT,
        owned(DOCUMENT, [
          ...naming([DOCUMENT, "origin_id"], named()),
          ...documentsOf([
            ...naming([DOCUMENT_LINE, "origin_id"], named()),
            ...naming([DOCUMENT_LINE, "source_line_id"], named()),
          ]),
        ])
      );
    }
    if (tables.has(LEDGER))
      claim(LEDGER, owned(LEDGER, naming([LEDGER, "source_id"], named())));
    close();
  }

  // A card that goes whole goes with its collections; else only what was set against these debts.
  const isWhole = idsOf(ACCOUNT).size > 0;
  const ledger = list(idsOf(LEDGER));
  /** The till's lines that go, each with how much of it (a part, when it paid for more). */
  const lines =
    tables.has(LEDGER) && has(["treasury_movement", "party_movement_id"])
      ? all<Omit<TillLine, "part">>(
          isWhole
            ? `SELECT t.id AS id, t.account_id AS account, t.amount AS amount, m.id AS movement,
                      m.currency AS currency, m.amount AS whole, m.amount AS paid,
                      m.side = 'credit' AND m.reversal_of IS NULL AND m.reversed_by IS NULL AS isCollection
                 FROM treasury_movement t LEFT JOIN ${LEDGER} m ON m.id = t.party_movement_id
                WHERE t.party_movement_id IN (SELECT value FROM json_each(?1))
                   OR t.party_account_id IN (SELECT value FROM json_each(?2))`
            : `SELECT t.id AS id, t.account_id AS account, t.amount AS amount, m.id AS movement,
                      m.currency AS currency, m.amount AS whole, SUM(a.amount) AS paid,
                      m.side = 'credit' AS isCollection
                 FROM party_allocation a
                 JOIN ${LEDGER} m ON m.id = CASE WHEN a.debit_id IN (SELECT value FROM json_each(?1))
                   THEN a.credit_id ELSE a.debit_id END
                 JOIN treasury_movement t ON t.party_movement_id = m.id
                WHERE a.deleted_at IS NULL AND a.reversal_of IS NULL AND a.reversed_by IS NULL
                  AND (a.debit_id IN (SELECT value FROM json_each(?1)))
                    <> (a.credit_id IN (SELECT value FROM json_each(?1)))
                GROUP BY t.id`,
          ...(isWhole ? [ledger, list(accounts)] : [ledger])
        ).map((line): TillLine => ({
          ...line,
          // In the till's own money: the whole line, or its share of what the line paid.
          part:
            line.paid === line.whole
              ? line.amount
              : Math.round((line.amount * line.paid) / line.whole),
        }))
      : [];
  // The till's own rows that go whole: their kept receipts and their files go with them.
  const wholeLines = lines
    .filter(({ amount, part }) => part === amount)
    .map(({ id }) => id);
  const money = [
    ...wholeLines,
    ...[
      ["treasury_batch", "party_account_id", isWhole ? accounts : []] as const,
      ["treasury_cheque", "party_account_id", isWhole ? accounts : []] as const,
      [
        "treasury_deposit",
        "party_account_id",
        isWhole ? accounts : [],
      ] as const,
      ["treasury_deposit", "movement_id", wholeLines] as const,
    ].flatMap(([table, column, ids]) => naming([table, column], ids)),
  ];
  fresh.push(...money);
  close();

  // Rows that name what goes and stay: their tie is emptied, or they hold the removal.
  const isLoose = new Set([...LOOSE, ...loose]);
  const gone = list([
    ...money,
    ...[...claims.values()].flatMap((ids) => [...ids]),
  ]);
  const blockers: RemovalBlocker[] = [];
  const untied = new Set<string>();
  const ties: FoundRemoval["ties"][number][] = [];
  for (const { isWorkedOut, key, links, name } of tables.values()) {
    if (isWorkedOut || /^(?:data|treasury)_/u.test(name)) continue;
    for (const { column, isJson, isPlain } of links) {
      const names = isJson
        ? `EXISTS (SELECT 1 FROM json_tree(t."${column}") j WHERE j.type = 'text'
             AND length(j.atom) IN (${JSON_LENGTHS.join(", ")}) AND j.atom IN (SELECT value FROM json_each(?1)))`
        : `${isPlain ? `length(t."${column}") = ${String(ID_LENGTH)} AND ` : ""}t."${column}" IN (SELECT value FROM json_each(?1))`;
      const rows = all<{ id: string }>(
        `SELECT t."${key}" AS id FROM "${name}" t WHERE ${names}`,
        gone
      ).filter(({ id }) => !idsOf(name).has(id));
      if (rows.length === 0) continue;
      if (!isLoose.has(nameOf([name, column])))
        blockers.push({ reason: "other", table: name, count: rows.length });
      else ties.push({ table: name, column, ids: rows.map(({ id }) => id) });
      if (name === DOCUMENT) for (const { id } of rows) untied.add(id);
      else if (name === DOCUMENT_LINE)
        for (const id of documentsOf(rows.map((row) => row.id))) untied.add(id);
    }
  }
  const fold = (text: string): string => text.toLocaleLowerCase("tr-TR");
  for (const { id, number } of tables.has(DOCUMENT)
    ? all<{ id: string; number: string | null }>(
        `SELECT id, number FROM ${DOCUMENT} WHERE status = 'final' AND direction = 'sales'
            AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY date, id`,
        list([...untied].filter((id) => !idsOf(DOCUMENT).has(id)))
      )
    : [])
    stays.push({
      reason: "otherDocument",
      table: DOCUMENT,
      id,
      number,
      isNamed: [
        ...all(`SELECT * FROM ${DOCUMENT} WHERE id = ?`, id),
        ...all(`SELECT * FROM ${DOCUMENT_LINE} WHERE document_id = ?`, id),
      ].some((row) => fold(JSON.stringify(row)).includes(fold(root.name))),
    });
  const shared = [...idsOf(DOCUMENT)].filter((id) =>
    ordersOf(id).some((order) => !idsOf(JOB).has(order))
  );
  if (shared.length > 0)
    for (const { id, number } of all<{ id: string; number: string | null }>(
      `SELECT id, number FROM ${DOCUMENT} WHERE id IN (SELECT value FROM json_each(?)) ORDER BY date, id`,
      list(shared)
    ))
      blockers.push({ reason: "sharedDocument", table: DOCUMENT, id, number });
  blockers.push(...ownBlockers({ idsOf: (table) => [...idsOf(table)] }));

  const counts: Record<string, number> = {};
  for (const [table, ids] of claims) {
    if (table.startsWith("data_")) continue;
    const { commonColumns } = registry.get(table);
    const { key } = tables.get(table) as LinkedTable;
    const [{ count }] = all<{ count: number }>(
      `SELECT COUNT(*) AS count FROM "${table}" WHERE "${key}" IN (SELECT value FROM json_each(?))
          ${commonColumns ? "AND deleted_at IS NULL" : ""}`,
      list(ids)
    ) as [{ count: number }];
    if (count > 0) counts[table] = count;
  }
  const documents = new Map<
    string,
    { count: number; issued: number; totals: RemovalAmount[] }
  >();
  if (tables.has(DOCUMENT))
    for (const row of all<{
      type: string;
      currency: string;
      count: number;
      issued: number;
      amount: number;
    }>(
      `SELECT type, currency, COUNT(*) AS count, SUM(status = 'final') AS issued,
              SUM(payable_amount) AS amount
         FROM ${DOCUMENT} WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))
        GROUP BY type, currency ORDER BY type, currency`,
      list(idsOf(DOCUMENT))
    )) {
      const of = documents.get(row.type) ?? { count: 0, issued: 0, totals: [] };
      documents.set(row.type, {
        count: of.count + row.count,
        issued: of.issued + row.issued,
        totals: [...of.totals, { currency: row.currency, amount: row.amount }],
      });
    }
  const kinds = has(["attachment_version", "file_hash"])
    ? all<{ kind: string; count: number }>(
        `SELECT f.kind AS kind, COUNT(*) AS count FROM attachment_document d
           JOIN attachment_version v ON v.document_id = d.id AND v.no = d.current_no
           JOIN attachment_file f ON f.hash = v.file_hash
          WHERE d.deleted_at IS NULL AND d.id IN (SELECT value FROM json_each(?)) GROUP BY f.kind`,
        list(idsOf("attachment_document"))
      )
    : [];
  const filesOf = (isImage: boolean): number =>
    kinds
      .filter(({ kind }) => (kind === "image") === isImage)
      .reduce((sum, { count }) => sum + count, 0);

  const collections = lines.filter(({ isCollection }) => isCollection === 1);
  const paid = new Map<string, number>();
  for (const line of collections)
    paid.set(line.currency, (paid.get(line.currency) ?? 0) + line.paid);
  const taken = new Map<string, number>();
  for (const { account, part } of lines)
    taken.set(account, (taken.get(account) ?? 0) + part);
  const tills = all<{
    id: string;
    name: string;
    currency: string;
    balance: number;
  }>(
    tables.has("treasury_account")
      ? `SELECT a.id AS id, a.name AS name, a.currency AS currency,
                (SELECT SUM(m.amount) FROM treasury_movement m WHERE m.account_id = a.id) AS balance
           FROM treasury_account a WHERE a.id IN (SELECT value FROM json_each(?)) ORDER BY a.name, a.id`
      : "SELECT NULL AS id WHERE ? IS NULL",
    list(taken.keys())
  ).flatMap((till) => {
    const amount = taken.get(till.id) as number;
    return amount === 0
      ? []
      : [{ ...till, amount, balance: till.balance - amount }];
  });
  if (tables.has(CHEQUE))
    for (const { id, number } of all<{ id: string; number: string }>(
      isWhole
        ? `SELECT id, serial_no AS number FROM ${CHEQUE}
            WHERE status <> 'in_portfolio' AND party_account_id IN (SELECT value FROM json_each(?1))
               OR location_party_account_id IN (SELECT value FROM json_each(?1)) ORDER BY id`
        : `SELECT id, serial_no AS number FROM ${CHEQUE} WHERE entry_party_movement_id IN (
             SELECT credit_id FROM party_allocation WHERE debit_id IN (SELECT value FROM json_each(?1))
                AND deleted_at IS NULL AND reversal_of IS NULL AND reversed_by IS NULL) ORDER BY id`,
      isWhole ? list(accounts) : ledger
    ))
      blockers.push({ reason: "cheque", table: CHEQUE, id, number });
  const remaining = tables.has("billingschedule_installment")
    ? all<RemovalAmount>(
        `SELECT p.currency AS currency, SUM(i.amount) AS amount
           FROM billingschedule_installment i JOIN billingschedule_plan p ON p.id = i.plan_id
          WHERE i.status = 'planned' AND p.status = 'active' AND i.deleted_at IS NULL
            AND i.id IN (SELECT value FROM json_each(?)) GROUP BY p.currency ORDER BY p.currency`,
        list(idsOf("billingschedule_installment"))
      )
    : [];

  const otherCustomers =
    type === "object" && tables.has(JOB)
      ? all<{ id: string; name: string; workOrders: number }>(
          `SELECT a.id AS id, a.name AS name, COUNT(*) AS workOrders
             FROM ${JOB} w JOIN ${ACCOUNT} a ON a.id = w.customer_account_id
            WHERE w.deleted_at IS NULL AND w.id IN (SELECT value FROM json_each(?1))
              AND NOT EXISTS (SELECT 1 FROM asset_ownership o WHERE o.object_id = ?2 AND o.role = 'owner'
                 AND o.to_date IS NULL AND o.deleted_at IS NULL AND o.party_id IN (a.id, a.contact_id))
            GROUP BY a.id ORDER BY a.name, a.id`,
          list(idsOf(JOB)),
          subject
        )
      : [];
  const reading = {
    name: root.name,
    counts,
    objects: tables.has(OBJECT)
      ? all<{ id: string; name: string }>(
          `SELECT id, code AS name FROM ${OBJECT}
            WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY code, id`,
          list(idsOf(OBJECT))
        )
      : [],
    photos: filesOf(true),
    files: filesOf(false),
    documents: [...documents].map(([of, sums]) => ({ type: of, ...sums })),
    payments: {
      count: new Set(collections.map(({ movement }) => movement)).size,
      totals: [...paid].map(([currency, amount]) => ({ currency, amount })),
    },
    accounts: tills,
    remaining,
    otherCustomers,
    stays,
    blockers,
  };
  return {
    reading: {
      ...reading,
      token: sha256Hex(
        JSON.stringify([
          reading,
          [...claims].map(([table, ids]) => [table, [...ids].sort()]).sort(),
        ])
      ),
    },
    claims,
    ties,
    lines: lines
      .filter(({ part }) => part !== 0)
      .map(({ id, part }) => ({ id, amount: part })),
    money,
    accounts: isWhole ? [...accounts] : [],
  };
};

/**
 * Reads what a customer or a vehicle is whole with, and changes nothing. A customer goes with the
 * vehicles only their own work was done on, their work, documents, debts, files and contracts; a
 * vehicle with all the work done on it, whoever's it was. What another record is owed stays
 * (`stays`), and rows no rule knows hold the removal (`blockers`), so nothing is lost unseen.
 * Answers null for a record that is not there.
 */
const readRemoval = (
  options: RemovalOptions,
  subject: RemovalSubject
): RemovalReading | null => findRemoval(options, subject)?.reading ?? null;

export type {
  FoundRemoval,
  RemovalAmount,
  RemovalBlocker,
  RemovalOptions,
  RemovalReading,
  RemovalRole,
  RemovalScope,
  RemovalStay,
  RemovalSubject,
  RemovedDocuments,
};
export { findRemoval, LEDGER_TABLES, readRemoval };
