/**
 * A schema as the Standard Schema specification (v1, https://standardschema.dev) describes it:
 * Zod 4, Valibot and ArkType schemas are ones. The package reads only `~standard`, so it needs
 * none of those libraries.
 */
type StandardSchema<Input = unknown, Output = Input> = {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
      options?: { readonly libraryOptions?: Record<string, unknown> }
    ) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?:
      { readonly input: Input; readonly output: Output } | undefined;
  };
};

/** One problem a schema found, with the path of the value it is about. */
type StandardIssue = {
  readonly message: string;
  readonly path?:
    readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
};

/** What a schema's `validate` answers. */
type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] };

/** What a schema accepts. */
type SchemaInput<S extends StandardSchema> = NonNullable<
  S["~standard"]["types"]
>["input"];

/** What a schema gives after parsing. */
type SchemaOutput<S extends StandardSchema> = NonNullable<
  S["~standard"]["types"]
>["output"];

/**
 * One channel of an engine: the schema of its input (none for a channel without one) and of
 * its answer (none for a channel that answers nothing). `@handijitcom/electron`'s invoke
 * definitions are ones.
 */
type ChannelSpec = {
  readonly input?: StandardSchema;
  readonly output?: StandardSchema;
};

/** An engine's channels by name (`"products:save"`). */
type ChannelMap = Readonly<Record<string, ChannelSpec>>;

/** What a channel's operation receives: its input as the schema parsed it. */
type OpInput<Spec> = Spec extends {
  readonly input: infer S extends StandardSchema;
}
  ? SchemaOutput<S>
  : undefined;

/** What a channel's operation answers: what its output schema accepts. */
type OpResult<Spec> = Spec extends {
  readonly output: infer S extends StandardSchema;
}
  ? SchemaInput<S>
  : void;

/** A channel's operation: synchronous, as one data process transaction is. */
type Op<Spec> = Spec extends { readonly input: StandardSchema }
  ? (input: OpInput<Spec>) => OpResult<Spec>
  : () => OpResult<Spec>;

/** An operation for every channel, none missing: `const ops = { … } satisfies OpsOf<typeof channels>`. */
type OpsOf<C extends ChannelMap> = {
  readonly [K in keyof C & string]: Op<C[K]>;
};

export type {
  ChannelMap,
  ChannelSpec,
  Op,
  OpInput,
  OpResult,
  OpsOf,
  SchemaInput,
  SchemaOutput,
  StandardIssue,
  StandardResult,
  StandardSchema,
};
