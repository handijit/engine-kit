// Helpers for an engine's own tests: seeded random worlds with invariants and shrinking, and a
// transaction audit. The list below IS the entry's public contract; this file holds no logic.
import { auditDialogs } from "./testing/audit-dialogs";
import type { DialogAuditOptions } from "./testing/audit-dialogs";
import { auditEngineChannels } from "./testing/audit-engine-channels";
import type { ChannelAuditOptions } from "./testing/audit-engine-channels";
import { auditRecordFields } from "./testing/audit-record-fields";
import type {
  AuditedRecord,
  RecordFieldAuditOptions,
} from "./testing/audit-record-fields";
import { auditSampleRemoval } from "./testing/audit-sample-removal";
import type { SampleRemovalAuditOptions } from "./testing/audit-sample-removal";
import { createRandom } from "./testing/create-random";
import { createTransactionAudit } from "./testing/create-transaction-audit";
import type {
  AuditedConnection,
  TransactionAudit,
} from "./testing/create-transaction-audit";
import { dataTables } from "./testing/data-tables";
import {
  checkInvariants,
  checkWorlds,
  generateSteps,
  runWorld,
  shrinkSteps,
  violationKind,
} from "./testing/worlds";
import type {
  CheckWorldsOptions,
  GenerateStepsOptions,
  Invariant,
  RunWorldOptions,
  WorldResult,
  WorldStep,
} from "./testing/worlds";

import { watchScans } from "./testing/watch-scans";
import type { ScannedConnection, ScanWatch } from "./testing/watch-scans";
import { watchTransactions } from "./testing/watch-transactions";
import type {
  TransactionWatch,
  WatchedConnection,
} from "./testing/watch-transactions";

export {
  auditDialogs,
  auditEngineChannels,
  auditRecordFields,
  auditSampleRemoval,
  checkInvariants,
  checkWorlds,
  createRandom,
  createTransactionAudit,
  dataTables,
  generateSteps,
  runWorld,
  shrinkSteps,
  violationKind,
  watchScans,
  watchTransactions,
};
export type {
  AuditedConnection,
  AuditedRecord,
  ChannelAuditOptions,
  CheckWorldsOptions,
  DialogAuditOptions,
  GenerateStepsOptions,
  Invariant,
  RecordFieldAuditOptions,
  RunWorldOptions,
  SampleRemovalAuditOptions,
  ScannedConnection,
  ScanWatch,
  TransactionAudit,
  TransactionWatch,
  WatchedConnection,
  WorldResult,
  WorldStep,
};
