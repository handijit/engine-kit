// The data process's entry, over a program's own node:sqlite connection and `@handijitcom/data`'s
// data host. The list below IS the entry's public contract; this file holds no logic.
import { createEngineContext } from "./sqlite/engine-context";
import type {
  EngineContext,
  EngineContextOptions,
} from "./sqlite/engine-context";
import {
  createEngineDataHost,
  defineRecordsModule,
} from "./sqlite/engine-data-host";
import type {
  EngineDataHostOptions,
  EngineDataSummary,
  EngineOperations,
  EngineWorld,
  RecordRepositories,
  RecordsModuleSpec,
  SectorData,
} from "./sqlite/engine-data-host";
import {
  ENGINE_KIT_SCHEMA,
  ENGINE_KIT_SCHEMA_STEPS,
  ENGINE_KIT_TABLES,
  ENGINE_KIT_TRIAL_EXEMPT,
} from "./sqlite/engine-kit-schema";
import {
  defineEngineModule,
  defineSectorModule,
  foreignSectorTables,
  migrateModules,
  moduleTables,
  orderModules,
} from "./sqlite/engine-modules";
import type {
  BeforeModules,
  EngineLayer,
  EngineModule,
  EngineModuleSpec,
  MigrateModulesOptions,
  ModuleMigrationReport,
} from "./sqlite/engine-modules";
import type { RecordImportStep } from "./sqlite/records/record-import";
import { recordModuleStep } from "./sqlite/records/record-module-step";
import { recordOps } from "./sqlite/records/record-ops";
import type { RecordOps, RecordOpsOptions } from "./sqlite/records/record-ops";
import { createRecordRepository } from "./sqlite/records/record-repository";
import type {
  RecordRepository,
  RecordRepositoryOptions,
} from "./sqlite/records/record-repository";
import { setAsideTables } from "./sqlite/set-aside-tables";
import type {
  SetAsideOptions,
  SetAsideReport,
} from "./sqlite/set-aside-tables";
import {
  countedRowsSql,
  createTrialUsage,
  exemptFromTrial,
  isTrialExempt,
  notExemptSql,
} from "./sqlite/trial-usage";
import type {
  TrialCount,
  TrialCountScope,
  TrialUsage,
  TrialUsageOptions,
} from "./sqlite/trial-usage";

import { companyLogoUrl } from "./sqlite/company-ops";

export {
  companyLogoUrl,
  countedRowsSql,
  createEngineContext,
  createEngineDataHost,
  createRecordRepository,
  createTrialUsage,
  defineEngineModule,
  defineRecordsModule,
  defineSectorModule,
  ENGINE_KIT_SCHEMA,
  ENGINE_KIT_SCHEMA_STEPS,
  ENGINE_KIT_TABLES,
  ENGINE_KIT_TRIAL_EXEMPT,
  exemptFromTrial,
  foreignSectorTables,
  isTrialExempt,
  migrateModules,
  moduleTables,
  notExemptSql,
  orderModules,
  recordModuleStep,
  recordOps,
  setAsideTables,
};
export type {
  BeforeModules,
  EngineContext,
  EngineContextOptions,
  EngineDataHostOptions,
  EngineDataSummary,
  EngineLayer,
  EngineModule,
  EngineModuleSpec,
  EngineOperations,
  EngineWorld,
  MigrateModulesOptions,
  ModuleMigrationReport,
  RecordImportStep,
  RecordOps,
  RecordOpsOptions,
  RecordRepositories,
  RecordRepository,
  RecordRepositoryOptions,
  RecordsModuleSpec,
  SectorData,
  SetAsideOptions,
  SetAsideReport,
  TrialCount,
  TrialCountScope,
  TrialUsage,
  TrialUsageOptions,
};
