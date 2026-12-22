import type {
  FieldDef,
  RecordDefinition,
  RecordImportCandidate,
  RecordImportRepeat,
} from "../../types/records";
import { importFold } from "./import-fold";
import type { StoredValue } from "./record-values";

/** A stored record as an import compares it: its id and the values its owner lists. */
type ComparedRecord = { readonly id: string } & Readonly<
  Record<string, unknown>
>;

/** What the owner of the records answers about them (a table, a service). */
type LikenessLookup = {
  /** The live records whose hint field holds `value`. */
  readonly find: (field: string, value: StoredValue) => readonly string[];
  /** A live record, for its title. */
  readonly get: (id: string) => object | null;
  /** The live records a field's value finds by an index; undefined for a field without one. */
  readonly known?: (
    field: string,
    value: string
  ) => readonly string[] | undefined;
  /** Every live record; read at most twice for a run (by title, by values). Without it only the hint fields are asked. */
  readonly all?: () => Iterable<ComparedRecord>;
};

/** What a row of the file is like: records the program has, and an earlier row of the file. */
type RowLikeness = {
  readonly candidates: readonly RecordImportCandidate[];
  readonly repeats: RecordImportRepeat | null;
  /** The row says nothing new: left out unless the user asks for it. */
  readonly isLikelySame: boolean;
};

/** The comparison of one import's rows with the records and with each other. */
type ImportLikeness = {
  /** What a checked row is like; `fields`: those the file gives a column for. */
  readonly of: (
    row: number,
    values: Values,
    fields: readonly string[],
    added: ReadonlySet<string>
  ) => RowLikeness;
  /** Forgets what was read and met: before each run. */
  readonly reset: () => void;
};

type Values = Readonly<Record<string, unknown>>;

/** How many records of the same title, or of the same values, a row names at most. */
const MAX_ALIKE = 5;
/** The kinds whose stored value is what a person reads. */
const SHOWN_KINDS: ReadonlySet<FieldDef["kind"]> = new Set([
  "text",
  "code",
  "phone",
  "email",
  "iban",
  "vkn",
  "tckn",
]);

const isGiven = (value: unknown): boolean =>
  value !== null && value !== undefined;

/** Adds `value` to the list kept under `key`. */
const push = <K, T>(lists: Map<K, T[]>, key: K, value: T): void => {
  const list = lists.get(key);
  if (list === undefined) lists.set(key, [value]);
  else list.push(value);
};

/**
 * Finds what a row that would add a record is like, among the live records and the file's earlier
 * rows, so that a file imported twice shows it instead of doubling every record:
 *
 * - by a duplicate hint field (`import.duplicates`: the same phone, the same tax number);
 * - with a duplicate hint, by the same title when no hint field says otherwise (two people of one
 *   name with different phones are two people);
 * - by every value the row gives when there is nothing else to ask by: the record has no duplicate
 *   hint (a movement of the same day, text and amount), or the row fills neither a hint nor the
 *   title (a lead whose name is worked out, given without a phone) but does give a text.
 */
