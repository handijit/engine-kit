import { minorUnitOf } from "@handijitcom/tr-codes";

import type { FieldDef, FieldMap } from "../../types/records";
import { own } from "../helpers/own.helper";

/** What an amount is in when nothing says otherwise. */
const BASE_CURRENCY = "TRY";

/** The digits of a currency's smallest unit, or null for a code that has none. */
const minorDigitsOf = (code: string): number | null => {
  try {
    return minorUnitOf(code);
  } catch {
    return null;
  }
};

/**
 * The field as it is on one record: an amount whose currency another field of the record chooses
 * gets the code chosen there (none yet: that field's default, else TRY); any other field as it is.
 */
const inRecordCurrency = (
  field: FieldDef,
  fields: FieldMap,
  values: Readonly<Record<string, unknown>>
): FieldDef => {
  if (field.kind !== "number" || typeof field.currency !== "object")
    return field;
  const { field: name } = field.currency;
  const chosen = values[name] ?? own(fields, name)?.default;
  return {
    ...field,
    currency:
      typeof chosen === "string" && minorDigitsOf(chosen) !== null
        ? chosen
        : BASE_CURRENCY,
  };
};

export { BASE_CURRENCY, inRecordCurrency, minorDigitsOf };
