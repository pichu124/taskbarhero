import {
  BREATHER_REGEN,
  GROUND_Y,
  HERO_ADVANCE_LIMIT,
  HERO_SPAWN_X,
  LANE_WIDTH,
  MONSTER_SPAWN_X,
  REVIVE_SECONDS,
  WAVE_INTERVAL,
  WIPE_PENALTY_SECONDS,
  clamp,
  fmt,
  monsterBaseAttack,
  monsterBaseDefense,
  monsterBaseHp,
  monsterExp,
  monsterGold,
} from './balance';
import { CLASS_BY_ID } from './classes';
import { ELITE_MODS, MONSTER_BY_ID, ZONE_BY_ID } from './monsters';
import { armorReduction, defenseReduction } from './stats';
import type { DerivedStats } from './stats';
import type { ResolvedStage } from './stages';
import type { Rng } from './rng';
import type {
  Combatant,
  EliteKind,
  FloatText,
  Hero,
  LogKind,
  Particle,
  SkillDef,
  MonsterShape,
} from './types';

/** A travelling shot, drawn by the renderer between fire and impact. */
export interface Projectile {
  x: number;
  y: number;
  tx: number;
  ty: number;
  t: number;
  speed: number;
  color: string;
  kind: 'arrow' | 'bolt' | 'orb';
}

export interface CombatState {
  stageKey: string;
  wave: number;
  totalWaves: number;
  combatants: Combatant[];
  /** Seconds until the next wave walks in. */
  breather: number;
  /** Seconds the party spends dead after a wipe. */
  wipeTimer: number;
  floats: FloatText[];
  particles: Particle[];
  projectiles: Projectile[];
  uidCounter: number;
  killsThisStage: number;
  /** Seconds spent on the current stage attempt. */
  elapsed: number;
  /** Set on the tick the stage finishes; the engine consumes and clears it. */
  finished: boolean;
}

/** Rewards and notifications produced by a batch of ticks. */
export interface CombatOutcome {
  gold: number;
  exp: number;
  kills: number;
  /** Item levels + grade bonus for each drop the engine should roll. */
  drops: { ilvl: number; gradeBonus: number; magicFindFrom: number }[];
  stageCleared: boolean;
  wiped: boolean;
  logs: { kind: LogKind; text: string; color?: string }[];
  bossKilled: boolean;
  /** Soul Stones found this batch. */
  soulstones: number;
}

export function emptyOutcome(): CombatOutcome {
  return {
    gold: 0,
    exp: 0,
    kills: 0,
    drops: [],
    stageCleared: false,
    wiped: false,
    logs: [],
    bossKilled: false,
    soulstones: 0,
  };
}

/** Per-hero snapshot handed to combat; recomputed by the engine when gear changes. */
export interface HeroBattle {
  hero: Hero;
  derived: DerivedStats;
  skills: SkillDef[];
}

export interface CombatContext {
  stage: ResolvedStage;
  party: HeroBattle[];
  rng: Rng;
  /** Party-wide magic find, already averaged. */
  magicFind: number;
  goldFind: number;
  expBonus: number;
  /** When false the renderer-facing particle/float arrays are left empty. */
  visuals: boolean;
}

/* ------------------------------------------------------------------ setup */

export function createCombat(ctx: CombatContext): CombatState {
  const state: CombatState = {
    stageKey: ctx.stage.key,
    wave: 1,
    totalWaves: ctx.stage.waves,
    combatants: [],
    breather: 0.6,
    wipeTimer: 0,
    floats: [],
    particles: [],
    projectiles: [],
    uidCounter: 1,
    killsThisStage: 0,
    elapsed: 0,
    finished: false,
  };
  spawnParty(state, ctx);
  return state;
}

function spawnParty(state: CombatState, ctx: CombatContext): void {
  for (let i = 0; i < ctx.party.length; i++) {
    const pb = ctx.party[i]!;
    state.combatants.push(makeHeroCombatant(state, pb, i));
  }
}

