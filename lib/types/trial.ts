/**
 * The window a trial counter counts in: `total` every counted row, `structure` the same for
 * setup records (warehouses, branches, cash desks; listed apart in Settings), `monthly` the rows
 * of the company's current calendar month, `daily` those of its current day.
 */
type TrialWindow = "total" | "structure" | "monthly" | "daily";

/**
 * Where a counter's value comes from: `data`, the rows the data process counts
 * (`createTrialUsage`); `main`, what main knows itself and the data process does not (the
 * devices paired over the local network, `okutma_cihazi`), given to the guard as `mainCounts`.
 */
type TrialCounterSource = "data" | "main";

/** What `defineTrialCounters` takes for one limit; `source` defaults to `data`. */
type TrialCounterSpec = {
  /** The license's limit name; lower-case letters, digits and `_`. */
  readonly key: string;
  /** What is counted, as the user reads it in the refusal ("ürün", "belge"). */
  readonly label: string;
  readonly window: TrialWindow;
  readonly source?: TrialCounterSource;
};

/** One limit of the trial, by the key the license names it (`urun`, `depo`, `belge_aylik`). */
type TrialCounter = {
  /** The license's limit name; lower-case letters, digits and `_`. */
  readonly key: string;
  /** What is counted, as the user reads it in the refusal ("ürün", "belge"). */
  readonly label: string;
  readonly window: TrialWindow;
  readonly source: TrialCounterSource;
};

/**
 * How the data process counts a counter: the live rows of a table, with a condition, and for a
 * monthly or daily counter the column that dates them. Pure, so a sector package can declare it.
 */
type TrialCountQuery = {
  /** The table counted (`stock_lot`, `stocksales_document`). */
  readonly table: string;
  /** SQL over the row as `t` (`t.status = 'approved'`). */
  readonly where?: string;
  /** The column that puts the row in a month or a day: an instant or a calendar day. */
  readonly time?: {
    readonly column: string;
    readonly kind: "instant" | "date";
  };
  /** Count soft-deleted rows too (a monthly counter of documents that were later deleted). */
  readonly includeDeleted?: boolean;
};

/** A declared count of one counter, as `createTrialUsage` takes it. */
type TrialCountDeclaration = TrialCountQuery & { readonly counter: string };

/**
 * A counter a sector package adds to its engine's (SKT's `parti`, Barkodlu's `okutma_cihazi`):
 * counted in the data process by its `count`, or in main (`source: "main"`), which then has no
 * count here.
 */
type SectorTrialCounter =
  | {
      readonly key: string;
      readonly label: string;
      readonly window: TrialWindow;
      readonly source?: "data";
      readonly count: TrialCountQuery;
    }
  | {
      readonly key: string;
      readonly label: string;
      readonly window: TrialWindow;
      readonly source: "main";
    };

/** A checked, frozen list of trial counters (`defineTrialCounters`). */
type TrialCounters = {
  /** Every counter, in the order given. */
  readonly list: readonly TrialCounter[];
  /** Every key, in the order given. */
  readonly keys: readonly string[];
  readonly has: (key: string) => boolean;
  /** The counter of that key; throws `TypeError` for a key never defined. */
  readonly get: (key: string) => TrialCounter;
};

/**
 * The company's current month or day as instants and calendar days, both ends: `from` and
 * `fromDate` included, `to` and `toDate` not.
 */
type TrialPeriod = {
  readonly from: string;
  readonly to: string;
  readonly fromDate: string;
  readonly toDate: string;
};

/** What `subscription.check` answers (structurally `@handijitcom/subscription`'s `AccessCheck`). */
type AccessCheckLike =
  | { readonly isAllowed: true }
  | {
      readonly isAllowed: false;
      readonly reason: "not-entitled" | "limit-reached";
      readonly limit: string | null;
      readonly max: number | null;
    };

/** The part of a program's subscription the trial guard asks (`@handijitcom/subscription`). */
type LicenseLike = {
  /** Whether a verified license (trial or paid) is in force. */
  readonly isEntitled: () => boolean;
  /** Whether `used` is still below the license's limit of that name. */
  readonly check: (limit?: string, used?: number) => AccessCheckLike;
};

/** The trial guard's answer: go ahead, or the refusal with its sentence. */
type TrialVerdict =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: "NOT_ENTITLED" | "LIMIT_REACHED";
      readonly message: string;
      /** The counter that is used up; null when no license is in force. */
      readonly counter: string | null;
      /** The license's value of that counter; null when no license is in force. */
      readonly max: number | null;
    };

/** One row of the trial's usage as Settings shows it. */
type TrialUsageRow = {
  readonly key: string;
  readonly label: string;
  readonly window: TrialWindow;
  readonly used: number;
  /** The license's limit; null when the license sets none (unlimited). */
  readonly max: number | null;
  /** What is left before the limit; null when unlimited. */
  readonly remaining: number | null;
  readonly isReached: boolean;
};

export type {
  AccessCheckLike,
  LicenseLike,
  SectorTrialCounter,
  TrialCountDeclaration,
  TrialCounter,
  TrialCounters,
  TrialCounterSource,
  TrialCounterSpec,
  TrialCountQuery,
  TrialPeriod,
  TrialUsageRow,
  TrialVerdict,
  TrialWindow,
};
