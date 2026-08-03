/**
 * Seeded, serialisable PRNG.
 *
 * Every random decision in the simulation goes through one of these so that a
 * save file replays identically — offline catch-up in particular has to produce
 * the same loot whether it runs in one big chunk or many small ones.
 */
export class Rng {
  private s: number;

  constructor(seed: number = 0x2f6e2b1) {
    // Force to uint32 and avoid the degenerate all-zero state.
    this.s = (seed >>> 0) || 0x9e3779b9;
  }

  /** mulberry32 — small, fast, good enough for loot rolls. */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform float in [min, max). */
  float(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    if (max < min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** True with probability p. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick on empty array');
    return items[Math.floor(this.next() * items.length)]!;
  }

  /** Weighted pick. `weightOf` must return a non-negative number. */
  weighted<T>(items: readonly T[], weightOf: (item: T) => number): T {
    let total = 0;
    for (const it of items) total += Math.max(0, weightOf(it));
    if (total <= 0) return this.pick(items);
    let roll = this.next() * total;
    for (const it of items) {
      roll -= Math.max(0, weightOf(it));
      if (roll <= 0) return it;
    }
    return items[items.length - 1]!;
  }

  /** Fisher-Yates, in place. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const a = items[i]!;
      const b = items[j]!;
      items[i] = b;
      items[j] = a;
    }
    return items;
  }

  /** Snapshot / restore so the RNG survives a save round-trip. */
  getState(): number {
    return this.s;
  }

  setState(state: number): void {
    this.s = (state >>> 0) || 0x9e3779b9;
  }

  /** A derived, independent stream — used to keep loot rolls from perturbing combat. */
  fork(): Rng {
    return new Rng(this.int(1, 0x7fffffff));
  }
}

/** Hash an arbitrary string into a uint32 seed (FNV-1a). */
export function seedFromString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