function makeHeroCombatant(state: CombatState, pb: HeroBattle, index: number): Combatant {
  const d = pb.derived;
  const cls = CLASS_BY_ID[pb.hero.classId];
  const hp = pb.hero.currentHp > 0 ? Math.min(pb.hero.currentHp, d.maxHp) : d.maxHp;
  return {
    classId: pb.hero.classId,
    palette: cls.palette,
    uid: state.uidCounter++,
    side: 'hero',
    refId: pb.hero.id,
    name: pb.hero.name,
    level: pb.hero.level,
    // Melee stands forward, ranged hangs back.
    x: HERO_SPAWN_X - index * 16 + (d.range > 40 ? -14 : 10),
    hp,
    maxHp: d.maxHp,
    attack: d.attack,
    defense: d.defense,
    armor: d.armor,
    dodge: d.dodge,
    critChance: d.critChance,
    critDamage: d.critDamage,
    lifeSteal: d.lifeSteal,
    regen: d.regen,
    attackInterval: d.attackInterval,
    range: d.range,
    moveSpeed: d.moveSpeed,
    attackCooldown: 0.2 + index * 0.12,
    skillCooldowns: {},
    skills: pb.skills,
    shield: 0,
    buffs: [],
    isBoss: false,
    swingAnim: 0,
    hurtAnim: 0,
  };
}

/** Rebuild hero combatants in place after a gear or level change. */
export function refreshParty(state: CombatState, ctx: CombatContext): void {
  const byId = new Map(ctx.party.map((p) => [p.hero.id, p]));
  const kept: Combatant[] = [];

  for (const c of state.combatants) {
    if (c.side !== 'hero') {
      kept.push(c);
      continue;
    }
    const pb = byId.get(c.refId);
    if (!pb) continue; // hero was removed from the party
    // Preserve the hp *fraction* so a big life upgrade does not feel like a heal.
    const frac = c.maxHp > 0 ? clamp(c.hp / c.maxHp, 0, 1) : 1;
    const d = pb.derived;
    c.level = pb.hero.level;
    c.maxHp = d.maxHp;
    c.hp = c.hp > 0 ? Math.max(1, d.maxHp * frac) : 0;
    c.attack = d.attack;
    c.defense = d.defense;
    c.armor = d.armor;
    c.dodge = d.dodge;
    c.critChance = d.critChance;
    c.critDamage = d.critDamage;
    c.lifeSteal = d.lifeSteal;
    c.regen = d.regen;
    c.attackInterval = d.attackInterval;
    c.range = d.range;
    c.moveSpeed = d.moveSpeed;
    c.skills = pb.skills;
    byId.delete(c.refId);
    kept.push(c);
  }

  // Newly added heroes join at the back.
  let index = kept.filter((c) => c.side === 'hero').length;
  for (const pb of byId.values()) {
    kept.push(makeHeroCombatant(state, pb, index++));
  }

  state.combatants = kept;
}

/* ------------------------------------------------------------- wave spawns */

function spawnWave(state: CombatState, ctx: CombatContext, out: CombatOutcome): void {
  const { stage, rng } = ctx;
  const zone = ZONE_BY_ID[stage.def.zoneId];
  const level = stage.monsterLevel;

  if (stage.def.isBoss && stage.def.bossId) {
    const def = MONSTER_BY_ID[stage.def.bossId]!;
    state.combatants.push(makeMonster(state, ctx, def, level, 0, null));
    out.logs.push({ kind: 'stage', text: `${def.name} appears.`, color: '#ff6b6b' });
    return;
  }

  const pool = zone?.monsters ?? ['slime'];
  const count = rng.int(stage.packSize[0], stage.packSize[1]);
  for (let i = 0; i < count; i++) {
    const def = MONSTER_BY_ID[rng.pick(pool)] ?? MONSTER_BY_ID['slime']!;
    // Elites become steadily more common on higher difficulties.
    const eliteChance = 0.05 + stage.gradeBonus * 0.05;
    const elite: EliteKind | null = rng.chance(eliteChance)
      ? (rng.pick(['swift', 'armored', 'vicious', 'vampiric'] as const) as EliteKind)
      : null;
    state.combatants.push(makeMonster(state, ctx, def, level, i, elite));
  }
}

