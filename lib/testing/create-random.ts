/**
 * A seeded generator of numbers in [0, 1) (mulberry32): the same seed gives the same sequence
 * on every machine, so a failing random world can be run again exactly.
 */
const createRandom = (seed: number): (() => number) => {
  if (!Number.isFinite(seed)) {
    throw new TypeError(
      `createRandom: the seed must be a number, received ${String(seed)}`
    );
  }
  let state = Math.trunc(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

export { createRandom };
