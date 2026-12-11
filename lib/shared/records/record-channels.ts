import type { ImportField } from "@handijitcom/data";

import type { ChannelSpec, StandardSchema } from "../../types/ops";
import type { FieldDef, RecordDefinition, TextRef } from "../../types/records";
import type { TrialCountDeclaration } from "../../types/trial";
import type { EngineKitTexts } from "../texts/engine-kit.texts";
import { own } from "../helpers/own.helper";
import { plainText } from "./record-cells";
import { recordTableName } from "./record-columns";
import { channelBase } from "./define-record";
import { answerSchema, recordSchemas } from "./record-schemas";
import { isWritable } from "./record-values";

/**
 * The actions of a record's channels: the list and the detail, a save, a removal and a restore
 * always; the bulk actions, the export, the import and the print as the definition declares.
 */
type RecordAction =
  | "list"
  | "get"
  | "save"
  | "remove"
  | "restore"
  | "bulk-update"
  | "bulk-remove"
  | "export"
  | "import-preview"
  | "import-commit"
  | "import-undo"
  | "print";

/** A record's channel names by action, only the actions it has (`products:save`). */
type RecordChannelNames = { readonly [A in RecordAction]?: string };

/** A record's channels: each action's channel with the schema of its input. */
type RecordChannels = Readonly<
  Record<
    string,
    ChannelSpec & {
      readonly input: StandardSchema;
      readonly output: StandardSchema;
    }
  >
>;

/** A channel's requirement as `@handijitcom/access`'s `defineChannelRules` takes it. */
type RecordRequirement = {
  readonly access: "read" | "write";
  readonly permissions: readonly string[];
};

const ACTIONS: readonly RecordAction[] = [
  "list",
  "get",
  "save",
  "remove",
  "restore",
  "bulk-update",
  "bulk-remove",
  "export",
  "import-preview",
  "import-commit",
  "import-undo",
  "print",
];

/** Whether a definition declares an action. */
const hasAction = (definition: RecordDefinition, action: RecordAction) => {
  switch (action) {
    case "bulk-update":
      return (definition.bulk?.update ?? []).length > 0;
    case "bulk-remove":
      return definition.bulk?.remove === true;
    case "export":
      return definition.export !== false;
    case "import-preview":
    case "import-commit":
    case "import-undo":
      return definition.import !== false;
    case "print":
      return definition.print !== undefined && definition.print !== false;
    default:
      return true;
  }
};

/** A record's channel names, `<base>:<action>`, for the actions it has. */
const recordChannelNames = (
  definition: RecordDefinition
): RecordChannelNames => {
  const base = channelBase(definition);
  const names: Partial<Record<RecordAction, string>> = {};
  for (const action of ACTIONS) {
    if (hasAction(definition, action)) names[action] = `${base}:${action}`;
  }
  return Object.freeze(names);
};

/**
 * A record's channels with their input schemas (`recordSchemas`), to spread into the engine's
 * contract: what `@handijitcom/electron` parses before main forwards a call and `createOpCaller`
 * before an operation runs. The outputs take the operation's answer as it is.
 */
const recordChannels = (
  definition: RecordDefinition,
  texts: Partial<EngineKitTexts> = {}
): RecordChannels => {
  const schemas = recordSchemas(definition, texts);
  const inputs: Record<RecordAction, StandardSchema> = {
    list: schemas.query,
    get: schemas.id,
    save: schemas.input,
    remove: schemas.version,
    restore: schemas.version,
    "bulk-update": schemas.bulkUpdate,
    "bulk-remove": schemas.bulkRemove,
    export: schemas.query,
    "import-preview": schemas.importRequest,
    "import-commit": schemas.importRequest,
    "import-undo": schemas.batchId,
    print: schemas.print,
  };
  const channels: Record<
    string,
    ChannelSpec & { input: StandardSchema; output: StandardSchema }
  > = {};
  for (const [action, name] of Object.entries(recordChannelNames(definition)))
    channels[name] = {
      input: inputs[action as RecordAction],
      output: answerSchema(),
    };
  return Object.freeze(channels);
};

