// Helpers for an engine's own tests: seeded random worlds with invariants and shrinking, and a
// transaction audit. The list below IS the entry's public contract; this file holds no logic.
import { auditEngineChannels } from "./testing/audit-engine-channels";
import type { ChannelAuditOptions } from "./testing/audit-engine-channels";
import { createRandom } from "./testing/create-random";
import { createTransactionAudit } from "./testing/create-transaction-audit";
import type {
  AuditedConnection,
  TransactionAudit,
} from "./testing/create-transaction-audit";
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

export {
  auditEngineChannels,
  checkInvariants,
  checkWorlds,
  createRandom,
  createTransactionAudit,
  generateSteps,
  runWorld,
  shrinkSteps,
  violationKind,
};
export type {
  AuditedConnection,
  ChannelAuditOptions,
  CheckWorldsOptions,
  GenerateStepsOptions,
  Invariant,
  RunWorldOptions,
  TransactionAudit,
  WorldResult,
  WorldStep,
};
