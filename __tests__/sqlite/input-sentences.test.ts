import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";

import { createEngineDataHost, defineEngineModule } from "../../lib/sqlite";
import type { EngineKitTexts } from "../../lib/index";

/** Any engine: making its data host is all it does for its sentences. */
const makeHost = (texts?: Partial<EngineKitTexts>): void => {
  createEngineDataHost({
    engine: { name: "demo", prefix: "demo_" },
    modules: [
      defineEngineModule({
        name: "demo",
        layer: "engine",
        tables: [],
        steps: [""],
      }),
    ],
    records: [],
    ...(texts === undefined ? {} : { texts }),
  });
};

const said = (schema: z.ZodType, value: unknown): string | undefined =>
  schema.safeParse(value).error?.issues[0]?.message;

afterEach(() => {
  z.config({ customError: undefined });
});

const FAULTS: readonly (readonly [string, z.ZodType, unknown, string])[] = [
  ["nothing", z.string(), undefined, "Bu alanı doldurun."],
  ["null", z.number(), null, "Bu alanı doldurun."],
  ["an empty text", z.string().min(3), "", "Bu alanı doldurun."],
  ["no choice", z.enum(["a"]), undefined, "Bu alanı doldurun."],
  [
    "a long text",
    z.string().max(1000),
    "x".repeat(1001),
    "En çok 1.000 karakter girin.",
  ],
  ["a short text", z.string().min(3), "ab", "En az 3 karakter girin."],
  [
    "a text too long for its length",
    z.string().length(3),
    "abcd",
    "Tam 3 karakter girin.",
  ],
  [
    "a text too short for its length",
    z.string().length(3),
    "ab",
    "Tam 3 karakter girin.",
  ],
  [
    "many rows",
    z.array(z.string()).max(1),
    ["a", "b"],
    "En çok 1 satır girin.",
  ],
  ["few rows", z.array(z.string()).min(1), [], "En az 1 satır girin."],
  [
    "a big number",
    z.number().max(5),
    6,
    "Bu değer çok büyük. Daha küçük bir değer girin.",
  ],
  [
    "a small number",
    z.number().min(5),
    4,
    "Bu değer çok küçük. Daha büyük bir değer girin.",
  ],
  [
    "a number below zero",
    z.number().min(0),
    -1,
    "Sıfır ya da daha büyük bir değer girin.",
  ],
  [
    "zero, where it is left out",
    z.number().positive(),
    0,
    "Sıfırdan büyük bir değer girin.",
  ],
  ["a day", z.iso.date(), "32 Ocak", "Bu alana geçerli bir tarih girin."],
  ["an e-mail", z.email(), "ali", "Bu alana geçerli bir e-posta adresi girin."],
  ["a pattern", z.string().regex(/^\d+$/), "a", "Geçerli bir değer girin."],
  ["another type", z.string(), 4, "Geçerli bir değer girin."],
  ["a fraction", z.number().int(), 1.5, "Geçerli bir değer girin."],
  ["another choice", z.enum(["a", "b"]), "c", "Geçerli bir değer girin."],
  ["a step", z.number().multipleOf(5), 3, "Geçerli bir değer girin."],
  ["an unknown key", z.strictObject({}), { a: 1 }, "Geçerli bir değer girin."],
  [
    "none of a union",
    z.union([z.string(), z.number()]),
    true,
    "Geçerli bir değer girin.",
  ],
  [
    "a refined value",
    z.string().refine(() => false),
    "a",
    "Geçerli bir değer girin.",
  ],
];

describe("what a schema refuses", () => {
  test.each(FAULTS)("%s is said in Turkish", (_, schema, value, sentence) => {
    makeHost();
    expect(said(schema, value)).toBe(sentence);
  });

  test("a schema's own sentence comes first", () => {
    makeHost();
    expect(said(z.string().min(1, "Adı yazın."), "")).toBe("Adı yazın.");
    expect(said(z.number({ error: "Tutarı yazın." }), "a")).toBe(
      "Tutarı yazın."
    );
  });

  test("an engine's texts replace the package's", () => {
    makeHost({ fieldRequired: "Boş kalmaz." });
    expect(said(z.string(), undefined)).toBe("Boş kalmaz.");
  });
});
