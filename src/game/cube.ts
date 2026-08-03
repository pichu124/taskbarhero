import { GRADE_BY_ID, GRADE_ORDER, nextGrade } from './balance';
import { AFFIX_POOL, SLOT_BY_ID, createItem, formatAffix, itemValue, salvageYield } from './items';
import { Rng } from './rng';
import { accountLevel, addItem, pushLog, removeItem } from './state';
import type { GameState } from './state';
import type { CurrencyId, EquipSlot, Grade, Item, StatKey } from './types';
import { itemPowerAt } from './balance';

/** The eight Cube functions and the account level each becomes available at. */
export type CubeFunctionId =
  | 'synthesis'
  | 'alchemy'
  | 'crafting'
  | 'decoration'
  | 'extraction'
  | 'engraving'
  | 'offering'
  | 'inscription';

export interface CubeFunctionDef {
  id: CubeFunctionId;
  name: string;
  unlockLevel: number;
  blurb: string;
}

export const CUBE_FUNCTIONS: readonly CubeFunctionDef[] = [
  { id: 'synthesis', name: 'Synthesis', unlockLevel: 1, blurb: 'Fuse 9 items of one grade into 1 of the next grade up.' },
  { id: 'alchemy', name: 'Alchemy', unlockLevel: 1, blurb: 'Transmute unwanted gear into gold.' },
  { id: 'crafting', name: 'Crafting', unlockLevel: 5, blurb: 'Spend materials to forge a random item in a chosen slot.' },
  { id: 'decoration', name: 'Decoration', unlockLevel: 8, blurb: 'Reroll an item’s implicit bonus.' },
  { id: 'extraction', name: 'Extraction', unlockLevel: 10, blurb: 'Break an item down into Essence.' },
  { id: 'engraving', name: 'Engraving', unlockLevel: 15, blurb: 'Spend Essence to reroll a single affix.' },
  { id: 'offering', name: 'Offering', unlockLevel: 20, blurb: 'Sacrifice Legendary+ gear for a Soul Stone.' },
  { id: 'inscription', name: 'Inscription', unlockLevel: 25, blurb: 'Raise an item one full grade. Adds an affix slot.' },
] as const;

export function isCubeUnlocked(state: GameState, id: CubeFunctionId): boolean {
  const def = CUBE_FUNCTIONS.find((f) => f.id === id);
  return !!def && accountLevel(state) >= def.unlockLevel;
}

export interface CubeResult {
  ok: boolean;
  message: string;
  /** Items produced, if any. */
  produced?: Item[];
}

function fail(message: string): CubeResult {
  return { ok: false, message };
}

function stateRng(state: GameState): Rng {
  return new Rng(state.rngState);
}

function commitRng(state: GameState, rng: Rng): void {
  state.rngState = rng.getState();
}

function canAfford(state: GameState, cost: Partial<Record<CurrencyId, number>>): boolean {
  for (const [k, v] of Object.entries(cost)) {
    if ((state.currencies[k as CurrencyId] ?? 0) < (v ?? 0)) return false;
  }
  return true;
}

function pay(state: GameState, cost: Partial<Record<CurrencyId, number>>): void {
  for (const [k, v] of Object.entries(cost)) {
    state.currencies[k as CurrencyId] -= v ?? 0;
  }
}

function costLabel(cost: Partial<Record<CurrencyId, number>>): string {
  return Object.entries(cost)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([k, v]) => `${Math.round(v ?? 0)} ${k}`)
    .join(', ');
}

/* ------------------------------------------------------------- 1. Synthesis */

export const SYNTHESIS_COUNT = 9;

/**
 * Nine of a grade become one of the next grade. The output's item level is the
 * best of the inputs, so feeding it high-level junk is meaningfully better.
 */
export function synthesize(state: GameState, itemIds: string[]): CubeResult {
  if (!isCubeUnlocked(state, 'synthesis')) return fail('Synthesis is locked.');
  if (itemIds.length !== SYNTHESIS_COUNT) return fail(`Synthesis needs exactly ${SYNTHESIS_COUNT} items.`);

  const items = itemIds.map((id) => state.items[id]).filter((i): i is Item => !!i);
  if (items.length !== SYNTHESIS_COUNT) return fail('Some of those items are gone.');

  const grade = items[0]!.grade;
  if (!items.every((i) => i.grade === grade)) return fail('All nine items must be the same grade.');
  if (items.some((i) => i.locked)) return fail('One of those items is locked.');

  const up = nextGrade(grade);
  if (!up) return fail('Cosmic is the highest grade.');

  const rng = stateRng(state);
  const ilvl = Math.max(...items.map((i) => i.ilvl));
  // Output slot is drawn from the inputs, which lets you steer toward a slot.
  const slot = rng.pick(items).slot;
  const produced = createItem(rng, slot, up, ilvl);

  for (const i of items) removeItem(state, i.id);
  addItem(state, produced);
  commitRng(state, rng);

  pushLog(state, 'cube', `Synthesis produced ${produced.name}.`, GRADE_BY_ID[up].color);
  return { ok: true, message: `Created a ${GRADE_BY_ID[up].name} ${SLOT_BY_ID[produced.slot].name}.`, produced: [produced] };
}

