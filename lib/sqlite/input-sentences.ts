import { ENGINE_KIT_TEXTS } from "@handijitcom/engine-kit";
import type { EngineKitTexts } from "@handijitcom/engine-kit";
import { config } from "zod";
import type { z } from "zod";

type Issue = z.core.$ZodRawIssue;

/** The formats a person writes by hand, in words. */
const FORMATS: Readonly<Record<string, string>> = {
  date: "geçerli bir tarih",
  time: "geçerli bir saat",
  datetime: "geçerli bir tarih ve saat",
  email: "geçerli bir e-posta adresi",
  url: "geçerli bir bağlantı",
};

const isMissing = (value: unknown): boolean =>
  value === undefined || value === null || value === "";

/**
 * What a schema of zod refuses, as the user reads it under the field. A number's bound is said
 * only when it is zero: any other is in the engine's own unit (kuruş, ten-thousandths), which
 * the schema does not tell; a schema that knows it says its own sentence.
 */
const sentenceOf = (issue: Issue, texts: EngineKitTexts): string => {
  if (isMissing(issue.input)) return texts.fieldRequired;
  switch (issue.code) {
    case "too_big": {
      const most = Number(issue.maximum);
      if (issue.origin === "string")
        return issue.exact === true
          ? texts.fieldLength(most)
          : texts.fieldTooLong(most);
      if (issue.origin === "array") return texts.rowsTooMany(most);
      return texts.fieldTooBig;
    }
    case "too_small": {
      const least = Number(issue.minimum);
      if (issue.origin === "string")
        return issue.exact === true
          ? texts.fieldLength(least)
          : texts.fieldTooShort(least);
      if (issue.origin === "array") return texts.rowsTooFew(least);
      if (least !== 0) return texts.fieldTooSmall;
      return issue.inclusive === false
        ? texts.fieldPositive
        : texts.fieldNotNegative;
    }
    case "invalid_format": {
      const kind = FORMATS[issue.format];
      return kind === undefined ? texts.fieldInvalid : texts.fieldKind(kind);
    }
    default:
      return texts.fieldInvalid;
  }
};

/**
 * Has zod say what it refuses in the package's sentences instead of its own English; a sentence
 * written in the schema still comes first. The setting is the process's: every schema of the
 * same zod reads it.
 */
const sayInputFaults = (texts?: Partial<EngineKitTexts>): void => {
  const words = { ...ENGINE_KIT_TEXTS, ...texts };
  config({ customError: (issue) => sentenceOf(issue, words) });
};

export { sayInputFaults };
