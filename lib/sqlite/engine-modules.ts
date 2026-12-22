import {
  createTableRegistry,
  DATA_TABLES,
  schemaTable,
} from "@handijitcom/data";
import type {
  AttachmentRef,
  TableDefinition,
  TableRegistry,
} from "@handijitcom/data";
import {
  migrateDataTables,
  migrateModule,
  savepointTransaction,
} from "@handijitcom/data/sqlite";
import type {
  ModuleAdoption,
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";

/**
 * The layer a module's tables belong to (catalog §1): `infrastructure` (altyapı), `connector`
 * (bağlayıcı), `domain`, `engine` (motor) and `sector` (a program's sector package).
 */
type EngineLayer =
  "infrastructure" | "connector" | "domain" | "engine" | "sector";

/**
 * The files outside the database that a module's rows refer to (a photo, a contract), each with the
 * name the user knows. The module says it itself, so an engine cannot forget them:
 * `createEngineDataHost` gives every module's files to the backup. Read from a backup's copy as well: a
 * file made before the module has none of its tables, and answers [].
 */
type ModuleFiles = (db: SqlConnection) => readonly (string | AttachmentRef)[];

/** What a package declares about its tables for the program's migration chain. */
type EngineModuleSpec = {
  /** The package's short name (catalog §2.6: `product`, `stock`, `stocksales`); its prefix is `<name>_`. */
  name: string;
  layer: EngineLayer;
  /**
   * Its table declarations (`defineTable`), each with the module's prefix; its version table
   * (`<name>_schema`) is added when it is not among them (not for a sector module, whose
   * `paket_` prefix `@handijitcom/data` keeps for package tables).
   */
  tables?: readonly TableDefinition[];
  /** Its migration steps (`@handijitcom/data`'s `migrateModule`). At least one. */
  steps: readonly ModuleStep[];
  /** Tables made before the package existed, adopted as a version. */
  adopt?: ModuleAdoption;
  /** The modules whose tables its tables reference, which migrate first. */
  after?: readonly string[];
  files?: ModuleFiles;
};

/** A checked, frozen module (`defineEngineModule`). */
type EngineModule = {
  readonly name: string;
  readonly layer: EngineLayer;
  readonly prefix: string;
  readonly tables: readonly TableDefinition[];
  readonly steps: readonly ModuleStep[];
  readonly adopt?: ModuleAdoption;
  readonly after: readonly string[];
  readonly files?: ModuleFiles;
};

/**
 * The L0 phase of a migration: runs in the chain's transaction after `@handijitcom/data`'s and this
 * package's tables and before every listed module. A 1.x file's migration fills
 * `data_legacy_map` here and sets the 1.x tables aside (`setAsideTables`) so the packages' tables
 * can take their names. A throw undoes the whole chain.
 */
type BeforeModules = (db: SqlConnection, transaction: Transaction) => void;

/** Options of `migrateModules`. */
type MigrateModulesOptions = {
  /** The transaction to run in; default a savepoint of its own. */
  transaction?: Transaction;
  /** The L0 phase, before every listed module; none: straight on. */
  beforeModules?: BeforeModules;
};

/** What one module's migration did. */
type ModuleMigrationReport = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
};

// Dependencies may point at the same layer or below (catalog §1: altyapı → bağlayıcı → domain →
// motor → program).
const DEPENDENCY_RANK: Readonly<Record<EngineLayer, number>> = {
  infrastructure: 0,
  connector: 1,
  domain: 2,
  engine: 3,
  sector: 4,
};
// Among modules free to go, the data contract's order (§10.1: altyapı → domain → bağlayıcı
// tabloları → motor → sektör paketi).
const MIGRATION_RANK: Readonly<Record<EngineLayer, number>> = {
  infrastructure: 0,
  domain: 1,
  connector: 2,
  engine: 3,
  sector: 4,
};
// A catalog short name has no `_` (catalog §2.6: hyphens dropped); a sector's is `paket_<slug>`.
const NAME = /^(?:[a-z][a-z0-9]{0,39}|paket_[a-z][a-z0-9]{0,33})$/;
const SECTOR_NAME = /^paket_[a-z][a-z0-9]*$/;
// The module every chain has, first: data's own tables.
const BASE = new Set(["data"]);

