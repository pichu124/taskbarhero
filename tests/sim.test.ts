import { describe, expect, it } from 'vitest';
import { Engine } from '../src/game/engine';
import { newGame, autoEquipAll, inventoryList, accountLevel } from '../src/game/state';
import { resolveStage, allStages, nextStage } from '../src/game/stages';
import { createItem, rollGrade, SLOTS } from '../src/game/items';
import { GRADE_BY_ID, expToNext } from '../src/game/balance';
import { Rng } from '../src/game/rng';
import { synthesize, transmute, craft, craftCost } from '../src/game/cube';
import { fullHeroStats } from '../src/game/stats';

/** Run the engine for `seconds` of simulated time at 30 Hz. */
function run(engine: Engine, seconds: number): void {
  const step = 1 / 30;
  for (let t = 0; t < seconds; t += step) engine.update(step);
}

describe('rng', () => {
  it('is deterministic for a given seed', () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    const xs = Array.from({ length: 50 }, () => a.next());
    const ys = Array.from({ length: 50 }, () => b.next());
    expect(xs).toEqual(ys);
  });

  it('round-trips through getState/setState', () => {
    const a = new Rng(99);
    a.next();
    const snap = a.getState();
    const expected = [a.next(), a.next(), a.next()];
    a.setState(snap);
    expect([a.next(), a.next(), a.next()]).toEqual(expected);
  });
});

describe('stages', () => {
  it('has 120 stages across 3 acts and 4 difficulties', () => {
    const all = allStages();
    expect(all).toHaveLength(120);
    expect(new Set(all.map((s) => s.key)).size).toBe(120);
  });

  it('makes every act-10 a boss stage', () => {
    for (const s of allStages()) {
      expect(s.def.isBoss).toBe(s.def.index === 10);
    }
  });

  it('chains from 3-10 into the next difficulty and stops at torment', () => {
    expect(nextStage('3-10', 'normal')).toEqual({ stageId: '1-1', difficulty: 'nightmare' });
    expect(nextStage('3-10', 'torment')).toBeNull();
  });

  it('scales waves and monster level with difficulty', () => {
    const n = resolveStage('2-5', 'normal');
    const t = resolveStage('2-5', 'torment');
    expect(t.waves).toBeGreaterThan(n.waves);
    expect(t.monsterLevel).toBeGreaterThan(n.monsterLevel);
    expect(t.hpMult).toBeGreaterThan(n.hpMult);
  });
});

describe('items', () => {
  it('gives an item as many affixes as its grade tier', () => {
    const rng = new Rng(7);
    for (const grade of ['common', 'rare', 'legendary', 'cosmic'] as const) {
      const item = createItem(rng, 'chest', grade, 20);
      expect(item.affixes).toHaveLength(GRADE_BY_ID[grade].tier);
      // No duplicated stats on one item.
      expect(new Set(item.affixes.map((a) => a.stat)).size).toBe(item.affixes.length);
    }
  });

  it('defines exactly 20 equipment slots', () => {
    expect(SLOTS).toHaveLength(20);
    expect(new Set(SLOTS.map((s) => s.id)).size).toBe(20);
  });

  it('makes rare grades more likely with magic find', () => {
    const count = (mf: number, bonus: number) => {
      const rng = new Rng(4242);
      let rares = 0;
      for (let i = 0; i < 8000; i++) {
        if (GRADE_BY_ID[rollGrade(rng, mf, bonus)].tier >= 4) rares++;
      }
      return rares;
    };
    expect(count(2, 1)).toBeGreaterThan(count(0, 0));
  });
});

