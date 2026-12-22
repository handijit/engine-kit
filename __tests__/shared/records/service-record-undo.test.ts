import { DataError, newId } from "@handijitcom/data";
import type { ImportBatchStore } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  defineRecord,
  ENGINE_KIT_TEXTS,
  serviceRecordOps,
} from "../../../lib/index";
import type {
  RecordImportCommit,
  RecordService,
  RecordServiceImportStep,
  RecordServiceQuery,
  RecordServiceRow,
} from "../../../lib/index";

// A customer as a domain package keeps it: the card's row, and "Önceki borcu" (ORTAK §17) as a
// movement of its account. The opening debt moves no version of the card, and a card whose account
// has a movement is not removed.

const ACCOUNT = defineRecord({
  id: "account",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "account", many: "account.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    opening_balance: { kind: "number", label: "Önceki borcu", scale: "kurus" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "opening_balance" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: { key: "name" },
});

const openWorld = ({
  undoInsert = true,
  record = ACCOUNT,
}: { undoInsert?: boolean; record?: typeof ACCOUNT } = {}) => {
  const cards = new Map<string, { version: number; name: string }>();
  const movements = new Map<string, { opening: number; sales: number }>();
  const queries: RecordServiceQuery[] = [];
  const rowOf = (id: string): RecordServiceRow | null => {
    const card = cards.get(id);
    return card === undefined
      ? null
      : { id, ...card, opening_balance: movements.get(id)?.opening ?? 0 };
  };
  const service: RecordService = {
    list: (query) => {
      queries.push(query);
      // A list's row without the opening debt: only `get` reads it.
      const rows = [...cards]
        .filter(([, card]) => card.name.includes(query.search))
        .map(([id, card]) => ({ id, ...card }));
      return { rows, total: rows.length };
    },
    get: rowOf,
    save: ({ id, values }, previous) => {
      const key = id ?? newId();
      const name = (values["name"] ?? previous?.["name"]) as string;
      const isChanged = previous?.["name"] !== name;
      cards.set(key, {
        name,
        version: (previous?.version ?? 0) + (isChanged ? 1 : 0),
      });
      if (Object.hasOwn(values, "opening_balance")) {
        const opening = Number(values["opening_balance"] ?? 0);
        const sales = movements.get(key)?.sales ?? 0;
        if (opening === 0 && sales === 0) movements.delete(key);
        else movements.set(key, { opening, sales });
      }
      return key;
    },
    remove: ({ id }) => {
      if (movements.has(id))
        throw new DataError("Hesabında hareket var; silinemez.", "CONFLICT");
      cards.delete(id);
    },
    ...(undoInsert
      ? {
          undoInsert: ({ id }) => {
            if ((movements.get(id)?.sales ?? 0) > 0)
              throw new DataError("Bu müşteriye satış yapılmış.", "CONFLICT");
            movements.delete(id);
            cards.delete(id);
          },
        }
      : {}),
  };
  let batch: { undo: RecordServiceImportStep[]; undoneAt: number | null };
  const batches = {
    insert: ({ undo }: { undo: readonly RecordServiceImportStep[] }) => {
      batch = { undo: [...undo], undoneAt: null };
      return 1;
    },
    get: () => batch,
    markUndone: (_id: number, at: number) => {
      batch.undoneAt = at;
    },
    keepUndo: (_id: number, undo: readonly RecordServiceImportStep[]) => {
      batch.undo = [...undo];
    },
  } as unknown as ImportBatchStore<RecordServiceImportStep>;
  /** Snapshots the maps: a throw rolls back, and it nests. */
  const transaction = <T>(work: () => T): T => {
    const before = [new Map(cards), new Map(movements)] as const;
    try {
      return work();
    } catch (error) {
      cards.clear();
      movements.clear();
      for (const [id, card] of before[0]) cards.set(id, card);
      for (const [id, movement] of before[1]) movements.set(id, movement);
      throw error;
    }
  };
  const events: string[] = [];
  const ops = serviceRecordOps(record, service, {
    track: (_label, work) => work(),
    transaction,
    emit: (event, row) => events.push(`${event} ${String(row["name"])}`),
    batches,
  });
  const call = (action: string, input?: unknown): unknown =>
    ops[`party.account:${action}`]?.(input);
  const add = (name: string, opening: number): string =>
    service.save(
      { id: null, version: null, values: { name, opening_balance: opening } },
      null
    );
  const load = (...rows: (string | number)[][]) => {
    const answer = call("import-commit", {
      fileName: "musteriler.xlsx",
      rows,
      mapping: { name: 0, opening_balance: 1 },
    }) as RecordImportCommit;
    if (!answer.ok) throw new Error(JSON.stringify(answer));
    events.length = 0;
    return answer.report;
  };
  return {
    cards,
    movements,
    queries,
    events,
    call,
    add,
    load,
    rowOf,
    steps: () => batch.undo,
  };
};