function makeMonster(
  state: CombatState,
  ctx: CombatContext,
  def: (typeof MONSTER_BY_ID)[string],
  level: number,
  index: number,
  elite: EliteKind | null,
): Combatant {
  const { stage, rng } = ctx;
  const mod = elite ? ELITE_MODS[elite] : null;

  const hp = monsterBaseHp(level) * def.hp * stage.hpMult * (mod?.hp ?? 1);
  const attack = monsterBaseAttack(level) * def.attack * stage.damageMult * (mod?.attack ?? 1);
  const defense = monsterBaseDefense(level) * def.defense * (1 + stage.gradeBonus * 0.35);

  return {
    uid: state.uidCounter++,
    side: 'monster',
    refId: def.id,
    name: mod ? `${mod.name} ${def.name}` : def.name,
    level,
    x: MONSTER_SPAWN_X + index * rng.int(16, 30),
    hp,
    maxHp: hp,
    attack,
    defense,
    armor: defense * 0.6,
    dodge: 0,
    critChance: 0.04,
    critDamage: 1.4,
    lifeSteal: elite === 'vampiric' ? 0.25 : 0,
    regen: 0,
    attackInterval: def.attackInterval * (mod?.interval ?? 1),
    range: def.range,
    moveSpeed: def.moveSpeed * (mod?.speed ?? 1),
    attackCooldown: rng.float(0.3, 1.1),
    skillCooldowns: {},
    skills: def.skill ? [def.skill] : [],
    shield: 0,
    buffs: [],
    isBoss: !!stage.def.isBoss,
    shape: def.sprite.shape as MonsterShape,
    swingAnim: 0,
    hurtAnim: 0,
    ...(elite ? { elite } : {}),
  };
}

/* ------------------------------------------------------------------- ticks */

const HERO_Y = GROUND_Y;

export function tick(state: CombatState, ctx: CombatContext, dt: number, out: CombatOutcome): void {
  state.elapsed += dt;

  decayVisuals(state, dt);

  // ---- wipe recovery
  if (state.wipeTimer > 0) {
    state.wipeTimer -= dt;
    if (state.wipeTimer <= 0) {
      restartStage(state, ctx, out);
    }
    return;
  }

  const heroes = state.combatants.filter((c) => c.side === 'hero');
  const monsters = state.combatants.filter((c) => c.side === 'monster');

  // ---- revive timers tick even between waves
  for (const pb of ctx.party) {
    if (pb.hero.reviveTimer > 0) {
      pb.hero.reviveTimer = Math.max(0, pb.hero.reviveTimer - dt);
      if (pb.hero.reviveTimer === 0) {
        const c = heroes.find((h) => h.refId === pb.hero.id);
        if (c && c.hp <= 0) {
          c.hp = c.maxHp * 0.35;
          c.x = HERO_SPAWN_X;
          pushFloat(state, ctx, c.x, HERO_Y - 14, 'REVIVED', '#7ef0e0', 1.1);
        }
      }
    }
  }

  // ---- between waves
  if (state.breather > 0) {
    state.breather -= dt;
    // Heroes recover a little while the next pack walks in.
    for (const h of heroes) {
      if (h.hp > 0) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * BREATHER_REGEN * dt);
    }
    if (state.breather <= 0) spawnWave(state, ctx, out);
    return;
  }

  if (monsters.length === 0) {
    onWaveCleared(state, ctx, out);
    return;
  }

  const aliveHeroes = heroes.filter((h) => h.hp > 0);
  if (aliveHeroes.length === 0) {
    onWipe(state, ctx, out);
    return;
  }

  // ---- act
  for (const c of state.combatants) {
    if (c.hp <= 0) continue;
    updateBuffs(c, dt);
    if (c.regen > 0) c.hp = Math.min(c.maxHp, c.hp + c.regen * dt);
    actCombatant(state, ctx, c, dt, out);
  }

  // ---- resolve deaths
  reapDead(state, ctx, out);
}

