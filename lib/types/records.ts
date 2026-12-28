import type { FieldIssue, ScaleName, WireCell } from "@handijitcom/data";

import type { Refusal } from "../shared/ops/answers";

/**
 * A text the user reads: Turkish as written (`"Ürün kodu"`), or one of the engine's term keys
 * (`{ term: "product" }`), which a sector package may rename (`Lastik`). A term key names one
 * grammatical form; its other forms are keys of their own (`product.plural`, `product.acc`).
 */
type TextRef = string | { readonly term: string };

/** The decimal digits of a scaled whole number (data contract §4.1); a `kurus` amount is its currency's. */
type NumberScale = ScaleName;

/**
 * What an amount is in: a currency code (`"USD"`, `"HAS-G"` for fine gold in grams), or the field
 * of the same record that chooses it (`{ field: "currency" }`, a choice or a text).
 */
type FieldCurrency = string | { readonly field: string };

/** How the next code of a code field is made when a new record leaves it empty. */
type CodeSequence = {
  /** The series key in `data_sequence` (`stocksales.product`). */
  readonly key: string;
  /** Text before the number (`U` → `U00001`). */
  readonly prefix?: string;
  /** The least number of digits. Default 5. */
  readonly width?: number;
};

/**
 * What a field holds, and so its column, its control, its check and its import and export
 * reading:
 *
 * - `text`: free text, trimmed; `multiline` for a note.
 * - `code`: a code the user sees (a product code, a barcode), unique among live records with a
 *   folded key column `<field>_key` (data contract §8.4); a `sequence` fills a new record's empty
 *   code.
 * - `number`: a scaled whole number (data contract §4.1: `kurus`, `qty4`, `price4`, `rate6`,
 *   `pct2`, `ppm`); `min` and `max` in the same scale. `currency` says what an amount (`kurus`,
 *   `price4`, `qty4`) is in, so the screen writes "USD" beside it and not "TL"; a `kurus` amount
 *   then has the digits of that currency's smallest unit (HAS-G: 3, a milligram).
 * - `integer`: a plain whole number (a count of days, a shelf number).
 * - `boolean`; `date` (`YYYY-MM-DD`); `instant` (ISO 8601 UTC); `time-of-day` (`HH:MM`);
 *   `wall-time` (`YYYY-MM-DDTHH:MM`, the company's local clock, ORTAK §5: never turned to UTC).
 * - `choice`: one of fixed values, each with its label.
 * - `ref`: the id of another record of the same engine (`record`, a foreign key) or of another
 *   package's table (`table`); `display` is the field of that record a list shows.
 * - `ref-list`: several references at once (a card's tags), the same `record`, `display` and
 *   `table`; its value is a list of distinct ids (no value: the empty list), kept as JSON
 *   text (data's `json` column) without a foreign key. A `ref` filter over it matches a record
 *   that has any of the filter's ids.
 * - `rows`: a small table inside the record (a rule's stage shares: a stage and a percent per
 *   row); `columns` are its sub-fields, each a `text`, `number`, `integer`, `boolean`, `date`,
 *   `time-of-day`, `choice` or `ref` with its label and the same checks as a field of that kind. Its
 *   value is a list of rows (no value: the empty list), each with every column (an empty one
 *   null, a boolean false), kept as JSON text (data's `json` column); at most `maxRows` rows
 *   (default 100). Never searched, filtered, sorted, a unique key or the import key.
 * - `phone` (a Turkish number kept in E.164, `+905321234567`, in the field and in
 *   `<field>_e164`, data contract §6), `email` (lower case), `iban` (no spaces, upper case),
 *   `vkn` and `tckn` (digits only), each checked by `@handijitcom/tr`.
 */
