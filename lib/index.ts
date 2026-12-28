// The pure entry: loads anywhere (main, the data process, a page). The list below IS the entry's
// public contract; this file holds no logic.
import {
  BANK_ACCOUNTS_SETTING,
  MAX_BANK_ACCOUNTS,
} from "./shared/company/bank-accounts";
import type {
  BankAccountSetting,
  SuggestedBankAccount,
} from "./shared/company/bank-accounts";
import { COMPANY_CHANNELS } from "./shared/company/company-channels";
import type {
  CompanyDetails,
  CompanyEnsureInput,
} from "./shared/company/company-channels";
import { readablePhone } from "./shared/company/readable-phone";
import {
  ENGINE_ERROR_CODES,
  EngineError,
  isEngineError,
} from "./shared/errors/engine-error";
import type { EngineErrorCode } from "./shared/errors/engine-error";
import { createEventBus } from "./shared/events/create-event-bus";
import type { EventBusOptions } from "./shared/events/create-event-bus";
import {
  answered,
  done,
  isForeignKeyError,
  refusalOf,
  refusedWithin,
  saved,
} from "./shared/ops/answers";
import type { AnswerOptions, Refusal } from "./shared/ops/answers";
import { createOpCaller } from "./shared/ops/create-op-caller";
import type { OpCaller, OpCallerOptions } from "./shared/ops/create-op-caller";
import { engineChannels } from "./shared/ops/engine-channels";
import type {
  ChannelAccess,
  EngineChannels,
  EngineChannelsSpec,
} from "./shared/ops/engine-channels";
import { inputSchema, parseInput } from "./shared/ops/input-schema";
import type { ParseInputOptions } from "./shared/ops/input-schema";
import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  FIRST_RUN_CHANNELS,
  SAMPLE_CHANNELS,
  SEARCH_CHANNELS,
  SETTINGS_CHANNELS,
  SETUP_CHANNELS,
  TRANSFER_CHANNELS,
} from "./shared/ops/shell-channels";
import { checkProfile } from "./shared/program/check-profile";
import type {
  CheckProfileOptions,
  ProgramProfile,
} from "./shared/program/check-profile";
import { createTerms } from "./shared/program/create-terms";
import type {
  CreateTermsOptions,
  EngineTerms,
  TermWords,
} from "./shared/program/create-terms";
import { localizeTexts } from "./shared/texts/localize-texts";
import type { SearchHit } from "./types/shell";
import { defineRecord } from "./shared/records/define-record";
import { exportKind, readCell, writeCell } from "./shared/records/record-cells";
import type {
  CellResult,
  ReadCellOptions,
  WriteCellOptions,
} from "./shared/records/record-cells";
import {
  recordChannelNames,
  recordChannelRules,
  recordChannels,
  recordImportFields,
} from "./shared/records/record-channels";
import type {
  RecordAction,
  RecordChannelNames,
  RecordChannels,
  RecordRequirement,
} from "./shared/records/record-channels";
import { createFoldIndex, importFold } from "./shared/records/import-fold";
import {
  exportTooLong,
  MAX_EXPORT_ROWS,
  recordExportTable,
  recordImportCore,
} from "./shared/records/record-import-core";
import type {
  ImportedRow,
  RecordExportOptions,
  RecordImportCore,
  RecordImportCoreOptions,
  RefFieldDef,
} from "./shared/records/record-import-core";
import { serviceRecordOps } from "./shared/records/service-record-ops";
import type {
  RecordService,
  RecordServiceEvent,
  RecordServiceImportStep,
  RecordServiceRefs,
  RecordServiceQuery,
  RecordServiceRow,
  RecordServiceSave,
  ServiceRecordOpsOptions,
} from "./shared/records/service-record-ops";
import {
  recordColumns,
  recordTableName,
  refTable,
  sortColumn,
} from "./shared/records/record-columns";
import type {
  RecordColumn,
  RecordColumnRole,
} from "./shared/records/record-columns";
import { draftRow } from "./shared/records/draft-row";
import {
  checkRecordQuery,
  LIST_COUNT_LIMIT,
  recordSchemas,
} from "./shared/records/record-schemas";
import type {
  CheckedQuery,
  RecordSchemas,
} from "./shared/records/record-schemas";
import { recordTable } from "./shared/records/record-table";
import {
  checkRecordInput,
  refuseUnreadAnswers,
  isFieldVisible,
  columnValues,
  fieldDigits,
  normalizeValue,
} from "./shared/records/record-values";
import type {
  CheckedInput,
  CheckInputOptions,
  ColumnValue,
  StoredValue,
  ValueResult,
} from "./shared/records/record-values";
import { composeSector } from "./shared/sector/compose-sector";
import type {
  ComposedSector,
  ComposeSectorOptions,
  EngineShell,
} from "./shared/sector/compose-sector";
import { defineSector } from "./shared/sector/define-sector";
import {
  checkSectorSettings,
  readSectorSettings,
  sectorSettingDefaults,
} from "./shared/sector/sector-settings";
import { ENGINE_KIT_TEXTS } from "./shared/texts/engine-kit.texts";
import type { EngineKitTexts } from "./shared/texts/engine-kit.texts";
import type { EngineEvent, EventBus, EventHandler } from "./types/events";
import type {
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
} from "./types/ops";
import type {
  CodeSequence,
  FieldCondition,
  FieldCurrency,
  FieldDef,
  FieldKind,
  FieldKindName,
  FieldMap,
  FieldValue,
  FilterDef,
  FilterKind,
  FilterValue,
  ListColumn,
  NumberScale,
  RecordAnswer,
  RecordBulkReport,
  RecordBulkUpdate,
  RecordClient,
  RecordDefinition,
  RecordExportTable,
  RecordImportCandidate,
  RecordImportRepeat,
  RecordImportChoice,
  RecordImportCommit,
  RecordImportReport,
  RecordImportRequest,
  RecordImportRow,
  RecordImportUndo,
  RecordPage,
  RecordPrintModel,
  RecordPrintRequest,
  RecordQuery,
  RecordRowBase,
  RecordSort,
  RecordTotals,
  RecordVersion,
  RowInput,
  RowOf,
  RowsColumnDef,
  RowsColumnKind,
  RowsRow,
  RuleContext,
  SampleContext,
  TextRef,
} from "./types/records";
import type {
  NavGroupLike,
  NavItemLike,
  RegistrationItem,
  RegistrationPoints,
  ResolvedSection,
  Sector,
  SectorScreen,
  SectorSection,
  SectorSetting,
  SectorSettingsGroup,
  SectorSettingValue,
  SectorSpec,
} from "./types/sector";
export {
  ENGINE_ERROR_CODES,
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  FIRST_RUN_CHANNELS,
  SAMPLE_CHANNELS,
  SEARCH_CHANNELS,
  SETTINGS_CHANNELS,
  SETUP_CHANNELS,
  TRANSFER_CHANNELS,
  checkProfile,
  createTerms,
  engineChannels,
  inputSchema,
  localizeTexts,
  parseInput,
  readablePhone,
  answered,
  checkRecordInput,
  refuseUnreadAnswers,
  isFieldVisible,
  checkRecordQuery,
  LIST_COUNT_LIMIT,
  checkSectorSettings,
  columnValues,
  draftRow,
  composeSector,
  createEventBus,
  createOpCaller,
  defineRecord,
  defineSector,
  done,
  BANK_ACCOUNTS_SETTING,
  COMPANY_CHANNELS,
  ENGINE_KIT_TEXTS,
  EngineError,
  exportKind,
  fieldDigits,
  isEngineError,
  isForeignKeyError,
  normalizeValue,
  readCell,
  readSectorSettings,
  recordChannelNames,
  recordChannelRules,
  recordChannels,
  recordColumns,
  recordImportFields,
  recordSchemas,
  recordTable,
  recordTableName,
  refTable,
  refusalOf,
  refusedWithin,
  saved,
  sectorSettingDefaults,
  serviceRecordOps,
  exportTooLong,
  MAX_BANK_ACCOUNTS,
  MAX_EXPORT_ROWS,
  recordExportTable,
  recordImportCore,
  createFoldIndex,
  importFold,
  sortColumn,
  writeCell,
};
export type {
  ChannelAccess,
  CheckProfileOptions,
  CreateTermsOptions,
  EngineChannels,
  EngineChannelsSpec,
  EngineTerms,
  ParseInputOptions,
  ProgramProfile,
  SearchHit,
  TermWords,
  AnswerOptions,
  CellResult,
  ChannelMap,
  ChannelSpec,
  CheckedInput,
  CheckedQuery,
  CheckInputOptions,
  CodeSequence,
  ColumnValue,
  ComposedSector,
  ComposeSectorOptions,
  BankAccountSetting,
  CompanyDetails,
  SuggestedBankAccount,
  CompanyEnsureInput,
  EngineErrorCode,
  EngineEvent,
  EngineKitTexts,
  EngineShell,
  EventBus,
  EventBusOptions,
  EventHandler,
  FieldCondition,
  FieldCurrency,
  FieldDef,
  FieldKind,
  FieldKindName,
  FieldMap,
  FieldValue,
  FilterDef,
  FilterKind,
  FilterValue,
  ListColumn,
  NavGroupLike,
  NavItemLike,
  NumberScale,
  Op,
  OpCaller,
  OpCallerOptions,
  OpInput,
  OpResult,
  OpsOf,
  ReadCellOptions,
  RecordAction,
  RecordAnswer,
  RecordBulkReport,
  RecordBulkUpdate,
  RecordChannelNames,
  RecordChannels,
  RecordClient,
  RecordColumn,
  RecordColumnRole,
  RecordDefinition,
  RecordExportTable,
  RecordImportCandidate,
  RecordImportRepeat,
  RecordImportChoice,
  RecordImportCommit,
  RecordImportReport,
  RecordImportRequest,
  RecordImportRow,
  RecordImportUndo,
  RecordPage,
  RecordPrintModel,
  RecordPrintRequest,
  RecordQuery,
  RecordRequirement,
  RecordRowBase,
  RecordSchemas,
  RecordService,
  RecordServiceEvent,
  RecordServiceQuery,
  RecordServiceRow,
  RecordServiceSave,
  RecordServiceImportStep,
  RecordServiceRefs,
  ImportedRow,
  RecordExportOptions,
  RecordImportCore,
  RecordImportCoreOptions,
  RefFieldDef,
  RecordSort,
  RecordTotals,
  RecordVersion,
  Refusal,
  RegistrationItem,
  RegistrationPoints,
  ResolvedSection,
  RowInput,
  RowOf,
  RowsColumnDef,
  RowsColumnKind,
  RowsRow,
  RuleContext,
  SampleContext,
  SchemaInput,
  SchemaOutput,
  Sector,
  SectorScreen,
  SectorSection,
  SectorSetting,
  SectorSettingsGroup,
  SectorSettingValue,
  SectorSpec,
  ServiceRecordOpsOptions,
  StandardIssue,
  StandardResult,
  StandardSchema,
  StoredValue,
  TextRef,
  ValueResult,
  WriteCellOptions,
};
