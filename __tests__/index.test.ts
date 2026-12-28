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
  "checkProfile",
  "createTerms",
  "ENGINE_ERROR_CODES",
  "ENGINE_KIT_INTERNAL_CHANNELS",
  "ENGINE_KIT_OPERATIONS",
  "engineChannels",
  "FIRST_RUN_CHANNELS",
  "SETUP_CHANNELS",
  "inputSchema",
  "LIST_COUNT_LIMIT",
  "MAX_EXPORT_ROWS",
  "exportTooLong",
  "localizeTexts",
  "parseInput",
  "readablePhone",
  "SAMPLE_CHANNELS",
  "SEARCH_CHANNELS",
  "SETTINGS_CHANNELS",
  "TRANSFER_CHANNELS",
  "checkRecordInput",
  "checkRecordQuery",
  "checkSectorSettings",
  "columnValues",
  "composeSector",
  "createEventBus",
  "createOpCaller",
  "defineRecord",
  "defineSector",
  "done",
  "draftRow",
  "BANK_ACCOUNTS_SETTING",
  "COMPANY_CHANNELS",
  "MAX_BANK_ACCOUNTS",
  "ENGINE_KIT_TEXTS",
  "EngineError",
  "exportKind",
  "fieldDigits",
  "isEngineError",
  "isFieldVisible",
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
  "refTable",
  "refuseUnreadAnswers",
  "refusalOf",
  "refusedWithin",
  "saved",
  "sectorSettingDefaults",
  "serviceRecordOps",
  "recordExportTable",
  "recordImportCore",
  "createFoldIndex",
  "importFold",
  "sortColumn",
  "writeCell",
] as const;

const SQLITE_EXPORTS = [
  "allOf",
  "columnReader",
  "readTotals",
  "withColumns",
  "workText",
  "companyLetterhead",
  "companyLogoUrl",
  "createCompanyClock",
  "createDailyCounter",
  "createSettingStore",
  "defineSchema",
  "defineSectorSchema",
  "defineTables",
  "column",
  "flagClause",
  "rangeClause",
  "replaceChildren",
  "tableRecord",
  "tableView",
  "fieldOf",
  "firstRunOps",
  "setupOps",
  "inClause",
  "operation",
  "operationTable",
  "readPage",
  "sampleOps",
  "searchClause",
  "searchOver",
  "hasWord",
  "searchOps",
  "settingsOps",
  "settingTable",
  "textOf",
  "transferOps",
  "createEngineContext",
  "createEngineDataHost",
  "createRecordRepository",
  "defineEngineModule",
  "defineRecordsModule",
  "defineSectorModule",
  "foreignSectorTables",
  "migrateModules",
  "moduleTables",
  "orderModules",
  "readRemoval",
  "removeRecord",
  "recordModuleStep",
  "recordOps",
  "setAsideTables",
] as const;

const TESTING_EXPORTS = [
  "auditDialogs",
  "auditEngineChannels",
  "auditRecordFields",
  "auditSampleRemoval",
  "checkInvariants",
  "checkWorlds",
  "createRandom",
  "createTransactionAudit",
  "dataTables",
  "generateSteps",
  "runWorld",
  "shrinkSteps",
  "violationKind",
  "watchScans",
  "watchTransactions",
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
