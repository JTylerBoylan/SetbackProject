/**
 * Small deterministic PRNG (mulberry32). The state is a single uint32 stored in the
 * game state, so games are fully reproducible from a seed — handy for tests and replays.
 */

export interface RngResult<T> {
  value: T;
  rng: number;
}

export function nextRandom(rng: number): RngResult<number> {
  let t = (rng + 0x6d2b79f5) >>> 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, rng: next };
}

/** Integer in [0, n). */
export function randomInt(rng: number, n: number): RngResult<number> {
  const r = nextRandom(rng);
  return { value: Math.floor(r.value * n), rng: r.rng };
}

/** Fisher–Yates shuffle; returns a new array. */
export function shuffle<T>(items: readonly T[], rng: number): RngResult<T[]> {
  const out = [...items];
  let state = rng;
  for (let i = out.length - 1; i > 0; i--) {
    const r = randomInt(state, i + 1);
    state = r.rng;
    const j = r.value;
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return { value: out, rng: state };
}

/** Turn any integer seed into a valid uint32 rng state. */
export function seedRng(seed: number): number {
  return seed >>> 0;
}