const fail = (caller: string, message: string): never => {
  throw new TypeError(`${caller}: ${message}`);
};

/**
 * A package's tables as a module of the program's migration chain, checked: the name is the
 * package's short name and `<name>_` the prefix of each of its tables (catalog §2.6); a sector
 * module is `paket_<sector>` and no other module may use `paket_`.
 */
const defineEngineModule = (spec: EngineModuleSpec): EngineModule => {
  const caller = "defineEngineModule";
  const { name, layer } = spec;
  if (typeof name !== "string" || !NAME.test(name)) {
    fail(
      caller,
      `a name is the catalog's short name, lower-case letters and digits (like "product"), or "paket_<sector>", received ${JSON.stringify(name)}`
    );
  }
  if (!Object.hasOwn(DEPENDENCY_RANK, layer)) {
    fail(
      caller,
      `"${name}" has the layer ${JSON.stringify(layer)}; expected infrastructure, connector, domain, engine or sector`
    );
  }
  if (BASE.has(name))
    fail(caller, `"${name}" is migrated by migrateModules itself`);
  // With no "_" in a short name, no prefix can begin another (catalog §2.6) but "paket_".
  if (name === "paket")
    fail(caller, '"paket_" is the prefix of every sector package');
  if ((layer === "sector") !== SECTOR_NAME.test(name)) {
    fail(
      caller,
      layer === "sector"
        ? `a sector module is named "paket_<sector>", received "${name}"`
        : `only a sector module is named "paket_…", received "${name}"`
    );
  }
  if (!Array.isArray(spec.steps) || spec.steps.length === 0) {
    fail(caller, `"${name}" needs at least one migration step`);
  }
  const prefix = `${name}_`;
  const tables = spec.tables ?? [];
  for (const table of tables) {
    // defineTable has checked that the name begins with the table's prefix.
    if (table.prefix !== prefix) {
      fail(
        caller,
        `the table "${table.name}" (prefix "${table.prefix}") is not one of "${name}"'s (prefix "${prefix}")`
      );
    }
  }
  const after = spec.after ?? [];
  for (const dependency of after) {
    if (typeof dependency !== "string" || !NAME.test(dependency)) {
      fail(caller, `"${name}" names ${JSON.stringify(dependency)} after`);
    }
    if (dependency === name) fail(caller, `"${name}" names itself after`);
  }
  // The version table migrateModule keeps belongs to the module too. @handijitcom/data 0.8 declares
  // no auxiliary table under a sector's `paket_` prefix, so a sector module goes without it.
  const schema = `${prefix}schema`;
  const all =
    layer === "sector" || tables.some((table) => table.name === schema)
      ? tables
      : [...tables, schemaTable(prefix)];
  return Object.freeze({
    name,
    layer,
    prefix,
    tables: Object.freeze(all),
    steps: Object.freeze([...spec.steps]),
    ...(spec.adopt === undefined ? {} : { adopt: spec.adopt }),
    after: Object.freeze([...after]),
    ...(spec.files === undefined ? {} : { files: spec.files }),
  });
};

/** A sector package's tables (`paket_<sector>_…`) as the last module of the chain. */
const defineSectorModule = (
  sector: string | { readonly id: string },
  spec: Omit<EngineModuleSpec, "name" | "layer">
): EngineModule =>
  defineEngineModule({
    ...spec,
    name: `paket_${typeof sector === "string" ? sector : sector.id}`,
    layer: "sector",
  });

/**
 * The modules in migration order: each after those it names (`after`), otherwise in the data
 * contract's layer order (§10.1), otherwise as given. Checks that names are unique, that `after`
 * names a module of the list in the same layer or below and that there is no cycle.
 */