/**
 * Each channel's requirement for `@handijitcom/access`'s `defineChannelRules`: reading (the list,
 * the detail, the export, the print) needs the record's `read` permission; writing (a save, a
 * bulk update, the import) its `write`; a removal, a restore and a bulk removal its `remove`
 * (default `write`). A record without permissions needs a signed-in user only.
 */
const recordChannelRules = (
  definition: RecordDefinition
): Readonly<Record<string, RecordRequirement>> => {
  const { permissions } = definition;
  const read = permissions === undefined ? [] : [permissions.read];
  const write = permissions === undefined ? [] : [permissions.write];
  const remove =
    permissions === undefined ? [] : [permissions.remove ?? permissions.write];
  const rules: Record<string, RecordRequirement> = {};
  for (const [action, name] of Object.entries(recordChannelNames(definition))) {
    rules[name] = ["list", "get", "export", "print"].includes(action)
      ? Object.freeze({ access: "read", permissions: read })
      : ["remove", "restore", "bulk-remove"].includes(action)
        ? Object.freeze({ access: "write", permissions: remove })
        : Object.freeze({ access: "write", permissions: write });
  }
  return Object.freeze(rules);
};

/**
 * The trial guard's rules for a record with a trial counter (`createTrialGuard`'s `rules`): a
 * save of a new record, a restore (a live row again) and an import commit count toward it.
 * None for a record without a counter.
 */
const recordTrialRules = (
  definition: RecordDefinition
): Readonly<Record<string, (input: unknown) => string | null>> => {
  const counter = definition.trialCounter;
  if (counter === undefined) return Object.freeze({});
  const names = recordChannelNames(definition);
  const rules: Record<string, (input: unknown) => string | null> = {
    [names.save as string]: (input) =>
      typeof input === "object" &&
      input !== null &&
      typeof (input as { id?: unknown }).id === "string"
        ? null
        : counter,
    [names.restore as string]: () => counter,
  };
  if (names["import-commit"] !== undefined)
    rules[names["import-commit"]] = () => counter;
  return Object.freeze(rules);
};

/**
 * How the data process counts a record's trial counter (`createTrialUsage`'s `counts`): its
 * table's live, non-sample rows. Null for a record without a counter.
 */
const recordTrialCount = (
  definition: RecordDefinition,
  prefix: string
): TrialCountDeclaration | null =>
  definition.trialCounter === undefined
    ? null
    : Object.freeze({
        counter: definition.trialCounter,
        table: recordTableName(definition, prefix),
      });

/**
 * The fields an import can fill, as `@handijitcom/data`'s column mapping helpers take them
 * (`suggestMapping`): every writable field, with its label, kind, whether it is required and
 * the header texts it is also known by.
 */
const recordImportFields = (
  definition: RecordDefinition,
  text: (ref: TextRef) => string = plainText
): readonly ImportField[] => {
  const headers =
    definition.import === false ? {} : (definition.import?.headers ?? {});
  return Object.entries(definition.fields as Record<string, FieldDef>)
    .filter(([, field]) => isWritable(field))
    .map(([key, field]) => ({
      key,
      label: text(field.label),
      type: field.kind,
      required:
        field.required === true &&
        !(field.kind === "code" && field.sequence !== undefined),
      aliases: [
        ...(own(headers as Record<string, readonly string[]>, key) ?? []),
      ],
      ...(field.help === undefined ? {} : { hint: text(field.help) }),
    }));
};

export type {
  RecordAction,
  RecordChannelNames,
  RecordChannels,
  RecordRequirement,
};
export {
  recordChannelNames,
  recordChannelRules,
  recordChannels,
  recordImportFields,
  recordTrialCount,
  recordTrialRules,
};
