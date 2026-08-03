import type { CurrencyDef, CurrencyId, DifficultyDef, DifficultyId, Grade, GradeDef } from './types';

/* --------------------------------------------------------------- constants */

/** Fixed simulation step. The engine accumulates real time into these. */
export const TICK_SECONDS = 1 / 30;

/**
 * The lane is simulated in fixed virtual units and the canvas scales to fit its
 * height, so the strip looks identical whatever width the bar ends up. Sized so
 * one virtual unit is roughly one screen pixel in the default 76px taskbar.
 */
export const LANE_WIDTH = 460;
export const LANE_HEIGHT = 64;
/** The ground line — everything stands on it. */
export const GROUND_Y = 50;
/** Heroes spawn at the left, monsters walk in from the right. */
export const HERO_SPAWN_X = 52;
export const MONSTER_SPAWN_X = LANE_WIDTH - 30;
/** Heroes refuse to advance past this so the party stays on screen. */
export const HERO_ADVANCE_LIMIT = LANE_WIDTH * 0.54;

/** Damage reduction curve: reduction = armor / (armor + K * level). */
export const ARMOR_K = 55;
export const MAX_ARMOR_REDUCTION = 0.85;

export const BASE_CRIT_MULTIPLIER = 1.5;
export const CRIT_CHANCE_CAP = 0.75;
export const DODGE_CAP = 0.6;

/** Seconds a fallen hero stays down before rejoining. */
export const REVIVE_SECONDS = 6;
/** If the whole party dies the stage restarts and progress in it is lost. */
export const WIPE_PENALTY_SECONDS = 3;

/** Seconds between wave clears — a short breather where heroes regen. */
export const WAVE_INTERVAL = 0.9;
/** Out-of-combat regeneration, as a fraction of max hp per second. */
export const BREATHER_REGEN = 0.06;

export const MAX_LEVEL = 95;
export const ATTRIBUTE_POINTS_PER_LEVEL = 3;

/** Offline catch-up is capped and runs at a discount. */
export const OFFLINE_CAP_HOURS = 12;
export const OFFLINE_EFFICIENCY = 0.6;

/**
 * Inventory size before drops start auto-transmuting into gold. Generous
 * enough to bank the nine same-grade items a Synthesis needs.
 */
export const INVENTORY_CAP = 400;

/** Consecutive party wipes on one stage before the party falls back to farm. */
export const WIPES_BEFORE_RETREAT = 3;

/* ------------------------------------------------------------------ grades */

export const GRADES: readonly GradeDef[] = [
  { id: 'common', name: 'Common', tier: 1, color: '#b8c2cc', power: 1.0, weight: 1000, value: 1 },
  { id: 'uncommon', name: 'Uncommon', tier: 2, color: '#5fd35f', power: 1.35, weight: 420, value: 3 },
  { id: 'rare', name: 'Rare', tier: 3, color: '#4da6ff', power: 1.8, weight: 165, value: 9 },
  { id: 'epic', name: 'Epic', tier: 4, color: '#b464e8', power: 2.4, weight: 62, value: 26 },
  { id: 'legendary', name: 'Legendary', tier: 5, color: '#f0a030', power: 3.2, weight: 22, value: 75 },
  { id: 'mythic', name: 'Mythic', tier: 6, color: '#ff5f5f', power: 4.3, weight: 7.5, value: 220 },
  { id: 'ancient', name: 'Ancient', tier: 7, color: '#d8c37a', power: 5.8, weight: 2.4, value: 640 },
  { id: 'divine', name: 'Divine', tier: 8, color: '#fff2a8', power: 7.8, weight: 0.72, value: 1850 },
  { id: 'eternal', name: 'Eternal', tier: 9, color: '#7ef0e0', power: 10.5, weight: 0.2, value: 5400 },
  { id: 'cosmic', name: 'Cosmic', tier: 10, color: '#ff8ae0', power: 14.2, weight: 0.05, value: 16000 },
] as const;

export const GRADE_BY_ID: Record<Grade, GradeDef> = Object.fromEntries(
  GRADES.map((g) => [g.id, g]),
) as Record<Grade, GradeDef>;

export const GRADE_ORDER: readonly Grade[] = GRADES.map((g) => g.id);

export function gradeIndex(grade: Grade): number {
  return GRADE_ORDER.indexOf(grade);
}

/** The next grade up, or null if already Cosmic. */
export function nextGrade(grade: Grade): Grade | null {
  const i = gradeIndex(grade);
  return i >= 0 && i < GRADE_ORDER.length - 1 ? GRADE_ORDER[i + 1]! : null;
}

/* -------------------------------------------------------------- currencies */

