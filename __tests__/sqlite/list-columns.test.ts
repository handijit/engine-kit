import type { DatabaseSync } from "node:sqlite";

import { openDatabase } from "@handijitcom/data/node";
import { sortKeyTr } from "@handijitcom/tr";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  defineRecord,
  recordChannelNames,
  recordChannelRules,
  recordTable,
  serviceRecordOps,
} from "../../lib/index";
import type { RecordDefinition } from "../../lib/index";
import {
  column,
  columnReader,
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  defineSchema,
  migrateModules,
  recordModuleStep,
  recordOps,
  tableRecord,
  withColumns,
  workText,
} from "../../lib/sqlite";
import type { EngineContext, ListColumns } from "../../lib/sqlite";

const SCHEMA = defineSchema("shop_", {
  client: {
    columns: {
      name: column.required,
      name_sort: column.sortText,
      visits: column.whole("$ >= 0", 0),
    },
    search: ["name"],
  },
  work: {
    columns: {
      client_id: column.ref("shop_client"),
      kind: column.text,
      amount: column.scaled("kurus"),
    },
    index: [["client_id"]],
  },
});

const CLIENT = defineRecord({
  id: "client",
  module: "shop",
  class: "main",
  channel: "shop.client",
  terms: { one: "client", many: "client.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    visits: { kind: "integer", label: "Geliş" },
    work: { kind: "text", label: "Yapılan iş", readOnly: true },
    amount: { kind: "number", label: "Tutar", scale: "kurus", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "work", sortable: false },
      { field: "amount", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    totals: ["visits", "amount"],
  },
  import: false,
  export: { columns: ["name", "work", "amount"] },
  print: false,
});

const AMOUNT =
  "(SELECT SUM(w.amount) FROM shop_work w WHERE w.client_id = t.id AND w.deleted_at IS NULL)";
const QUERY = {
  search: "",
  filters: {},
  sort: { field: "name", direction: "asc" as const },
  offset: 0,
  limit: 10,
};

let data: EngineContext["data"];
let insert: (table: "client" | "work", row: Record<string, unknown>) => string;

/** The clients with what was done for them, and how often that was read. */
const open = (more: Partial<ListColumns> = {}) => {
  const read = vi.fn(
    columnReader(
      data,
      `SELECT w.client_id AS id, json_group_array(w.kind) AS kinds, SUM(w.amount) AS amount
       FROM shop_work w WHERE w.client_id IN (SELECT value FROM json_each(?1)) GROUP BY w.client_id`,
      ({ kinds }) => ({ work: workText(kinds as string) })
    )
  );
  const table = tableRecord(data, {
    table: SCHEMA.table.client,
    select: "t.name AS name, t.visits AS visits",
    sorts: { amount: AMOUNT },
    totals: { visits: "t.visits", amount: AMOUNT },
    filters: { visits: "t.visits" },
    write: ({ value }) => ({
      name: value("name"),
      name_sort: sortKeyTr(value("name") as string),
      visits: value("visits") ?? 0,
    }),
  });
  const service = withColumns(table, {
    columns: ["work", "amount"],
    read,
    ...more,
  });
  const ops = serviceRecordOps(CLIENT, service, {
    track: (_label, work) => work(),
  });
  const call = <T>(channel: string, input: unknown = {}): T =>
    (ops[`shop.client:${channel}`] as (input: unknown) => T)(input);
  return { call, read, service, table };
};

beforeEach(() => {
  const db = openDatabase({
    path: ":memory:",
    migrations: [
      {
        version: 1,
        name: "shop",
        up: (raw) => {
          migrateModules(raw, []);
          (raw as unknown as DatabaseSync).exec(SCHEMA.sql);
        },
      },
    ],
  });
  ({ data } = createEngineContext(db.connection, {
    transaction: db.transaction,
  }));
  const stores = {
    client: tableRecord(data, {
      table: SCHEMA.table.client,
      select: "t.name AS name",
      write: ({ value }) => ({
        name: value("name"),
        name_sort: sortKeyTr(value("name") as string),
        visits: value("visits"),
      }),
    }),
    work: tableRecord(data, {
      table: SCHEMA.table.work,
      select: "t.kind AS kind",
      name: "t.kind",
      search: "t.kind",
      write: ({ value }) => ({
        client_id: value("client_id"),
        kind: value("kind"),
        amount: value("amount"),
      }),
    }),
  };
  insert = (table, values) =>
    stores[table].save(
      { id: null, version: null, values: values as never },
      null
    );
  const ada = insert("client", { name: "Ada", visits: 2 });
  const can = insert("client", { name: "Can", visits: 1 });
  insert("client", { name: "Ece", visits: 0 });
  for (const kind of ["Kesim", "Fön", "Kesim", "Boya", "Bakım", ""])
    insert("work", { client_id: ada, kind, amount: 1_000 });
  insert("work", { client_id: can, kind: "Fön", amount: 500 });
});

describe("withColumns", () => {
  test("should read the more of a page's rows once, in the list, the card and the export", () => {
    const { call, read, service } = open();
    const page = service.list({ ...QUERY, limit: 2 });
    expect(page).toMatchObject({
      total: 3,
      rows: [
        { name: "Ada", work: "Kesim, Fön, Boya +1", amount: 6_000 },
        { name: "Can", work: "Fön", amount: 500 },
      ],
    });
    // A helper of the query is no column of the record.
    expect(page.rows[0]).not.toHaveProperty("kinds");
    expect(read).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(page.rows.map(({ id }) => id))
    );
    const [ada] = page.rows;
    expect(service.get((ada as { id: string }).id)).toMatchObject({
      work: "Kesim, Fön, Boya +1",
    });
    read.mockClear();
    expect(call("export")).toMatchObject({
      columns: [
        { header: "Ad" },
        { header: "Yapılan iş" },
        { header: "Tutar", kind: "money" },
      ],
      rows: [
        ["Ada", "Kesim, Fön, Boya +1", 60],
        ["Can", "Fön", 5],
        ["Ece", null, null],
      ],
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  test("should leave a row nothing is known of empty, and read nothing for no row", () => {
    const { read, service } = open();
    expect(service.list({ ...QUERY, search: "ece" }).rows).toMatchObject([
      { name: "Ece", work: null, amount: null },
    ]);
    read.mockClear();
    expect(service.list({ ...QUERY, search: "yok" }).rows).toEqual([]);
    expect(service.get("yok")).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  test("should ask by what the row is of, each once", () => {
    const { read, service } = open({ of: ({ visits }) => visits || null });
    service.list(QUERY);
    expect(read).toHaveBeenCalledExactlyOnceWith("[2,1]");
  });

  test("should take a query written when it is read, and leave a column it lacks empty", () => {
    const { service } = open({
      columns: ["amount", "work"],
      read: columnReader(
        data,
        () =>
          "SELECT client_id AS id, SUM(amount) AS amount FROM shop_work WHERE client_id IN (SELECT value FROM json_each(?1)) GROUP BY client_id"
      ),
    });
    expect(service.list({ ...QUERY, search: "can" }).rows).toMatchObject([
      { name: "Can", work: null, amount: 500 },
    ]);
  });

  test("should refuse an order by a column of the page alone", () => {
    const sort = { field: "amount", direction: "desc" as const };
    expect(() => open().service.list({ ...QUERY, sort })).toThrow(
      /"amount" is read for the page alone/
    );
    insert("work", {
      client_id: insert("client", { name: "Zeki", visits: 0 }),
      kind: "Ombre",
      amount: 90_000,
    });
    // Its own list orders by it, over every row.
    expect(
      open({ sorted: ["amount"] }).service.list({ ...QUERY, limit: 1, sort })
        .rows
    ).toMatchObject([{ name: "Zeki", amount: 90_000 }]);
  });
});

test("workText should say the first names once and count the rest", () => {
  expect(workText(["Yağ", " Yağ ", null, "", "Filtre"])).toBe("Yağ, Filtre");
  expect(workText('["a","b","c","d","e"]')).toBe("a, b, c +2");
  expect(workText(["a", "b", "c"], 1)).toBe("a +2");
  expect(workText(null)).toBe("");
});

describe("list.totals", () => {
  test("should add up every record the search and the filters find, in one read", () => {
    const { call } = open();
    const prepare = vi.spyOn(data.db, "prepare");
    expect(call("totals")).toEqual({
      count: 3,
      sums: { visits: 3, amount: 6_500 },
    });
    expect(prepare).toHaveBeenCalledTimes(1);
    prepare.mockRestore();
    expect(call("totals", { search: "can" })).toEqual({
      count: 1,
      sums: { visits: 1, amount: 500 },
    });
    expect(call("totals", { search: "yok" })).toEqual({
      count: 0,
      sums: { visits: 0, amount: 0 },
    });
    expect(call("totals", { deleted: "only" })).toEqual({
      count: 0,
      sums: { visits: 0, amount: 0 },
    });
    expect(recordChannelRules(CLIENT)["shop.client:totals"]).toEqual({
      access: "read",
      permissions: [],
    });
  });

  test("should want them of the service, and only numbers in the definition", () => {
    const { table } = open();
    expect(() =>
      serviceRecordOps(
        CLIENT,
        { ...table, totals: undefined as never },
        { track: (_label, work) => work() }
      )
    ).toThrow(/"client" declares `list.totals`/);
    const plain = tableRecord(data, {
      table: SCHEMA.table.client,
      select: "t.name AS name",
      write: () => ({}),
    });
    expect(plain).not.toHaveProperty("totals");
    expect(() =>
      defineRecord({
        ...(CLIENT as unknown as RecordDefinition),
        list: { ...CLIENT.list, totals: ["name"] },
      })
    ).toThrow(/cannot add up "name"/);
    expect(
      recordChannelNames({
        ...(CLIENT as unknown as RecordDefinition),
        list: { ...CLIENT.list, totals: [] },
      })
    ).not.toHaveProperty("totals");
  });

  test("should come from a record of engine-kit's own table too, the bin apart", () => {
    const JOB = defineRecord({
      id: "job",
      module: "shop",
      class: "main",
      terms: { one: "job", many: "job.plural" },
      fields: {
        name: { kind: "text", label: "Ad", required: true, search: true },
        amount: { kind: "number", label: "Tutar", scale: "kurus" },
      },
      title: "name",
      list: {
        columns: [{ field: "name" }, { field: "amount" }],
        defaultSort: { field: "name", direction: "asc" },
        totals: ["amount"],
      },
    });
    const db = openDatabase({
      path: ":memory:",
      migrations: [
        {
          version: 1,
          name: "job",
          up: (raw) =>
            migrateModules(raw, [
              defineEngineModule({
                name: "test",
                layer: "engine",
                tables: [recordTable(JOB, "test_")],
                steps: [recordModuleStep(JOB, "test_")],
              }),
            ]),
        },
      ],
    });
    const context = createEngineContext(db.connection, {
      transaction: db.transaction,
    });
    const jobs = createRecordRepository(context, JOB, { prefix: "test_" });
    jobs.save({ name: "Bakım", amount: 700 });
    jobs.save({ name: "Boya" });
    const gone = jobs.save({ name: "Eski", amount: 40 });
    jobs.remove({ id: gone.id, version: gone.version });
    const { columns, defaultSort } = JOB.list;
    // A record that adds nothing up is still counted.
    expect(
      createRecordRepository(
        context,
        { ...JOB, list: { columns, defaultSort } } as typeof JOB,
        {
          prefix: "test_",
        }
      ).totals()
    ).toEqual({ count: 2, sums: {} });
    const ops = recordOps(jobs);
    const totals = ops[
      recordChannelNames(JOB as unknown as RecordDefinition).totals as string
    ] as (input: unknown) => unknown;
    expect(totals({})).toEqual({ count: 2, sums: { amount: 700 } });
    expect(totals({ search: "boya" })).toEqual({
      count: 1,
      sums: { amount: 0 },
    });
    expect(totals({ deleted: "only" })).toEqual({
      count: 1,
      sums: { amount: 40 },
    });
  });
});
