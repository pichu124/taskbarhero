/** Shared vocabulary for the whole simulation. */

/* ------------------------------------------------------------------ stats */

/** The four primary attributes. Everything else is derived from these + gear. */
export type Primary = 'str' | 'dex' | 'int' | 'vit';

/**
 * The full stat block. Primaries are points; the rest are either flat values
 * or fractions (0.15 === +15%). Kept as a flat record so gear affixes can add
 * into it without any special-casing.
 */
export interface StatBlock {
  str: number;
  dex: number;
  int: number;
  vit: number;

  /** Flat additions, applied before percentage multipliers. */
  flatAttack: number;
  flatHp: number;
  flatDefense: number;

  /** Multiplicative bonuses, expressed as fractions of the base. */
  attackPct: number;
  hpPct: number;
  defensePct: number;

  attackSpeed: number; // fraction; +0.20 => 20% faster swings
  critChance: number; // fraction, clamped to CRIT_CHANCE_CAP
  critDamage: number; // fraction ADDED to the base crit multiplier
  lifeSteal: number; // fraction of damage dealt returned as hp
  /** Flat hp per second, independent of damage dealt. */
  regen: number;

  /** Fractional reduction of incoming damage, diminishing via the armour curve. */
  armor: number;
  /** Chance to ignore an incoming hit entirely. */
  dodge: number;

  /** Bonus to gold and magic-find rolls. */
  goldFind: number;
  magicFind: number;
  /** Bonus experience gained. */
  expBonus: number;
}

export type StatKey = keyof StatBlock;

/* ------------------------------------------------------------------ heroes */

export type ClassId = 'knight' | 'ranger' | 'sorcerer' | 'priest' | 'hunter' | 'slayer';

export type ClassRole = 'tank' | 'dps' | 'support';

export interface HeroClass {
  id: ClassId;
  name: string;
  role: ClassRole;
  blurb: string;
  /** Free from the start, unlocked by progress, or a paid-DLC stand-in. */
  unlock: { kind: 'starter' } | { kind: 'stage'; stage: string } | { kind: 'gold'; cost: number };
  /** Attributes at level 1. */
  base: Record<Primary, number>;
  /** Attributes gained automatically per level. */
  growth: Record<Primary, number>;
  /** Which primary converts into attack power, and how hard. */
  scaling: { primary: Primary; perPoint: number };
  /** Seconds between attacks before attack-speed bonuses. */
  baseAttackInterval: number;
  /** Attack reach in strip pixels. Melee sits ~14, bows ~90. */
  range: number;
  /** Movement speed in strip pixels per second. */
  moveSpeed: number;
  /** Palette used by the procedural sprite generator. */
  palette: { skin: string; primary: string; secondary: string; accent: string };
  /** Which gear the class prefers; used by auto-equip scoring. */
  weaponSlots: [EquipSlot, EquipSlot];
  skills: SkillDef[];
}

export interface SkillDef {
  id: string;
  name: string;
  description: string;
  /** Seconds between casts. */
  cooldown: number;
  /** Level at which the skill becomes available. */
  unlockLevel: number;
  kind: SkillKind;
  /** Magnitude — meaning depends on `kind`. */
  power: number;
  /** Splash radius in strip pixels, for aoe skills. */
  radius?: number;
  /** Duration in seconds, for buffs and damage-over-time. */
  duration?: number;
}

export type SkillKind =
  | 'strike' // single-target burst, multiplier on attack
  | 'cleave' // aoe burst around the target
  | 'heal' // restore hp to the most wounded ally
  | 'buff_attack' // temporary party attack bonus
  | 'shield' // temporary absorb on the caster
  | 'volley' // several small hits spread over the wave
  | 'execute'; // bonus damage against low-hp targets

export interface Hero {
  id: string;
  classId: ClassId;
  name: string;
  level: number;
  exp: number;
  /** Unspent attribute points from levelling. */
  unspentPoints: number;
  /** Player-allocated attribute points. */
  allocated: Record<Primary, number>;
  /** itemId per slot; slots absent from the map are empty. */
  equipment: Partial<Record<EquipSlot, string>>;
  /** Persisted across waves — heroes do not heal to full between fights. */
  currentHp: number;
  /** Seconds remaining until a dead hero returns to the fight. */
  reviveTimer: number;
}

/* ------------------------------------------------------------------- items */

/**
 * Ten rarity grades. A grade's index is also its number of affix ("stat cube")
 * slots, which is what makes high grades worth chasing.
 */
export type Grade =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythic'
  | 'ancient'
  | 'divine'
  | 'eternal'
  | 'cosmic';

export interface GradeDef {
  id: Grade;
  name: string;
  /** 1-10; equals the number of affix slots on the item. */
  tier: number;
  color: string;
  /** Multiplier applied to the item's implicit stats. */
  power: number;
  /** Relative drop weight at the baseline; magic find shifts this. */
  weight: number;
  /** Gold value multiplier when transmuted in the Cube. */
  value: number;
}

export type EquipCategory = 'weapon' | 'armor' | 'accessory' | 'relic';

export type EquipSlot =
  // weapons (4)
  | 'sword'
  | 'bow'
  | 'staff'
  | 'offhand'
  // armour (6)
  | 'helmet'
  | 'chest'
  | 'gloves'
  | 'boots'
  | 'belt'
  | 'shoulders'
  // accessories (6)
  | 'ring1'
  | 'ring2'
  | 'amulet'
  | 'earring'
  | 'charm'
  | 'talisman'
  // relics (4)
  | 'rune1'
  | 'rune2'
  | 'banner'
  | 'pet';

