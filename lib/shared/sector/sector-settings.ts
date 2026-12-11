import type { FieldIssue } from "@handijitcom/data";

import type { SectorSetting, SectorSettingValue } from "../../types/sector";
import { isSettingValue } from "../helpers/setting-value.helper";
import { textsWith } from "../texts/engine-kit.texts";
import type { EngineKitTexts } from "../texts/engine-kit.texts";

/** Every sector setting at its default. */
const sectorSettingDefaults = (
  settings: readonly SectorSetting[]
): Record<string, SectorSettingValue> =>
  Object.fromEntries(settings.map((setting) => [setting.key, setting.default]));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The sector's settings as stored (JSON from an earlier version, edited by hand, written by
 * another program of the engine), read leniently: a value it does not accept and a missing one
 * are the default, a key it does not declare is left out.
 */
const readSectorSettings = (
  settings: readonly SectorSetting[],
  stored: unknown
): Record<string, SectorSettingValue> => {
  const values = isRecord(stored) ? stored : {};
  return Object.fromEntries(
    settings.map((setting) => {
      const value = Object.hasOwn(values, setting.key)
        ? values[setting.key]
        : undefined;
      return [
        setting.key,
        isSettingValue(setting, value)
          ? (value as SectorSettingValue)
          : setting.default,
      ];
    })
  );
};

/**
 * What is wrong with a change to the sector's settings, strictly: one field per key the sector
 * does not declare and per value its setting does not accept. Empty when it may be saved.
 */
const checkSectorSettings = (
  settings: readonly SectorSetting[],
  patch: unknown,
  texts?: Partial<EngineKitTexts>
): FieldIssue[] => {
  const sentences = textsWith(texts);
  if (!isRecord(patch)) {
    return [{ field: "", message: sentences.invalidSetting }];
  }
  return Object.entries(patch).flatMap(([key, value]): FieldIssue[] => {
    const setting = settings.find((item) => item.key === key);
    if (setting === undefined) {
      return [{ field: key, message: sentences.unknownSetting }];
    }
    return isSettingValue(setting, value)
      ? []
      : [{ field: key, message: sentences.invalidSetting }];
  });
};

export { checkSectorSettings, readSectorSettings, sectorSettingDefaults };
