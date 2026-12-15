/**
 * The company's channels every engine's data process answers (`createEngineDataHost`, 1.9):
 * `get` the company this file is (or null), `ensure` sets a new file up as the company the
 * registry gave it (app-kit's `startProgram` calls it before the first window), `save` changes
 * its details from Ayarlar > Firma (checked; a write).
 */
const COMPANY_CHANNELS = Object.freeze({
  get: "core.company.get",
  ensure: "core.company.ensure",
  save: "core.company.save",
} as const);

/** What Ayarlar > Firma edits; null clears a detail. `version` is the optimistic lock. */
type CompanyDetails = {
  readonly version?: number;
  readonly name?: string;
  readonly legal_name?: string | null;
  readonly tax_office?: string | null;
  readonly tax_number?: string | null;
  readonly address?: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
};

/** What `core.company.ensure` takes: the registry's company id and name. */
type CompanyEnsureInput = { readonly id?: string; readonly name: string };

export type { CompanyDetails, CompanyEnsureInput };
export { COMPANY_CHANNELS };
