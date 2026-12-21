import { formatPhone } from "@handijitcom/tr";

/**
 * A phone as people read it ("0532 123 45 67"): the company's, a customer's on a list, wherever
 * it is shown or printed. One that is not a Turkish number stays as typed ("444 1 234"), an empty
 * one is none.
 */
const readablePhone = (value: string | null | undefined): string | null => {
  const typed = value?.trim() ?? "";
  return typed === "" ? null : (formatPhone(typed) ?? typed);
};

export { readablePhone };
