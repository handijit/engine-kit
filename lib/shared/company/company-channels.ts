/**
 * The company's channels every engine's data process answers (`createEngineDataHost`, 1.9):
 * `get` the company this file is (or null), `ensure` sets a new file up as the company the
 * registry gave it (app-kit's `startProgram` calls it before the first window), `save` changes
 * its details from Ayarlar > Firma (checked; a write); `logo` and `saveLogo` read and set the
 * logo printouts carry (1.10; shown on printouts only).
 */
const COMPANY_CHANNELS = Object.freeze({
  get: "core.company.get",
  ensure: "core.company.ensure",
  save: "core.company.save",
  /** 1.10: the logo as a printout embeds it (`data:image/…;base64,…`) or null. */
  logo: "core.company.logo",
  /** 1.10: sets the logo from `{ logo: data URL }` or removes it (`{ logo: null }`); a write. */
  saveLogo: "core.company.logo.save",
} as const);

/** What Ayarlar > Firma edits; null clears a detail. `version` is the optimistic lock. */
type CompanyDetails = {
  readonly version?: number;
  readonly name?: string;
  readonly legal_name?: string | null;
  readonly tax_office?: string | null;
  readonly tax_number?: string | null;
  readonly address?: string | null;
  /** İlçe, il and postal code, which an e-invoice requires (ORTAK §1). */
  readonly district?: string | null;
  readonly city?: string | null;
  readonly postal_code?: string | null;
  /** The owner's names of a sole proprietorship identified by a T.C. number. */
  readonly first_name?: string | null;
  readonly last_name?: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
};

/** What `core.company.ensure` takes: the registry's company id and name. */
type CompanyEnsureInput = { readonly id?: string; readonly name: string };

export type { CompanyDetails, CompanyEnsureInput };
export { COMPANY_CHANNELS };