type FieldKind =
  | {
      readonly kind: "text";
      readonly maxLength?: number;
      readonly multiline?: boolean;
    }
  | {
      readonly kind: "code";
      readonly maxLength?: number;
      readonly sequence?: CodeSequence;
    }
  | {
      readonly kind: "number";
      readonly scale: NumberScale;
      readonly min?: number;
      readonly max?: number;
      /** Default TRY. In a `rows` field's column only a code. */
      readonly currency?: FieldCurrency;
    }
  | {
      readonly kind: "integer";
      readonly min?: number;
      readonly max?: number;
      /**
       * Whether the screen groups it by three ("1.250"); default true. False for a number that is
       * no quantity, written as it is: a model year reads "2019", never "2.019", in the
       * export too, where it is a number a sheet can sort and count with.
       */
      readonly grouping?: boolean;
    }
  | { readonly kind: "boolean" }
  | { readonly kind: "date" }
  | { readonly kind: "instant" }
  | { readonly kind: "time-of-day" }
  | { readonly kind: "wall-time" }
  | {
      readonly kind: "choice";
      readonly options: readonly {
        readonly value: string;
        readonly label: TextRef;
      }[];
    }
  | {
      readonly kind: "ref";
      /** A record of the same engine, by its definition's `id`. */
      readonly record: string;
      /** The field of that record a list and a picker show (`name`, `code`). */
      readonly display: string;
      /** Another package's table instead (`cari_account`); the record is then its entity. */
      readonly table?: string;
    }
  | {
      readonly kind: "ref-list";
      /** Records of the same engine, by their definition's `id`. */
      readonly record: string;
      /** The field of those records a list and a picker show. */
      readonly display: string;
      /** Another package's table instead (`party_tag`). */
      readonly table?: string;
    }
  | {
      readonly kind: "rows";
      /** The sub-fields of a row by name (`snake_case`), in the order a row shows them. */
      readonly columns: Readonly<Record<string, RowsColumnDef>>;
      /** The most rows the field keeps, 1 to 1000. Default 100. */
      readonly maxRows?: number;
    }
  | { readonly kind: "phone" }
  | { readonly kind: "email" }
  | { readonly kind: "iban" }
  | { readonly kind: "vkn" }
  | { readonly kind: "tckn" };

/** The kinds a `rows` field's column may be. */
type RowsColumnKind =
  | "ref"
  | "text"
  | "number"
  | "integer"
  | "boolean"
  | "date"
  | "time-of-day"
  | "choice";

/**
 * One column of a `rows` field: a plain field kind (`RowsColumnKind`) with its own options and
 * bounds, its label, and whether every row must fill it.
 */
type RowsColumnDef = Extract<FieldKind, { readonly kind: RowsColumnKind }> & {
  readonly label: TextRef;
  /** A row without a value here is refused. Default false. */
  readonly required?: boolean;
};

/** A `rows` field's row as kept: each column's value (none: null; a boolean false). */
type RowsRow<
  C extends Readonly<Record<string, RowsColumnDef>> = Readonly<
    Record<string, RowsColumnDef>
  >,
> = {
  readonly [K in keyof C]: C[K] extends { readonly kind: "boolean" }
    ? boolean
    : C[K] extends { readonly required: true }
      ? FieldValue<C[K]>
      : FieldValue<C[K]> | null;
};

/** The kind names of `FieldKind`. */
type FieldKindName = FieldKind["kind"];

/**
 * When a field is asked: another field of the record, a choice or a yes or no, has this value (or
 * one of these). A number or an integer is asked with a list of its values as they are kept
 * (`[0]`; 2.26).
 */
type FieldCondition = {
  readonly field: string;
  readonly is: string | boolean | readonly (string | number)[];
};

/** One field of a record: its kind and how the record screen and the checks treat it. */
type FieldDef = FieldKind & {
  readonly label: TextRef;
  /** A save without a value is refused with the field named. Default false. */
  readonly required?: boolean;
  /**
   * The field belongs to one answer of another ("Şirket adı" to "Kurumsal"): asked, and with
   * `required` required, only while that field has the value. A save that hides it empties it, so
   * its column may be empty even with `required`.
   */
  readonly visibleWhen?: FieldCondition;
  /** The value of a new record when the input leaves it out. */
  readonly default?: string | number | boolean;
  /** Folded into the record's `search` column (data contract §8.1). */
  readonly search?: boolean;
  /** Only this installation's value (data contract §2.6); never synced or exported. */
  readonly local?: boolean;
  /**
   * A bond (data contract §2.1, like `reversed_by`): the one kind of value a final document may
   * still have written. Declared to `@handijitcom/data` as a bond column (`link`), so the sync and
   * the merge treat it as theirs (last writer wins); a save writes it with the store's `link`.
   * Only on a document's field that is one nullable column: not required, no default, not a
   * boolean, local, searched, the final field, a code, a phone or a text the list orders by.
   */
  readonly bond?: boolean;
  /** Shown, never written by a save, an import or a bulk update: a service keeps it. */
  readonly readOnly?: boolean;
  /** One sentence under the control. */
  readonly help?: TextRef;
  /** The field's name in the engine specification (`urun_kodu`), for the README mapping. */
  readonly specName?: string;
};

