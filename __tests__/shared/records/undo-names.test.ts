import { newId } from "@handijitcom/data";
import { openDatabase } from "@handijitcom/data/node";
import { createUndoStack } from "@handijitcom/data/sqlite";
import { expect, test } from "vitest";

import {
  defineRecord,
  recordTable,
  serviceRecordOps,
} from "../../../lib/index";
import type { RecordService, RecordServiceRow } from "../../../lib/index";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
} from "../../../lib/sqlite";

const CLIENT = defineRecord({
  id: "client",
  module: "shop",
  class: "main",
  terms: { one: "client", many: "client.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    nick: { kind: "text", label: "Kısa ad" },
  },
  title: "name",
  import: false,
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
});
/** A record named by the one it is of. */
const CARD = defineRecord({
  id: "card",
  module: "shop",
  class: "main",
  terms: { one: "Kart", many: "Kartlar" },
  fields: {
    client: {
      kind: "ref",
      label: "Müşteri",
      record: "client",
      display: "nick",
      required: true,
    },
    points: { kind: "integer", label: "Puan" },
  },
  title: "client",
  import: false,
  list: {
    columns: [{ field: "points" }],
    defaultSort: { field: "points", direction: "asc" },
  },
});

test("an undo step names a record titled by a reference by that record's name (repository)", () => {
  const PREFIX = "test_";
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "shop",
        up: (raw) =>
          migrateModules(raw, [
            defineEngineModule({
              name: "test",
              layer: "engine",
              tables: [recordTable(CLIENT, PREFIX), recordTable(CARD, PREFIX)],
              steps: [
                `${recordModuleStep(CLIENT, PREFIX)}\n${recordModuleStep(CARD, PREFIX)}`,
              ],
            }),
          ]),
      },
    ],
  });
  const context = createEngineContext(db.connection, {
    transaction: db.transaction,
  });
  const undo = createUndoStack(context.data, {
    tables: [recordTable(CLIENT, PREFIX), recordTable(CARD, PREFIX)],
  });
  const clients = createRecordRepository(context, CLIENT, { prefix: PREFIX });
  const cards = createRecordRepository(context, CARD, { prefix: PREFIX, undo });
  const label = (): string | undefined => undo.peek()?.label;
  const { id: client } = clients.save({
    name: "Ayşe",
    nick: "Ayşe Kaya",
  });
  const card = cards.save({ client, points: 1 });
  expect(label()).toBe("Ayşe Kaya kaydedildi");
  const changed = cards.save({ id: card.id, version: card.version, points: 2 });
  expect(label()).toBe("Ayşe Kaya kaydedildi");
  const gone = cards.remove({ id: changed.id, version: changed.version });
  expect(label()).toBe("Ayşe Kaya silindi");
  cards.restore({ id: gone.id, version: gone.version });
  expect(label()).toBe("Ayşe Kaya geri getirildi");
  // Never its id: what cannot be named is called by the record's own word.
  cards.save({ client: clients.save({ name: "Can" }).id });
  expect(label()).toBe("Kart kaydedildi");
});

test("an undo step names a record titled by a reference by that record's name (service)", () => {
  const client = newId();
  const rows = new Map<string, RecordServiceRow>();
  const service: RecordService = {
    list: () => ({ rows: [], total: 0 }),
    get: (id) => rows.get(id) ?? null,
    save: ({ id, values }, previous) => {
      const key = id ?? newId();
      rows.set(key, {
        ...previous,
        ...values,
        id: key,
        version: (previous?.version ?? 0) + 1,
      });
      return key;
    },
    remove: ({ id }) => void rows.delete(id),
  };
  const labelsWith = (
    refs?: Parameters<typeof serviceRecordOps>[2]["refs"]
  ): string[] => {
    const labels: string[] = [];
    const ops = serviceRecordOps(CARD, service, {
      track: (label, work) => {
        labels.push(label);
        return work();
      },
      ...(refs === undefined ? {} : { refs }),
    });
    const { row } = ops["card:save"]?.({ client }) as {
      row: RecordServiceRow;
    };
    ops["card:remove"]?.({ id: row.id, version: row.version });
    return labels;
  };
  const named = (name: string | null) => () => ({
    list: service.list,
    get: (id: string) => ({ id, version: 1, nick: name }),
  });
  expect(labelsWith(named("Ayşe Kaya"))).toEqual([
    "Ayşe Kaya kaydedildi",
    "Ayşe Kaya silindi",
  ]);
  // Never its id: what cannot be named is called by the record's own word.
  expect(labelsWith(named(null))).toEqual(["Kart kaydedildi", "Kart silindi"]);
  expect(labelsWith()).toEqual(["Kart kaydedildi", "Kart silindi"]);
});
