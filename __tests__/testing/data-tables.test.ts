import { DatabaseSync } from "node:sqlite";

import { expect, test } from "vitest";

import { dataTables } from "../../lib/testing";

test("should name the tables that keep rows, and no index's own", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    `CREATE TABLE shop_sale (id INTEGER PRIMARY KEY AUTOINCREMENT);
     CREATE TABLE shop_customer (id TEXT PRIMARY KEY) WITHOUT ROWID;
     CREATE VIRTUAL TABLE shop_customer_fts USING fts5(name);
     CREATE VIEW shop_view AS SELECT 1;`
  );
  expect(dataTables(db)).toEqual(["shop_customer", "shop_sale"]);
  db.close();
});