/** A record's fields by column name (`snake_case`, data contract §3.1). */
type FieldMap = Readonly<Record<string, FieldDef>>;

/**
 * The value of a field as a row holds it: text, a whole number, a boolean, a list of ids, or a
 * `rows` field's rows.
 */
type FieldValue<D> = D extends { readonly kind: "boolean" }
  ? boolean
  : D extends { readonly kind: "number" | "integer" }
    ? number
    : D extends { readonly kind: "ref-list" }
      ? readonly string[]
      : D extends {
            readonly kind: "rows";
            readonly columns: infer C extends Readonly<
              Record<string, RowsColumnDef>
            >;
          }
        ? readonly RowsRow<C>[]
        : string;

/** The common columns every row has (data contract §2.1). */
type RecordRowBase = {
  readonly id: string;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
};

/**
 * A stored record: its common columns and its fields (a field without a value is null; a
 * boolean is false and a `ref-list` or `rows` field the empty list).
 */
type RowOf<F extends FieldMap = FieldMap> = RecordRowBase & {
  readonly [K in keyof F]: F[K] extends {
    readonly kind: "boolean" | "ref-list" | "rows";
  }
    ? FieldValue<F[K]>
    : F[K] extends { readonly visibleWhen: FieldCondition }
      ? FieldValue<F[K]> | null
      : F[K] extends { readonly required: true }
        ? FieldValue<F[K]>
        : FieldValue<F[K]> | null;
};

/**
 * What a save takes: the fields to write (left out: the default on a new record, unchanged on an
 * existing one), and for an existing record its `id` and the `version` it was read at.
 */
type RowInput<F extends FieldMap = FieldMap> = {
  readonly id?: string;
  readonly version?: number;
  /** The questions of earlier refusals (`details.accept`) answered with yes; never kept. */
  readonly accept?: readonly string[];
} & { readonly [K in keyof F]?: FieldValue<F[K]> | null };

/** What a record-level rule is told about the save it checks. */
type RuleContext<F extends FieldMap = FieldMap> = {
  /** True for a new record. */
  readonly isNew: boolean;
  /** The stored record before the save; null for a new one. */
  readonly previous: RowOf<F> | null;
};

/** What a sample data function is given: the sample ids already made, by record. */
type SampleContext = {
  /** The ids of the sample rows of another record seeded before this one. */
  readonly idsOf: (record: string) => readonly string[];
};

/**
 * A filter of the list's filter bar. `choice` and `ref` take values of the field (any of them;
 * over a `ref-list`, a record that has any of them),
 * `boolean` yes or no, `range` a lower and an upper bound of a number field (both included, in
 * its scale), `date-range` a first and a last day of a date field (both included).
 */
type FilterKind = "choice" | "ref" | "boolean" | "range" | "date-range";

/** One filter of a record's list. */
type FilterDef<K extends string = string> = {
  /** Lower-case letters, digits and `-`; the key of its value in a query. */
  readonly id: string;
  readonly label: TextRef;
  readonly field: K;
  readonly kind: FilterKind;
};

/** A filter's value in a query. */
type FilterValue =
  | readonly string[]
  | boolean
  | { readonly from?: number | null; readonly to?: number | null }
  | { readonly from?: string | null; readonly to?: string | null };