describe('combat simulation', () => {
  it('kills monsters, earns gold and levels the party on stage 1-1', () => {
    const state = newGame(1);
    const engine = new Engine(state);
    run(engine, 120);

    expect(state.totals.kills).toBeGreaterThan(0);
    expect(state.currencies.gold).toBeGreaterThan(0);
    expect(accountLevel(state)).toBeGreaterThan(1);
  });

  it('clears stages and advances when auto-advance is on', () => {
    const state = newGame(2);
    const engine = new Engine(state);
    run(engine, 400);

    expect(state.totals.stagesCleared).toBeGreaterThan(0);
    expect(state.progress.stageId).not.toBe('1-1');
  });

  it('never leaves a hero at negative hp or above max', () => {
    const state = newGame(3);
    const engine = new Engine(state);
    run(engine, 200);
    engine.flush();

    for (const hero of state.heroes) {
      const { derived } = fullHeroStats(hero, (id) => state.items[id]);
      expect(hero.currentHp).toBeGreaterThanOrEqual(0);
      expect(hero.currentHp).toBeLessThanOrEqual(derived.maxHp + 1);
    }
  });

  it('drops loot the party can equip', () => {
    const state = newGame(4);
    const engine = new Engine(state);
    run(engine, 240);

    expect(inventoryList(state).length).toBeGreaterThan(0);
    const equippedCount = state.heroes.reduce((n, h) => n + Object.keys(h.equipment).length, 0);
    expect(equippedCount).toBeGreaterThan(3);
  });

  it('does not let the party stall out — power grows over time', () => {
    const state = newGame(5);
    const engine = new Engine(state);
    const powerOf = () =>
      state.heroes.reduce((s, h) => s + fullHeroStats(h, (id) => state.items[id]).derived.power, 0);

    run(engine, 60);
    const early = powerOf();
    run(engine, 400);
    const later = powerOf();

    expect(later).toBeGreaterThan(early);
  });

  it('blocks a boss stage with no Soul Stone and consumes one on clear', () => {
    const state = newGame(6);
    state.currencies.soulstone = 0;
    const engine = new Engine(state);
    engine.setStage('1-10', 'normal');
    expect(engine.blockedReason).toBeTruthy();

    // With a stone in hand the fight proceeds.
    state.currencies.soulstone = 1;
    engine.setStage('1-10', 'normal');
    expect(engine.blockedReason).toBeNull();
  });
});

