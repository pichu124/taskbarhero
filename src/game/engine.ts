import {
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  OFFLINE_CAP_HOURS,
  OFFLINE_EFFICIENCY,
  TICK_SECONDS,
  WIPES_BEFORE_RETREAT,
  clamp,
  fmt,
} from './balance';
import { CLASS_BY_ID } from './classes';
import {
  createCombat,
  emptyOutcome,
  refreshParty,
  syncHeroHp,
  tick as combatTick,
} from './combat';
import type { CombatContext, CombatOutcome, CombatState, HeroBattle } from './combat';
import { GRADE_BY_ID } from './balance';
import { Rng } from './rng';
import { resolveStage, nextStage as nextStageOf, STAGE_IDS } from './stages';
import type { ResolvedStage } from './stages';
import { fullHeroStats } from './stats';
import {
  acquireItem,
  autoAllocatePoints,
  autoEquipAll,
  grantExp,
  isStageCleared,
  markStageCleared,
  pushLog,
  rollDrop,
} from './state';
import type { GameState } from './state';
import type { DifficultyId, Item } from './types';

export interface OfflineReport {
  seconds: number;
  gold: number;
  exp: number;
  kills: number;
  items: number;
  stagesCleared: number;
  bestDrop: Item | null;
}

/**
 * Owns the running simulation and the bridge between combat and persistent
 * state. The UI polls it; it never touches the DOM itself.
 */
export class Engine {
  state: GameState;
  combat: CombatState;
  stage: ResolvedStage;

  private rng: Rng;
  private ctx: CombatContext;
  private accumulator = 0;
  private partyDirty = true;
  /** Set when a boss stage cannot be entered for want of a Soul Stone. */
  blockedReason: string | null = null;
  /**
   * The boss stage we were turned away from. While this is set the party farms
   * the previous stage and returns automatically once a stone turns up.
   */
  private pendingBoss: { stageId: string; difficulty: DifficultyId } | null = null;
  /** Wipes in a row on the current stage; drives the automatic fallback. */
  private consecutiveWipes = 0;

  /** Bumped whenever something the UI shows changes materially. */
  revision = 0;

  constructor(state: GameState) {
    this.state = state;
    this.rng = new Rng(state.rngState);
    this.stage = resolveStage(state.progress.stageId, state.progress.difficulty);
    this.ctx = this.buildContext();
    this.combat = createCombat(this.ctx);
    this.checkStageEntry();
  }

  /* ------------------------------------------------------------- context */

  private buildParty(): HeroBattle[] {
    return this.state.heroes.map((hero) => {
      const { derived } = fullHeroStats(hero, (id) => this.state.items[id]);
      if (hero.currentHp <= 0 && hero.reviveTimer <= 0) hero.currentHp = derived.maxHp;
      const skills = CLASS_BY_ID[hero.classId].skills.filter((s) => hero.level >= s.unlockLevel);
      return { hero, derived, skills };
    });
  }

  private buildContext(): CombatContext {
    const party = this.buildParty();
    const n = Math.max(1, party.length);
    return {
      stage: this.stage,
      party,
      rng: this.rng,
      // Party-wide find stats are averaged so adding a hero is not a nerf.
      magicFind: party.reduce((s, p) => s + p.derived.magicFind, 0) / n,
      goldFind: party.reduce((s, p) => s + p.derived.goldFind, 0) / n,
      expBonus: party.reduce((s, p) => s + p.derived.expBonus, 0) / n,
      visuals: this.state.settings.renderCombat,
    };
  }

  /** Call after any gear, level, or roster change. */
  markPartyDirty(): void {
    this.partyDirty = true;
  }

  private refreshIfDirty(): void {
    if (!this.partyDirty) return;
    this.partyDirty = false;
    this.ctx = this.buildContext();
    this.ctx.stage = this.stage;
    refreshParty(this.combat, this.ctx);
    this.revision++;
  }

  get party(): HeroBattle[] {
    return this.ctx.party;
  }

  /* --------------------------------------------------------------- stages */

  /** Boss stages need a Soul Stone in hand before the party will walk in. */
  private checkStageEntry(): void {
    if (this.stage.def.isBoss && this.state.currencies.soulstone < 1) {
      this.blockedReason = 'No Soul Stone — the way is sealed.';
    } else {
      this.blockedReason = null;
    }
  }

  setStage(stageId: string, difficulty: DifficultyId): void {
    // Any explicit stage change abandons a queued boss attempt.
    this.pendingBoss = null;
    this.gotoStage(stageId, difficulty);
  }

