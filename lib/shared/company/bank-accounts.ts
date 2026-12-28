/**
 * Ayarlar › Firma › "Banka hesapları" (2.30): the key of the engine's settings table the company's
 * accounts are kept under, in the order they are printed. An engine whose documents ask for money
 * gives it a default (`defaults: { [BANK_ACCOUNTS_SETTING]: [] }`); without one the settings screen
 * does not show it.
 */
const BANK_ACCOUNTS_SETTING = "company.bank_accounts";

/** The most accounts a company writes down. */
const MAX_BANK_ACCOUNTS = 10;

/** A bank account of the company, as it is kept and edited. */
type BankAccountSetting = {
  readonly bank: string;
  /** Kept without its spaces, in capitals. */
  readonly iban: string;
  /** Empty: the company itself. */
  readonly holder: string;
  /** Whether documents print it. */
  readonly isShown: boolean;
};

/** An account the program already knows (a till's bank account), offered so nobody types it twice. */
type SuggestedBankAccount = Pick<BankAccountSetting, "bank" | "iban"> &
  Partial<Pick<BankAccountSetting, "holder">>;

export type { BankAccountSetting, SuggestedBankAccount };
export { BANK_ACCOUNTS_SETTING, MAX_BANK_ACCOUNTS };