export interface SlotDef {
  id: EquipSlot;
  name: string;
  category: EquipCategory;
  /**
   * Slots that share a family accept each other's items — a ring drop fits
   * either ring slot, a rune fits either rune slot.
   */
  family: string;
  /** Which stat the slot's implicit bonus favours. */
  implicit: StatKey;
  /** Base magnitude of the implicit at item level 1. */
  implicitBase: number;
  /** Materials consumed when crafting this slot in the Cube. */
  craftCost: Partial<Record<CurrencyId, number>>;
  /** Slots restricted to specific classes (weapons); empty means universal. */
  classes?: ClassId[];
}

export interface Affix {
  /** Which stat this affix grants. */
  stat: StatKey;
  /** Rolled magnitude, already scaled by item level and grade. */
  value: number;
  /** 0..1 — where in the possible range this roll landed. Shown as a quality bar. */
  quality: number;
}

export interface Item {
  id: string;
  slot: EquipSlot;
  grade: Grade;
  /** Item level; drives both implicit and affix magnitudes. */
  ilvl: number;
  name: string;
  affixes: Affix[];
  /** Implicit bonus granted by the slot itself. */
  implicit: Affix;
  /** True once the player has seen it in the inventory panel. */
  seen: boolean;
  /** Protected from bulk salvage/transmute. */
  locked: boolean;
}

/* -------------------------------------------------------------- currencies */

export type CurrencyId = 'gold' | 'material' | 'gem' | 'soulstone' | 'essence';

export interface CurrencyDef {
  id: CurrencyId;
  name: string;
  symbol: string;
  color: string;
  blurb: string;
}

/* ------------------------------------------------------------------ stages */

export type DifficultyId = 'normal' | 'nightmare' | 'hell' | 'torment';

export interface DifficultyDef {
  id: DifficultyId;
  name: string;
  index: number;
  /** Recommended level band, shown in the stage select. */
  levelRange: [number, number];
  /** Multipliers applied on top of the stage's own curve. */
  hpMult: number;
  damageMult: number;
  rewardMult: number;
  /** Extra waves added per stage at this difficulty. */
  bonusWaves: number;
  /** Additive magic-find style bonus to grade rolls. */
  gradeBonus: number;
  color: string;
}

export interface ZoneDef {
  id: string;
  name: string;
  act: number;
  /** Background gradient stops for the combat strip. */
  sky: [string, string];
  ground: string;
  /** Decorative silhouette style drawn behind the fight. */
  scenery: 'grass' | 'ruins' | 'dunes' | 'tomb' | 'ice' | 'hell';
  /** Monster archetypes that spawn here. */
  monsters: string[];
}

export interface StageDef {
  /** e.g. "1-4". Unique within a difficulty. */
  id: string;
  act: number;
  index: number; // 1..10
  name: string;
  zoneId: string;
  /** Waves before the stage completes, at Normal. */
  waves: number;
  /** Monsters per wave, at Normal. */
  packSize: [number, number];
  /** Monster level at Normal. */
  monsterLevel: number;
  isBoss: boolean;
  bossId?: string;
}

export interface MonsterDef {
  id: string;
  name: string;
  /** Relative multipliers against the stage baseline. */
  hp: number;
  attack: number;
  defense: number;
  attackInterval: number;
  moveSpeed: number;
  range: number;
  /** Sprite palette + silhouette used by the procedural generator. */
  sprite: { body: string; detail: string; shape: MonsterShape };
  /** Extra gold/exp weight. */
  bounty: number;
  /** Bosses get a skill of their own. */
  skill?: SkillDef;
}

export type MonsterShape = 'blob' | 'imp' | 'skeleton' | 'beast' | 'knight' | 'flyer' | 'colossus';

/* ------------------------------------------------------------------ combat */

export type Side = 'hero' | 'monster';

/** A live combatant inside the running fight. Not persisted directly. */
export interface Combatant {
  uid: number;
  side: Side;
  /** Hero id, or monster def id. */
  refId: string;
  name: string;
  level: number;
  x: number;
  hp: number;
  maxHp: number;
  attack: number;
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
  /** Seconds until the next swing lands. */
  attackCooldown: number;
  /** Per-skill remaining cooldown, keyed by skill id. */
  skillCooldowns: Record<string, number>;
  skills: SkillDef[];
  /** Temporary absorb pool from shields. */
  shield: number;
  /** Active timed modifiers. */
  buffs: Buff[];
  isBoss: boolean;
  /** Monsters only — which silhouette to draw. */
  shape?: MonsterShape;
  /** Heroes only — drives sprite body and weapon. */
  classId?: ClassId;
  palette?: { skin: string; primary: string; secondary: string; accent: string };
  /** Purely visual: seconds since the last swing, for the lunge animation. */
  swingAnim: number;
  hurtAnim: number;
  /** Elite monsters roll a bonus prefix and drop better loot. */
  elite?: EliteKind;
}

export type EliteKind = 'swift' | 'armored' | 'vicious' | 'vampiric';

export interface Buff {
  id: string;
  stat: 'attack' | 'defense' | 'attackSpeed';
  /** Fractional bonus. */
  amount: number;
  remaining: number;
}

/** Floating text / hit sparks emitted by the sim for the renderer to draw. */
export interface FloatText {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  color: string;
  scale: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

/* -------------------------------------------------------------- log & meta */

export type LogKind = 'loot' | 'level' | 'stage' | 'death' | 'cube' | 'system';

export interface LogEntry {
  id: number;
  kind: LogKind;
  text: string;
  /** ms timestamp. */
  at: number;
  color?: string;
}