function decayVisuals(state: CombatState, dt: number): void {
  for (let i = state.floats.length - 1; i >= 0; i--) {
    const f = state.floats[i]!;
    f.life -= dt;
    f.y += f.vy * dt;
    f.vy += 26 * dt;
    if (f.life <= 0) state.floats.splice(i, 1);
  }
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i]!;
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 120 * dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const pr = state.projectiles[i]!;
    pr.t += dt * pr.speed;
    if (pr.t >= 1) state.projectiles.splice(i, 1);
  }
  for (const c of state.combatants) {
    if (c.swingAnim > 0) c.swingAnim = Math.max(0, c.swingAnim - dt);
    if (c.hurtAnim > 0) c.hurtAnim = Math.max(0, c.hurtAnim - dt);
  }
}

function updateBuffs(c: Combatant, dt: number): void {
  if (c.buffs.length === 0) return;
  for (let i = c.buffs.length - 1; i >= 0; i--) {
    const b = c.buffs[i]!;
    b.remaining -= dt;
    if (b.remaining <= 0) c.buffs.splice(i, 1);
  }
}

function buffedAttack(c: Combatant): number {
  let mult = 1;
  for (const b of c.buffs) if (b.stat === 'attack') mult += b.amount;
  return c.attack * mult;
}

function buffedInterval(c: Combatant): number {
  let mult = 1;
  for (const b of c.buffs) if (b.stat === 'attackSpeed') mult += b.amount;
  return c.attackInterval / mult;
}

function actCombatant(state: CombatState, ctx: CombatContext, c: Combatant, dt: number, out: CombatOutcome): void {
  const target = findTarget(state, c);
  if (!target) return;

  const dist = Math.abs(target.x - c.x);

  // ---- skills fire on cooldown whenever anything is in the fight
  for (const skill of c.skills) {
    if (c.level < skill.unlockLevel) continue;
    const cd = c.skillCooldowns[skill.id] ?? 0;
    if (cd > 0) {
      c.skillCooldowns[skill.id] = cd - dt;
      continue;
    }
    // Only start the cooldown once we can actually use it.
    if (castSkill(state, ctx, c, skill, target, out)) {
      c.skillCooldowns[skill.id] = skill.cooldown;
    }
  }

  // ---- move or swing
  if (dist > c.range) {
    const dir = target.x > c.x ? 1 : -1;
    const nextX = c.x + dir * c.moveSpeed * dt;
    // Heroes hold the left half of the lane so the party stays framed.
    c.x = c.side === 'hero' ? Math.min(nextX, HERO_ADVANCE_LIMIT) : clamp(nextX, 8, LANE_WIDTH + 60);
    return;
  }

  c.attackCooldown -= dt;
  if (c.attackCooldown <= 0) {
    c.attackCooldown = buffedInterval(c);
    c.swingAnim = 0.18;
    if (c.range > 40) fireProjectile(state, ctx, c, target);
    applyHit(state, ctx, c, target, 1, out, false);
  }
}

