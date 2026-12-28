import { DataError, newId } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import {
  createOpCaller,
  defineRecord,
  ENGINE_KIT_TEXTS,
  EngineError,
  recordChannelRules,
  recordChannels,
  serviceRecordOps,
} from "../../../lib/index";
import type {
  FieldMap,
  RecordService,
  RecordServiceQuery,
  RecordServiceRow,
  ServiceRecordOpsOptions,
} from "../../../lib/index";
import { PRODUCT } from "../../support/records";

const ACCOUNT = defineRecord({
  id: "account",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "account", many: "account.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true },
    note: { kind: "text", label: "Not", default: "-" },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: false,
});

/** An owner's service over a map, with what the bridge asked of it. */
const openService = ({ restore = true }: { restore?: boolean } = {}): {
  service: RecordService;
  rows: Map<string, RecordServiceRow>;
  queries: RecordServiceQuery[];
} => {
  const rows = new Map<string, RecordServiceRow>();
  const queries: RecordServiceQuery[] = [];
  const service: RecordService = {
    list: (query) => {
      queries.push(query);
      const all = [...rows.values()];
      return {
        rows: all.slice(query.offset, query.offset + query.limit),
        total: all.length,
      };
    },
    get: (id) => rows.get(id) ?? null,
    save: ({ id, version, values }, previous) => {
      if (previous !== null && previous.version !== version)
        throw new DataError("Kayıt değişti.", "VERSION_CONFLICT");
      const key = id ?? newId();
      rows.set(key, {
        ...previous,
        ...values,
        id: key,
        version: (previous?.version ?? 0) + 1,
      });
      return key;
    },
    remove: ({ id }) => {
      rows.delete(id);
    },
    ...(restore
      ? {
          restore: ({ id, version }) => {
            const row = { id, version: version + 1, name: "Geri" };
            rows.set(id, row);
            return row;
          },
        }
      : {}),
  };
  return { service, rows, queries };
};

/** The bridge over a service, with the undo steps and events it raised. */
const openOps = (
  service: RecordService,
  options: Partial<ServiceRecordOpsOptions> = {}
) => {
  const steps: string[] = [];
  const events: string[] = [];
  const ops = serviceRecordOps(ACCOUNT, service, {
    track: (label, work) => {
      steps.push(label);
      return work();
    },
    emit: (event, row) => events.push(`${event} ${row.id}`),
    ...options,
  });
  const call = (channel: string, input?: unknown): unknown =>
    (ops[`party.account:${channel}`] as (input?: unknown) => unknown)(input);
  return { ops, call, steps, events };
};

