import { GRADE_BY_ID, GRADES, clamp, itemPowerAt } from './balance';
import type { ClassId, EquipSlot, Grade, Item, SlotDef, StatKey } from './types';
import type { Rng } from './rng';

/* ------------------------------------------------------------------- slots */

/** Twenty equipment slots across four categories. */
export const SLOTS: readonly SlotDef[] = [
  // ---- weapons
  {
    id: 'sword',
    name: 'Sword',
    category: 'weapon',
    family: 'sword',
    implicit: 'flatAttack',
    implicitBase: 9,
    craftCost: { material: 12, gold: 400 },
    classes: ['knight', 'slayer'],
  },
  {
    id: 'bow',
    name: 'Bow',
    category: 'weapon',
    family: 'bow',
    implicit: 'flatAttack',
    implicitBase: 8,
    craftCost: { material: 12, gold: 400 },
    classes: ['ranger', 'hunter'],
  },
  {
    id: 'staff',
    name: 'Staff',
    category: 'weapon',
    family: 'staff',
    implicit: 'flatAttack',
    implicitBase: 10,
    craftCost: { material: 12, gold: 400 },
    classes: ['sorcerer', 'priest'],
  },
  {
    id: 'offhand',
    name: 'Offhand',
    category: 'weapon',
    family: 'offhand',
    implicit: 'flatDefense',
    implicitBase: 5,
    craftCost: { material: 9, gold: 300 },
  },

  // ---- armour
  { id: 'helmet', name: 'Helmet', category: 'armor', family: 'helmet', implicit: 'flatDefense', implicitBase: 4, craftCost: { material: 8, gold: 250 } },
  { id: 'chest', name: 'Armor', category: 'armor', family: 'chest', implicit: 'flatHp', implicitBase: 22, craftCost: { material: 10, gold: 320 } },
  { id: 'gloves', name: 'Gloves', category: 'armor', family: 'gloves', implicit: 'attackSpeed', implicitBase: 0.02, craftCost: { material: 7, gold: 220 } },
  { id: 'boots', name: 'Boots', category: 'armor', family: 'boots', implicit: 'dodge', implicitBase: 0.012, craftCost: { material: 7, gold: 220 } },
  { id: 'belt', name: 'Belt', category: 'armor', family: 'belt', implicit: 'flatHp', implicitBase: 15, craftCost: { material: 7, gold: 220 } },
  { id: 'shoulders', name: 'Shoulders', category: 'armor', family: 'shoulders', implicit: 'armor', implicitBase: 6, craftCost: { material: 8, gold: 250 } },

  // ---- accessories (need gems)
  { id: 'ring1', name: 'Ring I', category: 'accessory', family: 'ring', implicit: 'critChance', implicitBase: 0.012, craftCost: { gem: 3, gold: 700 } },
  { id: 'ring2', name: 'Ring II', category: 'accessory', family: 'ring', implicit: 'critChance', implicitBase: 0.012, craftCost: { gem: 3, gold: 700 } },
  { id: 'amulet', name: 'Amulet', category: 'accessory', family: 'amulet', implicit: 'attackPct', implicitBase: 0.03, craftCost: { gem: 4, gold: 900 } },
  { id: 'earring', name: 'Earring', category: 'accessory', family: 'earring', implicit: 'critDamage', implicitBase: 0.05, craftCost: { gem: 3, gold: 700 } },
  { id: 'charm', name: 'Charm', category: 'accessory', family: 'charm', implicit: 'magicFind', implicitBase: 0.03, craftCost: { gem: 3, gold: 700 } },
  { id: 'talisman', name: 'Talisman', category: 'accessory', family: 'talisman', implicit: 'goldFind', implicitBase: 0.04, craftCost: { gem: 3, gold: 700 } },

  // ---- relics
  { id: 'rune1', name: 'Rune I', category: 'relic', family: 'rune', implicit: 'attackPct', implicitBase: 0.025, craftCost: { essence: 5, gold: 1200 } },
  { id: 'rune2', name: 'Rune II', category: 'relic', family: 'rune', implicit: 'hpPct', implicitBase: 0.025, craftCost: { essence: 5, gold: 1200 } },
  { id: 'banner', name: 'Banner', category: 'relic', family: 'banner', implicit: 'expBonus', implicitBase: 0.04, craftCost: { essence: 6, gold: 1500 } },
  { id: 'pet', name: 'Pet', category: 'relic', family: 'pet', implicit: 'lifeSteal', implicitBase: 0.008, craftCost: { essence: 6, gold: 1500 } },
] as const;