export const CURRENCIES: readonly CurrencyDef[] = [
  { id: 'gold', name: 'Gold', symbol: '◈', color: '#f7c94b', blurb: 'Spent on upgrades and Cube operations.' },
  { id: 'material', name: 'Materials', symbol: '❖', color: '#9ad9c0', blurb: 'Salvaged from gear. Feeds Crafting.' },
  { id: 'gem', name: 'Gems', symbol: '◆', color: '#7ec8ff', blurb: 'Rare drops. Required for accessories.' },
  { id: 'soulstone', name: 'Soul Stones', symbol: '☩', color: '#ff6b6b', blurb: 'One is consumed per Act boss cleared.' },
  { id: 'essence', name: 'Essence', symbol: '✦', color: '#c79bff', blurb: 'Extracted from affixes. Used for Engraving.' },
] as const;

export const CURRENCY_BY_ID: Record<CurrencyId, CurrencyDef> = Object.fromEntries(
  CURRENCIES.map((c) => [c.id, c]),
) as Record<CurrencyId, CurrencyDef>;

/* ------------------------------------------------------------ difficulties */

export const DIFFICULTIES: readonly DifficultyDef[] = [
  {
    id: 'normal',
    name: 'Normal',
    index: 0,
    levelRange: [1, 32],
    hpMult: 1,
    damageMult: 1,
    rewardMult: 1,
    bonusWaves: 0,
    gradeBonus: 0,
    color: '#8fd98f',
  },
  {
    id: 'nightmare',
    name: 'Nightmare',
    index: 1,
    levelRange: [33, 52],
    hpMult: 9.5,
    damageMult: 4.2,
    rewardMult: 7,
    bonusWaves: 5,
    gradeBonus: 0.5,
    color: '#ffcc66',
  },
  {
    id: 'hell',
    name: 'Hell',
    index: 2,
    levelRange: [53, 77],
    hpMult: 78,
    damageMult: 19,
    rewardMult: 46,
    bonusWaves: 11,
    gradeBonus: 1.15,
    color: '#ff8c5a',
  },
  {
    id: 'torment',
    name: 'Torment',
    index: 3,
    levelRange: [78, 95],
    hpMult: 640,
    damageMult: 88,
    rewardMult: 310,
    bonusWaves: 19,
    gradeBonus: 2.0,
    color: '#ff5f8f',
  },
] as const;

export const DIFFICULTY_BY_ID: Record<DifficultyId, DifficultyDef> = Object.fromEntries(
  DIFFICULTIES.map((d) => [d.id, d]),
) as Record<DifficultyId, DifficultyDef>;

export const DIFFICULTY_ORDER: readonly DifficultyId[] = DIFFICULTIES.map((d) => d.id);

/* ------------------------------------------------------------------ curves */

/**
 * Total experience required to go from `level` to `level + 1`.
 *
 * Deliberately steep: monster experience grows on a ~L^1.45 curve, so a level
 * cost of ~L^2.6 means each level takes progressively longer even as you push
 * into higher stages. Reaching 95 is a long haul, not an afternoon.
 */
export function expToNext(level: number): number {
  if (level >= MAX_LEVEL) return Infinity;
  return Math.floor(78 * Math.pow(level, 2.62) + 90 * level + 80);
}

/**
 * Monster power baseline for a given monster level. Deliberately super-linear
 * so gear upgrades matter more than raw levels.
 */
/**
 * Monster hp and damage ride a steeper exponent than the item-power curve on
 * purpose. Gear multiplies (grade × item level × twenty slots), so a gentler
 * monster curve gets trivially outpaced and the game stops resisting. These
 * exponents keep difficulty transitions felt without ever being unwinnable —
 * the engine falls back a stage after repeated wipes.
 */
export function monsterBaseHp(level: number): number {
  return 22 * Math.pow(level, 2.05) + 34 * level + 40;
}

export function monsterBaseAttack(level: number): number {
  return 7.0 * Math.pow(level, 1.72) + 5.5 * level + 8;
}

export function monsterBaseDefense(level: number): number {
  return 2.2 * Math.pow(level, 1.28) + 1.5 * level;
}

/** Gold dropped by one monster of the given level. */
export function monsterGold(level: number): number {
  return 3.1 * Math.pow(level, 1.35) + 6;
}

/** Experience granted by one monster of the given level. */
export function monsterExp(level: number): number {
  return 7.5 * Math.pow(level, 1.42) + 12;
}

/** Implicit/affix magnitudes scale with item level on this curve. */
export function itemPowerAt(ilvl: number): number {
  return 1 + 0.42 * Math.pow(Math.max(1, ilvl), 1.12);
}

/* ----------------------------------------------------------------- helpers */

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Compact number formatting: 12.4k, 3.08M, 1.2B... */
export function fmt(n: number): string {
  if (!isFinite(n)) return '∞';
  const neg = n < 0;
  let v = Math.abs(n);
  const units = ['', 'k', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp'];
  let u = 0;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  const s = u === 0 ? String(Math.floor(v)) : v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : String(Math.round(v));
  return (neg ? '-' : '') + s + units[u];
}

/** 0.153 -> "15.3%" */
export function pct(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}
