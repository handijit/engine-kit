import { describe, expect, test } from "vitest";

import { columnValues, defineRecord, recordColumns } from "../../../lib/index";
import { CATEGORY, PREFIX, PRODUCT } from "../../support/records";

describe("record edges", () => {
  test("should take a print of the list only", () => {
    const listed = defineRecord({
      ...CATEGORY,
      print: { list: true },
      import: false,
    });
    expect(listed.print).toEqual({ list: true });
  });

  test("should write no E.164 form for a phone it cannot read", () => {
    const phone = recordColumns(PRODUCT, PREFIX).filter(
      (column) => column.field === "phone"
    );
    expect(columnValues(phone, { phone: "12" })).toEqual({
      phone: "12",
      phone_e164: null,
    });
    expect(columnValues(phone, { phone: "0532 123 45 67" })).toEqual({
      phone: "0532 123 45 67",
      phone_e164: "+905321234567",
    });
  });
});
