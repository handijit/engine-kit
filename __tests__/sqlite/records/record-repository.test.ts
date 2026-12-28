import { isServiceError } from "@handijitcom/data";
import {
  countSamples,
  removeSampleData,
  seedSampleData,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  defineRecord,
  ENGINE_KIT_TEXTS,
  EngineError,
} from "../../../lib/index";
import type { RecordDefinition } from "../../../lib/index";
import { createRecordRepository, moduleTables } from "../../../lib/sqlite";
import {
  CATEGORY,
  openRecordWorld,
  PREFIX,
  RECORD_MODULE,
} from "../../support/records";
import type { RecordWorld } from "../../support/records";

/** The code and message of what `work` threw. */
const refusal = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (!isServiceError(error)) throw error;
    return { code: error.code, fields: error.fields.map((f) => f.field) };
  }
  throw new Error("expected a refusal");
};

const seed = (world: RecordWorld) => {
  const drinks = world.categories.save({ name: "İçecek" });
  const food = world.categories.save({ name: "Gıda", code: "G1" });
  const rows = [
    { code: "SU-1", name: "Şişe su", price: 45000, category_id: drinks.id },
    {
      code: "ay-2",
      name: "Ayran",
      price: 120000,
      category_id: drinks.id,
      expiry: "2026-12-01",
    },
    {
      code: "EK-3",
      name: "Ekmek",
      price: 90000,
      category_id: food.id,
      expiry: "2026-11-20",
    },
    { code: "ıs-4", name: "Işık", active: false, kind: "service" },
    { code: "ÇA-5", name: "Çay", price: null, category_id: food.id },
  ].map((row) => world.products.save(row));
  return { drinks, food, rows };
};

