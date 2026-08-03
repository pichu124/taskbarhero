import { CLASS_BY_ID, HERO_NAMES, STARTER_CLASSES } from './classes';
import { INVENTORY_CAP, MAX_LEVEL, expToNext, ATTRIBUTE_POINTS_PER_LEVEL } from './balance';
import { compatibleSlots, createItem, itemValue, rollGrade, rollSlot, setItemCounter } from './items';
import { bestEquipmentFor, fullHeroStats } from './stats';
import { Rng } from './rng';
import type {
  ClassId,
  CurrencyId,
  DifficultyId,
  EquipSlot,
  Hero,
  Item,
  LogEntry,
  LogKind,
  Primary,
} from './types';

export const SAVE_VERSION = 1;

export interface Settings {
  /** Automatically equip strictly better drops. */
  autoEquip: boolean;
  /** Spend attribute points on level-up without asking. */
  autoAllocate: boolean;
  /** Grade tier at or below which drops are transmuted on pickup (0 = off). */
  autoTransmuteBelow: number;
  /** Move to the next stage once the current one is cleared. */
  autoAdvance: boolean;
  /** Simulation speed multiplier. */
  speed: number;
  /** Draw the combat strip. Off = pure headless idling, much cheaper. */
  renderCombat: boolean;
  soundEnabled: boolean;
}

export interface Totals {
  kills: number;
  bossKills: number;
  goldEarned: number;
  itemsFound: number;
  stagesCleared: number;
  wipes: number;
  playSeconds: number;
}

export interface Progress {
  stageId: string;
  difficulty: DifficultyId;
  /** stageKey -> number of clears. */
  cleared: Record<string, number>;
  /** Highest difficulty index unlocked. */
  maxDifficulty: number;
}

export interface GameState {
  version: number;
  createdAt: number;
  lastSeen: number;
  heroes: Hero[];
  /** Classes the player owns. The first three are free. */
  roster: ClassId[];
  items: Record<string, Item>;
  currencies: Record<CurrencyId, number>;
  progress: Progress;
  settings: Settings;
  totals: Totals;
  log: LogEntry[];
  rngState: number;
  itemCounter: number;
  logCounter: number;
  heroCounter: number;
}

/* ------------------------------------------------------------- new profile */

export function createHero(state: GameState, classId: ClassId, rng: Rng): Hero {
  const cls = CLASS_BY_ID[classId];
  state.heroCounter += 1;
  const name = HERO_NAMES[(state.heroCounter * 7 + cls.name.length) % HERO_NAMES.length]!;
  const hero: Hero = {
    id: `h${state.heroCounter}`,
    classId,
    name,
    level: 1,
    exp: 0,
    unspentPoints: 0,
    allocated: { str: 0, dex: 0, int: 0, vit: 0 },
    equipment: {},
    currentHp: 0, // filled in on the first stats pass
    reviveTimer: 0,
  };
  void rng;
  return hero;
}

export function newGame(seed = Date.now()): GameState {
  const rng = new Rng(seed >>> 0);
  const state: GameState = {
    version: SAVE_VERSION,
    createdAt: Date.now(),
    lastSeen: Date.now(),
    heroes: [],
    roster: [...STARTER_CLASSES],
    items: {},
    currencies: { gold: 0, material: 0, gem: 0, soulstone: 1, essence: 0 },
    progress: { stageId: '1-1', difficulty: 'normal', cleared: {}, maxDifficulty: 0 },
    settings: {
      autoEquip: true,
      autoAllocate: true,
      autoTransmuteBelow: 0,
      autoAdvance: true,
      speed: 1,
      renderCombat: true,
      soundEnabled: false,
    },
    totals: { kills: 0, bossKills: 0, goldEarned: 0, itemsFound: 0, stagesCleared: 0, wipes: 0, playSeconds: 0 },
    log: [],
    rngState: rng.getState(),
    itemCounter: 0,
    logCounter: 0,
    heroCounter: 0,
  };

  for (const classId of STARTER_CLASSES) {
    state.heroes.push(createHero(state, classId, rng));
  }

  // Everyone starts with a common weapon so the first fight is not hopeless.
  for (const hero of state.heroes) {
    const cls = CLASS_BY_ID[hero.classId];
    const weapon = createItem(rng, cls.weaponSlots[0], 'common', 1);
    addItem(state, weapon);
    hero.equipment[weapon.slot] = weapon.id;
  }

  state.itemCounter = 0; // createItem bumps the module counter; keep them in sync
  syncItemCounter(state);

  for (const hero of state.heroes) {
    const { derived } = fullHeroStats(hero, (id) => state.items[id]);
    hero.currentHp = derived.maxHp;
  }

  pushLog(state, 'system', 'Your heroes take the field.', '#8ce0ff');
  return state;
}

