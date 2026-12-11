import { DatabaseSync } from "node:sqlite";

import { savepointTransaction } from "@handijitcom/data/sqlite";
import { describe, expect, test, vi } from "vitest";

import {
  checkInvariants,
  checkWorlds,
  createRandom,
  createTransactionAudit,
  generateSteps,
  runWorld,
  shrinkSteps,
  violationKind,
} from "../../lib/testing";
import type { Invariant, WorldStep } from "../../lib/testing";

describe("createRandom", () => {
  test("should give the same sequence in [0, 1) for the same seed", () => {
    const first = createRandom(42);
    const again = createRandom(42);
    const values = Array.from({ length: 1000 }, () => first());
    expect(values).toEqual(Array.from({ length: 1000 }, () => again()));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(createRandom(42)()).toBe(0.6011037519201636);
    expect(createRandom(42.9)()).toBe(createRandom(42)());
    expect(createRandom(-1)()).toBe(createRandom(2 ** 32 - 1)());
    expect(new Set(values).size).toBe(1000);
  });

  test("should refuse a seed that is not a number", () => {
    for (const seed of [Number.NaN, Infinity, "1" as never]) {
      expect(() => createRandom(seed)).toThrow(
        /^createRandom: the seed must be a number/
      );
    }
  });
});

/** A counter world: `inc` and `dec` move it, `boom` throws when the world is built to. */
const counterWorld = (limit: number, throws = false) => {
  const teardown = vi.fn();
  const run = (steps: readonly WorldStep[], log?: (line: string) => void) =>
    runWorld({
      steps,
      setup: () => ({ n: 0 }),
      exec: (world, step) => {
        if (step.op === "boom" && throws) throw new Error("kaboom");
        if (step.op === "odd") throw "odd";
        world.n += step.op === "inc" ? 1 : step.op === "dec" ? -1 : 0;
        return step.op === "quiet" ? undefined : world.n;
      },
      invariants: [
        {
          name: "small",
          check: (world) => (world.n > limit ? `n=${String(world.n)}` : null),
        },
        {
          name: "low",
          check: (world) =>
            world.n < -limit ? [`n=${String(world.n)}`, "too low"] : undefined,
        },
      ],
      teardown,
      ...(log === undefined ? {} : { log }),
    });
  return { run, teardown };
};
const steps = (...ops: string[]): WorldStep[] =>
  ops.map((op) => ({ op, draws: [] }));

