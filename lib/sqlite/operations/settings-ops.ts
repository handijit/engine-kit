import type { FieldIssue, JsonValue } from "@handijitcom/data";
import {
  BANK_ACCOUNTS_SETTING,
  EngineError,
  inputSchema,
  isEngineError,
  parseInput,
  SETTINGS_CHANNELS,
} from "@handijitcom/engine-kit";
import type {
  StandardSchema,
  SuggestedBankAccount,
} from "@handijitcom/engine-kit";

import { bankAccountsSchema, newSuggestions } from "./bank-accounts";
import { isRecord, noInput, sentencesOf } from "./operation-inputs";
import { operation, operationTable } from "./operation-table";
import type { OperationTable, OperationWorld } from "./operation-table";
import type { SettingEntry, SettingStore } from "./setting-store";

/** Options of `settingsOps`. */
type SettingsOpsOptions = {
  readonly settings: SettingStore;
  /**
   * The schema a key's value goes through before it is kept; none for a key takes any JSON
   * value (`(key) => SCHEMAS[key]`, or by a prefix such as `messaging.text.`). The company's
   * bank accounts (`BANK_ACCOUNTS_SETTING`) are checked by the package.
   */
  readonly schemaOf?: (key: string) => StandardSchema | undefined;
  /**
   * The bank accounts the program's till already has, read as the screen opens: those not written
   * down yet are offered beside `BANK_ACCOUNTS_SETTING` (`SettingEntry.suggested`).
   */
  readonly bankAccounts?: () => readonly SuggestedBankAccount[];
  /** The program's words by key (`createTerms(…).all(sector.terms)`). */
  readonly terms?: Readonly<Record<string, string>>;
  /** The module the operations belong to. Default `core`. */
  readonly module?: string;
  readonly channels?: Partial<Record<keyof typeof SETTINGS_CHANNELS, string>>;
};

const KEY = /^[a-z][a-zA-Z0-9_.-]{0,99}$/u;

const isKey = (value: unknown): value is string =>
  typeof value === "string" && KEY.test(value);

/** Whether a value is JSON as it stands: nothing `JSON.stringify` would drop or change. */
const isJson = (value: unknown): value is JsonValue => {
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || value === null)
    return (
      value === null || typeof value === "string" || typeof value === "boolean"
    );
  if (Array.isArray(value)) return value.every(isJson);
  const prototype: unknown = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Object.values(value).every(isJson)
  );
};

/**
 * The settings' operations (ORTAK §10): `core.settings.get` answers each key's value and version
 * (its default and no version while nobody has set it), `core.settings.save` keeps one value
 * under the optimistic lock as one undo step, `core.terms.get` answers the program's words.
 */
const settingsOps = (
  world: OperationWorld,
  {
    settings,
    schemaOf = () => undefined,
    bankAccounts = () => [],
    terms = {},
    module = "core",
    channels,
  }: SettingsOpsOptions
): OperationTable => {
  const names = { ...SETTINGS_CHANNELS, ...channels };
  const sentences = sentencesOf(world.texts);
  const badKey = (field: string): FieldIssue => ({
    field,
    message: sentences.unknownSetting,
  });

  const keysInput = inputSchema<{ readonly keys: readonly string[] }>(
    (value) => {
      const keys = isRecord(value) ? value["keys"] : undefined;
      if (!Array.isArray(keys) || keys.length === 0)
        return {
          issues: [{ field: "keys", message: sentences.fieldRequired }],
        };
      const issues = keys.flatMap((key, index) =>
        isKey(key) ? [] : [badKey(`keys.${String(index)}`)]
      );
      return issues.length > 0
        ? { issues }
        : { value: { keys: keys as string[] } };
    }
  );

  const saveInput = inputSchema<{
    readonly key: string;
    readonly value: JsonValue;
    readonly version?: number;
  }>((input) => {
    const { key, value, version } = isRecord(input) ? input : {};
    const issues: FieldIssue[] = [];
    if (!isKey(key)) issues.push(badKey("key"));
    if (!isJson(value))
      issues.push({ field: "value", message: sentences.invalidSetting });
    if (
      version !== undefined &&
      !(Number.isSafeInteger(version) && (version as number) >= 1)
    )
      issues.push({ field: "version", message: sentences.fieldKind("sayı") });
    return issues.length > 0
      ? { issues }
      : {
          value: {
            key: key as string,
            value: value as JsonValue,
            ...(version === undefined ? {} : { version: version as number }),
          },
        };
  });

  /** The value as its key's schema gives it; a refused one names `value` and its part. */
  const checked = (key: string, value: JsonValue): JsonValue => {
    const schema =
      key === BANK_ACCOUNTS_SETTING
        ? bankAccountsSchema(sentences)
        : schemaOf(key);
    if (schema === undefined) return value;
    try {
      return parseInput(schema, value, {
        owner: `settingsOps: the schema of "${key}"`,
        texts: sentences,
      }) as JsonValue;
    } catch (error) {
      if (!isEngineError(error)) throw error;
      throw new EngineError(error.message, "INVALID", {
        fields: error.fields.map(({ field, message }) => ({
          field: field === "" ? "value" : `value.${field}`,
          message,
        })),
      });
    }
  };

  return operationTable(world, module, {
    [names.get]: operation({
      input: keysInput,
      run: ({ keys }): Record<string, SettingEntry> =>
        Object.fromEntries(
          keys.map((key) => [
            key,
            key === BANK_ACCOUNTS_SETTING
              ? {
                  ...settings.entry(key),
                  suggested: newSuggestions(settings, bankAccounts()),
                }
              : settings.entry(key),
          ])
        ),
    }),
    [names.save]: operation({
      input: saveInput,
      undo: sentences.settingChanged,
      run: ({ key, value, version }): number =>
        settings.save(key, checked(key, value), version),
    }),
    [names.terms]: operation({
      input: noInput(world.texts),
      run: () => ({ ...terms }),
    }),
  });
};

export type { SettingsOpsOptions };
export { settingsOps };
