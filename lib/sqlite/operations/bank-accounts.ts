import type { FieldIssue } from "@handijitcom/data";
import {
  BANK_ACCOUNTS_SETTING,
  inputSchema,
  MAX_BANK_ACCOUNTS,
} from "@handijitcom/engine-kit";
import type {
  BankAccountSetting,
  EngineKitTexts,
  StandardSchema,
  SuggestedBankAccount,
} from "@handijitcom/engine-kit";
import { isIban } from "@handijitcom/tr";

import { isRecord } from "./operation-inputs";
import type { SettingStore } from "./setting-store";

/** The longest name of a bank and of an account's holder. */
const LONGEST = 100;

/** An IBAN as it is kept, however it was pasted: no spaces or dashes, in capitals. */
const plainIban = (typed: string): string =>
  typed.replace(/[\s\p{Pd}.]/gu, "").toUpperCase();

/** The accounts as the settings screen sends them; every wrong part is named (`1.iban`). */
const bankAccountsSchema = (
  texts: EngineKitTexts
): StandardSchema<unknown, readonly BankAccountSetting[]> =>
  inputSchema<readonly BankAccountSetting[]>((value) => {
    if (!Array.isArray(value) || value.length > MAX_BANK_ACCOUNTS)
      return {
        issues: [
          { field: "", message: texts.bankAccountsMany(MAX_BANK_ACCOUNTS) },
        ],
      };
    const issues: FieldIssue[] = [];
    const seen = new Set<string>();
    const accounts = value.map((each: unknown, index): BankAccountSetting => {
      const given = isRecord(each) ? each : {};
      const refuse = (field: string, message: string): void => {
        issues.push({ field: `${String(index)}.${field}`, message });
      };
      const text = (field: "bank" | "holder"): string => {
        const typed = given[field];
        const said = typeof typed === "string" ? typed.trim() : "";
        if (said.length > LONGEST) refuse(field, texts.fieldTooLong(LONGEST));
        return said;
      };
      const bank = text("bank");
      if (bank === "") refuse("bank", texts.fieldRequired);
      const iban =
        typeof given["iban"] === "string" ? plainIban(given["iban"]) : "";
      if (iban === "") refuse("iban", texts.fieldRequired);
      else if (!isIban(iban)) refuse("iban", texts.ibanWrong);
      else if (seen.has(iban)) refuse("iban", texts.ibanTwice);
      seen.add(iban);
      return {
        bank,
        iban,
        holder: text("holder"),
        isShown: given["isShown"] !== false,
      };
    });
    return issues.length > 0 ? { issues } : { value: accounts };
  });

const accountsOf = (
  settings: Pick<SettingStore, "read">
): readonly BankAccountSetting[] =>
  (settings.read(BANK_ACCOUNTS_SETTING) as
    readonly BankAccountSetting[] | null) ?? [];

/** The accounts the program knows and the company did not write down, each once, right ones only. */
const newSuggestions = (
  settings: Pick<SettingStore, "read">,
  known: readonly SuggestedBankAccount[]
): Required<SuggestedBankAccount>[] => {
  const written = new Set(accountsOf(settings).map(({ iban }) => iban));
  return known.flatMap(({ bank, holder = "", iban: typed }) => {
    const iban = plainIban(typed);
    if (!isIban(iban) || written.has(iban)) return [];
    written.add(iban);
    return [{ bank, iban, holder }];
  });
};

export { accountsOf, bankAccountsSchema, newSuggestions };
