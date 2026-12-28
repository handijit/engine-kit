import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createDataKey } from "@handijitcom/data/node";
import type * as DataNode from "@handijitcom/data/node";
import type { DataHost, RestoredData } from "@handijitcom/data/node";
import { purgeRecord } from "@handijitcom/data/sqlite";
import type { DataKey, DataReply, DataRequest } from "@handijitcom/data";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  BANK_ACCOUNTS_SETTING,
  defineRecord,
  recordTable,
} from "../../lib/index";
import {
  companyLetterhead,
  createEngineDataHost,
  createSettingStore,
  defineEngineModule,
  defineRecordsModule,
  defineSectorModule,
  settingsOps,
  settingTable,
} from "../../lib/sqlite";
import type { EngineWorld } from "../../lib/sqlite";
import { CATEGORY, PRODUCT } from "../support/records";

const { given } = vi.hoisted(() => ({
  given: [] as (readonly string[] | undefined)[],
}));
vi.mock("@handijitcom/data/node", async (importOriginal) => {
  const actual = await importOriginal<typeof DataNode>();
  return {
    ...actual,
    createDataHost: (options: Parameters<typeof actual.createDataHost>[0]) => {
      given.push(options.takenWhenFull);
      return actual.createDataHost(options);
    },
  };
});

const ENGINE = { name: "demo", prefix: "demo_" } as const;
const MODULE = defineRecordsModule({
  name: ENGINE.name,
  prefix: ENGINE.prefix,
  records: [CATEGORY, PRODUCT],
});

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

const folder = (): string => {
  const path = mkdtempSync(join(tmpdir(), "engine-data-host-"));
  folders.push(path);
  return path;
};

/** A host opened on a fresh data folder, with a caller of its `op` requests. */
const open = (host: DataHost, data = folder(), dataKey?: DataKey) => {
  let id = 0;
  const ask = (request: DataRequest): DataReply => {
    id += 1;
    return host.answer(id, request);
  };
  const init = ask({
    type: "init",
    dataDirectory: join(data, "veri"),
    backupDirectory: join(data, "yedek"),
    ...(dataKey === undefined ? {} : { dataKey }),
  });
  const op = (channel: string, input?: unknown): unknown => {
    const reply = ask({ type: "op", channel, input, actorId: 7 });
    if (!reply.ok)
      throw new Error(`${reply.error.code}: ${reply.error.message}`);
    return reply.result;
  };
  return { init, ask, op, data };
};

