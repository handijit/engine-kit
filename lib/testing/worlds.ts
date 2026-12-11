import { createRandom } from "./create-random";

/** One step of a random world: the operation to try and the random numbers it draws from. */
type WorldStep = { readonly op: string; readonly draws: readonly number[] };

/** How a world ended: the first broken promise and the step it broke at, or none (`at: -1`). */
type WorldResult = { readonly at: number; readonly violation: string | null };

/** A promise the engine keeps after every step; `check` answers what breaks it (none: kept). */
type Invariant<World> = {
  readonly name: string;
  readonly check: (
    world: World
  ) => readonly string[] | string | null | undefined;
};

/** Options of `generateSteps`. */
type GenerateStepsOptions = {
  seed: number;
  length: number;
  /** The operations to draw from; one listed twice is drawn twice as often. */
  ops: readonly string[];
  /** How many random numbers each step carries. Default 24. */
  draws?: number;
};

/** Options of `runWorld`. */
type RunWorldOptions<World> = {
  steps: readonly WorldStep[];
  /** Builds a fresh world (an engine over an empty database). */
  setup: () => World;
  /** Runs one step; what it answers is logged. A throw is a broken promise (`threw …`). */
  exec: (world: World, step: WorldStep, index: number) => unknown;
  /** The promises checked after every step. */
  invariants: readonly Invariant<World>[];
  /** Closes the world, whatever happened. */
  teardown?: (world: World) => void;
  /** Receives a line per step: its number, operation and answer. */
  log?: (line: string) => void;
};

/** Options of `checkWorlds`. */
type CheckWorldsOptions = {
  seeds: readonly number[];
  length: number;
  ops: readonly string[];
  draws?: number;
  /** Runs one world over its steps (`runWorld` with the engine's setup), with a log for the replay. */
  run: (
    steps: readonly WorldStep[],
    log?: (line: string) => void
  ) => WorldResult;
};

const DEFAULT_DRAWS = 24;
const MAX_TEXT = 300;
const MAX_ANSWER = 200;

/** The steps of a world: the same seed and options always give the same steps. */
const generateSteps = ({
  seed,
  length,
  ops,
  draws = DEFAULT_DRAWS,
}: GenerateStepsOptions): WorldStep[] => {
  if (!Array.isArray(ops) || ops.length === 0) {
    throw new TypeError("generateSteps: name at least one operation");
  }
  if (!Number.isInteger(length) || length < 0) {
    throw new TypeError(
      `generateSteps: length must be a count, received ${String(length)}`
    );
  }
  const width = Number.isInteger(draws) && draws >= 0 ? draws : DEFAULT_DRAWS;
  const next = createRandom(seed);
  return Array.from({ length }, () => ({
    op: ops[Math.floor(next() * ops.length)] as string,
    draws: Array.from({ length: width }, () => next()),
  }));
};

/** Every problem of every invariant, each as `<name>: <problem>`. */
const checkInvariants = <World>(
  invariants: readonly Invariant<World>[],
  world: World
): string[] =>
  invariants.flatMap(({ name, check }) => {
    const found = check(world);
    const problems =
      found === null || found === undefined
        ? []
        : typeof found === "string"
          ? [found]
          : found;
    return problems.map((problem) => `${name}: ${problem}`);
  });

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Builds a world, runs the steps and checks every invariant after each one; answers the first
 * broken promise with its step (the ledger-world pattern of Stok Takip Programı's tests).
 */
const runWorld = <World>({
  steps,
  setup,
  exec,
  invariants,
  teardown,
  log,
}: RunWorldOptions<World>): WorldResult => {
  const world = setup();
  try {
    for (const [index, step] of steps.entries()) {
      let answer: unknown;
      try {
        answer = exec(world, step, index);
      } catch (error) {
        return {
          at: index,
          violation: `threw ${messageOf(error)}`.slice(0, MAX_TEXT),
        };
      }
      log?.(
        `${String(index)} ${step.op} → ${String(JSON.stringify(answer) ?? "").slice(0, MAX_ANSWER)}`
      );
      const broken = checkInvariants(invariants, world);
      if (broken.length > 0)
        return { at: index, violation: broken.join(" | ") };
    }
    return { at: -1, violation: null };
  } finally {
    teardown?.(world);
  }
};

/** The kind of a broken promise, to tell whether a shorter world breaks the same one. */
const violationKind = (violation: string | null): string | null => {
  if (violation === null) return null;
  if (violation.startsWith("threw")) return violation.slice(0, 40);
  const colon = violation.indexOf(":");
  return colon < 0 ? violation : violation.slice(0, colon);
};

/**
 * The shortest world found that still breaks the same promise (delta debugging: drop one step
 * at a time while the kind of the violation stays).
 */
const shrinkSteps = (
  steps: readonly WorldStep[],
  run: (steps: readonly WorldStep[]) => WorldResult
): WorldStep[] => {
  const first = run(steps);
  if (first.violation === null) return [...steps];
  const kind = violationKind(first.violation);
  let current = steps.slice(0, first.at + 1);
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < current.length; i++) {
      const candidate = current.filter((_, k) => k !== i);
      const result = run(candidate);
      if (
        result.violation !== null &&
        violationKind(result.violation) === kind
      ) {
        current = candidate.slice(0, result.at + 1);
        changed = true;
        break;
      }
    }
  }
  return current;
};

/**
 * Runs a world per seed; for each broken one, shrinks it and replays the shortest with its log.
 * Answers one report per failure (empty when every promise held), for `expect(…).toEqual([])`.
 */
const checkWorlds = ({
  seeds,
  length,
  ops,
  draws,
  run,
}: CheckWorldsOptions): string[] =>
  seeds.flatMap((seed) => {
    const steps = generateSteps({
      seed,
      length,
      ops,
      ...(draws === undefined ? {} : { draws }),
    });
    const result = run(steps);
    if (result.violation === null) return [];
    const minimal = shrinkSteps(steps, (candidate) => run(candidate));
    const lines: string[] = [];
    const again = run(minimal, (line) => lines.push(line));
    return [
      `seed ${String(seed)} (${String(violationKind(result.violation))}, step ${String(result.at)}): ${String(again.violation)}\n${lines.join("\n")}`,
    ];
  });

export type {
  CheckWorldsOptions,
  GenerateStepsOptions,
  Invariant,
  RunWorldOptions,
  WorldResult,
  WorldStep,
};
export {
  checkInvariants,
  checkWorlds,
  generateSteps,
  runWorld,
  shrinkSteps,
  violationKind,
};