describe("serviceRecordOps", () => {
  test("should serve ORTAK §10's five channels, guarded by the record's rules", () => {
    const { ops } = openOps(openService().service);
    expect(Object.isFrozen(ops)).toBe(true);
    expect(Object.keys(ops)).toEqual(Object.keys(recordChannelRules(ACCOUNT)));
    expect(Object.keys(ops)).toEqual([
      "party.account:list",
      "party.account:get",
      "party.account:save",
      "party.account:remove",
      "party.account:restore",
    ]);
  });

  test("should refuse a definition with a channel a service does not serve", () => {
    expect(() =>
      serviceRecordOps(PRODUCT, openService().service, {
        track: (_label, work) => work(),
      })
    ).toThrow(/"products:bulk-update"; a service's record serves/);
  });

  test("should save, read, remove and restore through the service in undo steps", () => {
    const { service } = openService();
    const { call, steps, events } = openOps(service);
    const saved = call("save", { name: "Ayşe" }) as {
      ok: true;
      row: RecordServiceRow;
    };
    expect(saved).toMatchObject({
      ok: true,
      row: { name: "Ayşe", note: "-", version: 1 },
    });
    const { id } = saved.row;
    expect(call("get", id)).toEqual({ ok: true, row: saved.row });
    expect(call("save", { id, version: 1, name: "Ayşe Yılmaz" })).toMatchObject(
      { ok: true, row: { name: "Ayşe Yılmaz", version: 2 } }
    );
    const removed = call("remove", { id, version: 2 }) as {
      ok: true;
      row: RecordServiceRow;
    };
    expect(removed.row).toMatchObject({ id, version: 3, name: "Ayşe Yılmaz" });
    expect(typeof removed.row.deleted_at).toBe("string");
    expect(call("restore", { id, version: 3 })).toEqual({
      ok: true,
      row: { id, version: 4, name: "Geri" },
    });
    expect(steps).toEqual([
      "Ayşe kaydedildi",
      "Ayşe Yılmaz kaydedildi",
      "Ayşe Yılmaz silindi",
      "account geri getirildi",
    ]);
    expect(events).toEqual([
      `saved ${id}`,
      `saved ${id}`,
      `removed ${id}`,
      `restored ${id}`,
    ]);
  });

  test("should answer the row a service's removal answers", () => {
    const { service } = openService();
    const gone = { id: newId(), version: 5, name: "Silindi" };
    const { call } = openOps({ ...service, remove: () => gone });
    const id = (call("save", { name: "A" }) as { row: RecordServiceRow }).row
      .id;
    expect(call("remove", { id, version: 1 })).toEqual({ ok: true, row: gone });
  });

  test("should name a record without its title by its term", () => {
    const { service, rows } = openService();
    const id = newId();
    rows.set(id, { id, version: 1 });
    const { call, steps } = openOps(service, {
      text: (ref) => (typeof ref === "string" ? ref : `<${ref.term}>`),
    });
    expect(call("remove", { id, version: 1 })).toMatchObject({ ok: true });
    rows.set(id, { id, version: 3, name: null });
    expect(call("remove", { id, version: 3 })).toMatchObject({ ok: true });
    expect(steps).toEqual(["<account> silindi", "<account> silindi"]);
  });

  test("should refuse what the record, the service or a hook refuses", () => {
    const { service } = openService();
    const { call } = openOps(service);
    const missing = newId();
    expect(call("get", missing)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
      message: ENGINE_KIT_TEXTS.recordNotFound,
      details: { reason: "recordNotFound" },
    });
    expect(call("get", "x")).toMatchObject({ ok: false, code: "INVALID" });
    expect(call("save", { id: missing, version: 1, name: "A" })).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(call("save", { note: "yok" })).toMatchObject({
      ok: false,
      code: "INVALID",
      fields: [{ field: "name" }],
    });
    const id = (call("save", { name: "A" }) as { row: RecordServiceRow }).row
      .id;
    expect(call("save", { id, version: 7, name: "B" })).toMatchObject({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "Kayıt değişti.",
    });
    expect(call("remove", { id: missing, version: 1 })).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    const hooked = openOps(service, {
      emit: () => {
        throw new EngineError("Kapalı dönem.", "WRONG_STATUS", {
          details: { period: "2026-11" },
        });
      },
    });
    expect(hooked.call("remove", { id, version: 1 })).toEqual({
      ok: false,
      code: "WRONG_STATUS",
      message: "Kapalı dönem.",
      fields: [],
      details: { period: "2026-11" },
    });
  });

  test("should refuse a removal a foreign key still holds as in use", () => {
    const { service } = openService();
    const { call } = openOps({
      ...service,
      remove: () => {
        throw new Error("FOREIGN KEY constraint failed");
      },
    });
    const id = (call("save", { name: "A" }) as { row: RecordServiceRow }).row
      .id;
    expect(call("remove", { id, version: 1 })).toMatchObject({
      ok: false,
      code: "CONFLICT",
      message: ENGINE_KIT_TEXTS.inUse,
    });
  });

  test("should throw a fault that is not a refusal", () => {
    const { service } = openService();
    const { call } = openOps({
      ...service,
      get: () => {
        throw new RangeError("disk");
      },
    });
    expect(() => call("get", newId())).toThrow(RangeError);
  });

  test("should bring a removal back only by the undo when the service has no restore", () => {
    const { call, steps } = openOps(openService({ restore: false }).service, {
      emit: undefined,
      texts: { restoreByUndo: "Geri alın." },
    });
    expect(call("restore", { id: newId(), version: 2 })).toMatchObject({
      ok: false,
      code: "WRONG_STATUS",
      message: "Geri alın.",
    });
    expect(steps).toEqual([]);
    expect(call("save", { name: "A" })).toMatchObject({ ok: true });
  });

  test("should go on past a capped count while the pages are full", () => {
    const { service, rows, queries } = openService();
    for (const name of ["A", "B", "C", "D", "E"]) {
      const id = newId();
      rows.set(id, { id, version: 1, name });
    }
    const { call } = openOps({
      ...service,
      list: (query) => {
        const page = service.list(query);
        return query.countLimit === undefined || page.total <= query.countLimit
          ? page
          : { ...page, total: query.countLimit, isTotalCapped: true };
      },
    });
    const list = (more: object) =>
      call("list", { search: "a", limit: 2, countLimit: 3, ...more });
    expect(list({})).toMatchObject({
      nextCursor: "2",
      total: 3,
      isTotalCapped: true,
    });
    expect(list({ cursor: "2" })).toMatchObject({ nextCursor: "4" });
    expect(list({ cursor: "4" })).toMatchObject({
      nextCursor: null,
      total: 3,
      isTotalCapped: true,
    });
    expect(queries[0]).toMatchObject({ countLimit: 3 });
    // A service over this one that hands on the rows and the total alone still pages to the end.
    const bare = openOps({
      ...service,
      list: (query) => ({ rows: service.list(query).rows, total: 3 }),
    });
    expect(
      bare.call("list", { search: "a", limit: 2, countLimit: 3, cursor: "2" })
    ).toMatchObject({ nextCursor: "4" });
    // A list neither searched nor filtered is counted whole.
    expect(list({ search: " " })).not.toHaveProperty("isTotalCapped");
    expect(queries.at(-1)).not.toHaveProperty("countLimit");
    expect(() => list({ countLimit: 0 })).toThrow(EngineError);
  });

  test("should page the list by offset over the live records", () => {
    const { service, rows, queries } = openService();
    for (const name of ["A", "B", "C"]) {
      const id = newId();
      rows.set(id, { id, version: 1, name });
    }
    const { call } = openOps(service);
    const first = call("list", { search: "  ay  ", limit: 2 }) as {
      rows: readonly RecordServiceRow[];
      nextCursor: string | null;
      total: number;
    };
    expect(first).toMatchObject({ nextCursor: "2", total: 3 });
    expect(first.rows.map((row) => row.name)).toEqual(["A", "B"]);
    expect(queries[0]).toEqual({
      search: "ay",
      filters: {},
      sort: { field: "name", direction: "asc" },
      offset: 0,
      limit: 2,
    });
    expect(call("list", { cursor: first.nextCursor, limit: 2 })).toMatchObject({
      nextCursor: null,
      total: 3,
    });
    expect(queries[1]?.offset).toBe(2);
    call("list", { cursor: "nope" });
    call("list", { cursor: "-4" });
    expect(queries.slice(2).map((query) => query.offset)).toEqual([0, 0]);
    expect(call("list", { deleted: "only" })).toEqual({
      rows: [],
      nextCursor: null,
      total: 0,
    });
    expect(queries).toHaveLength(4);
    expect(() => call("list", { limit: 0 })).toThrow(EngineError);
  });

  test("should refuse every channel of a module turned off", () => {
    const { call } = openOps(openService().service, {
      isModuleOn: (module) => module !== "party",
    });
    expect(() => call("list", {})).toThrow(
      expect.objectContaining({ code: "ENGINE_MODULE_OFF" })
    );
    expect(call("save", { name: "A" })).toMatchObject({
      ok: false,
      code: "ENGINE_MODULE_OFF",
      message: ENGINE_KIT_TEXTS.moduleOff,
    });
  });
});