describe("createEngineDataHost", () => {
  test("should migrate the chain and answer every record's channels on the file", () => {
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
    });
    const { init, op, ask } = open(host);
    expect(init.ok).toBe(true);
    expect(host.channels()).toEqual(
      expect.arrayContaining(["products:save", "category:list"])
    );
    const saved = op("products:save", { code: "A1", name: "Ayran" }) as {
      ok: true;
      row: { id: string; version: number };
    };
    expect(saved).toMatchObject({ ok: true, row: { version: 1 } });
    expect(op("products:list", { search: "ayr" })).toMatchObject({ total: 1 });
    expect(
      op("products:remove", { id: saved.row.id, version: 1 })
    ).toMatchObject({ ok: true });
    expect(op("products:list", {})).toMatchObject({ total: 0 });
    expect(
      op("products:restore", { id: saved.row.id, version: 2 })
    ).toMatchObject({ ok: true });
    const manifest = ask({ type: "manifest" });
    expect(manifest).toMatchObject({
      ok: true,
      result: {
        schemaVersion: 2,
        counts: { category: 0, product: 1 },
        health: "ok",
      },
    });
    host.close();
  });

  test("should ask beforeWrite before every write, a step taken back included", () => {
    let isLocked = false;
    const seen: string[] = [];
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
      operations: ({ undo }) => ({ "test:undo": () => undo.undo() }),
      beforeWrite: (db) => {
        expect(db.prepare("SELECT 1 AS one").get()).toEqual({ one: 1 });
        return ({ table, op: kind }) => {
          if (isLocked) throw new Error("Dönem kilitli.");
          seen.push(`${table.name} ${kind}`);
        };
      },
    });
    const { op } = open(host);
    op("category:save", { name: "Süt", code: "S" });
    expect(seen).toContain("demo_category insert");
    op("test:undo");
    expect(op("category:list", {})).toMatchObject({ total: 0 });
    op("category:save", { name: "Et", code: "E" });
    isLocked = true;
    expect(() => op("test:undo")).toThrow("Dönem kilitli.");
    expect(op("category:list", {})).toMatchObject({ total: 1 });
    host.close();
  });

  test("should give the engine its live operation table and declare its other tables", () => {
    const SETTING = settingTable("demo_");
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [
        defineRecordsModule({
          name: ENGINE.name,
          prefix: ENGINE.prefix,
          records: [CATEGORY, PRODUCT],
          tables: [SETTING.table],
          steps: [SETTING.step],
        }),
      ],
      records: [CATEGORY, PRODUCT],
      operations: ({ context, undo, ops }) => {
        const world = {
          isModuleOn: () => true,
          track: undo.track,
          transaction: context.transaction,
        };
        const settings = createSettingStore(context.data, {
          table: SETTING.table,
        });
        return {
          ...settingsOps(world, { settings }),
          "demo:seed": () => {
            ops["core.settings.save"]?.({ key: "demo.on", value: true });
            return ops["products:save"]?.({ code: "S1", name: "Simit" });
          },
          "demo:undo": () => undo.undo(),
        };
      },
    });
    const { op } = open(host);
    expect(op("demo:seed")).toMatchObject({ ok: true });
    expect(op("products:list", {})).toMatchObject({ total: 1 });
    const read = () => op("core.settings.get", { keys: ["demo.on"] });
    expect(read()).toMatchObject({ value: { "demo.on": { value: true } } });
    // The product, then the setting: the undo stack knows the engine's other table too.
    op("demo:undo");
    op("demo:undo");
    expect(op("products:list", {})).toMatchObject({ total: 0 });
    expect(read()).toMatchObject({ value: { "demo.on": { value: null } } });
    host.close();
  });

  test("should print the bank accounts of the data that is open: none once it is wiped, again after its backup", () => {
    const setting = settingTable(ENGINE.prefix);
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [
        defineRecordsModule({
          name: ENGINE.name,
          prefix: ENGINE.prefix,
          records: [CATEGORY],
          tables: [setting.table],
          steps: [setting.step],
        }),
      ],
      records: [CATEGORY],
      operations: ({ context, undo }) => {
        const world = {
          isModuleOn: () => true,
          track: undo.track,
          transaction: context.transaction,
        };
        const settings = createSettingStore(context.data, {
          table: setting.table,
          defaults: { [BANK_ACCOUNTS_SETTING]: [] },
        });
        return {
          ...settingsOps(world, { settings }),
          "demo:letterhead": () => companyLetterhead(context.data, settings),
        };
      },
    });
    const { op, ask, data } = open(host);
    const setUp = (name: string) => op("core.company.ensure", { name });
    const save = (bank: string) =>
      op("core.settings.save", {
        key: BANK_ACCOUNTS_SETTING,
        value: [{ bank, iban: "TR330006100519786457841326" }],
      });
    const printed = () => op("demo:letterhead");
    setUp("Demir");
    save("Garanti");
    const before = printed();
    expect(before).toMatchObject({
      name: "Demir",
      bankAccounts: [{ bank: "Garanti" }],
    });
    const path = join(data, "yedek.db");
    expect(ask({ type: "copy-to", path }).ok).toBe(true);
    expect(ask({ type: "reset" }).ok).toBe(true);
    setUp("Yeni");
    expect(printed()).toMatchObject({ name: "Yeni", bankAccounts: [] });
    // The first save of the new data needs no version of the old one.
    save("Ziraat");
    expect(printed()).toMatchObject({ bankAccounts: [{ bank: "Ziraat" }] });
    expect(ask({ type: "replace-with", path }).ok).toBe(true);
    expect(printed()).toEqual(before);
    host.close();
  });

  test("should keep an encrypted file, and destroy again after a restore", () => {
    const { dataKey } = createDataKey();
    const told: RestoredData[] = [];
    const make = () =>
      createEngineDataHost({
        engine: ENGINE,
        modules: [MODULE],
        records: [CATEGORY, PRODUCT],
        encrypted: true,
        operations: ({ context, writeCopy }) => ({
          "demo:destroy": (input) => {
            purgeRecord(context.data, {
              table: recordTable(PRODUCT, ENGINE.prefix),
              id: input as string,
            });
            writeCopy();
          },
        }),
        onRestored: (engine, restored) => {
          told.push(restored);
          for (const { id } of restored.destroyed)
            engine.ops["demo:destroy"]?.(id);
        },
      });
    const plain = make();
    expect(open(plain).init).toMatchObject({
      ok: false,
      error: { code: "ENCRYPTION_KEY_MISSING" },
    });
    const host = make();
    const { op, ask, data, init } = open(host, folder(), dataKey);
    expect(init.ok).toBe(true);
    const { row } = op("products:save", { code: "A1", name: "Ayran" }) as {
      row: { id: string };
    };
    const path = join(data, "yedek.db");
    expect(ask({ type: "copy-to", path }).ok).toBe(true);
    op("demo:destroy", row.id);
    expect(ask({ type: "replace-with", path }).ok).toBe(true);
    expect(told).toMatchObject([
      { complete: true, destroyed: [{ id: row.id, anonymized: null }] },
    ]);
    expect(op("products:list", {})).toMatchObject({ total: 0 });
    host.close();
    for (const name of readdirSync(join(data, "veri")))
      expect(
        readFileSync(join(data, "veri", name)).toString("latin1")
      ).not.toMatch(/Ayran|SQLite format/);
  });

  test("should tell data's host which channels a full file still takes", () => {
    const base = { engine: ENGINE, modules: [MODULE], records: [CATEGORY] };
    given.length = 0;
    createEngineDataHost(base);
    createEngineDataHost({
      ...base,
      encrypted: true,
      takenWhenFull: ["shell.day.start"],
    });
    expect(given).toEqual([undefined, ["shell.day.start"]]);
  });

  test("should read each input by its channel's schema before the operation runs", () => {
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
    });
    const { op } = open(host);
    expect(() => op("products:get", 42)).toThrow(/^INVALID: /);
    host.close();
  });

  test("should import a sheet, journal its batch and take it back", () => {
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
      text: (ref) => (typeof ref === "string" ? ref : ref.term),
      timeZone: "Europe/Istanbul",
      now: () => Date.UTC(2026, 10, 14, 9),
      texts: {},
    });
    const { op } = open(host);
    const request = {
      fileName: "urunler.csv",
      mapping: { code: 0, name: 1 },
      rows: [
        ["B1", "Bal"],
        ["B2", "Börek"],
      ],
    };
    expect(op("products:import-preview", request)).toMatchObject({
      createCount: 2,
      errorCount: 0,
    });
    const committed = op("products:import-commit", request) as {
      ok: true;
      batchId: number;
    };
    expect(committed).toMatchObject({ ok: true });
    expect(op("products:list", {})).toMatchObject({ total: 2 });
    expect(op("products:import-undo", committed.batchId)).toMatchObject({
      ok: true,
      done: 2,
    });
    expect(op("products:list", {})).toMatchObject({ total: 0 });
    host.close();
  });

  test("should refuse a record whose module the program has off", () => {
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
      isModuleOn: () => false,
    });
    const { op } = open(host);
    expect(op("products:save", { code: "A", name: "Ayran" })).toMatchObject({
      ok: false,
      code: "ENGINE_MODULE_OFF",
    });
    expect(() => op("products:list", {})).toThrow(/^ENGINE_MODULE_OFF/);
    host.close();
  });

  test("should give the engine's and the sector's operations the world of the file", () => {
    const seen: EngineWorld[] = [];
    const sectorModule = defineSectorModule("demo", {
      steps: [
        "CREATE TABLE paket_demo_note (id TEXT PRIMARY KEY, body TEXT NOT NULL)",
      ],
    });
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
      databaseFile: "demo-veri.db",
      operations: (world) => {
        seen.push(world);
        return {
          "demo:count": () => world.repositories.of(PRODUCT).list({}).total,
          "demo:actor": () => world.context.actor(),
        };
      },
      sector: {
        modules: [sectorModule],
        operations: ({ db }) => ({
          "paket-demo:notes": () =>
            (
              db.prepare("SELECT COUNT(*) AS n FROM paket_demo_note").get() as {
                n: number;
              }
            ).n,
        }),
      },
    });
    const { op, data, ask } = open(host);
    expect(op("demo:count")).toBe(0);
    expect(op("demo:actor")).toBe("7");
    expect(
      ask({
        type: "op",
        channel: "demo:actor",
        input: undefined,
        actorId: null,
      })
    ).toMatchObject({ ok: true, result: null });
    expect(op("paket-demo:notes")).toBe(0);
    expect(seen[0]?.repositories.all).toHaveLength(2);
    expect(seen[0]?.undo.peek()).toBeNull();
    expect(host.files.database).toBe("demo-veri.db");
    expect(() => seen[0]?.repositories.of({ ...CATEGORY, id: "x" })).toThrow(
      'createEngineDataHost: the engine has no record "x"'
    );
    host.close();
    const file = new DatabaseSync(join(data, "veri", "demo-veri.db"));
    expect(
      file.prepare("SELECT version FROM paket_demo_schema WHERE id = 1").get()
    ).toMatchObject({ version: 1 });
    file.close();
  });

  test("should refuse an operation name that is taken and a record listed twice", () => {
    expect(() =>
      createEngineDataHost({
        engine: ENGINE,
        modules: [MODULE],
        records: [CATEGORY, CATEGORY],
      })
    ).toThrow('createEngineDataHost: the record "category" is listed twice');
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
      operations: () => ({ "products:list": () => [] }),
    });
    const { init } = open(host);
    expect(init).toMatchObject({ ok: false });
    host.close();
    const sectorTaken = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
      operations: () => ({ "demo:x": () => 1 }),
      sector: { operations: () => ({ "demo:x": () => 2 }) },
    });
    expect(open(sectorTaken).init).toMatchObject({ ok: false });
    sectorTaken.close();
  });

  test("should name the data's attachments of every type in a backup's snapshot", () => {
    const file = `${"a".repeat(64)}.png`;
    const sheet = `${"b".repeat(64)}.xlsx`;
    const seen: EngineWorld[] = [];
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
      operations: (world) => {
        seen.push(world);
        return {};
      },
      attachments: (db) =>
        (
          db.prepare("SELECT name FROM demo_category").all() as {
            name: string;
          }[]
        ).map(
          ({ name }) =>
            ({ Görsel: file, Belge: sheet })[name] ?? "../dışarı.png"
        ),
    });
    const { ask, op, data } = open(host);
    op("category:save", { name: "Görsel" });
    op("category:save", { name: "Belge" });
    op("category:save", { name: "Kaçak" });
    expect(ask({ type: "attachments" })).toMatchObject({
      ok: true,
      result: [file, sheet],
    });
    expect(
      ask({ type: "copy-to", path: join(data, "kopya.db") })
    ).toMatchObject({ ok: true, result: { attachments: [file, sheet] } });
    expect(seen[0]?.serviceImports.get(1)).toBeUndefined();
    host.close();
    const plain = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
    });
    expect(open(plain).ask({ type: "attachments" })).toMatchObject({
      ok: true,
      result: [],
    });
    plain.close();
  });

  // Guard: the module tables' version was read only after the backup had replaced the data.
  test("should refuse a newer version's backup while the data is in place", () => {
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT],
    });
    const { op, ask, data } = open(host);
    const copy = join(data, "kopya.db");
    ask({ type: "copy-to", path: copy });
    expect(ask({ type: "check-copy", path: copy })).toMatchObject({ ok: true });
    op("products:save", { code: "A1", name: "Ayran" });
    const newer = new DatabaseSync(copy);
    newer.exec("UPDATE demo_schema SET version = 999");
    newer.close();
    for (const type of ["check-copy", "replace-with"] as const)
      expect(ask({ type, path: copy })).toMatchObject({
        ok: false,
        error: { code: "SCHEMA_TOO_NEW" },
      });
    expect(op("products:list", {})).toMatchObject({ total: 1 });
    host.close();
  });

  // Guard: an engine that did not pass `attachments` lost its files from every backup.
  test("should name the files of its modules without being told", () => {
    const files = vi.fn((db: { prepare: unknown }) =>
      typeof db.prepare === "function"
        ? [{ name: "a1.docx", label: "Sözleşme.docx" }]
        : []
    );
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [
        defineEngineModule({
          name: "papers",
          layer: "domain",
          steps: ["CREATE TABLE papers_sheet (id TEXT PRIMARY KEY);"],
          files,
        }),
        MODULE,
      ],
      records: [CATEGORY, PRODUCT],
      attachments: () => ["a1.docx", "b2.txt"],
    });
    const { ask, data } = open(host);
    expect(
      ask({ type: "copy-to", path: join(data, "kopya.db") })
    ).toMatchObject({
      result: {
        attachments: ["a1.docx", "b2.txt"],
        references: [
          { name: "a1.docx", label: "Sözleşme.docx" },
          { name: "b2.txt" },
        ],
      },
    });
    host.close();
  });

  test("should count a record whose table a copy does not have yet as none", () => {
    const later = defineRecord({
      ...CATEGORY,
      id: "brand",
      terms: { one: "brand", many: "brand.plural" },
      sample: undefined,
    });
    const host = createEngineDataHost({
      engine: ENGINE,
      modules: [MODULE],
      records: [CATEGORY, PRODUCT, later],
    });
    const { ask } = open(host);
    expect(ask({ type: "manifest" })).toMatchObject({
      ok: true,
      result: { counts: { category: 0, product: 0, brand: 0 } },
    });
    host.close();
  });

  test("should put the forward steps after the records' first one", () => {
    const module = defineRecordsModule({
      name: "demo",
      prefix: "demo_",
      records: [CATEGORY],
      steps: ["ALTER TABLE demo_category ADD COLUMN extra TEXT"],
      after: ["product"],
    });
    expect(module.steps).toHaveLength(2);
    expect(module.after).toEqual(["product"]);
    expect(module.tables.map((table) => table.name)).toContain("demo_category");
  });
});
