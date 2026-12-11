import { ServiceError, serviceErrorFrom } from "@handijitcom/data";
import { describe, expect, test, vi } from "vitest";

import { createEventBus, EngineError, isEngineError } from "../../lib/index";

type Saved = { readonly type: "product.product.saved"; readonly id: string };
type Posted = { readonly type: "stock.movement.posted"; readonly qty: number };

describe("EngineError", () => {
  test("should be a ServiceError with its code, fields and details", () => {
    const error = new EngineError("Olmaz", "CONFLICT", {
      fields: [{ field: "code", message: "Var" }],
      details: { id: "x" },
    });
    expect(error).toBeInstanceOf(ServiceError);
    expect(error).toMatchObject({
      name: "EngineError",
      code: "CONFLICT",
      message: "Olmaz",
      fields: [{ field: "code", message: "Var" }],
      details: { id: "x" },
    });
    expect(new EngineError("Yok", "NOT_FOUND").fields).toEqual([]);
  });

  test("should be recognised, also when rebuilt after a process boundary", () => {
    const error = new EngineError("Olmaz", "INVALID");
    expect(isEngineError(error)).toBe(true);
    const rebuilt = serviceErrorFrom({
      name: "EngineError",
      code: "INVALID",
      message: "Olmaz",
      fields: [],
      details: {},
    });
    expect(isEngineError(rebuilt)).toBe(true);
    expect(isEngineError(new ServiceError("x", "INVALID"))).toBe(false);
    expect(isEngineError(new Error("x"))).toBe(false);
    expect(isEngineError(null)).toBe(false);
  });
});

describe("createEventBus", () => {
  test("should run each hook of the type in order, inside the transaction", () => {
    let open = true;
    const bus = createEventBus<Saved | Posted>({ inTransaction: () => open });
    const seen: string[] = [];
    const first = bus.on("product.product.saved", (event) =>
      seen.push(`1:${event.id}`)
    );
    bus.on("product.product.saved", (event) => seen.push(`2:${event.id}`));
    bus.on("stock.movement.posted", (event) =>
      seen.push(`qty:${String(event.qty)}`)
    );
    expect(bus.count("product.product.saved")).toBe(2);
    bus.emit({ type: "product.product.saved", id: "a" });
    bus.emit({ type: "stock.movement.posted", qty: 3 });
    first();
    first();
    bus.emit({ type: "product.product.saved", id: "b" });
    expect(seen).toEqual(["1:a", "2:a", "qty:3", "2:b"]);
    expect(bus.count("product.product.saved")).toBe(1);
    open = false;
    expect(() => bus.emit({ type: "product.product.saved", id: "c" })).toThrow(
      'emit: "product.product.saved" was raised outside a transaction'
    );
  });

  test("should forget a type whose last hook is unhooked and keep a running emit's hooks", () => {
    const bus = createEventBus({ inTransaction: () => true });
    const late = vi.fn();
    const off = bus.on("a.b", () => {
      off();
      bus.on("a.b", late);
    });
    bus.emit({ type: "a.b" });
    expect(late).not.toHaveBeenCalled();
    bus.emit({ type: "a.b" });
    expect(late).toHaveBeenCalledTimes(1);
    expect(bus.count("a.b")).toBe(1);
    const only = createEventBus({ inTransaction: () => true });
    only.on("x.y", () => {})();
    expect(only.count("x.y")).toBe(0);
    only.emit({ type: "x.y" });
  });

  test("should refuse a malformed type, a hook that is not a function and an event that is not one", () => {
    const bus = createEventBus({ inTransaction: () => true });
    for (const type of ["product", "Product.saved", "a.b.c.d", "1a.b", 5]) {
      expect(() => bus.on(type as string, () => {})).toThrow(TypeError);
    }
    expect(() => bus.on("a.b", null as never)).toThrow(
      'on: the hook of "a.b" must be a function'
    );
    expect(() => bus.emit(null as never)).toThrow(/^emit: an event type/);
    expect(() => bus.emit({} as never)).toThrow(/received undefined/);
  });

  test("should stop hooks that raise each other in a cycle, at the depth given or 8", () => {
    for (const [maxDepth, expected] of [
      [3, 3],
      [undefined, 8],
      [0, 8],
      [2.5, 8],
    ] as const) {
      const bus = createEventBus({
        inTransaction: () => true,
        ...(maxDepth === undefined ? {} : { maxDepth }),
      });
      let calls = 0;
      bus.on("a.ping", () => {
        calls += 1;
        bus.emit({ type: "a.ping" });
      });
      expect(() => bus.emit({ type: "a.ping" })).toThrow(
        `emit: "a.ping" was raised ${String(expected)} hooks deep`
      );
      expect(calls).toBe(expected);
      // The depth unwinds after the throw: a fresh emit starts from the top again.
      calls = 0;
      expect(() => bus.emit({ type: "a.ping" })).toThrow(TypeError);
      expect(calls).toBe(expected);
    }
  });
});
