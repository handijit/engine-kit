import { ENGINE_KIT_TEXTS, inputSchema } from "@handijitcom/engine-kit";
import type { EngineKitTexts, StandardSchema } from "@handijitcom/engine-kit";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The package's sentences with a world's over them. */
const sentencesOf = (texts?: Partial<EngineKitTexts>): EngineKitTexts => ({
  ...ENGINE_KIT_TEXTS,
  ...texts,
});

/** The input of an operation that takes none: nothing, or an object left alone. */
const noInput = (
  texts?: Partial<EngineKitTexts>
): StandardSchema<unknown, undefined> =>
  inputSchema((value) =>
    value === undefined || isRecord(value)
      ? { value: undefined }
      : {
          issues: [{ field: "", message: sentencesOf(texts).invalidInput }],
        }
  );

/** An input of one text under `field`: trimmed, not empty, at most `max` characters. */
const textInput = <Field extends string>(
  field: Field,
  max: number,
  texts?: Partial<EngineKitTexts>
): StandardSchema<unknown, Readonly<Record<Field, string>>> =>
  inputSchema<Readonly<Record<Field, string>>>((value) => {
    const given = isRecord(value) ? value[field] : undefined;
    const text = typeof given === "string" ? given.trim() : "";
    const sentences = sentencesOf(texts);
    if (text === "")
      return { issues: [{ field, message: sentences.fieldRequired }] };
    if (text.length > max)
      return { issues: [{ field, message: sentences.fieldTooLong(max) }] };
    return { value: { [field]: text } as Record<Field, string> };
  });

export { isRecord, noInput, sentencesOf, textInput };