/** One column of the record's list. */
type ListColumn<K extends string = string> = {
  readonly field: K;
  /** Its width in pixels; default the screen's. */
  readonly width?: number;
  /** Default `end` for a number, `start` otherwise. */
  readonly align?: "start" | "end";
  /** Whether a click on its header sorts by it (text by its Turkish sort key). Default true. */
  readonly sortable?: boolean;
  /**
   * How readily it gives way when the columns do not fit the list (a list beside a record's
   * panel): a whole number from 1, the highest given way first, hidden until they fit; a column
   * without one never gives way. The record's panel still shows the hidden values.
   */
  readonly priority?: number;
};

/** An order of the list. */
type RecordSort<K extends string = string> = {
  readonly field: K;
  readonly direction: "asc" | "desc";
};

/**
 * A record of an engine as one declaration (HIZLI_URETIM §3.3): its table, its checks, its list,
 * its import, export and print and its bulk actions come from it; only the domain's own rule
 * (`rules`) and the screen that fits no pattern are written by hand.
 */
type RecordDefinition<F extends FieldMap = FieldMap> = {
  /** Lower-case letters, digits and `_` (`product`): its table is `<engine prefix><id>`. */
  readonly id: string;
  /** The engine module it belongs to: its screen and channels are off with the module. */
  readonly module: string;
  /**
   * `main` (ana) or `document` (belge, data contract §1): a document's `final` field, once it
   * has a value, makes the record unchangeable.
   */
  readonly class: "main" | "document";
  /** For a `document`: the field whose value makes it final. */
  readonly final?: keyof F & string;
  /**
   * Its channel names' base (`products` → `products:save`); default its id with `-` for `_`.
   * ORTAK §10 names it `module.record` (`party.account` → `party.account:save`): lower-case
   * letters, digits and `-`, in one part or two joined by one dot.
   */
  readonly channel?: string;
  /** The term keys of one record and of many (`product`, `product.plural`). */
  readonly terms: { readonly one: string; readonly many: string };
  readonly fields: F;
  /** The field that names a record in a title, a picker and an undo step. */
  readonly title: keyof F & string;
  /** Records shown as tabs of its detail: each `record`'s `via` field refers to this one. */
  readonly children?: readonly {
    readonly record: string;
    readonly via: string;
    readonly label: TextRef;
  }[];
  /** Fields unique together among live records (a code field is unique on its own already). */
  readonly unique?: readonly (readonly (keyof F & string)[])[];
  /** The domain's own record-level rule: each issue names a field and how to correct it. */
  // Method syntax on purpose: a definition of its own fields is passed where any record is
  // taken (`RecordDefinition`), which a function property's strict parameter check would refuse.
  rules?(row: RowOf<F>, context: RuleContext<F>): readonly FieldIssue[];
  readonly list: {
    readonly columns: readonly ListColumn<keyof F & string>[];
    readonly defaultSort: RecordSort<keyof F & string>;
    readonly filters?: readonly FilterDef<keyof F & string>[];
    /** Rows a page holds. Default 100. */
    readonly pageSize?: number;
    /**
     * 2.32: the numbers added up over every record a search and filters find, for the line under
     * the list ("40 iş · 142.300,00 TL · kalan 21.480,00 TL"). Given, the record has the channel
     * `<channel>:totals`, which takes the list's query and answers `RecordTotals`.
     */
    readonly totals?: readonly (keyof F & string)[];
  };
  /**
   * The spreadsheet import (csv, xlsx): the field that finds an existing record to update (a
   * code, none: every row is new) and the header texts each field is also known by; `false`
   * for none. Every field that is not read-only can be mapped.
   */
  readonly import?:
    | false
    | {
        readonly key?: keyof F & string;
        readonly headers?: { readonly [K in keyof F]?: readonly string[] };
        /**
         * The duplicate hint: the fields (a code, a phone, an e-mail, an IBAN, a VKN or a TCKN)
         * by which a row that adds a record finds live records it may be (an account by its
         * phone or tax number). Each is compared in its stored form (a code by its folded key,
         * a phone in E.164); the dry run names the candidates and the matched fields, and the
         * request's `choices` add the row anyway, update a candidate or skip it.
         */
        readonly duplicates?: readonly (keyof F & string)[];
        /**
         * 2.7: the form a field is compared in, for the key and the duplicate hint, when the
         * same thing is written in more than one way: `{ plate: (text) => text.replace(/\s/g, "") }`
         * makes "34ABC123" and "34 ABC 123" one. What is kept is what the file says.
         */
        readonly fold?: {
          readonly [K in keyof F]?: (text: string) => string;
        };
      };
  /** The export's columns (default the list's); `false` for none. */
  readonly export?:
    false | { readonly columns?: readonly (keyof F & string)[] };
  /**
   * What it prints: the list, one record by a `@handijitcom/doc-template` template, labels of its
   * fields; `false` for nothing.
   */
  readonly print?:
    | false
    | {
        readonly list?: boolean;
        readonly detail?: { readonly template: string };
        readonly label?: {
          readonly template: string;
          readonly fields: readonly (keyof F & string)[];
        };
      };
  /** The list's bulk actions: the fields a bulk update may set, and bulk removal. */
  readonly bulk?: {
    readonly update?: readonly (keyof F & string)[];
    readonly remove?: boolean;
  };
  /** `@handijitcom/access` permission keys: to read, to write, to remove (default `write`). */
  readonly permissions?: {
    readonly read: string;
    readonly write: string;
    readonly remove?: string;
  };
  /** Its sample rows (data contract §9.5), seeded marked in `data_sample`. */
  sample?(context: SampleContext): readonly RowInput<F>[];
};

