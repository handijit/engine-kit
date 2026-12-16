import { newId } from "@handijitcom/data";
import {
  initCompany,
  readCompany,
  readCompanyLogo,
  updateCompany,
  writeCompanyLogo,
} from "@handijitcom/data/sqlite";
import type { CompanyRow, DataContext } from "@handijitcom/data/sqlite";
import { COMPANY_CHANNELS, EngineError } from "@handijitcom/engine-kit";
import type { EngineKitTexts } from "@handijitcom/engine-kit";

/** The details Ayarlar > Firma edits and the longest each may be. */
const LIMITS = {
  name: 200,
  legal_name: 200,
  tax_office: 100,
  tax_number: 20,
  address: 500,
  phone: 30,
  email: 200,
} as const;

type Detail = keyof typeof LIMITS;

/** The name a file set up without one takes ("Firmam", the registry's default too). */
const DEFAULT_NAME = "Firmam";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads Ayarlar > Firma's input: each detail a text (trimmed; empty is cleared) or null, the name
 * never empty, at most its length, an e-mail address that looks like one, `version` a whole
 * number. Every refused field is named (`INVALID` with `fields`).
 */
const readDetails = (
  input: unknown,
  texts: EngineKitTexts
): { version?: number; patch: Partial<Record<Detail, string | null>> } => {
  const given = isRecord(input) ? input : {};
  const fields: { field: string; message: string }[] = [];
  const patch: Partial<Record<Detail, string | null>> = {};
  let version: number | undefined;
  for (const [key, value] of Object.entries(given)) {
    if (key === "version") {
      if (typeof value === "number" && Number.isInteger(value) && value >= 1)
        version = value;
      else fields.push({ field: key, message: texts.fieldKind("sayı") });
      continue;
    }
    if (!Object.hasOwn(LIMITS, key)) {
      fields.push({ field: key, message: texts.fieldUnknown });
      continue;
    }
    const detail = key as Detail;
    if (value !== null && typeof value !== "string") {
      fields.push({ field: key, message: texts.fieldKind("metin") });
      continue;
    }
    const text = value === null ? "" : value.trim();
    if (detail === "name" && text === "") {
      fields.push({ field: key, message: texts.fieldRequired });
      continue;
    }
    if (text.length > LIMITS[detail]) {
      fields.push({ field: key, message: texts.fieldTooLong(LIMITS[detail]) });
      continue;
    }
    if (detail === "email" && text !== "" && !EMAIL.test(text)) {
      fields.push({ field: key, message: texts.fieldKind("e-posta adresi") });
      continue;
    }
    patch[detail] = text === "" ? null : text;
  }
  if (!isRecord(input))
    fields.push({ field: "name", message: texts.fieldRequired });
  if (fields.length > 0)
    throw new EngineError(texts.invalidInput, "INVALID", { fields });
  return version === undefined ? { patch } : { version, patch };
};

const DATA_URL =
  /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/u;

/**
 * The company's logo as a printout embeds it (1.10): `data:<type>;base64,…`, or null without one.
 * A document's renderer (doc-template's letterhead) takes it as `company.logo`.
 */
const companyLogoUrl = (data: DataContext): string | null => {
  const logo = readCompanyLogo(data);
  return logo === null
    ? null
    : `data:${logo.mime};base64,${Buffer.from(logo.bytes).toString("base64")}`;
};

/** Reads `{ logo }`: a base64 data URL of an image, or null to remove it. */
const readLogo = (input: unknown, texts: EngineKitTexts): Uint8Array | null => {
  const logo = isRecord(input) ? input["logo"] : undefined;
  if (logo === null) return null;
  const match = typeof logo === "string" ? DATA_URL.exec(logo) : null;
  if (match === null)
    throw new EngineError(texts.invalidInput, "INVALID", {
      fields: [{ field: "logo", message: texts.fieldKind("resim") }],
    });
  return new Uint8Array(Buffer.from(match[1] as string, "base64"));
};

/**
 * The company's operations of every engine's data process (`COMPANY_CHANNELS`): `get` the row
 * or null; `ensure` sets a file with no company up as the registry's (its id and name), and
 * answers the company either way; `save` checks Ayarlar > Firma's details and changes them under
 * the optimistic lock, setting the file up first when it has no company yet.
 */
const companyOps = (
  data: DataContext,
  texts: EngineKitTexts
): Readonly<
  Record<string, (input?: unknown) => CompanyRow | string | null>
> => ({
  [COMPANY_CHANNELS.get]: () => readCompany(data),
  [COMPANY_CHANNELS.ensure]: (input) => {
    const company = readCompany(data);
    if (company !== null) return company;
    const given = isRecord(input) ? input : {};
    const name =
      typeof given["name"] === "string" && given["name"].trim() !== ""
        ? given["name"].trim().slice(0, LIMITS.name)
        : DEFAULT_NAME;
    const id =
      typeof given["id"] === "string" && given["id"] !== ""
        ? given["id"]
        : newId();
    return initCompany(data, { id, name });
  },
  [COMPANY_CHANNELS.save]: (input) => {
    const { version, patch } = readDetails(input, texts);
    const company = readCompany(data);
    if (company === null)
      return initCompany(data, {
        id: newId(),
        ...patch,
        name: patch.name ?? DEFAULT_NAME,
      } as never);
    return updateCompany(data, version ?? company.version, patch as never);
  },
  [COMPANY_CHANNELS.logo]: () => companyLogoUrl(data),
  [COMPANY_CHANNELS.saveLogo]: (input) => {
    const bytes = readLogo(input, texts);
    if (readCompany(data) === null)
      initCompany(data, { id: newId(), name: DEFAULT_NAME });
    writeCompanyLogo(data, bytes);
    return companyLogoUrl(data);
  },
});

export { companyLogoUrl, companyOps };