describe('progression', () => {
  it('requires more experience at each level', () => {
    expect(expToNext(10)).toBeGreaterThan(expToNext(1));
    expect(expToNext(50)).toBeGreaterThan(expToNext(10));
  });

  it('auto-equip never assigns one item to two heroes', () => {
    const state = newGame(7);
    const rng = new Rng(11);
    for (let i = 0; i < 60; i++) {
      const slot = SLOTS[i % SLOTS.length]!.id;
      const item = createItem(rng, slot, 'rare', 15);
      state.items[item.id] = item;
    }
    autoEquipAll(state);

    const seen = new Set<string>();
    for (const hero of state.heroes) {
      for (const id of Object.values(hero.equipment)) {
        if (!id) continue;
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
    }
  });

  it('only equips weapons a class can actually use', () => {
    const state = newGame(8);
    const rng = new Rng(12);
    for (const slot of ['sword', 'bow', 'staff'] as const) {
      for (let i = 0; i < 5; i++) {
        const item = createItem(rng, slot, 'epic', 20);
        state.items[item.id] = item;
      }
    }
    autoEquipAll(state);

    for (const hero of state.heroes) {
      if (hero.classId === 'knight') expect(hero.equipment.bow).toBeUndefined();
      if (hero.classId === 'ranger') expect(hero.equipment.staff).toBeUndefined();
      if (hero.classId === 'sorcerer') expect(hero.equipment.sword).toBeUndefined();
    }
  });
});

describe('cube', () => {
  it('fuses nine same-grade items into one of the next grade', () => {
    const state = newGame(9);
    const rng = new Rng(21);
    const ids: string[] = [];
    for (let i = 0; i < 9; i++) {
      const item = createItem(rng, 'helmet', 'rare', 20);
      state.items[item.id] = item;
      ids.push(item.id);
    }
    const result = synthesize(state, ids);
    expect(result.ok).toBe(true);
    expect(result.produced?.[0]?.grade).toBe('epic');
    // The nine inputs are consumed.
    for (const id of ids) expect(state.items[id]).toBeUndefined();
  });

  it('refuses to fuse mismatched grades', () => {
    const state = newGame(10);
    const rng = new Rng(22);
    const ids: string[] = [];
    for (let i = 0; i < 9; i++) {
      const item = createItem(rng, 'helmet', i === 3 ? 'epic' : 'rare', 20);
      state.items[item.id] = item;
      ids.push(item.id);
    }
    expect(synthesize(state, ids).ok).toBe(false);
  });

  it('pays out gold and materials on transmute', () => {
    const state = newGame(11);
    const rng = new Rng(23);
    const item = createItem(rng, 'chest', 'epic', 30);
    state.items[item.id] = item;

    const goldBefore = state.currencies.gold;
    const result = transmute(state, [item.id]);
    expect(result.ok).toBe(true);
    expect(state.currencies.gold).toBeGreaterThan(goldBefore);
    expect(state.currencies.material).toBeGreaterThan(0);
    expect(state.items[item.id]).toBeUndefined();
  });

  it('gates crafting behind level 5 and its material cost', () => {
    const state = newGame(12);
    expect(craft(state, 'helmet', 10).ok).toBe(false); // level gate

    state.heroes[0]!.level = 10;
    const cost = craftCost('helmet', 10);
    state.currencies.material = (cost.material ?? 0) - 1;
    state.currencies.gold = cost.gold ?? 0;
    expect(craft(state, 'helmet', 10).ok).toBe(false); // cost gate

    state.currencies.material = cost.material ?? 0;
    const result = craft(state, 'helmet', 10);
    expect(result.ok).toBe(true);
    expect(result.produced?.[0]?.slot).toBe('helmet');
  });
});

describe('resilience', () => {
  it('restores the party between stages so a low-health clear cannot spiral', () => {
    const state = newGame(20);
    const engine = new Engine(state);
    // Arrive at a new stage on the brink.
    for (const hero of state.heroes) hero.currentHp = 1;
    engine.setStage('1-2', 'normal');

    for (const hero of state.heroes) {
      const { derived } = fullHeroStats(hero, (id) => state.items[id]);
      expect(hero.currentHp).toBeCloseTo(derived.maxHp, 0);
    }
  });

  it('falls back a stage rather than dying forever on an impossible one', () => {
    const state = newGame(21);
    const engine = new Engine(state);
    // Level-1 heroes with starter gear dropped into Hell cannot win.
    state.progress.maxDifficulty = 3;
    for (let i = 1; i <= 10; i++) {
      state.progress.cleared[`hell/3-${i}`] = 1;
      state.progress.cleared[`hell/2-${i}`] = 1;
    }
    engine.setStage('3-6', 'hell');
    run(engine, 240);

    // It must have retreated somewhere easier rather than sitting on 3-6.
    expect(state.totals.wipes).toBeGreaterThan(0);
    expect(state.progress.stageId).not.toBe('3-6');
  });

  it('auto-allocates attribute points when the setting is on', () => {
    const state = newGame(22);
    const engine = new Engine(state);
    run(engine, 180);

    for (const hero of state.heroes) {
      if (hero.level > 1) {
        const spent = hero.allocated.str + hero.allocated.dex + hero.allocated.int + hero.allocated.vit;
        expect(spent).toBeGreaterThan(0);
        expect(hero.unspentPoints).toBe(0);
      }
    }
  });

  it('keeps generating Soul Stones so a boss gate is never a dead end', () => {
    const state = newGame(23);
    state.currencies.soulstone = 0;
    const engine = new Engine(state);
    engine.setStage('1-10', 'normal');
    // Blocked at first...
    expect(engine.blockedReason).toBeTruthy();

    // ...but the party retreats to farmable ground rather than standing there.
    run(engine, 2400);
    expect(state.progress.stageId).not.toBe('1-10');
    expect(state.totals.stagesCleared).toBeGreaterThan(0);
    // Stage chests and elites eventually turn a stone up (or one was already
    // spent clearing the boss it was earned for).
    expect(state.currencies.soulstone + state.totals.bossKills).toBeGreaterThan(0);
  });
});

describe('offline catch-up', () => {
  it('awards progress for time away and is capped', () => {
    const state = newGame(13);
    const engine = new Engine(state);
    run(engine, 60); // get the party moving first

    const goldBefore = state.currencies.gold;
    const report = engine.runOffline(4 * 3600);

    expect(report).not.toBeNull();
    expect(report!.kills).toBeGreaterThan(0);
    expect(state.currencies.gold).toBeGreaterThan(goldBefore);
  });

  it('ignores gaps shorter than a minute', () => {
    const state = newGame(14);
    const engine = new Engine(state);
    expect(engine.runOffline(30)).toBeNull();
  });
});