/** What lists a record: search, filters, an order, a page. */
type RecordQuery = {
  /** Words that must each start a word of the record's search text (data contract §8.1). */
  readonly search?: string;
  /** Values by filter id. */
  readonly filters?: Readonly<Record<string, FilterValue>>;
  /** Default the list's `defaultSort`. */
  readonly sort?: RecordSort;
  /** The page after the one that answered it (`nextCursor`); none: the first page. */
  readonly cursor?: string | null;
  /** Default the list's `pageSize`; at most 1000. */
  readonly limit?: number;
  /** `exclude` (default): live records; `only`: the bin. */
  readonly deleted?: "exclude" | "only";
  /**
   * 2.14: how far a searched or filtered list is counted (`LIST_COUNT_LIMIT`): past it `total` is
   * the limit and `isTotalCapped` says there are more. A list with neither is always counted whole.
   * Default: none, the exact count.
   */
  readonly countLimit?: number;
};

/** One page of a list. */
type RecordPage<R = RowOf> = {
  readonly rows: readonly R[];
  /** The cursor of the next page; null on the last one. */
  readonly nextCursor: string | null;
  /** How many records the query finds over every page. */
  readonly total: number;
  /** 2.14: true when the count stopped at the query's `countLimit`: there are more than `total`. */
  readonly isTotalCapped?: boolean;
};

/** What a list's query finds over every page: how many records, and the sums of `list.totals`. */
type RecordTotals = {
  readonly count: number;
  /** By field, as the field is kept (kuruş); 0 where nothing is found. */
  readonly sums: Readonly<Record<string, number>>;
};

/** A record, or why it cannot be read or written. */
type RecordAnswer<R = RowOf> = { readonly ok: true; readonly row: R } | Refusal;

/** A record and the version it was read at: what a removal and a bulk action name. */
type RecordVersion = { readonly id: string; readonly version: number };

/** A bulk update: the records and the fields to set on each (only `bulk.update` fields). */
type RecordBulkUpdate<F extends FieldMap = FieldMap> = {
  readonly items: readonly RecordVersion[];
  readonly patch: { readonly [K in keyof F]?: FieldValue<F[K]> | null };
};

/** What a bulk action did: the records it changed, and those it left with the reason. */
type RecordBulkReport = {
  readonly ok: true;
  readonly changed: number;
  readonly skipped: readonly {
    readonly id: string;
    readonly code: string;
    readonly message: string;
  }[];
};

