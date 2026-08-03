import { CLASS_BY_ID } from './classes';
import { ARMOR_K, BASE_CRIT_MULTIPLIER, CRIT_CHANCE_CAP, DODGE_CAP, MAX_ARMOR_REDUCTION, clamp } from './balance';
import { classCanUse, compatibleSlots } from './items';
import type { Hero, Item, Primary, StatBlock } from './types';

export function emptyStats(): StatBlock {
  return {
    str: 0,
    dex: 0,
    int: 0,
    vit: 0,
    flatAttack: 0,
    flatHp: 0,
    flatDefense: 0,
    attackPct: 0,
    hpPct: 0,
    defensePct: 0,
    attackSpeed: 0,
    critChance: 0,
    critDamage: 0,
    lifeSteal: 0,
    regen: 0,
    armor: 0,
    dodge: 0,
    goldFind: 0,
    magicFind: 0,
    expBonus: 0,
  };
}

export function addStats(into: StatBlock, from: Partial<StatBlock>): StatBlock {
  for (const k of Object.keys(from) as (keyof StatBlock)[]) {
    const v = from[k];
    if (typeof v === 'number') into[k] += v;
  }
  return into;
}

/** Everything a single item contributes. */
export function itemStats(item: Item): StatBlock {
  const out = emptyStats();
  out[item.implicit.stat] += item.implicit.value;
  for (const a of item.affixes) out[a.stat] += a.value;
  return out;
}

/** Attributes from the class table plus levelling, before gear. */
export function innateAttributes(hero: Hero): Record<Primary, number> {
  const cls = CLASS_BY_ID[hero.classId];
  const lv = hero.level - 1;
  return {
    str: cls.base.str + cls.growth.str * lv + hero.allocated.str,
    dex: cls.base.dex + cls.growth.dex * lv + hero.allocated.dex,
    int: cls.base.int + cls.growth.int * lv + hero.allocated.int,
    vit: cls.base.vit + cls.growth.vit * lv + hero.allocated.vit,
  };
}

/**
 * A hero's fully-resolved stat block: class + level + allocated points + gear.
 *
 * `getItem` is a lookup so callers can pass either the live inventory map or a
 * hypothetical one (used by the auto-equip comparison).
 */
export function heroStats(hero: Hero, getItem: (id: string) => Item | undefined): StatBlock {
  const total = emptyStats();
  const innate = innateAttributes(hero);
  total.str = innate.str;
  total.dex = innate.dex;
  total.int = innate.int;
  total.vit = innate.vit;

  for (const slot of Object.keys(hero.equipment) as (keyof typeof hero.equipment)[]) {
    const id = hero.equipment[slot];
    if (!id) continue;
    const item = getItem(id);
    if (!item) continue;
    addStats(total, itemStats(item));
  }

  return total;
}

/** The numbers combat actually reads. */
export interface DerivedStats {
  attack: number;
  maxHp: number;
  defense: number;
  armor: number;
  dodge: number;
  critChance: number;
  critDamage: number;
  lifeSteal: number;
  regen: number;
  attackInterval: number;
  range: number;
  moveSpeed: number;
  goldFind: number;
  magicFind: number;
  expBonus: number;
  /** Single number used for party-power display and auto-equip scoring. */
  power: number;
}

export function deriveStats(hero: Hero, stats: StatBlock): DerivedStats {
  const cls = CLASS_BY_ID[hero.classId];

  const primaryValue = stats[cls.scaling.primary];
  const baseAttack = 8 + primaryValue * cls.scaling.perPoint + stats.flatAttack;
  const attack = baseAttack * (1 + stats.attackPct);

  const baseHp = 60 + hero.level * 14 + stats.vit * 7.5 + stats.flatHp;
  const maxHp = baseHp * (1 + stats.hpPct);

  const baseDefense = 2 + hero.level * 1.2 + stats.str * 0.35 + stats.flatDefense;
  const defense = baseDefense * (1 + stats.defensePct);

  const attackInterval = cls.baseAttackInterval / (1 + stats.attackSpeed);

  const critChance = clamp(0.05 + stats.critChance, 0, CRIT_CHANCE_CAP);
  const critDamage = BASE_CRIT_MULTIPLIER + stats.critDamage;
  const dodge = clamp(stats.dodge, 0, DODGE_CAP);

  // A rough DPS × EHP figure. Only ever compared against itself, so the units
  // do not matter — the ordering does.
  const dps = (attack / attackInterval) * (1 + critChance * (critDamage - 1));
  const ehp = maxHp * (1 + defense / 100) / (1 - dodge);
  const power = Math.sqrt(Math.max(1, dps) * Math.max(1, ehp));

  return {
    attack,
    maxHp,
    defense,
    armor: stats.armor,
    dodge,
    critChance,
    critDamage,
    lifeSteal: stats.lifeSteal,
    regen: stats.regen,
    attackInterval,
    range: cls.range,
    moveSpeed: cls.moveSpeed,
    goldFind: stats.goldFind,
    magicFind: stats.magicFind,
    expBonus: stats.expBonus,
    power,
  };
}