const createImportLikeness = (
  record: RecordDefinition,
  { find, get, known, all }: LikenessLookup
): ImportLikeness => {
  const hints = [
    ...new Set(
      record.import === false ? [] : (record.import?.duplicates ?? [])
    ),
  ];
  const { title } = record;
  const isTitled = SHOWN_KINDS.has((record.fields[title] as FieldDef).kind);
  const folds = new Map<string, (value: unknown) => string>();
  /** A value in the form it is compared in. */
  const formOf = (field: string, value: unknown): string => {
    if (typeof value !== "string") return JSON.stringify(value);
    const fold = folds.get(field) ?? importFold(record, field).of;
    folds.set(field, fold);
    return fold(value);
  };
  const isOther = (one: Values, two: Values): boolean =>
    hints.some(
      (hint) =>
        isGiven(one[hint]) &&
        isGiven(two[hint]) &&
        formOf(hint, one[hint]) !== formOf(hint, two[hint])
    );
  const isByTitle = hints.length > 0 && isTitled;
  /** Whether a row is compared by all it gives: a date or a choice alone tells no two apart. */
  const isByValues = (values: Values, given: readonly string[]): boolean =>
    given.length > 0 &&
    (hints.length === 0 ||
      (!hints.some((hint) => isGiven(values[hint])) &&
        !(isByTitle && isGiven(values[title])) &&
        given.some((field) =>
          SHOWN_KINDS.has((record.fields[field] as FieldDef).kind)
        )));
  const allKey = (fields: readonly string[], values: Values): string =>
    JSON.stringify(fields.map((field) => formOf(field, values[field])));

  let stored: ComparedRecord[] | null = null;
  let titles: Map<string, ComparedRecord[]> | null = null;
  /** The stored records by all of a set of fields; a file's rows fill few different sets. */
  const byFields = new Map<string, Map<string, string[]>>();
  /** The file's rows met so far, by what they are compared by. */
  const met = new Map<string, Map<number, Values>>();

  const reset = (): void => {
    stored = null;
    titles = null;
    byFields.clear();
    met.clear();
  };

  const everyRecord = (): readonly ComparedRecord[] => {
    stored ??= [...(all?.() ?? [])];
    return stored;
  };

  const ofTitle = (values: Values): readonly string[] => {
    const indexed = known?.(title, String(values[title]));
    if (indexed !== undefined)
      return indexed.filter((id) => !isOther(values, get(id) as Values));
    if (titles === null) {
      titles = new Map();
      for (const row of everyRecord())
        if (isGiven(row[title]))
          push(titles, formOf(title, row[title]), {
            ...Object.fromEntries(hints.map((hint) => [hint, row[hint]])),
            id: row.id,
          });
      // Only the titles and the hints are asked again.
      stored = null;
    }
    return (titles.get(formOf(title, values[title])) ?? [])
      .filter((row) => !isOther(values, row))
      .map((row) => row.id);
  };

  const ofValues = (
    given: readonly string[],
    values: Values
  ): readonly string[] => {
    // A service's list may leave a field out: the others tell, as long as the title is one.
    const [sample] = everyRecord();
    const fields = given.filter((field) => sample?.[field] !== undefined);
    if (fields.length < given.length && !fields.includes(title)) return [];
    const set = fields.join(" ");
    let index = byFields.get(set);
    if (index === undefined) {
      index = new Map();
      for (const row of everyRecord()) push(index, allKey(fields, row), row.id);
      byFields.set(set, index);
    }
    return index.get(allKey(fields, values)) ?? [];
  };

  /** The live records a row is like; one an earlier row of this run added is none. */
  const candidatesOf = (
    values: Values,
    given: readonly string[],
    added: ReadonlySet<string>
  ): RecordImportCandidate[] => {
    const found = new Map<string, string[]>();
    for (const hint of hints)
      if (isGiven(values[hint]))
        for (const id of find(hint, values[hint] as StoredValue))
          if (!added.has(id)) push(found, id, hint);
    const alike = (ids: readonly string[], fields: readonly string[]): void => {
      let count = 0;
      for (const id of ids) {
        if (added.has(id)) continue;
        if (count === MAX_ALIKE) return;
        count += 1;
        for (const field of fields) push(found, id, field);
      }
    };
    if (isByTitle && isGiven(values[title])) alike(ofTitle(values), [title]);
    if (isByValues(values, given)) alike(ofValues(given, values), given);
    return [...found].map(([id, fields]) => {
      const shown = isTitled ? (get(id) as Values | null)?.[title] : null;
      return {
        id,
        fields,
        ...(typeof shown === "string" ? { title: shown } : {}),
      };
    });
  };

  /** The first earlier row of the file this one repeats, and whether it says the same. */
  const repeatOf = (
    row: number,
    values: Values,
    given: readonly string[]
  ): { repeats: RecordImportRepeat | null; isSame: boolean } => {
    const keys = new Map<string, string[]>();
    for (const hint of hints)
      if (isGiven(values[hint]))
        keys.set(`${hint} ${formOf(hint, values[hint])}`, [hint]);
    const titleKey = ` ${formOf(title, values[title])}`;
    if (isByTitle && isGiven(values[title])) keys.set(titleKey, [title]);
    if (isByValues(values, given))
      keys.set(`${given.join(" ")} ${allKey(given, values)}`, [...given]);
    let first = row;
    const matched = new Map<number, string[]>();
    let isSame = false;
    for (const [key, fields] of keys) {
      const rows = met.get(key) ?? new Map<number, Values>();
      met.set(key, rows);
      for (const [earlier, theirs] of rows) {
        if (earlier >= row) continue;
        if (key === titleKey && isOther(values, theirs)) continue;
        for (const field of fields) push(matched, earlier, field);
        first = Math.min(first, earlier);
        if (key === titleKey) isSame = true;
        break;
      }
      rows.set(row, values);
    }
    return {
      repeats:
        first === row
          ? null
          : { row: first, fields: matched.get(first) as string[] },
      isSame,
    };
  };

  const of: ImportLikeness["of"] = (row, values, fields, added) => {
    const given = fields.filter((field) => isGiven(values[field])).sort();
    const candidates = candidatesOf(values, given, added);
    const { repeats, isSame } = repeatOf(row, values, given);
    return {
      candidates,
      repeats,
      isLikelySame: candidates.length > 0 || isSame,
    };
  };

  return { of, reset };
};

export type { ComparedRecord, LikenessLookup, RowLikeness };
export { createImportLikeness };