const orderModules = (
  modules: readonly EngineModule[]
): readonly EngineModule[] => {
  const caller = "orderModules";
  const byName = new Map<string, EngineModule>();
  for (const module of modules) {
    if (byName.has(module.name))
      fail(caller, `"${module.name}" is listed twice`);
    byName.set(module.name, module);
  }
  for (const module of modules) {
    for (const dependency of module.after) {
      if (BASE.has(dependency)) continue;
      const target = byName.get(dependency);
      if (target === undefined) {
        fail(
          caller,
          `"${module.name}" migrates after "${dependency}", which is not listed`
        );
      } else if (
        DEPENDENCY_RANK[target.layer] > DEPENDENCY_RANK[module.layer]
      ) {
        fail(
          caller,
          `"${module.name}" (${module.layer}) cannot depend on "${dependency}" (${target.layer}), a layer above it`
        );
      }
    }
  }
  const placed = new Set<string>(BASE);
  const ordered: EngineModule[] = [];
  let waiting = [...modules];
  while (waiting.length > 0) {
    const ready = waiting.filter((module) =>
      module.after.every((dependency) => placed.has(dependency))
    );
    if (ready.length === 0) {
      fail(
        caller,
        `the modules ${waiting.map((module) => `"${module.name}"`).join(", ")} wait for each other`
      );
    }
    const rank = Math.min(
      ...ready.map((module) => MIGRATION_RANK[module.layer])
    );
    const next = ready.find(
      (module) => MIGRATION_RANK[module.layer] === rank
    ) as EngineModule;
    ordered.push(next);
    placed.add(next.name);
    waiting = waiting.filter((module) => module !== next);
  }
  return Object.freeze(ordered);
};

/**
 * The program's tables to their latest version in one transaction (data contract §10.1):
 * `@handijitcom/data`'s own, then `beforeModules` (the L0 phase, when given), then
 * each module in `orderModules` order. A step that fails undoes the whole chain; tables of
 * modules not listed (another program's `paket_` tables in a file this one opened) are not
 * touched.
 */
const migrateModules = (
  db: SqlConnection,
  modules: readonly EngineModule[],
  options: MigrateModulesOptions = {}
): readonly ModuleMigrationReport[] => {
  const ordered = orderModules(modules);
  const { beforeModules } = options;
  if (beforeModules !== undefined && typeof beforeModules !== "function") {
    fail("migrateModules", "beforeModules must be a function");
  }
  const transaction =
    options.transaction ?? savepointTransaction(db, "enginekit_migrate");
  return transaction(() => {
    const base: ModuleMigrationReport[] = [
      { name: "data", ...migrateDataTables(db, { transaction }) },
    ];
    beforeModules?.(db, transaction);
    return [
      ...base,
      ...ordered.map((module) => ({
        name: module.name,
        ...migrateModule(db, {
          name: module.name,
          steps: module.steps,
          transaction,
          ...(module.adopt === undefined ? {} : { adopt: module.adopt }),
        }),
      })),
    ];
  });
};

/**
 * Every table of the program, `@handijitcom/data`'s first, then each module's in
 * migration order: the registry sync, sample removal and the archive read.
 */
const moduleTables = (modules: readonly EngineModule[]): TableRegistry =>
  createTableRegistry(
    ...Object.values(DATA_TABLES),
    ...orderModules(modules).flatMap((module) => module.tables)
  );

/**
 * The `paket_` tables in the file that none of `modules` owns: another program of the same
 * engine wrote them (data contract §12.2). They stay as they are; Settings says the file holds
 * another program's data.
 */
const foreignSectorTables = (
  db: SqlConnection,
  modules: readonly EngineModule[]
): string[] => {
  const own = modules
    .filter((module) => module.layer === "sector")
    .map((m) => m.prefix);
  const rows = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name LIKE 'paket\\_%' ESCAPE '\\' ORDER BY name"
    )
    .all() as { name: string }[];
  return rows
    .map((row) => row.name)
    .filter((name) => !own.some((prefix) => name.startsWith(prefix)));
};

export type {
  BeforeModules,
  EngineLayer,
  EngineModule,
  EngineModuleSpec,
  MigrateModulesOptions,
  ModuleFiles,
  ModuleMigrationReport,
};
export {
  defineEngineModule,
  defineSectorModule,
  foreignSectorTables,
  migrateModules,
  moduleTables,
  orderModules,
};
