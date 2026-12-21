import { describe, expect, test } from "vitest";

import { createTerms } from "../../../lib/index";

const TERMS = createTerms({
  object: "Nesne",
  "object.plural": "Nesneler",
  "object.acc": "nesneyi",
  custody: "Emanet",
  workOrder: "İş emri",
  "workOrder.gen": "iş emrinin",
});

describe("createTerms", () => {
  test("should name the forms a renamed word leaves out", () => {
    expect(TERMS.gaps()).toEqual([]);
    expect(TERMS.gaps({ object: "Araç", "object.plural": "Araçlar" })).toEqual([
      "object.acc",
    ]);
    expect(TERMS.gaps({ lift: "Lift", "object.plural": "Araçlar" })).toEqual(
      []
    );
    expect(TERMS.gaps({ workOrder: "Onarım" })).toEqual([
      "workOrder.plural",
      "workOrder.acc",
      "workOrder.gen",
    ]);
    expect(() => {
      TERMS.assertComplete({ custody: "Lastik takımı" });
    }).toThrow(/custody\.plural, custody\.acc/);
    expect(() => {
      TERMS.assertComplete({
        custody: "Lastik takımı",
        "custody.plural": "Lastik oteli",
        "custody.acc": "lastik takımını",
      });
    }).not.toThrow();
    expect(() => {
      TERMS.assertComplete();
    }).not.toThrow();
  });

  test("should read the sector's word first, then the engine's, then the key", () => {
    const term = TERMS.of({ object: "Araç" });
    expect([term("object"), term("custody"), term("yok")]).toEqual([
      "Araç",
      "Emanet",
      "yok",
    ]);
    expect(TERMS.of()("toString")).toBe("toString");
    expect(TERMS.lookup()("yok")).toBeUndefined();
    expect(TERMS.lookup()("object")).toBe("Nesne");
    expect(TERMS.all({ object: "Araç" })).toMatchObject({
      object: "Araç",
      custody: "Emanet",
    });
    expect(TERMS.all()).toEqual(TERMS.words);
  });

  test("should take an engine's own forms", () => {
    const terms = createTerms(
      { a: "A", "a.loc": "a'da" },
      { forms: ["plural"], optionalForms: ["loc", "dat"] }
    );
    expect(terms.gaps({ a: "B" })).toEqual(["a.plural", "a.loc"]);
  });
});