export const SLOT_BY_ID: Record<EquipSlot, SlotDef> = Object.fromEntries(
  SLOTS.map((s) => [s.id, s]),
) as Record<EquipSlot, SlotDef>;

export const SLOT_ORDER: readonly EquipSlot[] = SLOTS.map((s) => s.id);

/** Canonical slot per family — what a crafted/dropped item of that family is tagged as. */
const FAMILY_PRIMARY: Record<string, EquipSlot> = (() => {
  const out: Record<string, EquipSlot> = {};
  for (const s of SLOTS) if (!(s.family in out)) out[s.family] = s.id;
  return out;
})();

/** Every slot an item could be equipped into (rings and runes have two). */
export function compatibleSlots(item: Item): EquipSlot[] {
  const fam = SLOT_BY_ID[item.slot].family;
  return SLOTS.filter((s) => s.family === fam).map((s) => s.id);
}

/** Weapon families a class can actually use. */
export function classCanUse(classId: ClassId, slot: EquipSlot): boolean {
  const def = SLOT_BY_ID[slot];
  if (!def.classes) return true;
  return def.classes.includes(classId);
}

/** Slots a class shows in its equipment panel — its own weapons plus everything universal. */
export function slotsForClass(classId: ClassId): EquipSlot[] {
  return SLOTS.filter((s) => !s.classes || s.classes.includes(classId)).map((s) => s.id);
}

/* ------------------------------------------------------------------ affixes */

interface AffixDef {
  stat: StatKey;
  label: string;
  /** Magnitude at item power 1.0, before grade scaling. */
  min: number;
  max: number;
  /** True when the value is a fraction that should not scale with ilvl. */
  isPercent: boolean;
  weight: number;
  /** Percent affixes still grow, just far more slowly. */
  ilvlScale: number;
}

/**
 * Flat affixes scale hard with item level; percentage affixes barely do, so a
 * well-rolled percentage affix stays relevant deep into Torment.
 */
export const AFFIX_POOL: readonly AffixDef[] = [
  { stat: 'str', label: 'Strength', min: 1.2, max: 3.0, isPercent: false, weight: 100, ilvlScale: 1 },
  { stat: 'dex', label: 'Dexterity', min: 1.2, max: 3.0, isPercent: false, weight: 100, ilvlScale: 1 },
  { stat: 'int', label: 'Intelligence', min: 1.2, max: 3.0, isPercent: false, weight: 100, ilvlScale: 1 },
  { stat: 'vit', label: 'Vitality', min: 1.4, max: 3.4, isPercent: false, weight: 100, ilvlScale: 1 },

  { stat: 'flatAttack', label: 'Attack', min: 3.0, max: 8.0, isPercent: false, weight: 110, ilvlScale: 1 },
  { stat: 'flatHp', label: 'Life', min: 14, max: 34, isPercent: false, weight: 110, ilvlScale: 1 },
  { stat: 'flatDefense', label: 'Defense', min: 2.0, max: 5.5, isPercent: false, weight: 95, ilvlScale: 1 },
  { stat: 'armor', label: 'Armor', min: 3.0, max: 8.0, isPercent: false, weight: 85, ilvlScale: 1 },

  { stat: 'attackPct', label: 'Increased Attack', min: 0.02, max: 0.055, isPercent: true, weight: 62, ilvlScale: 0.14 },
  { stat: 'hpPct', label: 'Increased Life', min: 0.02, max: 0.055, isPercent: true, weight: 62, ilvlScale: 0.14 },
  { stat: 'defensePct', label: 'Increased Defense', min: 0.025, max: 0.06, isPercent: true, weight: 55, ilvlScale: 0.14 },

  { stat: 'attackSpeed', label: 'Attack Speed', min: 0.015, max: 0.042, isPercent: true, weight: 48, ilvlScale: 0.1 },
  { stat: 'critChance', label: 'Crit Chance', min: 0.008, max: 0.028, isPercent: true, weight: 46, ilvlScale: 0.1 },
  { stat: 'critDamage', label: 'Crit Damage', min: 0.04, max: 0.13, isPercent: true, weight: 46, ilvlScale: 0.12 },
  { stat: 'lifeSteal', label: 'Life Steal', min: 0.004, max: 0.013, isPercent: true, weight: 30, ilvlScale: 0.08 },
  { stat: 'dodge', label: 'Dodge', min: 0.006, max: 0.018, isPercent: true, weight: 34, ilvlScale: 0.08 },
  { stat: 'regen', label: 'Life Regen', min: 1.4, max: 4.2, isPercent: false, weight: 40, ilvlScale: 1 },

  { stat: 'goldFind', label: 'Gold Find', min: 0.03, max: 0.09, isPercent: true, weight: 40, ilvlScale: 0.1 },
  { stat: 'magicFind', label: 'Magic Find', min: 0.02, max: 0.07, isPercent: true, weight: 34, ilvlScale: 0.1 },
  { stat: 'expBonus', label: 'Bonus Experience', min: 0.02, max: 0.065, isPercent: true, weight: 30, ilvlScale: 0.1 },
] as const;

