import { toLowerTr } from "@handijitcom/tr";

/**
 * A sentence's place for a term: `{term:object}` as the word is ("Araç"), `{lower:workOrder.dat}`
 * inside a sentence ("iş emrine").
 */
const TERM_PLACE = /\{(term|lower):([^{}]+)\}/g;

type AnyFunction = (...input: unknown[]) => unknown;

/**
 * Sentences with each term's place filled in the program's words (`createTerms(…).of(…)`), so one
 * engine says "aracı" in a garage and "cihazı" at a repairer. Texts at any depth (an object's, a
 * list's) and those a function answers are filled; every other value stays as it is.
 */
const localizeTexts = <T>(texts: T, term: (key: string) => string): T => {
  const localized = (value: unknown): unknown => {
    if (typeof value === "string")
      return value.replace(TERM_PLACE, (_place, how: string, key: string) =>
        how === "lower" ? toLowerTr(term(key)) : term(key)
      );
    if (typeof value === "function")
      return (...input: unknown[]): unknown =>
        localized((value as AnyFunction)(...input));
    if (Array.isArray(value)) return value.map(localized);
    if (typeof value === "object" && value !== null)
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, localized(item)])
      );
    return value;
  };
  return localized(texts) as T;
};

export { localizeTexts };