describe("createRecordRepository: save", () => {
  test("should add a record with its defaults, keys and a numbered code", () => {
    const world = openRecordWorld();
    const category = world.categories.save({ name: "İçecek" });
    expect(category.code).toBe("K001");
    expect(world.categories.save({ name: "Gıda" }).code).toBe("K002");
    const product = world.products.save({
      code: " su-1 ",
      name: "Şişe su",
      category_id: category.id,
      price: 45000,
      phone: "0532 123 45 67",
      email: " Ayse@Ornek.COM ",
      owner_tckn: "10000000146",
      note: "Rafta",
    });
    expect(product).toMatchObject({
      version: 1,
      code: "su-1",
      active: true,
      kind: "goods",
      phone: "+905321234567",
      email: "ayse@ornek.com",
      owner_tckn: "10000000146",
      note: "Rafta",
      stock_value: null,
      deleted_at: null,
    });
    const raw = world.db.get<Record<string, unknown>>(
      `SELECT * FROM ${PREFIX}product WHERE id = ?`,
      product.id
    ) as Record<string, unknown>;
    expect(raw.code_key).toBe("SU-1");
    expect(raw.phone).toBe("+905321234567");
    expect(raw.phone_e164).toBe("+905321234567");
    expect(raw.active).toBe(1);
    expect(raw.owner_tckn).toBe("10000000146");
    expect(raw.search).toContain("sise su");
    expect(world.events).toEqual(["test.product.saved"]);
    expect(world.undo.peek()?.label).toBe("Şişe su kaydedildi");
  });

  test("should change a record under its version, a local field without one", () => {
    const world = openRecordWorld();
    const product = world.products.save({ code: "A", name: "Ayran" });
    const changed = world.products.save({
      id: product.id,
      version: 1,
      name: "Ayran 1 L",
      price: 150000,
    });
    expect(changed).toMatchObject({
      version: 2,
      name: "Ayran 1 L",
      price: 150000,
    });
    const noted = world.products.save({
      id: product.id,
      version: 2,
      note: "Soğuk",
    });
    expect(noted).toMatchObject({ version: 2, note: "Soğuk" });
    const both = world.products.save({
      id: product.id,
      version: 2,
      note: "Dolap",
      price: 160000,
    });
    expect(both).toMatchObject({ version: 3, note: "Dolap", price: 160000 });
    expect(
      refusal(() =>
        world.products.save({ id: product.id, version: 1, name: "X" })
      )
    ).toEqual({
      code: "VERSION_CONFLICT",
      fields: [],
    });
    expect(world.undo.peek()?.label).toBe("Ayran 1 L kaydedildi");
  });

  test("should keep every usual form of a phone as one E.164 value and refuse what tr does not read", () => {
    const world = openRecordWorld();
    const forms = [
      "0532 123 45 67",
      "+90 532 123 45 67",
      "532 123 45 67",
      "0090 532 123 45 67",
    ];
    const saved = forms.map((phone, i) =>
      world.products.save({ code: `T-${i}`, name: `T ${i}`, phone })
    );
    expect(new Set(saved.map((product) => product.phone))).toEqual(
      new Set(["+905321234567"])
    );
    const changed = world.products.save({
      id: saved[0]?.id,
      version: 1,
      phone: "0 (212) 555 01 02",
    });
    expect(changed.phone).toBe("+902125550102");
    for (const phone of ["12", "+1 202 555 0100", "1-2-3-4-5-6-7"])
      expect(
        refusal(() => world.products.save({ code: "X", name: "X", phone }))
      ).toEqual({ code: "INVALID", fields: ["phone"] });
    expect(() =>
      world.products.save({ code: "X", name: "X", phone: "12" })
    ).toThrow(
      expect.objectContaining({
        code: "INVALID",
        fields: [
          {
            field: "phone",
            message: "Bu alana geçerli bir telefon numarası girin.",
          },
        ],
      })
    );
  });

  test("should refuse what the fields, the codes, the references and the rule refuse", () => {
    const world = openRecordWorld();
    const category = world.categories.save({ name: "İçecek" });
    world.products.save({ code: "A-1", name: "Ayran", barcode: "869" });
    expect(refusal(() => world.products.save({ name: "" }))).toEqual({
      code: "INVALID",
      fields: ["code", "name"],
    });
    expect(
      refusal(() => world.products.save({ code: "a-1", name: "Başka" }))
    ).toEqual({
      code: "CONFLICT",
      fields: ["code"],
    });
    expect(
      refusal(() =>
        world.products.save({ code: "B", name: "B", barcode: "869" })
      )
    ).toEqual({ code: "CONFLICT", fields: ["barcode"] });
    world.categories.remove({ id: category.id, version: 1 });
    expect(
      refusal(() =>
        world.products.save({ code: "C", name: "C", category_id: category.id })
      )
    ).toEqual({ code: "INVALID", fields: ["category_id"] });
    expect(
      refusal(() =>
        world.products.save({
          code: "D",
          name: "D",
          kind: "service",
          stock: 10000,
        })
      )
    ).toEqual({ code: "INVALID", fields: ["stock"] });
    expect(
      refusal(() => world.products.save({ id: "nope", version: 1 }))
    ).toEqual({
      code: "INVALID",
      fields: ["id"],
    });
    expect(
      refusal(() =>
        world.products.save({
          id: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71",
          version: 1,
        })
      )
    ).toEqual({ code: "NOT_FOUND", fields: [] });
  });

  test("should check a changed reference only, and the rule over the whole row", () => {
    const world = openRecordWorld();
    const category = world.categories.save({ name: "İçecek" });
    const product = world.products.save({
      code: "A",
      name: "Ayran",
      category_id: category.id,
    });
    world.categories.remove({ id: category.id, version: 1 });
    // The reference stays as it is: a deleted record's references hold (data contract §9.1).
    const renamed = world.products.save({
      id: product.id,
      version: 1,
      name: "Ayran 2",
    });
    expect(renamed.category_id).toBe(category.id);
    world.products.save({ id: product.id, version: 2, kind: "service" });
    expect(
      refusal(() =>
        world.products.save({ id: product.id, version: 3, stock: 1 })
      )
    ).toEqual({ code: "INVALID", fields: ["stock"] });
  });
});

