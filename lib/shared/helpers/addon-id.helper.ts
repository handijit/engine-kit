// An add-on's key in the license and the catalog (`sms`, `e-fatura`, `muhasebe-logo`; PLAN §2.6).
const ADDON_ID = /^[a-z][a-z0-9-]{0,62}$/;

/** Whether `value` is an add-on id: lower-case letters, digits and `-`, starting with a letter. */
const isAddonId = (value: unknown): value is string =>
  typeof value === "string" && ADDON_ID.test(value);

export { isAddonId };
