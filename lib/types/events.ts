/**
 * An event a package raises inside its write's transaction: `type` is
 * `<package short name>.<what happened>` (`commercialdocument.kesinlesti`), or with the
 * record between them (`product.product.saved`, `stock.movement.posted`); the rest
 * is the package's own payload. Domain packages hand theirs to an `onEvent` option.
 */
type EngineEvent = { readonly type: string };

/** A hook on one event type; it writes in the emitter's transaction, and a throw undoes both. */
type EventHandler<E extends EngineEvent> = (event: E) => void;

/** The engine's in-transaction hooks (`createEventBus`). */
type EventBus<E extends EngineEvent = EngineEvent> = {
  /** Hooks `handler` on events of `type`; answers the function that unhooks it. */
  readonly on: <T extends E["type"]>(
    type: T,
    handler: EventHandler<Extract<E, { readonly type: T }>>
  ) => () => void;
  /**
   * Runs every hook of the event's type, in the order they were hooked, inside the current
   * transaction. Passable as a domain package's `onEvent` as it is.
   */
  readonly emit: (event: E) => void;
  /** How many hooks an event type has. */
  readonly count: (type: E["type"]) => number;
};

export type { EngineEvent, EventBus, EventHandler };
