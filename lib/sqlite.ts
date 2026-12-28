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
  ModuleFiles,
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
import { companyLetterhead, companyLogoUrl } from "./sqlite/company-ops";
import type { CompanyLetterhead } from "./sqlite/company-ops";
import { createCompanyClock } from "./sqlite/operations/company-clock";
import type { CompanyClock } from "./sqlite/operations/company-clock";
import { createDailyCounter } from "./sqlite/operations/daily-counter";
import type {
  DailyCounter,
  DailyCounterOptions,
  DailyNumber,
} from "./sqlite/operations/daily-counter";
import { firstRunOps } from "./sqlite/operations/first-run-ops";
import type {
  FirstRunOpsOptions,
  FirstRunState,
} from "./sqlite/operations/first-run-ops";
import { setupOps } from "./sqlite/operations/setup-ops";
import type {
  SetupOpsOptions,
  SetupScript,
} from "./sqlite/operations/setup-ops";
import { operation, operationTable } from "./sqlite/operations/operation-table";
import type {
  AnyOperationSpec,
  OperationAnswer,
  OperationSpec,
  OperationTable,
  OperationWorld,
} from "./sqlite/operations/operation-table";
import { readRemoval } from "./sqlite/operations/record-removal";
import type {
  RemovalAmount,
  RemovalBlocker,
  RemovalOptions,
  RemovalReading,
  RemovalRole,
  RemovalScope,
  RemovalStay,
  RemovalSubject,
  RemovedDocuments,
} from "./sqlite/operations/record-removal";
import { removeRecord } from "./sqlite/operations/remove-record";
import type {
  RemoveRecordInput,
  RemoveRecordOptions,
} from "./sqlite/operations/remove-record";
import { sampleOps } from "./sqlite/operations/sample-ops";
import type {
  ClearedSample,
  SampleOpsOptions,
  SampleScript,
  SampleScriptContext,
} from "./sqlite/operations/sample-ops";
import type { SampleCall } from "./sqlite/operations/script-call";
import type {
  SampleKeepOptions,
  SamplePart,
} from "./sqlite/operations/sample-kept";
import { searchOps } from "./sqlite/operations/search-ops";
import type {
  ScanRoute,
  SearchOpsOptions,
  SearchSource,
} from "./sqlite/operations/search-ops";
import {
  createSettingStore,
  settingTable,
} from "./sqlite/operations/setting-store";
import type {
  SettingEntry,
  SettingStore,
  SettingStoreOptions,
  SettingTable,
} from "./sqlite/operations/setting-store";
import { settingsOps } from "./sqlite/operations/settings-ops";
import type { SettingsOpsOptions } from "./sqlite/operations/settings-ops";
import { transferOps } from "./sqlite/operations/transfer-ops";
import type {
  TransferImportKind,
  TransferOpsOptions,
} from "./sqlite/operations/transfer-ops";
import {
  column,
  defineSchema,
  defineSectorSchema,
  defineTables,
} from "./sqlite/schema";
import type {
  EngineSchema,
  SchemaColumn,
  SchemaTable,
  SectorSchema,
} from "./sqlite/schema";
import {
  allOf,
  flagClause,
  hasWord,
  inClause,
  rangeClause,
  readPage,
  readTotals,
  searchClause,
  searchOver,
} from "./sqlite/read";
import type { Clause } from "./sqlite/read";
import { columnReader, withColumns, workText } from "./sqlite/list-columns";
import type {
  ListColumnReader,
  ListColumnRow,
  ListColumns,
} from "./sqlite/list-columns";
import { replaceChildren, tableRecord, tableView } from "./sqlite/table-record";
import type {
  TableChange,
  TableRecordSpec,
  TableView,
  TableViewSpec,
} from "./sqlite/table-record";
import { fieldOf, textOf } from "./sqlite/values";

export {
  allOf,
  column,
  columnReader,
  defineSchema,
  defineTables,
  defineSectorSchema,
  companyLetterhead,
  createCompanyClock,
  createDailyCounter,
  createSettingStore,
  fieldOf,
  firstRunOps,
  flagClause,
  hasWord,
  inClause,
  operation,
  operationTable,
  rangeClause,
  readPage,
  readTotals,
  replaceChildren,
  readRemoval,
  removeRecord,
  sampleOps,
  searchClause,
  searchOver,
  searchOps,
  settingsOps,
  setupOps,
  settingTable,
  tableRecord,
  tableView,
  textOf,
  transferOps,
  withColumns,
  workText,
  companyLogoUrl,
  createEngineContext,
  createEngineDataHost,
  createRecordRepository,
  defineEngineModule,
  defineRecordsModule,
  defineSectorModule,
  foreignSectorTables,
  migrateModules,
  moduleTables,
  orderModules,
  recordModuleStep,
  recordOps,
  setAsideTables,
};
export type {
  ListColumnReader,
  ListColumnRow,
  ListColumns,
  EngineSchema,
  SchemaColumn,
  SchemaTable,
  SectorSchema,
  TableChange,
  TableRecordSpec,
  TableView,
  TableViewSpec,
  AnyOperationSpec,
  Clause,
  ClearedSample,
  CompanyClock,
  CompanyLetterhead,
  DailyCounter,
  DailyCounterOptions,
  DailyNumber,
  FirstRunOpsOptions,
  FirstRunState,
  OperationAnswer,
  OperationSpec,
  OperationTable,
  OperationWorld,
  RemovalAmount,
  RemovalBlocker,
  RemovalOptions,
  RemovalReading,
  RemovalRole,
  RemovalScope,
  RemovalStay,
  RemovalSubject,
  RemovedDocuments,
  RemoveRecordInput,
  RemoveRecordOptions,
  SampleCall,
  SampleKeepOptions,
  SampleOpsOptions,
  SamplePart,
  SampleScript,
  SampleScriptContext,
  ScanRoute,
  SetupOpsOptions,
  SetupScript,
  SearchOpsOptions,
  SearchSource,
  SettingEntry,
  SettingsOpsOptions,
  SettingStore,
  SettingStoreOptions,
  SettingTable,
  TransferImportKind,
  TransferOpsOptions,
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
  ModuleFiles,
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
};
