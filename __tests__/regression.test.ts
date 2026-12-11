import { DatabaseSync } from "node:sqlite";

import { describe, expect, test } from "vitest";

import {
  checkRecordInput,
  composeSector,
  createOpCaller,
  createTrialGuard,
  defineRecord,
  defineSector,
  defineTrialCounters,
  describeTrialUsage,
  recordImportFields,
} from "../lib/index";
import type { RecordDefinition } from "../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../lib/sqlite";
import { recordTable } from "../lib/index";
import { openRecordWorld, RECORD_MODULE } from "./support/records";

// Each fixed bug of @handijit/engine-kit 0.3.0, named by what it did (NPM_PACKAGE.md section 12).

/** A record with a field named like an Object.prototype member, which @handijitcom/data allows. */
const MEMBER_FIELD = defineRecord({
  id: "member",
  module: "test",
  class: "main",
  terms: { one: "member", many: "member.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    constructor: { kind: "text", label: "Yapan", required: true },
    note: { kind: "text", label: "Not" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
} as RecordDefinition);

describe("1.0.0", () => {
  test("a field named like an Object member counted as given: its required check and default were skipped", () => {
    const checked = checkRecordInput(MEMBER_FIELD, { name: "A" });
    expect(checked.issues).toEqual([
      { field: "constructor", message: "Bu alanı doldurun." },
    ]);
  });

  test("a field named like an Object member that the input left out was written as Object's member", () => {
    const db = new DatabaseSync(":memory:");
    const record = defineRecord({
      ...MEMBER_FIELD,
      fields: {
        ...MEMBER_FIELD.fields,
        constructor: { kind: "text", label: "Yapan" },
      },
    } as RecordDefinition);
    migrateModules(db, [
      defineEngineModule({
        name: "test",
        layer: "engine",
        tables: [recordTable(record, "test_")],
        steps: [recordModuleStep(record, "test_")],
      }),
    ]);
    const repository = createRecordRepository(createEngineContext(db), record, {
      prefix: "test_",
    });
    expect(repository.save({ name: "A" })).toMatchObject({
      name: "A",
      constructor: null,
    });
    expect(recordImportFields(record).map((field) => field.aliases)).toEqual([
      [],
      [],
      [],
    ]);
    db.close();
  });

  test("defineRecord took a name like an Object member for a field the record does not have", () => {
    const base = {
      id: "plain",
      module: "test",
      class: "main",
      terms: { one: "plain", many: "plain.plural" },
      fields: { name: { kind: "text", label: "Ad" } },
      title: "name",
      list: {
        columns: [{ field: "name" }],
        defaultSort: { field: "name", direction: "asc" },
      },
    } as const;
    expect(() =>
      defineRecord({ ...base, unique: [["constructor"]] } as RecordDefinition)
    ).toThrow('a unique group names no field "constructor"');
    expect(() =>
      defineRecord({
        ...base,
        list: { ...base.list, columns: [{ field: "toString" }] },
      } as RecordDefinition)
    ).toThrow('a list column names no field "toString"');
  });

  test("the trial's usage and guard read a counter or a channel named like an Object member from Object", async () => {
    const counters = defineTrialCounters([
      { key: "constructor", label: "kayıt", window: "total" },
    ]);
    expect(
      describeTrialUsage({ counters, usage: {}, limits: { constructor: 5 } })
    ).toEqual([
      {
        key: "constructor",
        label: "kayıt",
        window: "total",
        used: 0,
        max: 5,
        remaining: 5,
        isReached: false,
      },
    ]);
    const guard = createTrialGuard({
      counters,
      license: { isEntitled: () => true, check: () => ({ isAllowed: true }) },
      writes: ["constructor"],
      usage: async () => ({}),
    });
    await expect(guard.check("constructor", {})).resolves.toEqual({ ok: true });
    await expect(guard.usage()).rejects.toThrow(
      'createTrialGuard: usage answered undefined for "constructor"'
    );
  });

  test("createOpCaller took Object's member for the operation of a channel named like one", () => {
    expect(() => createOpCaller({ constructor: {} }, {} as never)).toThrow(
      'createOpCaller: the channel "constructor" has no operation'
    );
  });

  test("composeSector read Object's member for a point named like one that the sector left out", () => {
    const sector = defineSector({ id: "demo", label: "Demo" });
    const composed = composeSector({
      engine: {
        groups: [],
        sectorItem: (section) => ({ id: section.id, label: section.label }),
        points: { constructor: [{ id: "a" }] },
      },
      sector,
    });
    expect(composed.points).toEqual({ constructor: [{ id: "a" }] });
  });

  test("a code taken on its own and in a unique group was named twice in the refusal", () => {
    const world = openRecordWorld();
    const record = defineRecord({
      id: "slot",
      module: "test",
      class: "main",
      terms: { one: "slot", many: "slot.plural" },
      fields: {
        code: { kind: "code", label: "Kod" },
        shelf: { kind: "integer", label: "Raf" },
      },
      title: "code",
      unique: [["code", "shelf"]],
      list: {
        columns: [{ field: "code" }],
        defaultSort: { field: "code", direction: "asc" },
      },
    });
    migrateModules(
      world.db.raw,
      [
        RECORD_MODULE,
        defineEngineModule({
          name: "slot",
          layer: "engine",
          tables: [recordTable(record, "slot_")],
          steps: [recordModuleStep(record, "slot_")],
        }),
      ],
      { transaction: world.db.transaction }
    );
    const slots = createRecordRepository(world.context, record, {
      prefix: "slot_",
    });
    slots.save({ code: "A", shelf: 1 });
    let refusal: unknown;
    try {
      slots.save({ code: "a", shelf: 1 });
    } catch (error) {
      refusal = error;
    }
    expect(
      (refusal as { fields: { field: string }[] }).fields.map(
        (issue) => issue.field
      )
    ).toEqual(["code", "shelf"]);
  });
});