/** Keep the module-level item id counter above anything in the save. */
export function syncItemCounter(state: GameState): void {
  let max = 0;
  for (const id of Object.keys(state.items)) {
    const n = parseInt(id.slice(1), 36);
    if (Number.isFinite(n) && n > max) max = n;
  }
  state.itemCounter = max;
  setItemCounter(max);
}

/* --------------------------------------------------------------- inventory */

export function addItem(state: GameState, item: Item): void {
  state.items[item.id] = item;
}

export function removeItem(state: GameState, id: string): Item | undefined {
  const item = state.items[id];
  if (!item) return undefined;
  // Never leave a dangling reference on a hero.
  for (const hero of state.heroes) {
    for (const slot of Object.keys(hero.equipment) as EquipSlot[]) {
      if (hero.equipment[slot] === id) delete hero.equipment[slot];
    }
  }
  delete state.items[id];
  return item;
}

export function inventoryList(state: GameState): Item[] {
  return Object.values(state.items);
}

/** Items not currently worn by anyone. */
export function equippedIds(state: GameState): Set<string> {
  const set = new Set<string>();
  for (const hero of state.heroes) {
    for (const id of Object.values(hero.equipment)) if (id) set.add(id);
  }
  return set;
}

export function unequippedItems(state: GameState): Item[] {
  const worn = equippedIds(state);
  return Object.values(state.items).filter((i) => !worn.has(i.id));
}

export function itemCount(state: GameState): number {
  return Object.keys(state.items).length;
}

/**
 * Drop an item into the bag, honouring auto-transmute and the inventory cap.
 * Returns the item if it was kept, or null if it was turned into gold.
 */
export function acquireItem(state: GameState, item: Item): Item | null {
  const tier = gradeTierOf(item.grade);

  if (state.settings.autoTransmuteBelow > 0 && tier <= state.settings.autoTransmuteBelow) {
    state.currencies.gold += itemValue(item);
    return null;
  }

  addItem(state, item);
  state.totals.itemsFound += 1;

  if (itemCount(state) > INVENTORY_CAP) {
    autoCullInventory(state);
  }
  return item;
}

function gradeTierOf(grade: Item['grade']): number {
  // Small local import-free lookup keeps this hot path allocation-free.
  const order: Item['grade'][] = [
    'common', 'uncommon', 'rare', 'epic', 'legendary',
    'mythic', 'ancient', 'divine', 'eternal', 'cosmic',
  ];
  return order.indexOf(grade) + 1;
}

/**
 * Item ids the player is currently working with in a UI panel.
 *
 * Auto-cull always removes the *worst* items first, which is exactly what a
 * Synthesis selection is made of — without this, a selection could evaporate
 * between picking it and pressing the button. Transient, never persisted.
 */
export const protectedItems = new Set<string>();

/**
 * When the bag overflows, transmute the worst unlocked, unworn items.
 *
 * Clears down to 90% of capacity rather than exactly to the cap, so a full bag
 * triggers one batch every few hundred drops instead of once per drop — which
 * would otherwise bury the adventure log in one-line notices.
 */
