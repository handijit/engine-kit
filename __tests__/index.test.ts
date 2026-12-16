import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";
import * as testing from "../lib/testing";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12): a name missing
// or added here is a breaking change or a new feature, never an accident. The lists are those of
// @handijit/engine-kit 0.3.0's build, and /sqlite adds createEngineDataHost and
// defineRecordsModule, which its source had and its build had not yet.

const PURE_EXPORTS = [
  "answered",
  "checkRecordInput",
  "checkRecordQuery",
  "checkSectorSettings",
  "columnValues",
  "composeSector",
  "composeTrialCounters",
  "createEventBus",
  "createOpCaller",
  "createTrialGuard",
  "defineRecord",
  "defineSector",
  "defineTrialCounters",
  "describeTrialUsage",
  "done",
  "COMPANY_CHANNELS",
  "ENGINE_KIT_TEXTS",
  "EngineError",
  "exportKind",
  "fieldDigits",
  "isEngineError",
  "isForeignKeyError",
  "normalizeValue",
  "readCell",
  "readSectorSettings",
  "recordChannelNames",
  "recordChannelRules",
  "recordChannels",
  "recordColumns",
  "recordImportFields",
  "recordSchemas",
  "recordTable",
  "recordTableName",
  "recordTrialCount",
  "recordTrialRules",
  "refTable",
  "refusalOf",
  "refusedWithin",
  "saved",
  "sectorSettingDefaults",
  "serviceRecordOps",
  "recordExportTable",
  "recordImportCore",
  "sortColumn",
  "trialPeriod",
  "trialRefusal",
  "writeCell",
] as const;

const SQLITE_EXPORTS = [
  "companyLogoUrl",
  "countedRowsSql",
  "createEngineContext",
  "createEngineDataHost",
  "createRecordRepository",
  "createTrialUsage",
  "defineEngineModule",
  "defineRecordsModule",
  "defineSectorModule",
  "ENGINE_KIT_SCHEMA",
  "ENGINE_KIT_SCHEMA_STEPS",
  "ENGINE_KIT_TABLES",
  "ENGINE_KIT_TRIAL_EXEMPT",
  "exemptFromTrial",
  "foreignSectorTables",
  "isTrialExempt",
  "migrateModules",
  "moduleTables",
  "notExemptSql",
  "orderModules",
  "recordModuleStep",
  "recordOps",
  "setAsideTables",
] as const;

const TESTING_EXPORTS = [
  "checkInvariants",
  "checkWorlds",
  "createRandom",
  "createTransactionAudit",
  "generateSteps",
  "runWorld",
  "shrinkSteps",
  "violationKind",
] as const;

const sorted = (names: readonly string[]): string[] =>
  [...names].sort((a, b) => a.localeCompare(b));

describe("public entry points", () => {
  test.each([
    ["@handijitcom/engine-kit", pure, PURE_EXPORTS],
    ["@handijitcom/engine-kit/sqlite", sqlite, SQLITE_EXPORTS],
    ["@handijitcom/engine-kit/testing", testing, TESTING_EXPORTS],
  ])(
    "%s should expose exactly the documented surface",
    (_name, entry, expected) => {
      expect(sorted(Object.keys(entry))).toEqual(sorted(expected));
    }
  );

  test("should share one pure entry between the entries", () => {
    const sector = pure.defineSector({ id: "lastik", label: "Lastikçi" });
    expect(sqlite.defineSectorModule(sector, { steps: ["x"] }).name).toBe(
      "paket_lastik"
    );
    expect(testing.createRandom(1)()).toBeLessThan(1);
    expect(Object.isFrozen(pure.ENGINE_KIT_TEXTS)).toBe(true);
  });
});
