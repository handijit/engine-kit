import { DatabaseSync } from "node:sqlite";

import { expect, it } from "vitest";

import {
  column,
  defineSchema,
  defineSectorSchema,
  defineTables,
} from "../../lib/sqlite";

const SCHEMA = defineSchema("shop_", {
  client: {
    columns: {
      name: column.required,
      name_sort: column.sortText,
      code: column.text,
      code_key: column.key("code"),
      nick: column.optionalText,
      status: column.choice(["open", "closed"], "open"),
      kind: column.choice(["a", "b"]),
      sex: column.optionalChoice(["f", "m"]),
      active: column.flag(true),
      hidden: column.flag(),
      born_on: column.optionalDay,
      joined_on: column.day,
      seen_at: column.optionalInstant,
      made_at: column.instant,
      starts: column.wallTime,
      ends: column.optionalWallTime,
      tags: column.list,
      more: column.object,
      visits: column.whole("$ >= 0", 0),
      floor: column.whole(),
      rank: column.optionalWhole(),
      balance: column.scaled("kurus"),
      limit_amount: column.optionalScaled("kurus"),
      tip: column.amount,
      quantity: column.quantity,
      offset_min: column.signed(),
      fix: column.signed("qty4"),
      low: column.optionalSigned(),
      high: column.optionalSigned("qty4"),
      currency: column.currency,
      owner_id: column.anyId,
      other_id: column.optionalId,
    },
    search: ["name"],
    unique: [["code_key"], ["name", "IFNULL(nick, '')"]],
    index: [["status"]],
    checks: ["kind <> 'a' OR nick IS NOT NULL"],
    raw: ["CREATE INDEX $_vip_idx ON $ (rank) WHERE kind = 'b'"],
  },
  move: {
    class: "ledger",
    columns: {
      client_id: column.ref("shop_client"),
      parent_id: column.optionalRef("shop_client"),
      reversed_by: column.reversedBy,
    },
    uniqueUnreversed: ["client_id"],
  },
  line: { columns: { client_id: column.childOf("shop_client") } },
  stats: {
    class: "derived",
    columns: { client_id: column.ref("shop_client") },
    key: ["client_id"],
  },
});

it("makes the tables and declares them from the same words", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA.sql);
  const named = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE sql IS NOT NULL AND type = ? ORDER BY name"
    )
    .all("table")
    .map((row) => row["name"]);
  expect(named).toEqual([
    "shop_client",
    "shop_line",
    "shop_move",
    "shop_setting",
    "shop_stats",
  ]);
  expect(SCHEMA.tables.map(({ name }) => name).sort()).toEqual(named);
  expect(Object.keys(SCHEMA.table)).toEqual([
    "setting",
    "client",
    "move",
    "line",
    "stats",
  ]);
  for (const { name, columns } of SCHEMA.tables) {
    const kept = db
      .prepare("SELECT name FROM pragma_table_info(?)")
      .all(name)
      .map((row) => row["name"]);
    expect(kept).toEqual(expect.arrayContaining(Object.keys(columns)));
    expect(kept.includes("version")).toBe(name !== "shop_stats");
  }
  expect(SCHEMA.table.client.columns["code_key"]).toMatchObject({
    businessKey: "code",
  });
  expect(SCHEMA.sql).toContain(
    "CREATE UNIQUE INDEX shop_move_u1_idx ON shop_move (client_id) WHERE reversed_by IS NULL AND deleted_at IS NULL;"
  );
  expect(SCHEMA.sql).toContain(
    "CREATE UNIQUE INDEX shop_client_u2_idx ON shop_client (name, IFNULL(nick, '')) WHERE deleted_at IS NULL;"
  );
  expect(SCHEMA.sql).toContain(
    "CREATE INDEX shop_client_vip_idx ON shop_client"
  );
  expect(SCHEMA.sql).toContain("status TEXT NOT NULL DEFAULT 'open' CHECK");
  expect(SCHEMA.sql).toContain("REFERENCES shop_client (id) ON DELETE CASCADE");
});

it("makes a sector's tables under its own prefix, with no settings table", () => {
  const sector = defineSectorSchema("deneme", {
    note: {
      columns: { body: column.required },
      search: ["body"],
      unique: [["body"]],
    },
  });
  const db = new DatabaseSync(":memory:");
  db.exec(sector.sql);
  expect(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
  ).toEqual([{ name: "paket_deneme_note" }]);
  expect(sector.tables).toEqual([sector.table.note]);
  expect(sector.table.note).toMatchObject({
    name: "paket_deneme_note",
    class: "package",
    rule: "main",
  });
  db.close();
});

it("a later step's tables come without the settings table", () => {
  const later = defineTables("shop_", {
    visit: { columns: { client_id: column.ref("shop_client") } },
    seen: {
      class: "derived",
      columns: { client_id: column.anyId },
      key: ["client_id"],
    },
  });
  expect(later.tables.map(({ class: kind, name }) => [name, kind])).toEqual([
    ["shop_visit", "main"],
    ["shop_seen", "derived"],
  ]);
  expect(later.sql).not.toContain("shop_setting");
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA.sql);
  db.exec(later.sql);
  expect(
    db
      .prepare("SELECT COUNT(*) AS n FROM pragma_table_info('shop_visit')")
      .get()
  ).toEqual({ n: 6 });
});