describe("random worlds", () => {
  test("should generate the same steps for the same seed and options", () => {
    const options = { seed: 7, length: 50, ops: ["a", "b", "b"] };
    const made = generateSteps(options);
    expect(made).toEqual(generateSteps(options));
    expect(made).toHaveLength(50);
    expect(made[0]?.draws).toHaveLength(24);
    expect(new Set(made.map((step) => step.op))).toEqual(new Set(["a", "b"]));
    expect(generateSteps({ ...options, draws: 2 })[0]?.draws).toHaveLength(2);
    expect(generateSteps({ ...options, draws: -1 })[0]?.draws).toHaveLength(24);
    expect(generateSteps({ ...options, draws: 0 })[0]?.draws).toEqual([]);
    expect(generateSteps({ ...options, length: 0 })).toEqual([]);
    expect(() => generateSteps({ ...options, ops: [] })).toThrow(
      "generateSteps: name at least one operation"
    );
    expect(() => generateSteps({ ...options, length: 2.5 })).toThrow(
      "generateSteps: length must be a count, received 2.5"
    );
  });

  test("should check every invariant, naming each problem", () => {
    const invariants: Invariant<number>[] = [
      { name: "a", check: (n) => (n > 1 ? "big" : null) },
      { name: "b", check: (n) => (n > 2 ? ["huge", "enormous"] : []) },
    ];
    expect(checkInvariants(invariants, 3)).toEqual([
      "a: big",
      "b: huge",
      "b: enormous",
    ]);
    expect(checkInvariants(invariants, 0)).toEqual([]);
  });

  test("should run a world until a promise breaks, log each step and close it", () => {
    const { run, teardown } = counterWorld(2);
    const lines: string[] = [];
    expect(
      run(steps("inc", "quiet", "inc", "inc", "inc"), (line) =>
        lines.push(line)
      )
    ).toEqual({ at: 3, violation: "small: n=3" });
    expect(lines).toEqual([
      "0 inc → 1",
      "1 quiet → ",
      "2 inc → 2",
      "3 inc → 3",
    ]);
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(run(steps("dec", "dec", "dec"))).toEqual({
      at: 2,
      violation: "low: n=-3 | low: too low",
    });
    expect(run(steps("inc", "dec"))).toEqual({ at: -1, violation: null });
    expect(counterWorld(2, true).run(steps("inc", "boom"))).toEqual({
      at: 1,
      violation: "threw kaboom",
    });
    expect(run(steps("odd"))).toEqual({ at: 0, violation: "threw odd" });
    expect(teardown).toHaveBeenCalledTimes(4);
    const long = runWorld({
      steps: steps("x"),
      setup: () => 0,
      exec: () => {
        throw new Error("e".repeat(400));
      },
      invariants: [],
    });
    expect(long.violation).toHaveLength(300);
  });

  test("should tell the kind of a broken promise", () => {
    expect(violationKind(null)).toBeNull();
    expect(violationKind(`threw ${"x".repeat(60)}`)).toBe(
      `threw ${"x".repeat(34)}`
    );
    expect(violationKind("small: n=3 | low: x")).toBe("small");
    expect(violationKind("no colon")).toBe("no colon");
  });

  test("should shrink a broken world to the shortest that breaks the same promise", () => {
    const { run } = counterWorld(1);
    const shrunk = shrinkSteps(
      steps("dec", "inc", "quiet", "inc", "dec", "inc", "inc"),
      run
    );
    expect(shrunk.map((step) => step.op)).toEqual(["inc", "inc"]);
    const unbroken = steps("inc", "dec");
    expect(shrinkSteps(unbroken, run)).toEqual(unbroken);
    // A shorter world that breaks another promise is not taken.
    const other = counterWorld(1, true).run;
    expect(
      shrinkSteps(steps("inc", "inc", "boom"), other).map((step) => step.op)
    ).toEqual(["inc", "inc"]);
    expect(
      shrinkSteps(steps("inc", "boom", "inc", "inc"), other).map(
        (step) => step.op
      )
    ).toEqual(["boom"]);
  });

  test("should report each broken seed with its shortest world and its log", () => {
    const { run } = counterWorld(2, true);
    expect(
      checkWorlds({ seeds: [1, 2], length: 0, ops: ["inc"], run })
    ).toEqual([]);
    const reports = checkWorlds({
      seeds: [3],
      length: 20,
      ops: ["inc"],
      draws: 1,
      run,
    });
    expect(reports).toEqual([
      "seed 3 (small, step 2): small: n=3\n0 inc → 1\n1 inc → 2\n2 inc → 3",
    ]);
  });
});

describe("createTransactionAudit", () => {
  test("should find a write outside a transaction and a second outermost transaction", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE t (n INTEGER)");
    const audit = createTransactionAudit(db);
    const transaction = audit.transaction(savepointTransaction(db, "audit"));
    const { connection } = audit;
    const insert = connection.prepare("INSERT INTO t (n) VALUES (?)");
    expect(
      audit.measure("good", () =>
        transaction(() => {
          insert.run(1);
          transaction(() => insert.run(2));
          return connection.prepare("SELECT COUNT(*) AS n FROM t").get();
        })
      )
    ).toEqual({ n: 2 });
    audit.measure("outside", () => {
      insert.run(3);
      connection.exec("DELETE FROM t WHERE n = 3");
      connection.prepare("SELECT n FROM t").all();
    });
    audit.measure("twice", () => {
      transaction(() => connection.prepare("UPDATE t SET n = n").all());
      transaction(() => connection.exec("SELECT 1"));
    });
    expect(() =>
      audit.measure("thrown", () => {
        insert.run(4);
        throw new Error("x");
      })
    ).toThrow("x");
    expect(audit.findings).toEqual([
      "outside: outside=2 top=0",
      "twice: outside=0 top=2",
      "thrown: outside=1 top=0",
    ]);
    db.close();
  });
});