describe("a service's question", () => {
  /** A till with 500 TL: a larger expense is asked about. */
  const EXPENSE = defineRecord({
    id: "expense",
    module: "treasury",
    class: "main",
    channel: "treasury.expense",
    terms: { one: "expense", many: "expense.plural" },
    fields: {
      name: { kind: "text", label: "Açıklama", required: true },
      amount: { kind: "number", scale: "kurus", label: "Tutar", min: 1 },
    },
    title: "name",
    list: {
      columns: [{ field: "name" }],
      defaultSort: { field: "name", direction: "asc" },
    },
    import: false,
    export: false,
  });
  const open = (asks?: boolean) => {
    const { service, rows } = openService();
    const given: unknown[] = [];
    const ops = serviceRecordOps(
      EXPENSE,
      {
        ...service,
        ...(asks === undefined ? {} : { asks }),
        save: (save, previous) => {
          given.push(save.accept);
          if (
            Number(save.values.amount) > 50_000 &&
            save.accept?.includes("insufficient_balance") !== true
          )
            throw new DataError(
              "Kasada 500,00 TL var. Yine de yazılsın mı?",
              "INSUFFICIENT_BALANCE",
              { details: { accept: "insufficient_balance" } }
            );
          return service.save(save, previous);
        },
      },
      { track: (_label, work) => work() }
    );
    return { call: createOpCaller(recordChannels(EXPENSE), ops), rows, given };
  };
  const input = { name: "Kira", amount: 80_000 };

  test("should pass the refusal's question on, and its yes to the service's save", () => {
    const { call, rows, given } = open(true);
    const refusal = call("treasury.expense:save", input) as {
      details: { accept: string };
    };
    expect(refusal).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_BALANCE",
      message: "Kasada 500,00 TL var. Yine de yazılsın mı?",
    });
    expect(rows.size).toBe(0);
    const answer = call("treasury.expense:save", {
      ...input,
      accept: [refusal.details.accept],
    }) as { ok: boolean; row: object };
    expect(answer).toMatchObject({ ok: true, row: input });
    expect(answer.row).not.toHaveProperty("accept");
    expect(given).toEqual([undefined, ["insufficient_balance"]]);
  });

  test("should refuse a yes the service does not read", () => {
    const { call, given } = open();
    expect(
      call("treasury.expense:save", { ...input, accept: ["anything"] })
    ).toMatchObject({
      ok: false,
      code: "INVALID",
      message: ENGINE_KIT_TEXTS.acceptUnread,
    });
    expect(given).toEqual([]);
  });

  test("should refuse a record a field of which is called accept", () => {
    expect(() =>
      defineRecord({
        ...EXPENSE,
        fields: {
          ...EXPENSE.fields,
          accept: { kind: "text", label: "Onay" },
        } as FieldMap,
      })
    ).toThrow(/accept/);
  });
});
