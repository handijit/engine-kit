import { DatabaseSync } from "node:sqlite";

import { createUndoStack } from "@handijitcom/data/sqlite";

import { inputSchema } from "../../lib/index";
import type { StandardSchema } from "../../lib/index";
import {
  createCompanyClock,
  createEngineContext,
  createSettingStore,
  defineEngineModule,
  migrateModules,
  moduleTables,
  settingTable,
} from "../../lib/sqlite";
import type { OperationWorld, SettingStoreOptions } from "../../lib/sqlite";
import { RECORD_MODULE } from "./records";

export const SETTING = settingTable("shop_");
const SHOP_MODULE = defineEngineModule({
  name: "shop",
  layer: "engine",
  tables: [SETTING.table],
  steps: [SETTING.step],
});

/** An open file with a settings table and the test records' tables, and an operation world on it. */
export const openOperationWorld = ({
  off = [],
  texts,
  settings,
  at = "2026-12-14T09:00:00.000Z",
}: {
  off?: readonly string[];
  texts?: OperationWorld["texts"];
  settings?: Partial<SettingStoreOptions>;
  at?: string;
} = {}) => {
  const db = new DatabaseSync(":memory:");
  const chain = [SHOP_MODULE, RECORD_MODULE];
  migrateModules(db, chain);
  let instant = Date.parse(at);
  const context = createEngineContext(db, { now: () => instant });
  const registry = moduleTables(chain);
  const undo = createUndoStack(context.data, { tables: registry });
  const world: OperationWorld = {
    isModuleOn: (module) => !off.includes(module),
    track: undo.track,
    transaction: context.transaction,
    ...(texts === undefined ? {} : { texts }),
  };
  return {
    db,
    context,
    data: context.data,
    registry,
    undo,
    world,
    clock: createCompanyClock(context.data),
    settings: createSettingStore(context.data, {
      table: SETTING.table,
      ...settings,
    }),
    moveTo: (moment: string) => {
      instant = Date.parse(moment);
    },
  };
};

/** The value an operation answered; its refusal fails the test. */
export const valueOf = <T = unknown>(answer: unknown): T => {
  const { ok, value } = answer as { ok: boolean; value: T };
  if (!ok) throw new Error(JSON.stringify(answer));
  return value;
};

/** A schema that takes a whole number, or an object with one under `days`. */
export const daysSchema: StandardSchema<unknown, unknown> = inputSchema(
  (value) => {
    if (typeof value === "string" && /^\d+$/u.test(value))
      return { value: Number(value) };
    if (Number.isInteger(value)) return { value };
    return {
      issues: [
        {
          field: typeof value === "object" ? "days" : "",
          message: "Gün sayısı girin.",
        },
      ],
    };
  }
);