function autoCullInventory(state: GameState): void {
  const target = Math.floor(INVENTORY_CAP * 0.9);
  const worn = equippedIds(state);
  const spare = Object.values(state.items)
    .filter((i) => !worn.has(i.id) && !i.locked && !protectedItems.has(i.id))
    .sort((a, b) => gradeTierOf(a.grade) - gradeTierOf(b.grade) || a.ilvl - b.ilvl);

  let overflow = itemCount(state) - target;
  let gold = 0;
  let culled = 0;
  for (const item of spare) {
    if (overflow <= 0) break;
    gold += itemValue(item);
    removeItem(state, item.id);
    overflow--;
    culled++;
  }
  if (culled > 0) {
    state.currencies.gold += gold;
    pushLog(
      state,
      'cube',
      `Bag full — transmuted ${culled} item${culled === 1 ? '' : 's'} for ${Math.floor(gold)} gold.`,
      '#f7c94b',
    );
  }
}

/* ---------------------------------------------------------------- equipping */

export function equipItem(state: GameState, heroId: string, itemId: string, preferredSlot?: EquipSlot): boolean {
  const hero = state.heroes.find((h) => h.id === heroId);
  const item = state.items[itemId];
  if (!hero || !item) return false;

  const slots = compatibleSlots(item);
  const slot = preferredSlot && slots.includes(preferredSlot) ? preferredSlot : slots.find((s) => !hero.equipment[s]) ?? slots[0];
  if (!slot) return false;

  // Take it off whoever is currently wearing it.
  for (const other of state.heroes) {
    for (const s of Object.keys(other.equipment) as EquipSlot[]) {
      if (other.equipment[s] === itemId) delete other.equipment[s];
    }
  }

  hero.equipment[slot] = itemId;
  return true;
}

export function unequipSlot(state: GameState, heroId: string, slot: EquipSlot): void {
  const hero = state.heroes.find((h) => h.id === heroId);
  if (hero) delete hero.equipment[slot];
}

/**
 * Re-run best-in-bag for the whole party.
 * Heroes are processed strongest-first so the main damage dealer gets priority.
 */
export function autoEquipAll(state: GameState): number {
  const pool = Object.values(state.items);
  const taken = new Set<string>();
  let changes = 0;

  const order = [...state.heroes].sort((a, b) => b.level - a.level);
  for (const hero of order) {
    const chosen = bestEquipmentFor(hero, pool, taken);
    for (const [slot, itemId] of Object.entries(chosen)) {
      if (!itemId) continue;
      taken.add(itemId);
      if (hero.equipment[slot as EquipSlot] !== itemId) {
        hero.equipment[slot as EquipSlot] = itemId;
        changes++;
      }
    }
    // Drop anything the pass did not re-select.
    for (const slot of Object.keys(hero.equipment) as EquipSlot[]) {
      const id = hero.equipment[slot];
      if (id && chosen[slot] !== id) {
        delete hero.equipment[slot];
        changes++;
      }
    }
  }
  return changes;
}

/* ------------------------------------------------------------- progression */

/** Award experience to the whole party, handling multiple level-ups. */
export function grantExp(state: GameState, amount: number): string[] {
  const messages: string[] = [];
  const share = amount / Math.max(1, state.heroes.length);

  for (const hero of state.heroes) {
    if (hero.level >= MAX_LEVEL) continue;
    hero.exp += share;
    let guard = 0;
    while (hero.level < MAX_LEVEL && hero.exp >= expToNext(hero.level) && guard++ < 200) {
      hero.exp -= expToNext(hero.level);
      hero.level += 1;
      hero.unspentPoints += ATTRIBUTE_POINTS_PER_LEVEL;
      messages.push(`${hero.name} reached level ${hero.level}.`);
    }
    if (hero.level >= MAX_LEVEL) hero.exp = 0;
  }
  return messages;
}

export function spendPoint(state: GameState, heroId: string, attr: Primary, count = 1): boolean {
  const hero = state.heroes.find((h) => h.id === heroId);
  if (!hero) return false;
  const n = Math.min(count, hero.unspentPoints);
  if (n <= 0) return false;
  hero.allocated[attr] += n;
  hero.unspentPoints -= n;
  return true;
}

/**
 * Spend every unspent point automatically: two thirds into the class's damage
 * attribute, one third into Vitality so the party does not turn to paper.
 * Returns the number of heroes that changed.
 */
