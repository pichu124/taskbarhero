import { SAVE_VERSION, newGame, syncItemCounter } from './state';
import type { GameState } from './state';
import type { Item } from './types';

const STORAGE_KEY = 'taskbarhero.save.v1';

/** Anything missing from an older save is filled in from a fresh profile. */
function migrate(raw: Partial<GameState>): GameState {
  const base = newGame();

  const state: GameState = {
    ...base,
    ...raw,
    version: SAVE_VERSION,
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    totals: { ...base.totals, ...(raw.totals ?? {}) },
    currencies: { ...base.currencies, ...(raw.currencies ?? {}) },
    progress: { ...base.progress, ...(raw.progress ?? {}) },
    heroes: raw.heroes && raw.heroes.length > 0 ? raw.heroes : base.heroes,
    roster: raw.roster && raw.roster.length > 0 ? raw.roster : base.roster,
    items: raw.items ?? base.items,
    log: raw.log ?? [],
  };

  // A save written mid-combat can carry a hero with 0 hp and no revive timer;
  // clear that so the party is not permanently dead on load.
  for (const hero of state.heroes) {
    hero.reviveTimer = 0;
    if (!Number.isFinite(hero.currentHp) || hero.currentHp < 0) hero.currentHp = 0;
    const alloc = hero.allocated ?? ({} as Partial<typeof hero.allocated>);
    hero.allocated = {
      str: alloc.str ?? 0,
      dex: alloc.dex ?? 0,
      int: alloc.int ?? 0,
      vit: alloc.vit ?? 0,
    };
    hero.equipment = hero.equipment ?? {};
  }

  // Drop equipment references to items that no longer exist.
  for (const hero of state.heroes) {
    for (const slot of Object.keys(hero.equipment) as (keyof typeof hero.equipment)[]) {
      const id = hero.equipment[slot];
      if (id && !state.items[id]) delete hero.equipment[slot];
    }
  }

  syncItemCounter(state);
  return state;
}

export function saveGame(state: GameState): boolean {
  try {
    state.lastSeen = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.warn('[taskbarhero] save failed', err);
    return false;
  }
}

export interface LoadResult {
  state: GameState;
  /** Seconds since the save was written; 0 for a brand-new profile. */
  awaySeconds: number;
  isNew: boolean;
}

export function loadGame(): LoadResult {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }

  if (!raw) return { state: newGame(), awaySeconds: 0, isNew: true };

  try {
    const parsed = JSON.parse(raw) as Partial<GameState>;
    const state = migrate(parsed);
    const away = Math.max(0, (Date.now() - (parsed.lastSeen ?? Date.now())) / 1000);
    return { state, awaySeconds: away, isNew: false };
  } catch (err) {
    console.warn('[taskbarhero] save corrupt, starting fresh', err);
    return { state: newGame(), awaySeconds: 0, isNew: true };
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/* -------------------------------------------------------------- import/export */

export function exportSave(state: GameState): string {
  return btoa(unescape(encodeURIComponent(JSON.stringify(state))));
}

export function importSave(encoded: string): GameState | null {
  try {
    const json = decodeURIComponent(escape(atob(encoded.trim())));
    return migrate(JSON.parse(json) as Partial<GameState>);
  } catch {
    return null;
  }
}

/** Used by the inventory panel's "restore" of a corrupt entry. */
export function isItem(value: unknown): value is Item {
  return !!value && typeof value === 'object' && 'slot' in value && 'grade' in value;
}