describe("createRecordRepository: remove, restore, undo", () => {
  test("should remove into the bin, restore, and take each back", () => {
    const world = openRecordWorld();
    const product = world.products.save({ code: "A", name: "Ayran" });
    const removed = world.products.remove({ id: product.id, version: 1 });
    expect(removed.deleted_at).not.toBeNull();
    expect(world.undo.peek()?.label).toBe("Ayran silindi");
    expect(refusal(() => world.products.get(product.id))).toEqual({
      code: "NOT_FOUND",
      fields: [],
    });
    expect(world.products.get(product.id, { deleted: true }).version).toBe(2);
    expect(
      world.products.list({ deleted: "only" }).rows.map((row) => row.id)
    ).toEqual([product.id]);
    const restored = world.products.restore({ id: product.id, version: 2 });
    expect(restored).toMatchObject({ version: 3, deleted_at: null });
    expect(world.undo.peek()?.label).toBe("Ayran geri getirildi");
    world.undo.undo();
    expect(
      world.products.get(product.id, { deleted: true }).deleted_at
    ).not.toBeNull();
    world.undo.undo();
    expect(world.products.get(product.id).version).toBe(5);
    expect(world.events).toEqual([
      "test.product.saved",
      "test.product.removed",
      "test.product.restored",
    ]);
  });

  test("should refuse a restore whose code a live record took meanwhile", () => {
    const world = openRecordWorld();
    const first = world.products.save({ code: "A", name: "Ayran" });
    world.products.remove({ id: first.id, version: 1 });
    world.products.save({ code: "a", name: "Ayran yeni" });
    expect(
      refusal(() => world.products.restore({ id: first.id, version: 2 }))
    ).toEqual({
      code: "CONFLICT",
      fields: ["code"],
    });
    expect(
      refusal(() => world.products.restore({ id: first.id, version: 1 }))
    ).toEqual({
      code: "VERSION_CONFLICT",
      fields: [],
    });
  });

  test("should write without an undo stack too", () => {
    const world = openRecordWorld({ undo: false });
    const product = world.products.save({ code: "A", name: "Ayran" });
    world.products.remove({ id: product.id, version: 1 });
    world.products.restore({ id: product.id, version: 2 });
    expect(world.undo.peek()).toBeNull();
    expect(world.products.get(product.id).version).toBe(3);
  });
});

