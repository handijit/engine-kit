import type { FieldIssue } from "@handijitcom/data";

import type {
  SchemaOutput,
  StandardIssue,
  StandardResult,
  StandardSchema,
} from "../../types/ops";
import { EngineError } from "../errors/engine-error";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";

/**
 * A Standard Schema over a check that answers the value or the issues, for an input read without
 * a schema library. A field's dots are its path (`lines.0.qty`), "" is the input itself.
 */
const inputSchema = <Output>(
  check: (
    value: unknown
  ) => { value: Output } | { issues: readonly FieldIssue[] }
): StandardSchema<unknown, Output> => ({
  "~standard": {
    version: 1,
    vendor: "handijit-engine-kit",
    validate: (value: unknown): StandardResult<Output> => {
      const result = check(value);
      if ("value" in result) return { value: result.value };
      return {
        issues: result.issues.map(({ field, message }) => ({
          message,
          path: field === "" ? [] : field.split("."),
        })),
      };
    },
  },
});

/** Options of `parseInput`. */
type ParseInputOptions = {
  /** Whose schema it is, as the `TypeError` of an asynchronous one names it. */
  owner?: string;
  texts?: Partial<EngineKitTexts>;
};

/** `items.0.code` for the path `["items", 0, "code"]`; the form's field name. */
const fieldOf = (issue: StandardIssue): string =>
  (issue.path ?? [])
    .map((segment) =>
      String(typeof segment === "object" ? segment.key : segment)
    )
    .join(".");

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null)?.then === "function";

/**
 * An input as its Standard Schema reads it; a refused one throws an `EngineError` (`INVALID`)
 * with each issue as a field. An asynchronous schema is a `TypeError`: an operation runs in one
 * synchronous transaction.
 */
const parseInput = <S extends StandardSchema>(
  schema: S,
  input: unknown,
  { owner = "parseInput: the input schema", texts }: ParseInputOptions = {}
): SchemaOutput<S> => {
  const result = schema["~standard"].validate(input);
  if (isThenable(result)) {
    throw new TypeError(
      `${owner} is asynchronous; an operation runs in one synchronous transaction`
    );
  }
  const parsed = result as StandardResult<SchemaOutput<S>>;
  if (parsed.issues !== undefined) {
    throw new EngineError(textsWith(texts).invalidInput, "INVALID", {
      fields: parsed.issues.map((issue) => ({
        field: fieldOf(issue),
        message: issue.message,
      })),
    });
  }
  return parsed.value;
};

export type { ParseInputOptions };
export { inputSchema, parseInput };