export const AFFIX_BY_STAT: Partial<Record<StatKey, AffixDef>> = Object.fromEntries(
  AFFIX_POOL.map((a) => [a.stat, a]),
);

export function affixLabel(stat: StatKey): string {
  return AFFIX_BY_STAT[stat]?.label ?? stat;
}

export function isPercentStat(stat: StatKey): boolean {
  return AFFIX_BY_STAT[stat]?.isPercent ?? false;
}

/** Human-readable affix line, e.g. "+42 Attack" or "+3.4% Crit Chance". */
export function formatAffix(stat: StatKey, value: number): string {
  if (isPercentStat(stat)) return `+${(value * 100).toFixed(1)}% ${affixLabel(stat)}`;
  return `+${Math.round(value)} ${affixLabel(stat)}`;
}

/* --------------------------------------------------------------- item names */

const PREFIXES = [
  'Rusted', 'Worn', 'Sturdy', 'Keen', 'Gilded', 'Runed', 'Storming', 'Ashen',
  'Frostbound', 'Emberlit', 'Hallowed', 'Ruinous', 'Starlit', 'Void-Touched', 'Sundered',
];

const SUFFIXES = [
  'of the Fox', 'of Embers', 'of the Bear', 'of Tides', 'of the Wyrm', 'of Dusk',
  'of the Vigil', 'of Ruin', 'of the Comet', 'of Silence', 'of the Deep', 'of Wrath',
];

function nameFor(rng: Rng, slot: SlotDef, grade: Grade): string {
  const tier = GRADE_BY_ID[grade].tier;
  // Higher grades reach further into the (more evocative) end of the prefix list.
  const prefixCeiling = clamp(Math.ceil((tier / 10) * PREFIXES.length), 2, PREFIXES.length);
  const prefix = PREFIXES[rng.int(0, prefixCeiling - 1)]!;
  const base = `${prefix} ${slot.name}`;
  // Only the better grades earn a suffix, so common drops stay visually quiet.
  return tier >= 4 ? `${base} ${rng.pick(SUFFIXES)}` : base;
}

/* ---------------------------------------------------------- item generation */

let itemCounter = 0;

/** Reset the id counter — used by tests and by save loading. */
export function setItemCounter(n: number): void {
  itemCounter = n;
}

export function getItemCounter(): number {
  return itemCounter;
}

function nextItemId(): string {
  itemCounter += 1;
  return `i${itemCounter.toString(36)}`;
}

function rollAffix(rng: Rng, def: AffixDef, ilvl: number, gradePower: number) {
  const quality = rng.next();
  const roll = def.min + (def.max - def.min) * quality;
  // Flat affixes ride the full item-power curve; percentages only sip from it.
  const scale = 1 + (itemPowerAt(ilvl) - 1) * def.ilvlScale;
  const value = roll * scale * gradePower;
  return { stat: def.stat, value, quality };
}