/* --------------------------------------------------------------- 2. Alchemy */

export function transmute(state: GameState, itemIds: string[]): CubeResult {
  if (!isCubeUnlocked(state, 'alchemy')) return fail('Alchemy is locked.');
  let gold = 0;
  let mats = 0;
  let gems = 0;
  let essence = 0;
  let count = 0;

  for (const id of itemIds) {
    const item = state.items[id];
    if (!item || item.locked) continue;
    gold += itemValue(item);
    const y = salvageYield(item);
    mats += y.material;
    gems += y.gem;
    essence += y.essence;
    removeItem(state, id);
    count++;
  }

  if (count === 0) return fail('Nothing to transmute.');

  state.currencies.gold += gold;
  state.currencies.material += mats;
  state.currencies.gem += gems;
  state.currencies.essence += essence;

  const parts = [`${Math.floor(gold)} gold`];
  if (mats) parts.push(`${mats} materials`);
  if (gems) parts.push(`${gems} gems`);
  if (essence) parts.push(`${essence} essence`);

  const message = `Transmuted ${count} items into ${parts.join(', ')}.`;
  pushLog(state, 'cube', message, '#f7c94b');
  return { ok: true, message };
}

/* -------------------------------------------------------------- 3. Crafting */

/** What a craft in this slot costs, scaled by the item level you aim for. */
export function craftCost(slot: EquipSlot, ilvl: number): Partial<Record<CurrencyId, number>> {
  const base = SLOT_BY_ID[slot].craftCost;
  const scale = 1 + ilvl * 0.09;
  const out: Partial<Record<CurrencyId, number>> = {};
  for (const [k, v] of Object.entries(base)) {
    out[k as CurrencyId] = Math.ceil((v ?? 0) * scale);
  }
  return out;
}

/**
 * Craft one random item in the chosen slot. Grade is rolled on a table that is
 * deliberately worse than a boss drop — crafting fills gaps, it does not
 * replace farming.
 */
export function craft(state: GameState, slot: EquipSlot, ilvl: number): CubeResult {
  if (!isCubeUnlocked(state, 'crafting')) return fail('Crafting unlocks at level 5.');
  const cost = craftCost(slot, ilvl);
  if (!canAfford(state, cost)) return fail(`Need ${costLabel(cost)}.`);

  const rng = stateRng(state);
  // Craft odds: mostly Rare/Epic, a real but small shot at Legendary+.
  const grade = rng.weighted(GRADE_ORDER, (g) => {
    const tier = GRADE_BY_ID[g].tier;
    if (tier === 1) return 90;
    if (tier === 2) return 200;
    if (tier === 3) return 260;
    if (tier === 4) return 120;
    if (tier === 5) return 34;
    if (tier === 6) return 7;
    if (tier === 7) return 1.2;
    return 0.12;
  }) as Grade;

  const item = createItem(rng, slot, grade, ilvl);
  pay(state, cost);
  addItem(state, item);
  commitRng(state, rng);

  pushLog(state, 'cube', `Crafted ${item.name}.`, GRADE_BY_ID[grade].color);
  return { ok: true, message: `Crafted a ${GRADE_BY_ID[grade].name} ${SLOT_BY_ID[slot].name}.`, produced: [item] };
}

/* ------------------------------------------------------------ 4. Decoration */

export function decorationCost(item: Item): Partial<Record<CurrencyId, number>> {
  const tier = GRADE_BY_ID[item.grade].tier;
  return { gold: Math.ceil(600 * Math.pow(tier, 1.7) * (1 + item.ilvl * 0.08)) };
}

