import { DatabaseSync } from "node:sqlite";

import { watchScans } from "@handijitcom/engine-kit/testing";
import { describe, expect, it, onTestFinished } from "vitest";

const openShop = () => {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => {
    db.close();
  });
  db.exec(
    `CREATE TABLE sale (id INTEGER PRIMARY KEY, day TEXT, contact INTEGER, note TEXT);
     CREATE TABLE contact (id INTEGER PRIMARY KEY, name TEXT);
     CREATE TABLE till (id INTEGER PRIMARY KEY, name TEXT);
     CREATE INDEX sale_day_idx ON sale (day)`
  );
  return { db, watch: watchScans(db, ["sale", "contact"]) };
};

describe("watchScans", () => {
  it("names each query that reads a whole watched table, once", () => {
    const { db, watch } = openShop();
    const late = "SELECT s.id\n  FROM sale AS s WHERE s.note = ?";
    db.prepare(late).all("x");
    db.prepare(late).all("y");
    db.prepare("UPDATE sale SET note = '' WHERE contact = ?").run(1);
    db.prepare(`SELECT * FROM "contact" c WHERE c.name = ?`).all("x");
    expect(watch.findings()).toEqual([
      "sale: SELECT s.id FROM sale AS s WHERE s.note = ?",
      "sale: UPDATE sale SET note = '' WHERE contact = ?",
      `contact: SELECT * FROM "contact" c WHERE c.name = ?`,
    ]);
  });

  it("leaves an index, a small table, a new row and a query's own rows alone", () => {
    const { db, watch } = openShop();
    db.exec(
      "CREATE TABLE copy (id INTEGER PRIMARY KEY, of_sale REFERENCES sale (id))"
    );
    db.prepare("INSERT INTO sale (id) VALUES (?)").run(1);
    db.prepare("SELECT * FROM sale WHERE day = ?").all("2026-12-24");
    db.prepare("SELECT * FROM sale ORDER BY day LIMIT 50").all();
    db.prepare("SELECT * FROM sale WHERE id = ?").get(1);
    db.prepare("SELECT * FROM till t JOIN sale s ON s.id = t.id").all();
    db.prepare("PRAGMA user_version").get();
    db.prepare(
      "WITH day_sale AS MATERIALIZED (SELECT id FROM sale WHERE day = ?) SELECT * FROM day_sale d"
    ).all("2026-12-24");
    expect(watch.findings()).toEqual([]);
  });

  it("answers the statement it was asked for", () => {
    const { db } = openShop();
    db.prepare("INSERT INTO sale (note) VALUES (?)").run("x");
    expect(db.prepare("SELECT note FROM sale").all()).toEqual([{ note: "x" }]);
    expect(() => db.prepare("SELECT * FROM yok")).toThrow("no such table");
  });
});
