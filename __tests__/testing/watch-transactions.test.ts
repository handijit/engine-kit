import { DatabaseSync } from "node:sqlite";

import { savepointTransaction } from "@handijitcom/data/sqlite";
import { watchTransactions } from "@handijitcom/engine-kit/testing";
import { describe, expect, it, onTestFinished } from "vitest";

const openShop = () => {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => {
    db.close();
  });
  db.exec(
    "CREATE TABLE sale (id INTEGER PRIMARY KEY, note TEXT); CREATE TABLE print (id INTEGER PRIMARY KEY)"
  );
  const watch = watchTransactions(db);
  const transaction = savepointTransaction(db);
  const sell = (): void => {
    db.prepare("INSERT INTO sale (note) VALUES ('x')").run();
  };
  const print = (): void => {
    db.prepare("INSERT INTO print DEFAULT VALUES").run();
  };
  return { db, sell, print, transaction, measure: watch.measure };
};

describe("watchTransactions", () => {
  it("lets an operation write in one transaction and read in none", () => {
    const { db, measure, print, sell, transaction } = openShop();
    const both = () =>
      transaction(() => {
        transaction(sell);
        transaction(print);
        return "sold";
      });
    expect(measure("sell", both)).toBe("sold");
    expect(measure("sell", both)).toBe("sold");
    expect(
      measure("list", () => {
        transaction(() => undefined);
        return db.prepare("SELECT * FROM sale").all().length;
      })
    ).toBe(2);
  });

  it("names the tables written outside a transaction", () => {
    const { db, measure, print, sell, transaction } = openShop();
    expect(() => {
      measure("sell", () => {
        transaction(sell);
        db.prepare("UPDATE sale SET note = 'y'").run();
        db.exec("DELETE FROM sale");
        print();
      });
    }).toThrow("sell writes outside a transaction: sale, print");
  });

  it("does not count what was rolled back", () => {
    const { db, measure, sell, transaction } = openShop();
    measure("import", () => {
      expect(() =>
        transaction(() => {
          sell();
          throw new Error("dry run");
        })
      ).toThrow("dry run");
      transaction(sell);
    });
    expect(db.prepare("SELECT * FROM sale").all()).toHaveLength(1);
  });

  it("finds an operation that writes in two transactions", () => {
    const { measure, print, sell, transaction } = openShop();
    expect(() => {
      measure("sell", () => {
        transaction(sell);
        transaction(print);
      });
    }).toThrow("sell writes in 2 transactions");
    // The next operation is counted anew.
    measure("sell", () => {
      transaction(sell);
    });
  });
});