describe("an import's undo with an opening debt", () => {
  test("should take back a new customer whose opening debt is a movement", () => {
    const world = openWorld();
    world.load(["Ayşe", "150"]);
    expect([...world.movements.values()]).toEqual([
      { opening: 15_000, sales: 0 },
    ]);
    expect(world.call("import-undo", 1)).toEqual({
      ok: true,
      done: 1,
      skipped: [],
    });
    expect([world.cards.size, world.movements.size]).toEqual([0, 0]);
    expect(world.events).toEqual(["removed Ayşe"]);
  });

  test("should skip a new customer who was sold to since, and one its owner cannot undo", () => {
    const used = openWorld();
    used.load(["Ayşe", "150"]);
    const [id] = used.cards.keys();
    used.movements.set(id as string, { opening: 15_000, sales: 500 });
    expect(used.call("import-undo", 1)).toMatchObject({
      done: 0,
      skipped: [{ reason: "Bu müşteriye satış yapılmış." }],
    });
    expect(used.cards.size).toBe(1);

    const plain = openWorld({ undoInsert: false });
    plain.load(["Ayşe", "150"]);
    expect(plain.call("import-undo", 1)).toMatchObject({
      done: 0,
      skipped: [{ reason: "Hesabında hareket var; silinemez." }],
    });
  });

  test("should take back a row that changed the opening debt alone", () => {
    const world = openWorld();
    const id = world.add("Ayşe", 10_000);
    const same = world.add("Can", 5000);
    world.load(["Ayşe", "250"], ["Can", "50"]);
    expect(world.rowOf(id)).toMatchObject({
      version: 1,
      opening_balance: 25_000,
    });
    // The unchanged row leaves no step; the changed one its earlier and its new value.
    expect(world.steps()).toEqual([
      {
        id: 2,
        rowId: id,
        op: "update",
        version: 1,
        previous: { opening_balance: 10_000 },
        left: { opening_balance: 25_000 },
      },
    ]);
    expect(world.call("import-undo", 1)).toMatchObject({ done: 1 });
    expect(world.rowOf(id)).toMatchObject({ opening_balance: 10_000 });
    expect(world.rowOf(same)).toMatchObject({ opening_balance: 5000 });
  });

  test("should skip a row whose opening debt was changed after the import", () => {
    const world = openWorld();
    const id = world.add("Ayşe", 10_000);
    world.load(["Ayşe", "250"]);
    world.movements.set(id, { opening: 30_000, sales: 0 });
    expect(world.call("import-undo", 1)).toEqual({
      ok: true,
      done: 0,
      skipped: [{ id: 2, reason: ENGINE_KIT_TEXTS.importChanged }],
    });
    expect(world.rowOf(id)).toMatchObject({ opening_balance: 30_000 });
  });

  test("should take back a step an earlier version kept, without its left values", () => {
    const world = openWorld();
    const id = world.add("Ayşe", 10_000);
    world.load(["Ayşe", "250"]);
    const [step] = world.steps();
    delete (step as { left?: unknown }).left;
    expect(world.call("import-undo", 1)).toMatchObject({ done: 1 });
    expect(world.rowOf(id)).toMatchObject({ opening_balance: 10_000 });
  });
});

describe("a list's order", () => {
  test("should reach the service from the list and the export", () => {
    const world = openWorld();
    world.add("Ayşe", 0);
    const sort = { field: "opening_balance", direction: "desc" };
    world.call("list", { sort });
    world.call("export", { sort });
    world.call("list", {});
    expect(world.queries.map((query) => query.sort)).toEqual([
      sort,
      sort,
      { field: "name", direction: "asc" },
    ]);
    // An order by a column that is not one is refused, never dropped.
    expect(() =>
      world.call("list", { sort: { field: "yok", direction: "asc" } })
    ).toThrow(expect.objectContaining({ code: "INVALID" }));
  });
});

describe("a definition's rules over a service", () => {
  const LIMITED = defineRecord({
    ...ACCOUNT,
    rules: (row, { isNew, previous }) =>
      Number(row.opening_balance ?? 0) > 100
        ? [
            {
              field: "opening_balance",
              message: isNew ? "Yeni" : `Önce ${String(previous?.name)}`,
            },
          ]
        : [],
  });

  test("should refuse a save and an import's row before the service sees it", () => {
    const { call, cards } = openWorld({ record: LIMITED });
    const save = (input: object) => call("save", input);
    expect(save({ name: "Ali", opening_balance: 101 })).toMatchObject({
      ok: false,
      code: "INVALID",
      fields: [{ field: "opening_balance", message: "Yeni" }],
    });
    expect(cards.size).toBe(0);
    expect(save({ name: "Ali", opening_balance: 50 })).toMatchObject({
      ok: true,
    });
    const [id, card] = [...cards][0] as [string, { version: number }];
    expect(
      save({ id, version: card.version, opening_balance: 500 })
    ).toMatchObject({ fields: [{ message: "Önce Ali" }] });
    expect(
      call("import-preview", {
        fileName: "a.xlsx",
        rows: [["Veli", "900"]],
        mapping: { name: 0, opening_balance: 1 },
      })
    ).toMatchObject({ errorCount: 1, createCount: 0 });
  });
});