/**
 * Roll a fresh item.
 *
 * The number of affixes equals the grade tier, so a Cosmic drop carries ten
 * rolled stats and a Common carries one.
 */
export function createItem(rng: Rng, slot: EquipSlot, grade: Grade, ilvl: number): Item {
  const slotDef = SLOT_BY_ID[slot];
  const gradeDef = GRADE_BY_ID[grade];
  const affixCount = gradeDef.tier;

  // Draw distinct affixes; the pool is much larger than 10 so this terminates fast.
  const chosen: AffixDef[] = [];
  const used = new Set<StatKey>();
  let guard = 0;
  while (chosen.length < affixCount && guard < 200) {
    guard++;
    const pick = rng.weighted(AFFIX_POOL, (a) => a.weight);
    if (used.has(pick.stat)) continue;
    used.add(pick.stat);
    chosen.push(pick);
  }

  const affixes = chosen.map((def) => rollAffix(rng, def, ilvl, gradeDef.power));

  const implicitDef = AFFIX_BY_STAT[slotDef.implicit];
  const implicitScale = implicitDef?.ilvlScale ?? 1;
  const implicitQuality = rng.float(0.35, 1);
  const implicitValue =
    slotDef.implicitBase *
    (0.75 + 0.5 * implicitQuality) *
    (1 + (itemPowerAt(ilvl) - 1) * implicitScale) *
    gradeDef.power;

  return {
    id: nextItemId(),
    slot: FAMILY_PRIMARY[slotDef.family] ?? slot,
    grade,
    ilvl,
    name: nameFor(rng, slotDef, grade),
    affixes,
    implicit: { stat: slotDef.implicit, value: implicitValue, quality: implicitQuality },
    seen: false,
    locked: false,
  };
}

/**
 * Pick a grade for a drop. `magicFind` and the difficulty's `gradeBonus` both
 * push weight from the common end toward the rare end.
 */
export function rollGrade(rng: Rng, magicFind: number, gradeBonus: number): Grade {
  const luck = 1 + magicFind + gradeBonus;
  const def = rng.weighted(GRADES, (g) => {
    // Tier 1 is unaffected; every tier above it scales up with luck.
    const lift = Math.pow(luck, (g.tier - 1) * 0.55);
    return g.weight * lift;
  });
  return def.id;
}

/** Slots that can drop from monsters — the full set, weighted toward gear. */
const DROPPABLE: { slot: EquipSlot; weight: number }[] = SLOTS.map((s) => ({
  slot: s.id,
  weight: s.category === 'weapon' ? 16 : s.category === 'armor' ? 20 : s.category === 'accessory' ? 11 : 6,
}));

export function rollSlot(rng: Rng): EquipSlot {
  return rng.weighted(DROPPABLE, (d) => d.weight).slot;
}

/* ------------------------------------------------------------ item scoring */

/** Total gold a Cube transmute pays out for an item. */
export function itemValue(item: Item): number {
  const g = GRADE_BY_ID[item.grade];
  return Math.floor(g.value * (6 + item.ilvl * 2.4));
}

/** Materials returned when salvaging. Accessories and relics give gems/essence instead. */
export function salvageYield(item: Item): { material: number; gem: number; essence: number } {
  const tier = GRADE_BY_ID[item.grade].tier;
  const cat = SLOT_BY_ID[item.slot].category;
  const base = Math.max(1, Math.round(Math.pow(tier, 1.6) + item.ilvl * 0.08));
  if (cat === 'accessory') return { material: 0, gem: base, essence: 0 };
  if (cat === 'relic') return { material: 0, gem: 0, essence: base };
  return { material: base, gem: 0, essence: 0 };
}

/** 0..1 — how well this item rolled, averaged across its affixes. */
export function itemQuality(item: Item): number {
  if (item.affixes.length === 0) return item.implicit.quality;
  const sum = item.affixes.reduce((a, x) => a + x.quality, 0);
  return sum / item.affixes.length;
}
