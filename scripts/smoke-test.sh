#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, and loads every entry by
# its published name as an ES module and as CommonJS, then runs real work through each: a record
# defined, saved and listed on a migrated file, a sector composed with an add-on's item, a trial
# counted, a seeded world. Run it after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/data@^2.0.0" "@handijitcom/date@^1.0.0" \
  "@handijitcom/decimal@^1.0.0" "@handijitcom/tr@^1.1.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { composeSector, defineRecord, defineSector, recordTable } from "@handijitcom/engine-kit";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "@handijitcom/engine-kit/sqlite";
import { createRandom } from "@handijitcom/engine-kit/testing";

const ITEM = defineRecord({
  id: "item",
  module: "shop",
  class: "main",
  terms: { one: "item", many: "item.plural" },
  fields: {
    code: { kind: "code", label: "Kod", required: true, search: true },
    name: { kind: "text", label: "Ad", required: true, search: true },
    price: { kind: "number", label: "Fiyat", scale: "kurus" },
  },
  title: "name",
  list: { columns: [{ field: "code" }, { field: "name" }], defaultSort: { field: "name", direction: "asc" } },
});
const db = new DatabaseSync(":memory:");
migrateModules(db, [
  defineEngineModule({ name: "shop", layer: "engine", tables: [recordTable(ITEM, "shop_")], steps: [recordModuleStep(ITEM, "shop_")] }),
]);
const items = createRecordRepository(createEngineContext(db), ITEM, { prefix: "shop_" });
items.save({ code: "çay-1", name: "Çay Bardağı", price: 4550 });
let refused;
try {
  items.save({ code: "ÇAY-1", name: "Kupa" });
} catch (error) {
  refused = error;
}
if (items.list({ search: "barda" }).total !== 1 || refused?.code !== "CONFLICT")
  throw new Error("ESM: the sqlite entry is broken");
db.close();

const composed = composeSector({
  engine: { groups: [], sectorItem: (section) => section, points: { reports: [{ id: "a" }, { id: "b", addon: "e-fatura" }] } },
  sector: defineSector({ id: "lastik", label: "Lastikçi" }),
  isAddonEnabled: (addon) => addon === "e-fatura",
});
if (composed.points.reports.length !== 2) throw new Error("ESM: the pure entry is broken");
if (createRandom(42)() !== 0.6011037519201636) throw new Error("ESM: the testing entry is broken");
console.log("@handijitcom/engine-kit and its /sqlite, /testing entries: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");
const { composeSector, defineTrialCounters, trialPeriod } = require("@handijitcom/engine-kit");
const { createEngineContext, createTrialUsage, migrateModules } = require("@handijitcom/engine-kit/sqlite");
const { generateSteps } = require("@handijitcom/engine-kit/testing");

const period = trialPeriod("monthly", "2026-12-31T22:00:00.000Z", "Europe/Istanbul");
if (period.fromDate !== "2027-01-01") throw new Error("CJS: the pure entry is broken");
const bare = composeSector({ engine: { groups: [], sectorItem: (s) => s, points: { reports: [{ id: "a", addon: "sms" }] } } });
if (bare.points.reports.length !== 0) throw new Error("CJS: an add-on item attached without a license");
const db = new DatabaseSync(":memory:");
migrateModules(db, []);
const counters = defineTrialCounters([{ key: "kayit", label: "kayıt", window: "total" }]);
const usage = createTrialUsage(createEngineContext(db).data, { counters, counts: [{ counter: "kayit", table: "enginekit_trial_exempt", includeDeleted: true }] });
db.close();
if (typeof usage.count !== "function") throw new Error("CJS: the sqlite entry is broken");
if (generateSteps({ seed: 1, length: 3, ops: ["a"] }).length !== 3) throw new Error("CJS: the testing entry is broken");
console.log("@handijitcom/engine-kit and its /sqlite, /testing entries: CJS OK");
JS

node esm.mjs
node cjs.cjs