function findTarget(state: CombatState, c: Combatant): Combatant | null {
  let best: Combatant | null = null;
  let bestDist = Infinity;
  for (const o of state.combatants) {
    if (o.side === c.side || o.hp <= 0) continue;
    const d = Math.abs(o.x - c.x);
    if (d < bestDist) {
      bestDist = d;
      best = o;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ damage */

function applyHit(
  state: CombatState,
  ctx: CombatContext,
  attacker: Combatant,
  target: Combatant,
  multiplier: number,
  out: CombatOutcome,
  silent: boolean,
): void {
  const rng = ctx.rng;

  if (target.dodge > 0 && rng.chance(target.dodge)) {
    if (!silent) pushFloat(state, ctx, target.x, HERO_Y - 18, 'dodge', '#b8c2cc', 0.8);
    return;
  }

  let dmg = buffedAttack(attacker) * multiplier;
  const crit = rng.chance(attacker.critChance);
  if (crit) dmg *= attacker.critDamage;

  dmg *= 1 - defenseReduction(target.defense, attacker.level);
  dmg *= 1 - armorReduction(target.armor, attacker.level);
  dmg *= rng.float(0.92, 1.08);
  dmg = Math.max(1, dmg);

  // Shields soak first.
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, dmg);
    target.shield -= absorbed;
    dmg -= absorbed;
    if (absorbed > 0 && !silent) pushFloat(state, ctx, target.x, HERO_Y - 22, `-${fmt(absorbed)}`, '#7ec8ff', 0.85);
  }

  if (dmg <= 0) return;

  target.hp -= dmg;
  target.hurtAnim = 0.14;

  if (attacker.lifeSteal > 0) {
    attacker.hp = Math.min(attacker.maxHp, attacker.hp + dmg * attacker.lifeSteal);
  }

  if (!silent) {
    const color = attacker.side === 'hero' ? (crit ? '#ffd45a' : '#ffffff') : '#ff8f8f';
    pushFloat(state, ctx, target.x, HERO_Y - 20, (crit ? '✦' : '') + fmt(dmg), color, crit ? 1.25 : 0.95);
    pushSpark(state, ctx, target.x, HERO_Y, crit ? '#ffd45a' : '#ffb0a0', crit ? 7 : 3);
  }

  void out;
}

/* ------------------------------------------------------------------ skills */

function castSkill(
  state: CombatState,
  ctx: CombatContext,
  caster: Combatant,
  skill: SkillDef,
  target: Combatant,
  out: CombatOutcome,
): boolean {
  const allies = state.combatants.filter((c) => c.side === caster.side && c.hp > 0);
  const enemies = state.combatants.filter((c) => c.side !== caster.side && c.hp > 0);

  switch (skill.kind) {
    case 'strike': {
      // Prefer the sturdiest enemy so burst is not wasted on a dying trash mob.
      const pick = enemies.reduce((a, b) => (b.hp > a.hp ? b : a), enemies[0]!);
      if (!pick) return false;
      applyHit(state, ctx, caster, pick, skill.power, out, false);
      pushFloat(state, ctx, caster.x, HERO_Y - 34, skill.name, '#ffd45a', 0.8);
      return true;
    }
    case 'cleave': {
      const radius = skill.radius ?? 50;
      const hits = enemies.filter((e) => Math.abs(e.x - target.x) <= radius);
      if (hits.length === 0) return false;
      for (const e of hits) applyHit(state, ctx, caster, e, skill.power, out, false);
      pushSpark(state, ctx, target.x, HERO_Y, '#ff9a4a', 14);
      pushFloat(state, ctx, caster.x, HERO_Y - 34, skill.name, '#ff9a4a', 0.8);
      return true;
    }
    case 'volley': {
      if (enemies.length === 0) return false;
      // Three smaller hits spread across the pack.
      const picks = ctx.rng.shuffle([...enemies]).slice(0, Math.min(3, enemies.length));
      for (const e of picks) {
        applyHit(state, ctx, caster, e, skill.power, out, false);
        fireProjectile(state, ctx, caster, e);
      }
      pushFloat(state, ctx, caster.x, HERO_Y - 34, skill.name, '#a8d84f', 0.8);
      return true;
    }
    case 'execute': {
      const weak = enemies.filter((e) => e.hp / e.maxHp < 0.35);
      if (weak.length === 0) return false;
      const pick = weak.reduce((a, b) => (b.hp < a.hp ? b : a), weak[0]!);
      applyHit(state, ctx, caster, pick, skill.power, out, false);
      pushFloat(state, ctx, caster.x, HERO_Y - 34, skill.name, '#ff5f5f', 0.9);
      return true;
    }
    case 'heal': {
      const wounded = allies.filter((a) => a.hp < a.maxHp);
      if (wounded.length === 0) return false;
      const pick = wounded.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a), wounded[0]!);
      const amount = buffedAttack(caster) * skill.power;
      pick.hp = Math.min(pick.maxHp, pick.hp + amount);
      pushFloat(state, ctx, pick.x, HERO_Y - 24, `+${fmt(amount)}`, '#7ef07e', 1.0);
      return true;
    }
    case 'shield': {
      // Shield whoever is closest to dying.
      const pick = allies.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a), caster);
      const amount = pick.maxHp * skill.power;
      if (pick.shield >= amount) return false;
      pick.shield = amount;
      pushFloat(state, ctx, pick.x, HERO_Y - 30, skill.name, '#7ec8ff', 0.85);
      return true;
    }
    case 'buff_attack': {
      if (allies.some((a) => a.buffs.some((b) => b.id === skill.id))) return false;
      for (const a of allies) {
        a.buffs.push({ id: skill.id, stat: 'attack', amount: skill.power, remaining: skill.duration ?? 6 });
      }
      pushFloat(state, ctx, caster.x, HERO_Y - 34, skill.name, '#ffb0e0', 0.9);
      return true;
    }
  }
}

