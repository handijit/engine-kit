// Helpers for an engine's own tests: seeded random worlds with invariants and shrinking, and a
// transaction audit. The list below IS the entry's public contract; this file holds no logic.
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
  CheckWorldsOptions,
  GenerateStepsOptions,
  Invariant,
  RunWorldOptions,
  TransactionAudit,
  WorldResult,
  WorldStep,
};
