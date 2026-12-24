import {
  ENGINE_KIT_TEXTS,
  EngineError,
  parseInput,
  refusalOf,
} from "@handijitcom/engine-kit";
import type {
  EngineKitTexts,
  Refusal,
  SchemaOutput,
  StandardSchema,
} from "@handijitcom/engine-kit";

/** What an operation that runs in no transaction wears, for `auditEngineChannels` of `/testing`. */
const READ_MARK = Symbol.for("@handijitcom/engine-kit:read");

/**
 * A hand-written operation: its input's schema (Zod 4 or any Standard Schema) and its work.
 * `undo` names the undo step of a write the undo stack takes back; `write` alone is a write taken
 * back by its reverse operation, in one transaction all the same; neither is a read.
 */
type OperationSpec<S extends StandardSchema = StandardSchema> = {
  readonly input: S;
  readonly undo?: string;
  readonly write?: boolean;
  readonly run: (input: SchemaOutput<S>) => unknown;
};

/** A specification of any schema, as a table holds it (made by `operation`). */
type AnyOperationSpec = Omit<OperationSpec, "run"> & {
  readonly run: (input: never) => unknown;
};

/** The answer of every hand-written operation: its value, or the refusal. */
type OperationAnswer<T = unknown> =
  { readonly ok: true; readonly value: T } | Refusal;

/** Operations by channel, as the data process holds them. */
type OperationTable = Readonly<Record<string, (input?: unknown) => unknown>>;

/** What an operation table is made with, once per open file. */
type OperationWorld = {
  /** Whether a module is on in this program. */
  readonly isModuleOn: (module: string) => boolean;
  /** Runs a write as one undo step (`EngineWorld.undo.track`). */
  readonly track: <T>(label: string, work: () => T) => T;
  /** Runs a write in one transaction (`EngineContext.transaction`). */
  readonly transaction: <T>(work: () => T) => T;
  /** Replaces any of the package's sentences. */
  readonly texts?: Partial<EngineKitTexts>;
};

/** An operation typed by its schema: `run` receives what the schema gives. */
const operation = <S extends StandardSchema>(
  spec: OperationSpec<S>
): OperationSpec<S> => spec;

/**
 * A module's operations as the data process's table: the module off refuses each as
 * `ENGINE_MODULE_OFF`, an input its schema refuses is `INVALID` with a field per issue, a refusal
 * thrown by the work (the engine's or a domain package's `ServiceError`) undoes it and is
 * answered; anything else is a fault and thrown.
 */
const operationTable = (
  world: OperationWorld,
  module: string,
  specs: Readonly<Record<string, AnyOperationSpec>>
): Record<string, (input?: unknown) => OperationAnswer> =>
  Object.fromEntries(
    Object.entries(specs).map(([channel, spec]) => {
      const operationOf = (input?: unknown): OperationAnswer => {
        try {
          if (!world.isModuleOn(module))
            throw new EngineError(
              { ...ENGINE_KIT_TEXTS, ...world.texts }.moduleOff,
              "ENGINE_MODULE_OFF"
            );
          const parsed = parseInput(spec.input, input, {
            owner: `operationTable: the input schema of "${channel}"`,
            ...(world.texts === undefined ? {} : { texts: world.texts }),
          });
          const work = (): unknown => spec.run(parsed as never);
          const value =
            spec.undo !== undefined
              ? world.track(spec.undo, work)
              : spec.write === true
                ? world.transaction(work)
                : work();
          return { ok: true, value };
        } catch (error) {
          return refusalOf(error);
        }
      };
      return [
        channel,
        spec.undo === undefined && spec.write !== true
          ? Object.assign(operationOf, { [READ_MARK]: true })
          : operationOf,
      ];
    })
  );

export type {
  AnyOperationSpec,
  OperationAnswer,
  OperationSpec,
  OperationTable,
  OperationWorld,
};
export { operation, operationTable };
