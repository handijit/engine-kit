import { own } from "../helpers/own.helper";

/** Words by key: a word (`account`), its forms (`account.plural`, `account.acc`). */
type TermWords = Readonly<Record<string, string>>;

/** Options of `createTerms`. */
type CreateTermsOptions = {
  /** The forms every renamed word must have. Default `plural`, `acc`. */
  readonly forms?: readonly string[];
  /**
   * The forms a renamed word must have only when the engine has them for that word. Default
   * `gen`, `dat`, `abl`, `document`.
   */
  readonly optionalForms?: readonly string[];
};

/** An engine's words and how a sector's words go over them (`createTerms`). */
type EngineTerms = {
  /** The engine's own words. */
  readonly words: TermWords;
  /** The engine's words with the sector's over them (`core.terms.get`). */
  readonly all: (sectorTerms?: TermWords) => TermWords;
  /** A word, the sector's first; undefined when neither has it (app-kit's `TermLookup`). */
  readonly lookup: (
    sectorTerms?: TermWords
  ) => (key: string) => string | undefined;
  /** A word, the sector's first; the key itself when neither has it. */
  readonly of: (sectorTerms?: TermWords) => (key: string) => string;
  /** The forms the sector's renamed words leave out; empty when each is said whole. */
  readonly gaps: (sectorTerms?: TermWords) => string[];
  /** Stops a program whose sector renames a word without its forms (see `gaps`). */
  readonly assertComplete: (sectorTerms?: TermWords) => void;
};

/**
 * An engine's words, which a sector renames (`{ object: "Araç" }`). A renamed word must bring its
 * plural, its accusative and the cases the engine has for it, or the screens would mix its word
 * with the engine's ("İlk nesneyi ekleyin" beside "Araçlar"); `assertComplete` stops the start.
 */
const createTerms = (
  words: TermWords,
  {
    forms = ["plural", "acc"],
    optionalForms = ["gen", "dat", "abl", "document"],
  }: CreateTermsOptions = {}
): EngineTerms => {
  const lookup =
    (sectorTerms: TermWords = {}) =>
    (key: string): string | undefined =>
      own(sectorTerms, key) ?? own(words, key);
  const gaps = (sectorTerms: TermWords = {}): string[] =>
    Object.keys(sectorTerms)
      .filter((key) => !key.includes(".") && Object.hasOwn(words, key))
      .flatMap((key) =>
        [
          ...forms,
          ...optionalForms.filter((form) =>
            Object.hasOwn(words, `${key}.${form}`)
          ),
        ]
          .map((form) => `${key}.${form}`)
          .filter((form) => own(sectorTerms, form) === undefined)
      );
  return Object.freeze({
    words,
    all: (sectorTerms = {}) => ({ ...words, ...sectorTerms }),
    lookup,
    of: (sectorTerms) => {
      const find = lookup(sectorTerms);
      return (key) => find(key) ?? key;
    },
    gaps,
    assertComplete: (sectorTerms) => {
      const missing = gaps(sectorTerms);
      if (missing.length > 0)
        throw new TypeError(
          `The sector's terms leave out ${missing.join(", ")}: a renamed word needs its other forms.`
        );
    },
  } satisfies EngineTerms);
};

export type { CreateTermsOptions, EngineTerms, TermWords };
export { createTerms };
