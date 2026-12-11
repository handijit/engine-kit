import { describe, expect, test } from "vitest";

import {
  columnValues,
  composeSector,
  defineRecord,
  recordColumns,
  recordTrialRules,
} from "../../../lib/index";
import { CATEGORY, PREFIX, PRODUCT } from "../../support/records";

describe("record edges", () => {
  test("should take a print of the list only, and a counted record without an import", () => {
    const listed = defineRecord({
      ...CATEGORY,
      print: { list: true },
      import: false,
      trialCounter: "grup",
    });
    expect(listed.print).toEqual({ list: true });
    expect(Object.keys(recordTrialRules(listed))).toEqual([
      "category:save",
      "category:restore",
    ]);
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

  test("should ask the license once for an add-on with several items", () => {
    const asked: string[] = [];
    const composed = composeSector({
      engine: {
        groups: [],
        sectorItem: (section) => section,
        points: {
          reports: [
            { id: "a", addon: "sms" },
            { id: "b", addon: "sms" },
            { id: "c" },
          ],
        },
      },
      isAddonEnabled: (addon) => {
        asked.push(addon);
        return true;
      },
    });
    expect(composed.points.reports?.map((item) => item.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(asked).toEqual(["sms"]);
  });
});