export function autoAllocatePoints(state: GameState): number {
  let changed = 0;
  for (const hero of state.heroes) {
    if (hero.unspentPoints <= 0) continue;
    const primary = CLASS_BY_ID[hero.classId].scaling.primary;
    const points = hero.unspentPoints;
    const toVit = Math.floor(points / 3);
    const toPrimary = points - toVit;

    hero.allocated[primary] += toPrimary;
    hero.allocated.vit += toVit;
    hero.unspentPoints = 0;
    changed++;
  }
  return changed;
}

export function resetPoints(state: GameState, heroId: string): boolean {
  const hero = state.heroes.find((h) => h.id === heroId);
  if (!hero) return false;
  const spent = hero.allocated.str + hero.allocated.dex + hero.allocated.int + hero.allocated.vit;
  if (spent === 0) return false;
  const cost = spent * 250;
  if (state.currencies.gold < cost) return false;
  state.currencies.gold -= cost;
  hero.allocated = { str: 0, dex: 0, int: 0, vit: 0 };
  hero.unspentPoints += spent;
  return true;
}

/** The account level the Cube unlock gates read. */
export function accountLevel(state: GameState): number {
  return state.heroes.reduce((max, h) => Math.max(max, h.level), 1);
}

/* ------------------------------------------------------------------ roster */

export function unlockClass(state: GameState, classId: ClassId): { ok: boolean; reason?: string } {
  if (state.roster.includes(classId)) return { ok: false, reason: 'Already recruited.' };
  const cls = CLASS_BY_ID[classId];

  if (cls.unlock.kind === 'stage') {
    const need = cls.unlock.stage;
    const anyCleared = Object.keys(state.progress.cleared).some((k) => k.endsWith(`/${need}`));
    if (!anyCleared) return { ok: false, reason: `Clear stage ${need} first.` };
  } else if (cls.unlock.kind === 'gold') {
    if (state.currencies.gold < cls.unlock.cost) return { ok: false, reason: 'Not enough gold.' };
    state.currencies.gold -= cls.unlock.cost;
  }

  state.roster.push(classId);
  const rng = new Rng(state.rngState);
  const hero = createHero(state, classId, rng);
  state.rngState = rng.getState();

  const { derived } = fullHeroStats(hero, (id) => state.items[id]);
  // New recruits arrive at the party's average level so they are not dead weight.
  const avg = Math.max(1, Math.round(state.heroes.reduce((s, h) => s + h.level, 0) / Math.max(1, state.heroes.length)));
  hero.level = avg;
  hero.unspentPoints = (avg - 1) * ATTRIBUTE_POINTS_PER_LEVEL;
  hero.currentHp = derived.maxHp;

  state.heroes.push(hero);
  pushLog(state, 'system', `${hero.name} the ${cls.name} joins the party.`, '#8ce0ff');
  return { ok: true };
}

/* --------------------------------------------------------------------- log */

export function pushLog(state: GameState, kind: LogKind, text: string, color?: string): void {
  state.logCounter += 1;
  state.log.push({ id: state.logCounter, kind, text, at: Date.now(), ...(color ? { color } : {}) });
  if (state.log.length > 120) state.log.splice(0, state.log.length - 120);
}

/* ------------------------------------------------------------------- drops */

/** Roll a concrete item for one drop event. */
export function rollDrop(rng: Rng, ilvl: number, gradeBonus: number, magicFind: number): Item {
  const grade = rollGrade(rng, magicFind, gradeBonus);
  const slot = rollSlot(rng);
  return createItem(rng, slot, grade, ilvl);
}

/* ------------------------------------------------------------------ stages */

export function isStageCleared(state: GameState, difficulty: DifficultyId, stageId: string): boolean {
  return (state.progress.cleared[`${difficulty}/${stageId}`] ?? 0) > 0;
}

export function markStageCleared(state: GameState, difficulty: DifficultyId, stageId: string): void {
  const key = `${difficulty}/${stageId}`;
  state.progress.cleared[key] = (state.progress.cleared[key] ?? 0) + 1;
  state.totals.stagesCleared += 1;
}
