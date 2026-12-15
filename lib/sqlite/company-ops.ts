import { newId } from "@handijitcom/data";
import {
  initCompany,
  readCompany,
  updateCompany,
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

/**
 * The company's operations of every engine's data process (`COMPANY_CHANNELS`): `get` the row
 * or null; `ensure` sets a file with no company up as the registry's (its id and name), and
 * answers the company either way; `save` checks Ayarlar > Firma's details and changes them under
 * the optimistic lock, setting the file up first when it has no company yet.
 */
const companyOps = (
  data: DataContext,
  texts: EngineKitTexts
): Readonly<Record<string, (input?: unknown) => CompanyRow | null>> => ({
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
});

export { companyOps };
