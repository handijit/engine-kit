import type { EngineEvent, EventBus, EventHandler } from "../../types/events";

/** Options of `createEventBus`. */
type EventBusOptions = {
  /**
   * Whether a transaction is open now. A hook writes in the emitter's transaction, so an event
   * raised outside one is a mistake (`TypeError`). The engine context passes its own.
   */
  inTransaction: () => boolean;
  /** How deep hooks may raise events from hooks before it is taken for a cycle. Default 8. */
  maxDepth?: number;
};

// `<package>.<event>` or `<package>.<entity>.<event>`: the product card's and the ledger's events
// name the record too (`product.product.saving`, `stock.movement.posted`; stock extraction §5).
const EVENT_TYPE = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*){1,2}$/;
const DEFAULT_MAX_DEPTH = 8;

const assertType = (caller: string, type: unknown): void => {
  if (typeof type !== "string" || !EVENT_TYPE.test(type)) {
    throw new TypeError(
      `${caller}: an event type is "<package>.<event>" or "<package>.<entity>.<event>" in lower case (like "commercialdocument.kesinlesti" or "product.product.saved"), received ${JSON.stringify(type)}`
    );
  }
};

/**
 * The same-transaction event hooks of the data contract (§3.2): a package writes another
 * package's rows only through that package's service, called from a hook of an event raised
 * inside the first write's transaction. One hook throwing undoes the whole write.
 */
const createEventBus = <E extends EngineEvent = EngineEvent>({
  inTransaction,
  maxDepth = DEFAULT_MAX_DEPTH,
}: EventBusOptions): EventBus<E> => {
  const limit =
    Number.isInteger(maxDepth) && maxDepth >= 1 ? maxDepth : DEFAULT_MAX_DEPTH;
  const handlers = new Map<string, EventHandler<E>[]>();
  let depth = 0;

  const on = <T extends E["type"]>(
    type: T,
    handler: EventHandler<Extract<E, { readonly type: T }>>
  ): (() => void) => {
    assertType("on", type);
    if (typeof handler !== "function") {
      throw new TypeError(`on: the hook of "${type}" must be a function`);
    }
    const hook = handler as EventHandler<E>;
    // A fresh list on every change, so an emit already running keeps the hooks it started with.
    handlers.set(type, [...(handlers.get(type) ?? []), hook]);
    let isHooked = true;
    return () => {
      if (!isHooked) return;
      isHooked = false;
      // Hooked until now, so its type still has a list.
      const hooks = handlers.get(type) as EventHandler<E>[];
      const rest = hooks.filter((item) => item !== hook);
      if (rest.length === 0) handlers.delete(type);
      else handlers.set(type, rest);
    };
  };

  const emit = (event: E): void => {
    assertType("emit", (event as { type?: unknown } | null)?.type);
    if (!inTransaction()) {
      throw new TypeError(
        `emit: "${event.type}" was raised outside a transaction; its hooks must write in the emitter's transaction`
      );
    }
    if (depth >= limit) {
      throw new TypeError(
        `emit: "${event.type}" was raised ${String(limit)} hooks deep; the hooks raise each other in a cycle`
      );
    }
    const hooks = handlers.get(event.type) ?? [];
    depth += 1;
    try {
      for (const hook of hooks) hook(event);
    } finally {
      depth -= 1;
    }
  };

  const count = (type: E["type"]): number => handlers.get(type)?.length ?? 0;

  return { on, emit, count };
};

export type { EventBusOptions };
export { createEventBus };