describe("createRecordRepository: list", () => {
  test("should order by the Turkish sort key, empty values last, and page by keyset", () => {
    const world = openRecordWorld();
    seed(world);
    const page = world.products.list({
      sort: { field: "name", direction: "asc" },
      limit: 2,
    });
    expect(page.rows.map((row) => row.name)).toEqual(["Ayran", "Çay"]);
    expect(page.total).toBe(5);
    const second = world.products.list({
      sort: { field: "name", direction: "asc" },
      limit: 2,
      cursor: page.nextCursor,
    });
    expect(second.rows.map((row) => row.name)).toEqual(["Ekmek", "Işık"]);
    const last = world.products.list({
      sort: { field: "name", direction: "asc" },
      limit: 2,
      cursor: second.nextCursor,
    });
    expect(last.rows.map((row) => row.name)).toEqual(["Şişe su"]);
    expect(last.nextCursor).toBeNull();
    const byPrice: string[] = [];
    let cursor: string | null = null;
    do {
      const result = world.products.list({
        sort: { field: "price", direction: "desc" },
        limit: 1,
        cursor,
      });
      byPrice.push(...result.rows.map((row) => row.name));
      cursor = result.nextCursor;
    } while (cursor !== null);
    expect(byPrice).toEqual(
      ["Ayran", "Ekmek", "Şişe su", "Işık", "Çay"]
        .slice(0, 3)
        .concat(byPrice.slice(3))
    );
    expect(byPrice.slice(3).sort()).toEqual(["Işık", "Çay"].sort());
    expect(world.products.list().rows.map((row) => row.code)).toEqual([
      "ay-2",
      "ÇA-5",
      "EK-3",
      "ıs-4",
      "SU-1",
    ]);
  });

  test("should stop the count of a searched list at its limit, live rows and the bin alike", () => {
    const world = openRecordWorld();
    const saved = ["A", "B", "C", "D"].map((code) =>
      world.products.save({ code, name: `Süt ${code}` })
    );
    const counted = (query: object) => {
      const { total, isTotalCapped = false } = world.products.list({
        limit: 1,
        countLimit: 2,
        ...query,
      });
      return [total, isTotalCapped];
    };
    expect(counted({ search: "süt" })).toEqual([2, true]);
    expect(counted({ search: "süt", countLimit: 4 })).toEqual([4, false]);
    expect(counted({ search: "süt", limit: 9 })).toEqual([4, false]);
    // Neither searched nor filtered: counted whole.
    expect(counted({})).toEqual([4, false]);
    for (const { id, version } of saved.slice(0, 3))
      world.products.remove({ id, version });
    expect(counted({ search: "süt", deleted: "only" })).toEqual([2, true]);
    expect(counted({ search: "süt" })).toEqual([1, false]);
  });

  test("should search, filter and refuse a stale cursor", () => {
    const world = openRecordWorld();
    const { drinks } = seed(world);
    const names = (query: unknown) =>
      world.products.list(query).rows.map((row) => row.name);
    expect(names({ search: "ŞİŞE" })).toEqual(["Şişe su"]);
    expect(names({ search: "isik" })).toEqual(["Işık"]);
    expect(names({ search: "hizmet" })).toEqual([]);
    expect(names({ search: "service" })).toEqual(["Işık"]);
    expect(names({ search: "100%_" })).toEqual([]);
    world.products.save({
      id: world.products.list({ search: "ekmek" }).rows[0]?.id,
      version: 1,
      phone: "0532 123 45 67",
    });
    for (const search of [
      "0532 123 45 67",
      "+90 532 123 45 67",
      "0090 532 123 45 67",
      "905321234567",
      "+90532",
    ])
      expect(names({ search })).toEqual(["Ekmek"]);
    expect(names({ search: "0212 555 01 02" })).toEqual([]);
    expect(names({ filters: { kind: ["service"] } })).toEqual(["Işık"]);
    expect(names({ filters: { kind: [] } })).toHaveLength(5);
    expect(names({ filters: { active: false } })).toEqual(["Işık"]);
    expect(names({ filters: { active: true, category: [drinks.id] } })).toEqual(
      ["Ayran", "Şişe su"]
    );
    expect(names({ filters: { price: { from: 50000, to: 100000 } } })).toEqual([
      "Ekmek",
    ]);
    expect(names({ filters: { price: { from: null, to: 50000 } } })).toEqual([
      "Şişe su",
    ]);
    expect(names({ filters: { expiry: { from: "2026-11-25" } } })).toEqual([
      "Ayran",
    ]);
    const page = world.products.list({ limit: 1 });
    expect(
      refusal(() =>
        world.products.list({ limit: 1, cursor: page.nextCursor, search: "a" })
      )
    ).toEqual({
      code: "INVALID",
      fields: ["cursor"],
    });
    for (const cursor of [
      "{",
      "null",
      JSON.stringify({
        order: "code:asc",
        query: '["",{},"exclude"]',
        key: [2, null, "x"],
      }),
      JSON.stringify({
        order: "code:asc",
        query: '["",{},"exclude"]',
        key: [0, {}, "x"],
      }),
      JSON.stringify({
        order: "code:asc",
        query: '["",{},"exclude"]',
        key: [0, "a", 1],
      }),
      JSON.stringify({
        order: "code:asc",
        query: '["",{},"exclude"]',
        key: [0, "a"],
      }),
      JSON.stringify({ order: "code:asc", query: '["",{},"exclude"]' }),
    ])
      expect(refusal(() => world.products.list({ cursor }))).toEqual({
        code: "INVALID",
        fields: ["cursor"],
      });
    expect(refusal(() => world.products.list({ limit: 0 }))).toEqual({
      code: "INVALID",
      fields: ["limit"],
    });
  });

  test("should ignore a search on a record without searched fields", () => {
    const world = openRecordWorld();
    world.categories.save({ name: "İçecek" });
    const unsearched = createRecordRepository(
      world.context,
      defineRecord({
        ...CATEGORY,
        fields: {
          name: { ...CATEGORY.fields.name, search: false },
          code: { ...CATEGORY.fields.code, search: false },
        },
      } as RecordDefinition),
      { prefix: PREFIX }
    );
    expect(world.categories.list({ search: "zzz" }).rows).toHaveLength(0);
    expect(unsearched.list({ search: "zzz" }).rows).toHaveLength(1);
  });
});

