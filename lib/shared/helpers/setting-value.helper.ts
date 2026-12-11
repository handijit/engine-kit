import type { SectorSetting } from "../../types/sector";

/** Whether `value` is one the setting accepts: its kind, within its range, one of its choices. */
const isSettingValue = (setting: SectorSetting, value: unknown): boolean => {
  switch (setting.kind) {
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        (setting.integer !== true || Number.isInteger(value)) &&
        (setting.min === undefined || value >= setting.min) &&
        (setting.max === undefined || value <= setting.max)
      );
    case "text":
      return (
        typeof value === "string" &&
        (setting.maxLength === undefined || value.length <= setting.maxLength)
      );
    case "choice":
      return (
        typeof value === "string" &&
        setting.choices.some((choice) => choice.value === value)
      );
  }
};

export { isSettingValue };