/** Convenience: stats + derived in one call. */
export function fullHeroStats(hero: Hero, getItem: (id: string) => Item | undefined) {
  const stats = heroStats(hero, getItem);
  return { stats, derived: deriveStats(hero, stats) };
}

/* ---------------------------------------------------------------- combat maths */

/**
 * Fraction of incoming damage removed by armour. Scaled by the attacker's
 * level so armour that carried you through Act 1 stops mattering in Hell.
 */
export function armorReduction(armor: number, attackerLevel: number): number {
  if (armor <= 0) return 0;
  const denom = armor + ARMOR_K * Math.max(1, attackerLevel);
  return clamp(armor / denom, 0, MAX_ARMOR_REDUCTION);
}

/** Defense softens damage on its own curve, independent of armour. */
export function defenseReduction(defense: number, attackerLevel: number): number {
  if (defense <= 0) return 0;
  return clamp(defense / (defense + 42 * Math.max(1, attackerLevel)), 0, 0.75);
}

/* ------------------------------------------------------------- auto-equip */

/**
 * Score an item for a hero. Weighted toward whatever the class actually uses:
 * a tank values life and armour, a damage dealer values its scaling primary.
 */
export function scoreItemForHero(hero: Hero, item: Item): number {
  const cls = CLASS_BY_ID[hero.classId];
  const s = itemStats(item);
  const primary = cls.scaling.primary;

  const offense = cls.role === 'tank' ? 0.7 : 1.4;
  const defense = cls.role === 'tank' ? 1.6 : 0.6;
  const support = cls.role === 'support' ? 1.2 : 0.7;

  let score = 0;
  score += s[primary] * cls.scaling.perPoint * 2.2 * offense;
  // Off-primary attributes still help a little (vit always does).
  score += (s.str + s.dex + s.int - s[primary]) * 0.35;
  score += s.vit * 3.0 * defense;

  score += s.flatAttack * 2.0 * offense;
  score += s.flatHp * 0.42 * defense;
  score += s.flatDefense * 1.1 * defense;
  score += s.armor * 1.3 * defense;

  // Percentages are scored against a nominal budget so they stay comparable
  // with flat rolls at any item level.
  const nominal = 60 + hero.level * 18;
  score += s.attackPct * nominal * 2.2 * offense;
  score += s.hpPct * nominal * 1.1 * defense;
  score += s.defensePct * nominal * 0.6 * defense;
  score += s.attackSpeed * nominal * 2.4 * offense;
  score += s.critChance * nominal * 2.6 * offense;
  score += s.critDamage * nominal * 1.1 * offense;
  score += s.lifeSteal * nominal * 3.0;
  score += s.dodge * nominal * 2.0 * defense;
  score += s.regen * 1.6 * support;

  score += s.goldFind * nominal * 0.35;
  score += s.magicFind * nominal * 0.5;
  score += s.expBonus * nominal * 0.4;

  return score;
}

/**
 * Best-in-bag assignment for one hero.
 *
 * Greedy: score every candidate, take the best per slot, and never steal an
 * item another hero already wears (`taken`).
 */
export function bestEquipmentFor(
  hero: Hero,
  candidates: Item[],
  taken: Set<string>,
): Partial<Record<string, string>> {
  const chosen: Partial<Record<string, string>> = {};
  const usedItems = new Set<string>();

  // Sort once, descending, so the first item that fits a free slot is its best.
  const ranked = candidates
    .filter((it) => !taken.has(it.id) && classCanUse(hero.classId, it.slot))
    .map((it) => ({ item: it, score: scoreItemForHero(hero, it) }))
    .sort((a, b) => b.score - a.score);

  for (const { item } of ranked) {
    if (usedItems.has(item.id)) continue;
    for (const slot of compatibleSlots(item)) {
      if (chosen[slot] === undefined) {
        chosen[slot] = item.id;
        usedItems.add(item.id);
        break;
      }
    }
  }

  return chosen;
}