  private gotoStage(stageId: string, difficulty: DifficultyId): void {
    syncHeroHp(this.combat, this.ctx);
    // The party rests on the road. Without this a stage cleared at low health
    // rolls straight into the next one and dies on the first wave, which
    // cascades into an unrecoverable spiral.
    this.restParty();
    this.state.progress.stageId = stageId;
    this.state.progress.difficulty = difficulty;
    this.stage = resolveStage(stageId, difficulty);
    this.partyDirty = false;
    this.ctx = this.buildContext();
    this.combat = createCombat(this.ctx);
    this.checkStageEntry();
    this.revision++;
  }

  /** Difficulties unlock by clearing 3-10 on the one below. */
  private unlockDifficultyIfEarned(): void {
    const di = DIFFICULTY_ORDER.indexOf(this.state.progress.difficulty);
    const last = STAGE_IDS[STAGE_IDS.length - 1]!;
    if (this.stage.def.id === last && di === this.state.progress.maxDifficulty && di < DIFFICULTIES.length - 1) {
      this.state.progress.maxDifficulty = di + 1;
      const name = DIFFICULTIES[di + 1]!.name;
      pushLog(this.state, 'stage', `${name} difficulty unlocked!`, '#ffd45a');
    }
  }

  /** Is this stage reachable — either cleared before, or the next one in line? */
  canPlay(stageId: string, difficulty: DifficultyId): boolean {
    const di = DIFFICULTY_ORDER.indexOf(difficulty);
    if (di > this.state.progress.maxDifficulty) return false;
    if (isStageCleared(this.state, difficulty, stageId)) return true;

    const idx = STAGE_IDS.indexOf(stageId);
    if (idx <= 0) return true; // 1-1 is always open
    const prev = STAGE_IDS[idx - 1]!;
    return isStageCleared(this.state, difficulty, prev);
  }

  /* ---------------------------------------------------------------- update */

  /**
   * Advance the simulation by `realSeconds` of wall time. Steps are fixed so
   * behaviour is identical at any frame rate, and at any speed multiplier.
   */
  update(realSeconds: number): CombatOutcome {
    this.refreshIfDirty();

    const out = emptyOutcome();

    if (this.blockedReason) {
      this.handleBlocked();
      if (this.blockedReason) return out;
    } else if (this.pendingBoss && this.state.currencies.soulstone >= 1) {
      // A stone turned up while farming — head back to the boss.
      const target = this.pendingBoss;
      this.pendingBoss = null;
      pushLog(this.state, 'stage', 'Soul Stone in hand. Returning to the boss.', '#ffd45a');
      this.gotoStage(target.stageId, target.difficulty);
    }

    const scaled = realSeconds * this.state.settings.speed;
    this.accumulator += scaled;
    // Never let a background tab bank more than a second of catch-up here;
    // longer gaps are handled by the offline path instead.
    this.accumulator = Math.min(this.accumulator, 1.0);

    let steps = 0;
    while (this.accumulator >= TICK_SECONDS && steps < 240) {
      this.accumulator -= TICK_SECONDS;
      steps++;
      combatTick(this.combat, this.ctx, TICK_SECONDS, out);
      if (this.combat.finished) break;
    }

    this.state.totals.playSeconds += scaled;
    this.applyOutcome(out);
    return out;
  }

  /**
   * The party keeps dying here. Step back one stage so they farm something
   * survivable instead of feeding a wall forever; auto-advance walks them
   * forward again once the gear catches up.
   */
  private retreatToFarm(): void {
    this.consecutiveWipes = 0;
    if (!this.state.settings.autoAdvance) return;

    const idx = STAGE_IDS.indexOf(this.stage.def.id);
    const difficulty = this.state.progress.difficulty;

    if (idx > 0) {
      const prev = STAGE_IDS[idx - 1]!;
      pushLog(this.state, 'stage', `Too dangerous — falling back to ${prev}.`, '#ff8f8f');
      this.gotoStage(prev, difficulty);
      return;
    }

    // Already at 1-1 of this difficulty: drop to the last stage of the one below.
    const di = DIFFICULTY_ORDER.indexOf(difficulty);
    if (di > 0) {
      const below = DIFFICULTY_ORDER[di - 1]!;
      const last = STAGE_IDS[STAGE_IDS.length - 1]!;
      pushLog(this.state, 'stage', `Falling back to ${DIFFICULTIES[di - 1]!.name}.`, '#ff8f8f');
      this.gotoStage(last, below);
    }
  }