/** Reroll the implicit's quality. Useful on an otherwise perfect item. */
export function decorate(state: GameState, itemId: string): CubeResult {
  if (!isCubeUnlocked(state, 'decoration')) return fail('Decoration unlocks at level 8.');
  const item = state.items[itemId];
  if (!item) return fail('Item not found.');

  const cost = decorationCost(item);
  if (!canAfford(state, cost)) return fail(`Need ${costLabel(cost)}.`);

  const rng = stateRng(state);
  const slotDef = SLOT_BY_ID[item.slot];
  const affixDef = AFFIX_POOL.find((a) => a.stat === slotDef.implicit);
  const quality = rng.float(0.35, 1);
  const scale = affixDef?.ilvlScale ?? 1;
  item.implicit = {
    stat: slotDef.implicit,
    value:
      slotDef.implicitBase *
      (0.75 + 0.5 * quality) *
      (1 + (itemPowerAt(item.ilvl) - 1) * scale) *
      GRADE_BY_ID[item.grade].power,
    quality,
  };

  pay(state, cost);
  commitRng(state, rng);
  return { ok: true, message: `Implicit rerolled to ${formatAffix(item.implicit.stat, item.implicit.value)}.` };
}

/* ------------------------------------------------------------ 5. Extraction */

/** Break an item down for Essence rather than gold. */
export function extract(state: GameState, itemIds: string[]): CubeResult {
  if (!isCubeUnlocked(state, 'extraction')) return fail('Extraction unlocks at level 10.');
  let essence = 0;
  let count = 0;

  for (const id of itemIds) {
    const item = state.items[id];
    if (!item || item.locked) continue;
    const tier = GRADE_BY_ID[item.grade].tier;
    // Essence scales off affix count and roll quality — good items give more.
    const qualitySum = item.affixes.reduce((s, a) => s + a.quality, 0);
    essence += Math.max(1, Math.round(Math.pow(tier, 1.5) * (1 + qualitySum * 0.4) + item.ilvl * 0.05));
    removeItem(state, id);
    count++;
  }

  if (count === 0) return fail('Nothing to extract.');
  state.currencies.essence += essence;
  const message = `Extracted ${essence} essence from ${count} items.`;
  pushLog(state, 'cube', message, '#c79bff');
  return { ok: true, message };
}

/* ------------------------------------------------------------- 6. Engraving */

export function engraveCost(item: Item, affixIndex: number): Partial<Record<CurrencyId, number>> {
  const tier = GRADE_BY_ID[item.grade].tier;
  const affix = item.affixes[affixIndex];
  // Rerolling an already-good roll costs more, to discourage infinite fishing.
  const qualityTax = 1 + (affix?.quality ?? 0) * 1.5;
  return {
    essence: Math.ceil(4 * Math.pow(tier, 1.45) * qualityTax),
    gold: Math.ceil(900 * Math.pow(tier, 1.3) * (1 + item.ilvl * 0.05)),
  };
}

/** Reroll one affix's magnitude, keeping its stat. */
export function engrave(state: GameState, itemId: string, affixIndex: number): CubeResult {
  if (!isCubeUnlocked(state, 'engraving')) return fail('Engraving unlocks at level 15.');
  const item = state.items[itemId];
  if (!item) return fail('Item not found.');
  const affix = item.affixes[affixIndex];
  if (!affix) return fail('No such affix.');

  const cost = engraveCost(item, affixIndex);
  if (!canAfford(state, cost)) return fail(`Need ${costLabel(cost)}.`);

  const def = AFFIX_POOL.find((a) => a.stat === affix.stat);
  if (!def) return fail('That affix cannot be engraved.');

  const rng = stateRng(state);
  const quality = rng.next();
  const roll = def.min + (def.max - def.min) * quality;
  const scale = 1 + (itemPowerAt(item.ilvl) - 1) * def.ilvlScale;
  const before = affix.value;
  affix.quality = quality;
  affix.value = roll * scale * GRADE_BY_ID[item.grade].power;

  pay(state, cost);
  commitRng(state, rng);

  const verdict = affix.value >= before ? 'improved' : 'worsened';
  return { ok: true, message: `${formatAffix(affix.stat, affix.value)} — ${verdict}.` };
}

/**
 * Reroll which stat an affix grants, not just its magnitude. Costs far more.
 */
