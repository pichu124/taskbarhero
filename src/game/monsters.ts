import type { MonsterDef, ZoneDef } from './types';

/**
 * Six zones across three acts, matching the original's Green Fields → Cursed
 * Lands → Desert → Tomb → Frozen Wastes → Hell run.
 */
export const ZONES: readonly ZoneDef[] = [
  {
    id: 'pasture',
    name: 'Green Fields',
    act: 1,
    sky: ['#7fb2e5', '#cfe6f5'],
    ground: '#4e8c46',
    scenery: 'grass',
    monsters: ['slime', 'rat', 'boar', 'bandit'],
  },
  {
    id: 'cursed',
    name: 'Cursed Lands',
    act: 1,
    sky: ['#4a4270', '#7a6b9c'],
    ground: '#3e3552',
    scenery: 'ruins',
    monsters: ['ghoul', 'skeleton', 'wraith', 'bandit'],
  },
  {
    id: 'desert',
    name: 'Scorched Dunes',
    act: 2,
    sky: ['#e8b366', '#f7e0b0'],
    ground: '#c99a52',
    scenery: 'dunes',
    monsters: ['scarab', 'jackal', 'sandwyrm', 'raider'],
  },
  {
    id: 'tomb',
    name: 'Sunken Tomb',
    act: 2,
    sky: ['#3b3a4a', '#5e5a6e'],
    ground: '#2f2c3a',
    scenery: 'tomb',
    monsters: ['mummy', 'skeleton', 'scarab', 'tombguard'],
  },
  {
    id: 'frozen',
    name: 'Frozen Wastes',
    act: 3,
    sky: ['#8fb8d8', '#dceaf5'],
    ground: '#b9cfdd',
    scenery: 'ice',
    monsters: ['icewolf', 'frostshade', 'yeti', 'revenant'],
  },
  {
    id: 'hell',
    name: 'The Inferno',
    act: 3,
    sky: ['#5a1418', '#a33320'],
    ground: '#3d1010',
    scenery: 'hell',
    monsters: ['imp', 'hellhound', 'demon', 'revenant'],
  },
] as const;

export const ZONE_BY_ID: Record<string, ZoneDef> = Object.fromEntries(ZONES.map((z) => [z.id, z]));

/**
 * Monster stats are multipliers against the stage's level baseline, so one
 * table covers all four difficulties.
 */