  /**
   * A boss stage we cannot enter. Rather than deadlock, drop back to the
   * previous stage and farm it until a Soul Stone drops.
   */
  private handleBlocked(): void {
    if (this.state.currencies.soulstone >= 1) {
      this.blockedReason = null;
      return;
    }
    if (!this.state.settings.autoAdvance) return; // manual play: let the player decide

    const idx = STAGE_IDS.indexOf(this.stage.def.id);
    const prev = idx > 0 ? STAGE_IDS[idx - 1] : null;
    if (!prev) return;

    this.pendingBoss = { stageId: this.stage.def.id, difficulty: this.state.progress.difficulty };
    pushLog(this.state, 'stage', `No Soul Stone — farming ${prev} until one drops.`, '#ff6b6b');
    this.gotoStage(prev, this.state.progress.difficulty);
  }

  /** Run N seconds of simulation with visuals off — used for offline catch-up. */
  private simulateHeadless(seconds: number, out: CombatOutcome, maxSteps: number): number {
    const prevVisuals = this.ctx.visuals;
    this.ctx.visuals = false;
    // Coarser step: 4x the normal tick keeps the maths stable but runs fast.
    const step = TICK_SECONDS * 4;
    let remaining = seconds;
    let steps = 0;
    while (remaining > 0 && steps < maxSteps) {
      if (this.blockedReason) {
        this.handleBlocked();
        // Still sealed and unwilling to retreat — nothing more to simulate.
        if (this.blockedReason) break;
      } else if (this.pendingBoss && this.state.currencies.soulstone >= 1) {
        const target = this.pendingBoss;
        this.pendingBoss = null;
        this.gotoStage(target.stageId, target.difficulty);
      }
      const dt = Math.min(step, remaining);
      combatTick(this.combat, this.ctx, dt, out);
      this.applyOutcome(out);
      remaining -= dt;
      steps++;
    }
    this.ctx.visuals = prevVisuals;
    return seconds - remaining;
  }

  /* -------------------------------------------------------------- outcomes */

  private applyOutcome(out: CombatOutcome): void {
    const s = this.state;
    let changed = false;

    if (out.gold > 0) {
      s.currencies.gold += out.gold;
      s.totals.goldEarned += out.gold;
      changed = true;
    }

    if (out.exp > 0) {
      const levelUps = grantExp(s, out.exp);
      if (levelUps.length > 0) {
        for (const m of levelUps) pushLog(s, 'level', m, '#8ce0ff');
        if (s.settings.autoAllocate) autoAllocatePoints(s);
        this.markPartyDirty();
        changed = true;
      }
    }

    if (out.kills > 0) {
      s.totals.kills += out.kills;
      changed = true;
    }

    if (out.drops.length > 0) {
      let equipDirty = false;
      for (const d of out.drops) {
        const item = rollDrop(this.rng, d.ilvl, d.gradeBonus, d.magicFindFrom);
        const kept = acquireItem(s, item);
        if (kept) {
          const tier = GRADE_BY_ID[kept.grade].tier;
          if (tier >= 4) {
            pushLog(s, 'loot', `${kept.name} (${GRADE_BY_ID[kept.grade].name})`, GRADE_BY_ID[kept.grade].color);
          }
          if (s.settings.autoEquip) equipDirty = true;
        }
      }
      if (equipDirty) {
        const changes = autoEquipAll(s);
        if (changes > 0) this.markPartyDirty();
      }
      changed = true;
    }

    for (const l of out.logs) pushLog(s, l.kind, l.text, l.color);
    if (out.logs.length) changed = true;

    if (out.wiped) {
      s.totals.wipes += 1;
      this.consecutiveWipes += 1;
      if (this.consecutiveWipes >= WIPES_BEFORE_RETREAT) this.retreatToFarm();
      changed = true;
    }

    if (out.bossKilled) {
      s.totals.bossKills += 1;
      changed = true;
    }

    if (out.soulstones > 0) {
      s.currencies.soulstone += out.soulstones;
      changed = true;
    }

    if (out.stageCleared) {
      this.onStageCleared();
      changed = true;
    }

    // Reset the reward fields so a caller reusing the outcome does not double-pay.
    out.gold = 0;
    out.exp = 0;
    out.kills = 0;
    out.drops.length = 0;
    out.logs.length = 0;
    out.wiped = false;
    out.bossKilled = false;
    out.stageCleared = false;
    out.soulstones = 0;

    if (changed) {
      this.revision++;
      s.rngState = this.rng.getState();
    }
  }