/** A file's rows to import, read by `@handijitcom/data/sheet` and mapped by the import wizard. */
type RecordImportRequest = {
  /** The file's name, kept with the batch. */
  readonly fileName: string;
  /** The data rows (the header row left out), each cell as it crosses a process boundary. */
  readonly rows: readonly (readonly WireCell[])[];
  /** Field → column index, or null for "do not use" (`suggestMapping`). */
  readonly mapping: Readonly<Record<string, number | null>>;
  /** The sheet's row number of the first data row, for the report. Default 2. */
  readonly firstRow?: number;
  /**
   * What to do with a row by the sheet's row number: one that is like a live record or an earlier
   * row, or (2.15) `skip` for one that would update a record. A row without a choice is written.
   */
  readonly choices?: readonly RecordImportChoice[];
  /**
   * 2.33: the questions answered with yes (a report's `asks`), for the rows that ask them alone;
   * never kept.
   */
  readonly accept?: readonly string[];
};

/** 2.33: a question some rows of a file ask before they are written (`details.accept`). */
type RecordImportAsk = {
  /** The word the request's `accept` answers it with. */
  readonly accept: string;
  /** How many rows ask it. */
  readonly count: number;
  /** The one question for all of them, as the user reads it. */
  readonly message: string;
};

/**
 * A row's choice over its duplicate candidates: add it as a new record (the default), update
 * one of its candidates (`id`) with its cells, or leave it out.
 */
type RecordImportChoice =
  | { readonly row: number; readonly action: "new" }
  | { readonly row: number; readonly action: "update"; readonly id: string }
  | { readonly row: number; readonly action: "skip" };

/** A live record a row may be a duplicate of, and the fields it matched by. */
type RecordImportCandidate = {
  readonly id: string;
  readonly fields: readonly string[];
  /** 2.15: the record's title, when it is a text a person reads. */
  readonly title?: string;
};

/** 2.15: the earlier row of the same file a row repeats, and the fields that are the same. */
type RecordImportRepeat = {
  readonly row: number;
  readonly fields: readonly string[];
};

/** What one row of an import does, or why it cannot. */
type RecordImportRow = {
  /** The sheet's row number. */
  readonly row: number;
  /** `skip`: left out by its choice. */
  readonly action: "create" | "update" | "skip" | "error";
  /** The record it updates, or the record a commit added. */
  readonly id: string | null;
  /** What keeps the row out, each with its field. */
  readonly issues: readonly FieldIssue[];
  /** What was changed on the way in (a number rounded to its scale). */
  readonly warnings: readonly FieldIssue[];
  /**
   * The live records a row that adds one is like: by the duplicate hint, in its order, then by the
   * title or by every value the row gives. Given with a duplicate hint, or when there is one.
   */
  readonly candidates?: readonly RecordImportCandidate[];
  /** 2.15: the earlier row of the file this one repeats. */
  readonly repeats?: RecordImportRepeat;
  /** 2.15: it says what a live record or an earlier row says: the wizard's default is to skip it. */
  readonly isLikelySame?: true;
  /** 2.15: an update that changes nothing: the record already says what the file does. */
  readonly isUnchanged?: true;
  /** 2.33: the questions it is written by a yes to; one already answered is not among them. */
  readonly asks?: readonly Pick<RecordImportAsk, "accept" | "message">[];
};

/** A dry run's or a commit's report: the counts and every row. */
type RecordImportReport = {
  readonly createCount: number;
  readonly updateCount: number;
  readonly errorCount: number;
  readonly warningCount: number;
  /** The rows left out by their choice (given with a duplicate hint, or when there are any). */
  readonly skipCount?: number;
  /**
   * 2.33: the rows a yes is still needed for, and each question once. They are no errors and count
   * among the created and the updated; a commit is refused until each is answered.
   */
  readonly askCount?: number;
  readonly asks?: readonly RecordImportAsk[];
  readonly rows: readonly RecordImportRow[];
};

/** A commit's answer: the batch to undo it by, or the refusal (rows with errors). */
type RecordImportCommit =
  | {
      readonly ok: true;
      readonly batchId: number;
      readonly report: RecordImportReport;
    }
  | (Refusal & { readonly report?: RecordImportReport });

