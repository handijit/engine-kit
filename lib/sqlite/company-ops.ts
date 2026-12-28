import { newId } from "@handijitcom/data";
import {
  initCompany,
  readCompany,
  readCompanyLogo,
  updateCompany,
  writeCompanyLogo,
} from "@handijitcom/data/sqlite";
import type { CompanyRow, DataContext } from "@handijitcom/data/sqlite";
import {
  COMPANY_CHANNELS,
  EngineError,
  readablePhone,
} from "@handijitcom/engine-kit";
import type {
  EngineKitTexts,
  SuggestedBankAccount,
} from "@handijitcom/engine-kit";
import { foldTurkish, isTckn, isVkn } from "@handijitcom/tr";

import { accountsOf } from "./operations/bank-accounts";
import type { SettingStore } from "./operations/setting-store";

/** The details Ayarlar > Firma edits and the longest each may be. */
const LIMITS = {
  name: 200,
  legal_name: 200,
  tax_office: 100,
  tax_number: 20,
  address: 500,
  district: 100,
  city: 100,
  postal_code: 20,
  first_name: 100,
  last_name: 100,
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
 * never empty, at most its length, an e-mail address that looks like one, a tax number that is a
 * VKN or a T.C. number (one the file already keeps is not judged again), a phone kept as people
 * read it, `version` a whole number. Every refused field is named (`INVALID` with `fields`).
 */
const readDetails = (
  input: unknown,
  company: CompanyRow | null,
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
    if (detail === "tax_number" && text !== "") {
      const digits = text.replace(/\s/gu, "");
      if (text !== company?.tax_number && !isVkn(digits) && !isTckn(digits)) {
        fields.push({
          field: key,
          message: texts.fieldKind(
            "geçerli bir vergi ya da T.C. kimlik numarası"
          ),
        });
        continue;
      }
      patch[detail] = digits;
      continue;
    }
    patch[detail] =
      detail === "phone" ? readablePhone(text) : text === "" ? null : text;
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

/**
 * The company as a printout heads with it (`companyLetterhead`): a structure, no theme's type,
 * that `@handijitcom/document-theme`'s `DocumentCompany` takes as it is.
 */
type CompanyLetterhead = {
  /** Empty while the file is not set up as a company. */
  readonly name: string;
  readonly legalName?: string | null;
  readonly address?: string | null;
  readonly taxOffice?: string | null;
  readonly taxNumber?: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
  /** The logo as a `data:` URL (`companyLogoUrl`). */
  readonly logo?: string | null;
  /**
   * The accounts documents ask to be paid into, in their order (doc-template's `{{> payment}}`);
   * absent when the engine gives no settings.
   */
  readonly bankAccounts?: readonly SuggestedBankAccount[];
};

const textOrNull = (value: string | null): string | null =>
  value === null || value === "" ? null : value;

/** A text's words folded the Turkish way, for finding whole words in it (" ataturk cad 5 "). */
const wordsOf = (text: string): string =>
  ` ${foldTurkish(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")
    .join(" ")} `;

/** A folded word that makes the name before it a street's or a building's ("İstanbul Cad."). */
const NAMED_PLACE =
  /^(?:cad|cd|cadde|caddesi|sok|sk|sokak|sokagi|bulv|blv|bulvar|bulvari|mah|mh|mahalle|mahallesi|meydan|meydani|yolu|apt|apartman|apartmani|site|sitesi)(?: |$)/u;

/** Whether the folded text has the words as a place of their own, not as a street's name. */
const hasPlace = (text: string, words: string): boolean =>
  text
    .split(words)
    .slice(1)
    .some((rest) => !NAMED_PLACE.test(rest));

/**
 * The address in one line as a letter is headed with it: "Atatürk Cad. 5, 34000 Kadıköy /
 * İstanbul". A part the address already has as whole words is not written again; one that only
 * names a street there is ("İstanbul Cad. 12, Bakırköy / İstanbul").
 */
const addressLine = (company: CompanyRow): string | null => {
  const address = (company.address ?? "").trim().replace(/[\s,]+$/u, "");
  let written = wordsOf(address);
  const missing = (value: string | null): string => {
    const part = value?.trim() ?? "";
    const words = wordsOf(part);
    if (words.trim() === "" || hasPlace(written, words)) return "";
    written += words;
    return part;
  };
  const joined = (parts: readonly string[], separator: string): string =>
    parts.filter((part) => part !== "").join(separator);
  const postalCode = missing(company.postal_code);
  const district = missing(company.district);
  const city = missing(company.city);
  const place = joined([district, city], " / ");
  return textOrNull(joined([address, joined([postalCode, place], " ")], ", "));
};

/**
 * The company's identity as every printout heads with it (ORTAK §15), in the shape of
 * `@handijitcom/document-theme`'s `DocumentCompany`, the address with its postal code, district
 * and city. A file not set up as a company yet gives
 * an empty name and nothing else: the document then names `company.name` as missing. With the
 * engine's `settings`, the bank accounts it shows on its documents too (2.30).
 */
const companyLetterhead = (
  data: DataContext,
  settings?: Pick<SettingStore, "read">
): CompanyLetterhead => {
  const company = readCompany(data);
  return company === null
    ? { name: "" }
    : {
        name: company.name,
        legalName: textOrNull(company.legal_name),
        address: addressLine(company),
        taxOffice: textOrNull(company.tax_office),
        taxNumber: textOrNull(company.tax_number),
        phone: readablePhone(company.phone),
        email: textOrNull(company.email),
        logo: companyLogoUrl(data),
        ...(settings === undefined
          ? {}
          : {
              bankAccounts: accountsOf(settings)
                .filter(({ isShown }) => isShown)
                .map(({ bank, holder, iban }) => ({ bank, holder, iban })),
            }),
      };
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
 * the optimistic lock as one undo step, setting the file up first when it has no company yet.
 */
const companyOps = (
  data: DataContext,
  texts: EngineKitTexts,
  track: <T>(label: string, work: () => T) => T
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
    const company = readCompany(data);
    const { version, patch } = readDetails(input, company, texts);
    return track(texts.companyChanged, () =>
      company === null
        ? initCompany(data, {
            id: newId(),
            ...patch,
            name: patch.name ?? DEFAULT_NAME,
          } as never)
        : updateCompany(data, version ?? company.version, patch as never)
    );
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

export type { CompanyLetterhead };
export { companyLetterhead, companyLogoUrl, companyOps };