  private onStageCleared(): void {
    const s = this.state;
    const { difficulty } = s.progress;
    const stageId = this.stage.def.id;

    // The Soul Stone is spent only on an actual clear.
    if (this.stage.def.isBoss) {
      s.currencies.soulstone = Math.max(0, s.currencies.soulstone - 1);
      pushLog(s, 'stage', 'A Soul Stone burns away.', '#ff6b6b');
    }

    this.consecutiveWipes = 0;
    markStageCleared(s, difficulty, stageId);
    pushLog(s, 'stage', `Cleared ${stageId} — ${this.stage.def.name}.`, '#8fd98f');
    this.unlockDifficultyIfEarned();

    // The end-of-stage chest. Later acts hand out Soul Stones far more freely,
    // so the next boss gate is always reachable by farming.
    if (!this.stage.def.isBoss) {
      const chance = 0.1 + this.stage.def.act * 0.07 + this.stage.gradeBonus * 0.04;
      if (this.rng.chance(chance)) {
        s.currencies.soulstone += 1;
        pushLog(s, 'loot', 'The stage chest holds a Soul Stone.', '#ff6b6b');
      }
    }

    syncHeroHp(this.combat, this.ctx);

    if (s.settings.autoAdvance) {
      const next = nextStageOf(stageId, difficulty);
      if (next && this.canPlay(next.stageId, next.difficulty)) {
        this.setStage(next.stageId, next.difficulty);
        return;
      }
    }

    // Replay the same stage (farming) when there is nowhere to advance to.
    this.restartCurrent();
  }

  private restartCurrent(): void {
    this.restParty();
    this.partyDirty = false;
    this.ctx = this.buildContext();
    this.combat = createCombat(this.ctx);
    this.checkStageEntry();
  }

  /**
   * Heal the party to full and clear any revive timers. Called whenever the
   * party leaves a fight — travelling to a new stage, or looping the current
   * one. Health only carries across waves *within* a stage, which is where the
   * pressure is meant to be.
   */
  private restParty(): void {
    for (const pb of this.ctx.party) {
      const { derived } = fullHeroStats(pb.hero, (id) => this.state.items[id]);
      pb.hero.currentHp = derived.maxHp;
      pb.hero.reviveTimer = 0;
    }
  }

  /* --------------------------------------------------------------- offline */

  /**
   * Catch up for time spent away. Capped, discounted, and run headlessly so a
   * twelve-hour gap resolves in well under a second.
   */
  runOffline(elapsedSeconds: number): OfflineReport | null {
    const capped = clamp(elapsedSeconds, 0, OFFLINE_CAP_HOURS * 3600);
    if (capped < 60) return null;

    const effective = capped * OFFLINE_EFFICIENCY;

    const before = {
      gold: this.state.currencies.gold,
      kills: this.state.totals.kills,
      items: this.state.totals.itemsFound,
      stages: this.state.totals.stagesCleared,
      exp: this.state.heroes.reduce((s, h) => s + h.level * 1e6 + h.exp, 0),
    };
    const itemsBefore = new Set(Object.keys(this.state.items));

    const out = emptyOutcome();
    // Cap the work so a huge gap cannot lock the tab up.
    this.simulateHeadless(effective, out, 60000);

    const gained = {
      gold: this.state.currencies.gold - before.gold,
      kills: this.state.totals.kills - before.kills,
      items: this.state.totals.itemsFound - before.items,
      stages: this.state.totals.stagesCleared - before.stages,
      exp: this.state.heroes.reduce((s, h) => s + h.level * 1e6 + h.exp, 0) - before.exp,
    };

    let bestDrop: Item | null = null;
    for (const [id, item] of Object.entries(this.state.items)) {
      if (itemsBefore.has(id)) continue;
      if (!bestDrop || GRADE_BY_ID[item.grade].tier > GRADE_BY_ID[bestDrop.grade].tier) bestDrop = item;
    }

    if (gained.gold > 0 || gained.kills > 0) {
      pushLog(
        this.state,
        'system',
        `While you were away: ${fmt(gained.gold)} gold, ${fmt(gained.kills)} kills, ${gained.items} items.`,
        '#8ce0ff',
      );
    }

    return {
      seconds: capped,
      gold: gained.gold,
      exp: gained.exp,
      kills: gained.kills,
      items: gained.items,
      stagesCleared: gained.stages,
      bestDrop,
    };
  }

  /** Persist transient combat hp back onto heroes before saving. */
  flush(): void {
    syncHeroHp(this.combat, this.ctx);
    this.state.rngState = this.rng.getState();
    this.state.lastSeen = Date.now();
  }
}