/* ------------------------------------------------------- deaths and clears */

function reapDead(state: CombatState, ctx: CombatContext, out: CombatOutcome): void {
  const survivors: Combatant[] = [];

  for (const c of state.combatants) {
    if (c.hp > 0) {
      survivors.push(c);
      continue;
    }

    if (c.side === 'hero') {
      // Heroes stay in the list; they are just down.
      c.hp = 0;
      c.shield = 0;
      const pb = ctx.party.find((p) => p.hero.id === c.refId);
      if (pb && pb.hero.reviveTimer <= 0) {
        pb.hero.reviveTimer = REVIVE_SECONDS;
        out.logs.push({ kind: 'death', text: `${c.name} has fallen.`, color: '#ff8f8f' });
        pushFloat(state, ctx, c.x, HERO_Y - 26, 'DOWN', '#ff5f5f', 1.1);
      }
      survivors.push(c);
      continue;
    }

    // ---- monster died: pay out
    const def = MONSTER_BY_ID[c.refId];
    const bounty = def?.bounty ?? 1;
    const eliteBonus = c.elite ? 2.4 : 1;
    const stage = ctx.stage;

    const gold = monsterGold(c.level) * bounty * stage.rewardMult * eliteBonus * (1 + ctx.goldFind);
    const exp = monsterExp(c.level) * bounty * eliteBonus * (1 + ctx.expBonus) * (1 + stage.gradeBonus * 0.4);

    out.gold += gold;
    out.exp += exp;
    out.kills += 1;
    state.killsThisStage += 1;

    // Drop chance: bosses always drop, elites often, trash sometimes.
    const dropChance = c.isBoss ? 1 : c.elite ? 0.55 : 0.16;
    const rolls = c.isBoss ? 5 : c.elite ? 2 : 1;
    for (let i = 0; i < rolls; i++) {
      if (ctx.rng.chance(dropChance)) {
        out.drops.push({
          ilvl: stage.ilvl + (c.isBoss ? 3 : 0),
          gradeBonus: stage.gradeBonus + (c.isBoss ? 1.2 : c.elite ? 0.4 : 0),
          magicFindFrom: ctx.magicFind,
        });
      }
    }

    // Elites occasionally carry a Soul Stone, which keeps the boss gate from
    // ever becoming a hard dead end.
    if (c.elite && ctx.rng.chance(0.012 * (1 + stage.def.act * 0.5))) {
      out.soulstones += 1;
      out.logs.push({ kind: 'loot', text: 'A Soul Stone falls from the corpse.', color: '#ff6b6b' });
    }

    if (c.isBoss) {
      out.bossKilled = true;
      out.logs.push({ kind: 'stage', text: `${c.name} defeated!`, color: '#ffd45a' });
    }

    pushSpark(state, ctx, c.x, HERO_Y, c.elite ? ELITE_MODS[c.elite].color : '#ffdd88', 10);
  }

  state.combatants = survivors;
}