describe("createRecordRepository: bulk actions", () => {
  test("should update and remove many in one undo step, skipping what is refused", () => {
    const world = openRecordWorld();
    const { rows } = seed(world);
    const [su, ayran, ekmek, isik] = rows as [
      (typeof rows)[0],
      (typeof rows)[0],
      (typeof rows)[0],
      (typeof rows)[0],
    ];
    const report = world.products.bulkUpdate({
      items: [
        { id: su.id, version: 1 },
        { id: ayran.id, version: 9 },
        { id: isik.id, version: 1 },
        { id: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71", version: 1 },
      ],
      patch: { stock: 20000 },
    });
    expect(report.changed).toBe(1);
    expect(report.skipped.map((item) => item.code)).toEqual([
      "VERSION_CONFLICT",
      "INVALID",
      "NOT_FOUND",
    ]);
    expect(world.undo.peek()?.label).toBe("4 kayıt toplu güncellendi");
    expect(
      refusal(() =>
        world.products.bulkUpdate({
          items: [{ id: su.id, version: 2 }],
          patch: { name: "X" },
        })
      )
    ).toEqual({
      code: "INVALID",
      fields: ["name"],
    });
    expect(
      refusal(() =>
        world.products.bulkUpdate({
          items: [{ id: su.id, version: 2 }],
          patch: {},
        })
      )
    ).toEqual({
      code: "INVALID",
      fields: ["patch"],
    });
    const removed = world.products.bulkRemove({
      items: [
        { id: su.id, version: 2 },
        { id: ekmek.id, version: 1 },
      ],
    });
    expect(removed).toEqual({ ok: true, changed: 2, skipped: [] });
    expect(world.undo.peek()?.label).toBe("2 kayıt toplu silindi");
    world.undo.undo();
    expect(world.products.list().total).toBe(5);
  });

  test("should refuse a bulk removal the record does not declare", () => {
    const world = openRecordWorld();
    const category = world.categories.save({ name: "A" });
    expect(
      refusal(() =>
        world.categories.bulkRemove({
          items: [{ id: category.id, version: 1 }],
        })
      )
    ).toEqual({
      code: "INVALID",
      fields: ["items"],
    });
  });

  test("should let a fault through a bulk action", () => {
    const world = openRecordWorld();
    const product = world.products.save({ code: "A", name: "Ayran" });
    const off = world.context.events.on("test.product.saved", () => {
      throw new Error("disk");
    });
    expect(() =>
      world.products.bulkUpdate({
        items: [{ id: product.id, version: 1 }],
        patch: { price: 1 },
      })
    ).toThrow("disk");
    off();
    expect(world.products.get(product.id).price).toBeNull();
  });
});

describe("createRecordRepository: a hook's question", () => {
  const ask = (world: ReturnType<typeof openRecordWorld>, seen: unknown[]) =>
    world.context.events.on("test.product.saved", (event) => {
      const { accept = [] } = event as unknown as { accept?: string[] };
      seen.push(accept);
      if (!accept.includes("no_price"))
        throw new EngineError(
          "Fiyatı yok. Yine de kaydedilsin mi?",
          "BLOCKED",
          {
            details: { accept: "no_price" },
          }
        );
    });

  test("should give the hook the yes, on a new record and a changed one", () => {
    const world = openRecordWorld({ asks: true });
    const seen: unknown[] = [];
    ask(world, seen);
    const input = { code: "A", name: "Ayran" };
    expect(() => world.products.save(input)).toThrow("Yine de");
    const row = world.products.save({ ...input, accept: ["no_price"] });
    expect(row).not.toHaveProperty("accept");
    world.products.save({
      id: row.id,
      version: row.version,
      name: "Ayran 1 L",
      accept: ["no_price"],
    });
    expect(seen).toEqual([[], ["no_price"], ["no_price"]]);
  });

  test("should refuse a yes nobody reads instead of dropping it", () => {
    const world = openRecordWorld();
    expect(() =>
      world.products.save({ code: "A", name: "Ayran", accept: ["no_price"] })
    ).toThrow(ENGINE_KIT_TEXTS.acceptUnread);
    expect(world.products.list().rows).toEqual([]);
  });
});

describe("createRecordRepository: export and print", () => {
  test("should export the rows as a spreadsheet's, numbers as real numbers", () => {
    const world = openRecordWorld();
    const { drinks } = seed(world);
    world.products.save({
      code: "ZZ",
      name: "Zeytin",
      amount: 123456,
      shelf: 12,
      checked_at: "2026-11-14T09:30:00.000Z",
      category_id: drinks.id,
    });
    const table = world.products.exportTable({ search: "zeytin" });
    expect(table.name).toBe("Ürünler");
    expect(table.columns.map((column) => column.kind)).toEqual([
      "text",
      "text",
      "text",
      "number",
      "money",
      "integer",
      "text",
      "text",
      "date",
      "datetime",
    ]);
    expect(table.columns[1]?.header).toBe("Ürün");
    expect(table.rows).toEqual([
      [
        "ZZ",
        "Zeytin",
        "İçecek",
        null,
        1234.56,
        12,
        "Evet",
        "Mal",
        null,
        new Date("2026-11-14T12:30:00Z"),
      ],
    ]);
    expect(world.products.exportTable().rows).toHaveLength(6);
    expect(
      world.categories.exportTable().columns.map((column) => column.header)
    ).toEqual(["Ad", "Kod"]);
  });

  test("should refuse a list longer than its most rows, exported or printed, and cut neither", () => {
    const fits = openRecordWorld({ maxRows: 6 });
    seed(fits);
    const total = fits.products.exportTable().rows.length;
    const world = openRecordWorld({ maxRows: total - 1 });
    seed(world);
    const words = `Tek seferde en çok ${String(total - 1)} kayıt alınabilir.`;
    expect(() => world.products.exportTable()).toThrow(words);
    expect(() =>
      world.products.print({ kind: "list", query: {} } as never)
    ).toThrow(words);
    expect(world.products.exportTable({ search: "ayran" }).rows).not.toEqual(
      []
    );
  });

  test("should name a term key as it is without a text function, and keep a time zone", () => {
    const world = openRecordWorld({ text: false });
    world.products.save({
      code: "A",
      name: "Ayran",
      checked_at: "2026-11-14T09:30:00.000Z",
    });
    const table = world.products.exportTable();
    expect(table.name).toBe("product.plural");
    expect(table.columns[1]?.header).toBe("product");
  });

  test("should give a list, a detail and labels to print, as declared", () => {
    const world = openRecordWorld();
    const { rows } = seed(world);
    const list = world.products.print({
      kind: "list",
      query: { search: "su" },
    });
    expect(list).toMatchObject({ kind: "list", template: null });
    expect(list.rows.map((row) => row.name)).toEqual(["Şişe su"]);
    const detail = world.products.print({
      kind: "detail",
      id: (rows[0] as { id: string }).id,
    });
    expect(detail.template).toBe("urun-karti");
    expect(detail.fields).toContain("owner_tckn");
    const labels = world.products.print({
      kind: "label",
      ids: rows.slice(0, 2).map((row) => row.id),
    });
    expect(labels).toMatchObject({
      template: "raf-etiketi",
      fields: ["code", "name", "price"],
    });
    expect(labels.rows).toHaveLength(2);
    const category = world.categories.save({ name: "A" });
    for (const request of [
      { kind: "list" } as const,
      { kind: "detail", id: category.id } as const,
      { kind: "label", ids: [category.id] } as const,
    ])
      expect(refusal(() => world.categories.print(request))).toEqual({
        code: "INVALID",
        fields: ["kind"],
      });
  });
});

describe("createRecordRepository: sample data", () => {
  test("should seed sample rows marked, with another record's sample ids", () => {
    const world = openRecordWorld();
    seedSampleData(world.context.data, [
      world.categories.sampleSeeder,
      world.products.sampleSeeder,
    ]);
    expect(countSamples(world.db.raw)).toEqual({
      [`${PREFIX}category`]: 1,
      [`${PREFIX}product`]: 1,
    });
    const [product] = world.products.list().rows;
    const [category] = world.categories.list().rows;
    expect(product?.category_id).toBe(category?.id);
    expect(category?.code).toBe("K001");
    removeSampleData(world.context.data, moduleTables([RECORD_MODULE]));
    expect(world.products.list().total).toBe(0);
  });

  test("should seed nothing without samples and refuse a sample its fields refuse", () => {
    const world = openRecordWorld();
    const repository = (sample: (typeof CATEGORY)["sample"]) =>
      createRecordRepository(
        world.context,
        defineRecord({ ...CATEGORY, sample }),
        { prefix: PREFIX }
      );
    seedSampleData(world.context.data, [repository(undefined).sampleSeeder]);
    expect(countSamples(world.db.raw)).toEqual({});
    // A record whose sample breaks its own fields is a mistake of the engine, not of the user.
    expect(() =>
      seedSampleData(world.context.data, [
        repository(() => [{ name: "" }]).sampleSeeder,
      ])
    ).toThrow(TypeError);
    expect(() =>
      seedSampleData(world.context.data, [
        repository(() => [
          { id: "019a8c2e-0000-7000-8000-000000000000", version: 1, name: "A" },
        ]).sampleSeeder,
      ])
    ).toThrow(TypeError);
  });
});

describe("createRecordRepository: errors", () => {
  test("should be EngineErrors that cross IPC", () => {
    const world = openRecordWorld();
    try {
      world.products.get("0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71");
    } catch (error) {
      expect(error).toBeInstanceOf(EngineError);
    }
  });
});