export function reforgeAffix(state: GameState, itemId: string, affixIndex: number): CubeResult {
  if (!isCubeUnlocked(state, 'engraving')) return fail('Engraving unlocks at level 15.');
  const item = state.items[itemId];
  if (!item) return fail('Item not found.');
  const affix = item.affixes[affixIndex];
  if (!affix) return fail('No such affix.');

  const tier = GRADE_BY_ID[item.grade].tier;
  const cost: Partial<Record<CurrencyId, number>> = {
    essence: Math.ceil(14 * Math.pow(tier, 1.5)),
    gem: Math.ceil(2 * tier),
    gold: Math.ceil(2600 * Math.pow(tier, 1.35) * (1 + item.ilvl * 0.05)),
  };
  if (!canAfford(state, cost)) return fail(`Need ${costLabel(cost)}.`);

  const rng = stateRng(state);
  const existing = new Set<StatKey>(item.affixes.map((a) => a.stat));
  existing.delete(affix.stat);
  const options = AFFIX_POOL.filter((a) => !existing.has(a.stat));
  const def = rng.weighted(options, (a) => a.weight);

  const quality = rng.next();
  const roll = def.min + (def.max - def.min) * quality;
  const scale = 1 + (itemPowerAt(item.ilvl) - 1) * def.ilvlScale;
  affix.stat = def.stat;
  affix.quality = quality;
  affix.value = roll * scale * GRADE_BY_ID[item.grade].power;

  pay(state, cost);
  commitRng(state, rng);
  return { ok: true, message: `Reforged into ${formatAffix(affix.stat, affix.value)}.` };
}

/* -------------------------------------------------------------- 7. Offering */

export const OFFERING_COUNT = 5;
/** Only Legendary (tier 5) and better may be offered. */
export const OFFERING_MIN_TIER = 5;

/** Sacrifice high-grade gear for the Soul Stones that Act bosses require. */
export function offer(state: GameState, itemIds: string[]): CubeResult {
  if (!isCubeUnlocked(state, 'offering')) return fail('Offering unlocks at level 20.');
  const items = itemIds.map((id) => state.items[id]).filter((i): i is Item => !!i && !i.locked);
  if (items.length < OFFERING_COUNT) return fail(`Offering needs ${OFFERING_COUNT} items.`);

  const chosen = items.slice(0, OFFERING_COUNT);
  if (chosen.some((i) => GRADE_BY_ID[i.grade].tier < OFFERING_MIN_TIER)) {
    return fail('Offerings must be Legendary or better.');
  }

  // Better offerings return more stones.
  const tierSum = chosen.reduce((s, i) => s + GRADE_BY_ID[i.grade].tier, 0);
  const stones = Math.max(1, Math.floor(tierSum / (OFFERING_MIN_TIER * 2)));

  for (const i of chosen) removeItem(state, i.id);
  state.currencies.soulstone += stones;

  const message = `The Cube accepts your offering: +${stones} Soul Stone${stones === 1 ? '' : 's'}.`;
  pushLog(state, 'cube', message, '#ff6b6b');
  return { ok: true, message };
}

/* ----------------------------------------------------------- 8. Inscription */

export function inscriptionCost(item: Item): Partial<Record<CurrencyId, number>> {
  const tier = GRADE_BY_ID[item.grade].tier;
  return {
    gold: Math.ceil(9000 * Math.pow(tier, 1.9) * (1 + item.ilvl * 0.06)),
    essence: Math.ceil(20 * Math.pow(tier, 1.6)),
    gem: Math.ceil(5 * Math.pow(tier, 1.3)),
  };
}

/**
 * Raise an item one grade. All existing affixes are rescaled to the new grade
 * power and one fresh affix is added, matching the "slots equal tier" rule.
 */
export function inscribe(state: GameState, itemId: string): CubeResult {
  if (!isCubeUnlocked(state, 'inscription')) return fail('Inscription unlocks at level 25.');
  const item = state.items[itemId];
  if (!item) return fail('Item not found.');

  const up = nextGrade(item.grade);
  if (!up) return fail('Already Cosmic.');

  const cost = inscriptionCost(item);
  if (!canAfford(state, cost)) return fail(`Need ${costLabel(cost)}.`);

  const rng = stateRng(state);
  const oldPower = GRADE_BY_ID[item.grade].power;
  const newPower = GRADE_BY_ID[up].power;
  const ratio = newPower / oldPower;

  for (const a of item.affixes) a.value *= ratio;
  item.implicit.value *= ratio;

  // Add the affix slot the new grade grants.
  const existing = new Set<StatKey>(item.affixes.map((a) => a.stat));
  const options = AFFIX_POOL.filter((a) => !existing.has(a.stat));
  if (options.length > 0) {
    const def = rng.weighted(options, (a) => a.weight);
    const quality = rng.next();
    const roll = def.min + (def.max - def.min) * quality;
    const scale = 1 + (itemPowerAt(item.ilvl) - 1) * def.ilvlScale;
    item.affixes.push({ stat: def.stat, quality, value: roll * scale * newPower });
  }

  item.grade = up;
  pay(state, cost);
  commitRng(state, rng);

  pushLog(state, 'cube', `Inscribed ${item.name} to ${GRADE_BY_ID[up].name}.`, GRADE_BY_ID[up].color);
  return { ok: true, message: `Raised to ${GRADE_BY_ID[up].name}.`, produced: [item] };
}
