import { DIFFICULTY_BY_ID, DIFFICULTY_ORDER } from './balance';
import type { DifficultyId, StageDef } from './types';

/**
 * 3 Acts × 10 stages × 4 difficulties = 120 stages.
 *
 * Stages 1-9 of an Act are wave fights; X-10 is always the Act boss and costs
 * a Soul Stone — but only on a clear, never on a failed attempt.
 */

interface ActLayout {
  act: number;
  /** Zone used for stages 1-5 and 6-10 respectively. */
  zones: [string, string];
  names: string[];
  bossId: string;
  bossName: string;
}

const ACTS: ActLayout[] = [
  {
    act: 1,
    zones: ['pasture', 'cursed'],
    names: [
      'Waking Meadow',
      'Old Mill Road',
      'Brambleditch',
      'The Fallow',
      'Ashen Crossing',
      'Broken Chapel',
      'Gravewatch',
      'The Hollow',
      'Cursed Land',
      'Warlord’s Camp',
    ],
    bossId: 'boss_warlord',
    bossName: 'Grosk the Warlord',
  },
  {
    act: 2,
    zones: ['desert', 'tomb'],
    names: [
      'Sunbleached Flats',
      'Caravan Wreck',
      'Glass Dunes',
      'The Long Thirst',
      'Buried Gate',
      'Pillar Hall',
      'Salt Catacombs',
      'Vault of Names',
      'Sunken Nave',
      'The Unsleeping Throne',
    ],
    bossId: 'boss_lich',
    bossName: 'Ammun the Unsleeping',
  },
  {
    act: 3,
    zones: ['frozen', 'hell'],
    names: [
      'Rimefall',
      'The White Silence',
      'Glacier Teeth',
      'Windscour Pass',
      'The Last Cairn',
      'Cinder Gate',
      'Brimstone March',
      'The Screaming Vent',
      'Lake of Ash',
      'Throne of Ash',
    ],
    bossId: 'boss_archdemon',
    bossName: 'Vurgoth, Throne of Ash',
  },
];

/** Monster level at Normal for stage N of act A (1-indexed, 1..30 overall). */
function normalMonsterLevel(act: number, index: number): number {
  const overall = (act - 1) * 10 + index; // 1..30
  return Math.max(1, Math.round(overall * 1.08));
}

/** Waves grow from 10 in the opening stage to 13 by the end of an Act. */
function normalWaves(index: number): number {
  return 10 + Math.floor((index - 1) / 3);
}

function packSizeFor(act: number, index: number): [number, number] {
  const lo = 2 + Math.floor((act - 1) * 0.8 + index / 5);
  return [lo, lo + 2];
}

/** The 30 base stages, before difficulty scaling. */
export const BASE_STAGES: readonly StageDef[] = ACTS.flatMap((layout) =>
  layout.names.map((name, i): StageDef => {
    const index = i + 1;
    const isBoss = index === 10;
    return {
      id: `${layout.act}-${index}`,
      act: layout.act,
      index,
      name,
      zoneId: index <= 5 ? layout.zones[0] : layout.zones[1],
      waves: isBoss ? 1 : normalWaves(index),
      packSize: packSizeFor(layout.act, index),
      monsterLevel: normalMonsterLevel(layout.act, index),
      isBoss,
      ...(isBoss ? { bossId: layout.bossId } : {}),
    };
  }),
);

export const STAGE_BY_ID: Record<string, StageDef> = Object.fromEntries(BASE_STAGES.map((s) => [s.id, s]));

/** Ordered ids, "1-1" … "3-10". */
export const STAGE_IDS: readonly string[] = BASE_STAGES.map((s) => s.id);

export function bossNameForAct(act: number): string {
  return ACTS.find((a) => a.act === act)?.bossName ?? 'Boss';
}

/* --------------------------------------------------- difficulty resolution */

/** A stage with its difficulty scaling already folded in. */
export interface ResolvedStage {
  def: StageDef;
  difficulty: DifficultyId;
  /** Unique across all 120: "hell/2-7". */
  key: string;
  waves: number;
  monsterLevel: number;
  packSize: [number, number];
  hpMult: number;
  damageMult: number;
  rewardMult: number;
  gradeBonus: number;
  /** Item level of drops here. */
  ilvl: number;
}

export function stageKey(difficulty: DifficultyId, stageId: string): string {
  return `${difficulty}/${stageId}`;
}

export function resolveStage(stageId: string, difficulty: DifficultyId): ResolvedStage {
  const def = STAGE_BY_ID[stageId];
  if (!def) throw new Error(`unknown stage ${stageId}`);
  const d = DIFFICULTY_BY_ID[difficulty];

  // Monster level climbs into each difficulty's advertised band.
  const [lo, hi] = d.levelRange;
  const t = ((def.act - 1) * 10 + def.index - 1) / 29; // 0..1 across the act run
  const monsterLevel = Math.round(lo + (hi - lo) * t);

  const waves = def.isBoss ? 1 : def.waves + d.bonusWaves;
  const packGrowth = Math.round(d.index * 1.2);

  return {
    def,
    difficulty,
    key: stageKey(difficulty, stageId),
    waves,
    monsterLevel,
    packSize: [def.packSize[0] + packGrowth, def.packSize[1] + packGrowth],
    hpMult: d.hpMult,
    damageMult: d.damageMult,
    rewardMult: d.rewardMult,
    gradeBonus: d.gradeBonus,
    ilvl: Math.max(1, Math.round(monsterLevel * 1.05 + (def.isBoss ? 4 : 0))),
  };
}

/** Every stage on every difficulty, in play order. */
export function allStages(): ResolvedStage[] {
  const out: ResolvedStage[] = [];
  for (const d of DIFFICULTY_ORDER) for (const id of STAGE_IDS) out.push(resolveStage(id, d));
  return out;
}

/** The stage that follows this one, rolling over into the next difficulty. */
export function nextStage(stageId: string, difficulty: DifficultyId): { stageId: string; difficulty: DifficultyId } | null {
  const i = STAGE_IDS.indexOf(stageId);
  if (i < 0) return null;
  if (i < STAGE_IDS.length - 1) return { stageId: STAGE_IDS[i + 1]!, difficulty };
  const di = DIFFICULTY_ORDER.indexOf(difficulty);
  if (di < DIFFICULTY_ORDER.length - 1) return { stageId: STAGE_IDS[0]!, difficulty: DIFFICULTY_ORDER[di + 1]! };
  return null; // Torment 3-10 is the end of the run.
}