function onWaveCleared(state: CombatState, ctx: CombatContext, out: CombatOutcome): void {
  if (state.wave >= state.totalWaves) {
    out.stageCleared = true;
    state.finished = true;
    return;
  }
  state.wave += 1;
  state.breather = WAVE_INTERVAL;
  void ctx;
  void out;
}

function onWipe(state: CombatState, ctx: CombatContext, out: CombatOutcome): void {
  out.wiped = true;
  out.logs.push({ kind: 'death', text: `The party was wiped out on wave ${state.wave}.`, color: '#ff5f5f' });
  state.wipeTimer = WIPE_PENALTY_SECONDS;
  void ctx;
}

function restartStage(state: CombatState, ctx: CombatContext, out: CombatOutcome): void {
  // Clear the field, put the party back on its feet at half health, wave 1.
  state.combatants = state.combatants.filter((c) => c.side === 'hero');
  for (const c of state.combatants) {
    c.hp = c.maxHp * 0.5;
    c.shield = 0;
    c.buffs = [];
    c.x = HERO_SPAWN_X;
    c.skillCooldowns = {};
  }
  for (const pb of ctx.party) pb.hero.reviveTimer = 0;
  state.wave = 1;
  state.breather = WAVE_INTERVAL;
  state.killsThisStage = 0;
  out.logs.push({ kind: 'stage', text: 'Regrouping…', color: '#b8c2cc' });
}

/* ------------------------------------------------------------ visual bits */

function pushFloat(state: CombatState, ctx: CombatContext, x: number, y: number, text: string, color: string, scale: number): void {
  if (!ctx.visuals) return;
  if (state.floats.length > 60) state.floats.shift();
  state.floats.push({ x, y, vy: -26, life: 0.85, maxLife: 0.85, text, color, scale });
}

function pushSpark(state: CombatState, ctx: CombatContext, x: number, y: number, color: string, count: number): void {
  if (!ctx.visuals) return;
  if (state.particles.length > 220) return;
  for (let i = 0; i < count; i++) {
    state.particles.push({
      x,
      y: y - 6,
      vx: ctx.rng.float(-60, 60),
      vy: ctx.rng.float(-90, -10),
      life: ctx.rng.float(0.25, 0.6),
      maxLife: 0.6,
      color,
      size: ctx.rng.float(1, 2.6),
    });
  }
}

function fireProjectile(state: CombatState, ctx: CombatContext, from: Combatant, to: Combatant): void {
  if (!ctx.visuals) return;
  if (state.projectiles.length > 40) return;
  const kind: Projectile['kind'] = from.range > 100 ? 'orb' : from.range > 60 ? 'arrow' : 'bolt';
  state.projectiles.push({
    x: from.x,
    y: HERO_Y - 10,
    tx: to.x,
    ty: HERO_Y - 10,
    t: 0,
    speed: 5.5,
    color: kind === 'orb' ? '#8ce0ff' : '#f0e0a0',
    kind,
  });
}

/** Persist hp back onto the heroes so it survives stage changes and saves. */
export function syncHeroHp(state: CombatState, ctx: CombatContext): void {
  for (const c of state.combatants) {
    if (c.side !== 'hero') continue;
    const pb = ctx.party.find((p) => p.hero.id === c.refId);
    if (pb) pb.hero.currentHp = c.hp;
  }
}