export const MONSTERS: readonly MonsterDef[] = [
  // ---- Act 1
  { id: 'slime', name: 'Slime', hp: 0.85, attack: 0.8, defense: 0.7, attackInterval: 1.5, moveSpeed: 26, range: 14, bounty: 0.9, sprite: { body: '#6fcf7f', detail: '#3f8a4c', shape: 'blob' } },
  { id: 'rat', name: 'Giant Rat', hp: 0.7, attack: 0.95, defense: 0.6, attackInterval: 1.0, moveSpeed: 46, range: 14, bounty: 0.95, sprite: { body: '#8a7a6a', detail: '#57493d', shape: 'beast' } },
  { id: 'boar', name: 'Tusked Boar', hp: 1.35, attack: 1.15, defense: 1.0, attackInterval: 1.4, moveSpeed: 38, range: 15, bounty: 1.2, sprite: { body: '#7d5a3c', detail: '#4a3222', shape: 'beast' } },
  { id: 'bandit', name: 'Bandit', hp: 1.0, attack: 1.2, defense: 1.1, attackInterval: 1.2, moveSpeed: 40, range: 16, bounty: 1.15, sprite: { body: '#9b5f4a', detail: '#3b2a24', shape: 'knight' } },
  { id: 'ghoul', name: 'Ghoul', hp: 1.15, attack: 1.1, defense: 0.9, attackInterval: 1.25, moveSpeed: 34, range: 14, bounty: 1.1, sprite: { body: '#8fa07a', detail: '#4e5a41', shape: 'imp' } },
  { id: 'skeleton', name: 'Skeleton', hp: 0.95, attack: 1.25, defense: 1.2, attackInterval: 1.1, moveSpeed: 36, range: 15, bounty: 1.15, sprite: { body: '#dcd8c8', detail: '#8a8474', shape: 'skeleton' } },
  { id: 'wraith', name: 'Wraith', hp: 0.9, attack: 1.5, defense: 0.7, attackInterval: 1.3, moveSpeed: 52, range: 40, bounty: 1.35, sprite: { body: '#9a8ad0', detail: '#4d4270', shape: 'flyer' } },

  // ---- Act 2
  { id: 'scarab', name: 'Scarab', hp: 1.0, attack: 1.0, defense: 1.6, attackInterval: 1.1, moveSpeed: 44, range: 14, bounty: 1.1, sprite: { body: '#4f6f8a', detail: '#2b3f52', shape: 'blob' } },
  { id: 'jackal', name: 'Jackal', hp: 0.85, attack: 1.35, defense: 0.8, attackInterval: 0.85, moveSpeed: 58, range: 14, bounty: 1.2, sprite: { body: '#c99a52', detail: '#7a5a2c', shape: 'beast' } },
  { id: 'sandwyrm', name: 'Sand Wyrm', hp: 1.8, attack: 1.3, defense: 1.2, attackInterval: 1.6, moveSpeed: 30, range: 20, bounty: 1.6, sprite: { body: '#d8b070', detail: '#8a6a38', shape: 'colossus' } },
  { id: 'raider', name: 'Dune Raider', hp: 1.2, attack: 1.4, defense: 1.2, attackInterval: 1.05, moveSpeed: 44, range: 16, bounty: 1.3, sprite: { body: '#b08050', detail: '#4a3520', shape: 'knight' } },
  { id: 'mummy', name: 'Mummy', hp: 1.7, attack: 1.15, defense: 1.4, attackInterval: 1.5, moveSpeed: 24, range: 15, bounty: 1.35, sprite: { body: '#d6cdb0', detail: '#8a7f60', shape: 'imp' } },
  { id: 'tombguard', name: 'Tomb Guard', hp: 2.1, attack: 1.35, defense: 1.9, attackInterval: 1.35, moveSpeed: 30, range: 16, bounty: 1.7, sprite: { body: '#a8933f', detail: '#4d4420', shape: 'knight' } },

  // ---- Act 3
  { id: 'icewolf', name: 'Ice Wolf', hp: 1.2, attack: 1.5, defense: 1.0, attackInterval: 0.8, moveSpeed: 62, range: 14, bounty: 1.35, sprite: { body: '#cfe4f2', detail: '#7fa0b8', shape: 'beast' } },
  { id: 'frostshade', name: 'Frost Shade', hp: 1.05, attack: 1.75, defense: 0.8, attackInterval: 1.25, moveSpeed: 50, range: 52, bounty: 1.5, sprite: { body: '#a8d8f0', detail: '#4a7a96', shape: 'flyer' } },
  { id: 'yeti', name: 'Yeti', hp: 2.6, attack: 1.6, defense: 1.5, attackInterval: 1.7, moveSpeed: 28, range: 18, bounty: 1.9, sprite: { body: '#eef4f8', detail: '#9ab0c0', shape: 'colossus' } },
  { id: 'revenant', name: 'Revenant', hp: 1.5, attack: 1.7, defense: 1.4, attackInterval: 1.15, moveSpeed: 40, range: 16, bounty: 1.7, sprite: { body: '#7a8a8a', detail: '#3a4444', shape: 'skeleton' } },
  { id: 'imp', name: 'Imp', hp: 0.9, attack: 1.7, defense: 0.9, attackInterval: 0.9, moveSpeed: 60, range: 34, bounty: 1.45, sprite: { body: '#e05a3a', detail: '#7a2418', shape: 'imp' } },
  { id: 'hellhound', name: 'Hellhound', hp: 1.6, attack: 1.9, defense: 1.2, attackInterval: 0.85, moveSpeed: 66, range: 15, bounty: 1.8, sprite: { body: '#8a2a1a', detail: '#3d0e0a', shape: 'beast' } },
  { id: 'demon', name: 'Demon', hp: 2.4, attack: 2.0, defense: 1.7, attackInterval: 1.3, moveSpeed: 38, range: 18, bounty: 2.2, sprite: { body: '#b03a2a', detail: '#4a1210', shape: 'colossus' } },

  // ---- Act bosses. Each is a wall of hp with one signature ability.
  {
    id: 'boss_warlord',
    name: 'Grosk the Warlord',
    hp: 16,
    attack: 2.1,
    defense: 2.0,
    attackInterval: 1.5,
    moveSpeed: 26,
    range: 22,
    bounty: 22,
    sprite: { body: '#a04a3a', detail: '#3d1a16', shape: 'colossus' },
    skill: { id: 'boss_slam', name: 'Ground Slam', description: 'Slams the lane.', cooldown: 8, unlockLevel: 1, kind: 'cleave', power: 2.4, radius: 120 },
  },
  {
    id: 'boss_lich',
    name: 'Ammun the Unsleeping',
    hp: 26,
    attack: 2.5,
    defense: 2.3,
    attackInterval: 1.4,
    moveSpeed: 24,
    range: 90,
    bounty: 32,
    sprite: { body: '#c8b060', detail: '#4a3d18', shape: 'skeleton' },
    skill: { id: 'boss_curse', name: 'Withering Curse', description: 'Drains the party.', cooldown: 7, unlockLevel: 1, kind: 'cleave', power: 2.8, radius: 200 },
  },
  {
    id: 'boss_archdemon',
    name: 'Vurgoth, Throne of Ash',
    hp: 44,
    attack: 3.1,
    defense: 2.7,
    attackInterval: 1.35,
    moveSpeed: 28,
    range: 34,
    bounty: 48,
    sprite: { body: '#d0402a', detail: '#3d0a08', shape: 'colossus' },
    skill: { id: 'boss_inferno', name: 'Inferno', description: 'Engulfs the whole lane.', cooldown: 6, unlockLevel: 1, kind: 'cleave', power: 3.4, radius: 260 },
  },
] as const;

export const MONSTER_BY_ID: Record<string, MonsterDef> = Object.fromEntries(MONSTERS.map((m) => [m.id, m]));

/** Elite modifiers rolled onto a small fraction of spawns. */
export const ELITE_MODS = {
  swift: { name: 'Swift', hp: 1.2, attack: 1.0, speed: 1.6, interval: 0.75, color: '#7ef0e0' },
  armored: { name: 'Armored', hp: 2.6, attack: 1.0, speed: 0.8, interval: 1.1, color: '#b8c2cc' },
  vicious: { name: 'Vicious', hp: 1.5, attack: 1.8, speed: 1.0, interval: 1.0, color: '#ff5f5f' },
  vampiric: { name: 'Vampiric', hp: 2.0, attack: 1.3, speed: 1.1, interval: 0.95, color: '#b464e8' },
} as const;