/** What taking an import back did: the records taken back, and those left with the reason. */
type RecordImportUndo = {
  readonly ok: true;
  readonly done: number;
  /** 1.10: an id is a number or a text, as data 2.3+ gives it (a record's UUID). */
  readonly skipped: readonly {
    readonly id: number | string;
    readonly reason: string;
  }[];
};

/** A list as a spreadsheet's rows (`@handijitcom/data/sheet`'s `exportTables` writes it). */
type RecordExportTable = {
  readonly name: string;
  readonly columns: readonly {
    readonly header: string;
    /** None: a number is written as it is, ungrouped (a year). */
    readonly kind?:
      "text" | "number" | "integer" | "money" | "date" | "datetime" | "percent";
  }[];
  /**
   * A scaled number as a real number (data contract §4.4), a day and an instant (on the
   * company's wall clock) as a date, a boolean as Evet or Hayır, an option as its label, a
   * reference as its record's display text.
   */
  readonly rows: readonly (readonly (string | number | Date | null)[])[];
};

/** What to print: the list (a query), one record's detail, or labels of records. */
type RecordPrintRequest =
  | { readonly kind: "list"; readonly query?: RecordQuery }
  | { readonly kind: "detail"; readonly id: string }
  | { readonly kind: "label"; readonly ids: readonly string[] };

/** The data a print is made from; the page renders it with its template. */
type RecordPrintModel<R = RowOf> = {
  readonly kind: "list" | "detail" | "label";
  /** The `@handijitcom/doc-template` template; null for the list's table. */
  readonly template: string | null;
  /** The fields printed, in order. */
  readonly fields: readonly string[];
  readonly rows: readonly R[];
};

/**
 * A record's channels as the page calls them (each one a channel of `recordChannels`): what
 * `@handijitcom/app-kit`'s record screen takes.
 */
type RecordClient<F extends FieldMap = FieldMap> = {
  readonly list: (query: RecordQuery) => Promise<RecordPage<RowOf<F>>>;
  readonly get: (id: string) => Promise<RecordAnswer<RowOf<F>>>;
  readonly save: (input: RowInput<F>) => Promise<RecordAnswer<RowOf<F>>>;
  readonly remove: (item: RecordVersion) => Promise<RecordAnswer<RowOf<F>>>;
  readonly restore: (item: RecordVersion) => Promise<RecordAnswer<RowOf<F>>>;
  readonly bulkUpdate: (
    input: RecordBulkUpdate<F>
  ) => Promise<RecordBulkReport | Refusal>;
  readonly bulkRemove: (input: {
    readonly items: readonly RecordVersion[];
  }) => Promise<RecordBulkReport | Refusal>;
  readonly export: (query: RecordQuery) => Promise<RecordExportTable>;
  readonly importPreview: (
    input: RecordImportRequest
  ) => Promise<RecordImportReport>;
  readonly importCommit: (
    input: RecordImportRequest
  ) => Promise<RecordImportCommit>;
  readonly importUndo: (batchId: number) => Promise<RecordImportUndo>;
  readonly print: (
    input: RecordPrintRequest
  ) => Promise<RecordPrintModel<RowOf<F>> | Refusal>;
};

export type {
  CodeSequence,
  FieldCurrency,
  FieldCondition,
  FieldDef,
  FieldKind,
  FieldKindName,
  FieldMap,
  FieldValue,
  RowsColumnDef,
  RowsColumnKind,
  RowsRow,
  FilterDef,
  FilterKind,
  FilterValue,
  ListColumn,
  NumberScale,
  RecordAnswer,
  RecordBulkReport,
  RecordBulkUpdate,
  RecordClient,
  RecordDefinition,
  RecordExportTable,
  RecordImportAsk,
  RecordImportCandidate,
  RecordImportRepeat,
  RecordImportChoice,
  RecordImportCommit,
  RecordImportReport,
  RecordImportRequest,
  RecordImportRow,
  RecordImportUndo,
  RecordPage,
  RecordPrintModel,
  RecordPrintRequest,
  RecordQuery,
  RecordRowBase,
  RecordSort,
  RecordTotals,
  RecordVersion,
  RowInput,
  RowOf,
  RuleContext,
  SampleContext,
  TextRef,
};
