import { describe, expect, test } from "vitest";

import { localizeTexts, readablePhone } from "../../lib/index";

describe("localizeTexts", () => {
  test("should fill a term's place as the word is and inside a sentence", () => {
    const words: Record<string, string> = {
      object: "Araç",
      "object.dat": "Iğdır $& aracına",
    };
    const term = (key: string): string => words[key] ?? key;
    const texts = localizeTexts(
      {
        title: "{term:object} kabul",
        note: "Ölçümü {lower:object.dat} girin, {ad}",
        many: (count: number) => `${String(count)} {lower:object}`,
        steps: ["{term:object}", 3],
        nested: { empty: null, isOn: true, text: "{term:yok}" },
      },
      term
    );
    expect(texts.title).toBe("Araç kabul");
    expect(texts.note).toBe("Ölçümü ığdır $& aracına girin, {ad}");
    expect(texts.many(3)).toBe("3 araç");
    expect(texts.steps).toEqual(["Araç", 3]);
    expect(texts.nested).toEqual({ empty: null, isOn: true, text: "yok" });
  });
});

describe("readablePhone", () => {
  test("should write a Turkish number as people read it and keep another as typed", () => {
    expect(readablePhone("+905321234567")).toBe("0532 123 45 67");
    expect(readablePhone(" 02124445566 ")).toBe("0212 444 55 66");
    expect(readablePhone(" 444 1 234 ")).toBe("444 1 234");
    expect(readablePhone("  ")).toBeNull();
    expect(readablePhone(null)).toBeNull();
    expect(readablePhone(undefined)).toBeNull();
  });
});
