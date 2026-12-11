import { isServiceError } from "@handijitcom/data";
import type { FieldIssue, JsonValue } from "@handijitcom/data";

import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";

/**
 * A refusal as an operation answers it, instead of throwing across IPC: the shape every write
 * channel's output schema has beside its success (`{ ok: true, … }`).
 */
type Refusal<Code extends string = string> = {
  readonly ok: false;
  readonly code: Code;
  readonly message: string;
  readonly fields: readonly FieldIssue[];
  readonly details: Readonly<Record<string, JsonValue>>;
};

/** Options of the answer helpers. */
type AnswerOptions = {
  /** Codes to answer under another name (`{ NEGATIVE_STOCK: "CONFLICT" }`). */
  codes?: Readonly<Record<string, string>>;
  /** Replaces any of the package's sentences (`inUse`). */
  texts?: Partial<EngineKitTexts>;
};

/** SQLite's extended result code of a broken foreign key (SQLITE_CONSTRAINT_FOREIGNKEY). */
const SQLITE_CONSTRAINT_FOREIGNKEY = 787;

/**
 * Whether `error` is SQLite's broken foreign key: node:sqlite's `errcode` 787, or its message
 * when the extended code is not there.
 */
const isForeignKeyError = (error: unknown): boolean =>
  error instanceof Error &&
  ((error as { errcode?: unknown }).errcode === SQLITE_CONSTRAINT_FOREIGNKEY ||
    error.message.includes("FOREIGN KEY constraint failed"));

/**
 * The refusal of a thrown `ServiceError` (an `EngineError`, a `DataError` such as
 * `VERSION_CONFLICT` or a closed period): its sentence, code, fields and details. Anything else
 * is a fault, not a refusal, and is thrown again.
 */
const refusalOf = (error: unknown, { codes }: AnswerOptions = {}): Refusal => {
  if (!isServiceError(error)) throw error;
  const code =
    codes !== undefined && Object.hasOwn(codes, error.code)
      ? (codes[error.code] as string)
      : error.code;
  return {
    ok: false,
    code,
    message: error.message,
    fields: error.fields.map(({ field, message }) => ({ field, message })),
    details: error.details,
  };
};

/** A save: `{ ok: true, id }` with the id `work` answers, or the refusal it threw. */
const saved = <Key extends string | number>(
  work: () => Key,
  options: AnswerOptions = {}
): { readonly ok: true; readonly id: Key } | Refusal => {
  try {
    return { ok: true, id: work() };
  } catch (error) {
    return refusalOf(error, options);
  }
};

/**
 * A removal or another action that answers nothing: `{ ok: true }`, or the refusal `work`
 * threw. A foreign key that still points at the record (a check before it missed the use) is
 * the in-use refusal (`CONFLICT`), never a raw database error.
 */
const done = (
  work: () => void,
  options: AnswerOptions = {}
): { readonly ok: true } | Refusal => {
  try {
    work();
    return { ok: true };
  } catch (error) {
    if (isForeignKeyError(error)) {
      return {
        ok: false,
        code: "CONFLICT",
        message: textsWith(options.texts).inUse,
        fields: [],
        details: {},
      };
    }
    return refusalOf(error, options);
  }
};

/** An operation with an answer of its own (`{ ok: true, number }`), or the refusal it threw. */
const answered = <Answer extends { readonly ok: boolean }>(
  work: () => Answer,
  options: AnswerOptions = {}
): Answer | Refusal => {
  try {
    return work();
  } catch (error) {
    return refusalOf(error, options);
  }
};

/** Carries a refusal answer out of the transaction it rolls back. */
class RefusedAnswer extends Error {
  constructor(readonly answer: unknown) {
    super("refused");
    this.name = "RefusedAnswer";
  }
}

/**
 * Runs `work` in `transaction` and answers what it answers; when that is a refusal
 * (`{ ok: false }`), everything `work` wrote is undone first. Two steps that succeed or fail
 * together (save a draft and approve it) without the first step's writes outliving the second's
 * refusal.
 */
const refusedWithin = <Answer extends { readonly ok: boolean }>(
  transaction: <T>(work: () => T) => T,
  work: () => Answer
): Answer => {
  try {
    return transaction(() => {
      const answer = work();
      if (!answer.ok) throw new RefusedAnswer(answer);
      return answer;
    });
  } catch (error) {
    if (error instanceof RefusedAnswer) return error.answer as Answer;
    throw error;
  }
};

export type { AnswerOptions, Refusal };
export { answered, done, isForeignKeyError, refusalOf, refusedWithin, saved };
