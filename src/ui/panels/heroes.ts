import { CLASSES, CLASS_BY_ID } from '../../game/classes';
import { GRADE_BY_ID, expToNext, fmt, pct } from '../../game/balance';
import { SLOT_BY_ID, slotsForClass } from '../../game/items';
import { fullHeroStats } from '../../game/stats';
import { autoAllocatePoints, resetPoints, spendPoint, unequipSlot, unlockClass } from '../../game/state';
import { heroSprite, spriteNode } from '../sprites';
import { bar, el } from '../dom';
import { itemDetail } from '../itemview';
import type { UI } from '../app';
import type { EquipSlot, Hero, Primary } from '../../game/types';

const PRIMARIES: { key: Primary; name: string; blurb: string }[] = [
  { key: 'str', name: 'Strength', blurb: 'Attack for Knights and Slayers. Adds a little defense for everyone.' },
  { key: 'dex', name: 'Dexterity', blurb: 'Attack for Rangers and Hunters.' },
  { key: 'int', name: 'Intelligence', blurb: 'Attack for Sorcerers and Priests.' },
  { key: 'vit', name: 'Vitality', blurb: 'Life for everyone.' },
];

let selectedHeroId: string | null = null;
let selectedSlot: EquipSlot | null = null;

export function renderHeroes(ui: UI): HTMLElement {
  const { state } = ui;
  if (!selectedHeroId || !state.heroes.some((h) => h.id === selectedHeroId)) {
    selectedHeroId = state.heroes[0]?.id ?? null;
  }
  const hero = state.heroes.find((h) => h.id === selectedHeroId);

  return el(
    'div',
    { class: 'panel-split left-narrow' },
    el('div', { class: 'panel-col narrow' }, rosterList(ui), recruitSection(ui)),
    hero ? heroDetail(ui, hero) : el('div', { class: 'panel-col', text: 'No heroes.' }),
  );
}

function rosterList(ui: UI): HTMLElement {
  const { state } = ui;
  return el(
    'div',
    { class: 'card' },
    el('h3', { text: 'Party' }),
    ...state.heroes.map((hero) => {
      const cls = CLASS_BY_ID[hero.classId];
      const { derived } = fullHeroStats(hero, (id) => state.items[id]);
      const hpFrac = derived.maxHp > 0 ? hero.currentHp / derived.maxHp : 0;
      const xpFrac = hero.exp / expToNext(hero.level);

      const sprite = heroSprite(hero.classId, cls.palette, 2);
      const portrait = el('div', { class: 'portrait' });
      portrait.append(spriteNode(sprite));

      return el(
        'div',
        {
          class: `roster-row${hero.id === selectedHeroId ? ' selected' : ''}`,
          on: {
            click: () => {
              selectedHeroId = hero.id;
              selectedSlot = null;
              ui.refresh();
            },
          },
        },
        portrait,
        el(
          'div',
          { class: 'roster-info' },
          el(
            'div',
            { class: 'roster-name' },
            el('strong', { text: hero.name }),
            el('span', { class: 'muted', text: ` ${cls.name}` }),
            hero.unspentPoints > 0 ? el('span', { class: 'pip-alert', text: `+${hero.unspentPoints}` }) : null,
          ),
          el('div', { class: 'roster-lv', text: `Lv ${hero.level} · power ${fmt(derived.power)}` }),
          bar(hpFrac, '#5fd35f', `${fmt(Math.max(0, hero.currentHp))} / ${fmt(derived.maxHp)}`),
          bar(xpFrac, '#4da6ff', `xp ${pct(xpFrac, 0)}`),
        ),
      );
    }),
  );
}

function recruitSection(ui: UI): HTMLElement {
  const { state } = ui;
  const locked = CLASSES.filter((c) => !state.roster.includes(c.id));
  if (locked.length === 0) return el('div');

  return el(
    'div',
    { class: 'card' },
    el('h3', { text: 'Recruit' }),
    ...locked.map((cls) => {
      const requirement =
        cls.unlock.kind === 'stage'
          ? `Clear stage ${cls.unlock.stage}`
          : cls.unlock.kind === 'gold'
            ? `${fmt(cls.unlock.cost)} gold`
            : 'Free';

      return el(
        'div',
        { class: 'recruit-row' },
        el(
          'div',
          {},
          el('div', { class: 'recruit-name', text: cls.name }),
          el('div', { class: 'muted small', text: cls.blurb }),
          el('div', { class: 'muted small', text: requirement }),
        ),
        el('button', {
          class: 'btn',
          text: 'Recruit',
          on: {
            click: () => {
              const result = unlockClass(state, cls.id);
              ui.toast(result.ok ? `${cls.name} joins the party.` : (result.reason ?? 'Cannot recruit.'), result.ok ? '#8fd98f' : '#ff8f8f');
              if (result.ok) ui.engine.markPartyDirty();
              ui.refresh();
            },
          },
        }),
      );
    }),
  );
}

function heroDetail(ui: UI, hero: Hero): HTMLElement {
  const { state } = ui;
  const cls = CLASS_BY_ID[hero.classId];
  const { stats, derived } = fullHeroStats(hero, (id) => state.items[id]);

  const statRows: [string, string][] = [
    ['Attack', fmt(derived.attack)],
    ['Life', fmt(derived.maxHp)],
    ['Defense', fmt(derived.defense)],
    ['Armor', fmt(derived.armor)],
    ['Attacks / sec', (1 / derived.attackInterval).toFixed(2)],
    ['Crit chance', pct(derived.critChance)],
    ['Crit damage', `${derived.critDamage.toFixed(2)}×`],
    ['Dodge', pct(derived.dodge)],
    ['Life steal', pct(derived.lifeSteal)],
    ['Regen', `${fmt(derived.regen)}/s`],
    ['Gold find', pct(derived.goldFind)],
    ['Magic find', pct(derived.magicFind)],
    ['Bonus xp', pct(derived.expBonus)],
  ];

  return el(
    'div',
    { class: 'panel-col' },
    el(
      'div',
      { class: 'card' },
      el(
        'div',
        { class: 'hero-head' },
        el('h2', { text: `${hero.name} · ${cls.name}` }),
        el('span', { class: 'muted', text: `Level ${hero.level} · ${cls.role}` }),
      ),
      el('p', { class: 'muted small', text: cls.blurb }),
    ),

    el(
      'div',
      { class: 'card' },
      el(
        'h3',
        {},
        'Attributes',
        hero.unspentPoints > 0 ? el('span', { class: 'pip-alert', text: `${hero.unspentPoints} unspent` }) : null,
      ),
      el(
        'div',
        { class: 'attr-grid' },
        ...PRIMARIES.map((p) =>
          el(
            'div',
            { class: 'attr-row', title: p.blurb },
            el('span', { class: 'attr-name', text: p.name }),
            el('span', { class: 'attr-value', text: fmt(stats[p.key]) }),
            el('span', { class: 'muted small', text: hero.allocated[p.key] > 0 ? `(+${hero.allocated[p.key]})` : '' }),
            el('button', {
              class: 'btn tiny',
              text: '+1',
              disabled: hero.unspentPoints < 1,
              on: {
                click: () => {
                  spendPoint(state, hero.id, p.key, 1);
                  ui.engine.markPartyDirty();
                  ui.refresh();
                },
              },
            }),
            el('button', {
              class: 'btn tiny',
              text: '+10',
              disabled: hero.unspentPoints < 1,
              on: {
                click: () => {
                  spendPoint(state, hero.id, p.key, 10);
                  ui.engine.markPartyDirty();
                  ui.refresh();
                },
              },
            }),
          ),
        ),
      ),
      el(
        'div',
        { class: 'button-row wrap' },
        el('button', {
          class: 'btn',
          text: 'Auto-spend points',
          title: 'Two thirds into this class’s damage attribute, one third into Vitality.',
          disabled: hero.unspentPoints < 1,
          on: {
            click: () => {
              autoAllocatePoints(state);
              ui.engine.markPartyDirty();
              ui.toast('Attribute points spent.', '#8fd98f');
              ui.refresh();
            },
          },
        }),
      ),
      el('button', {
        class: 'btn subtle',
        text: 'Respec (250 gold per point)',
        on: {
          click: () => {
            const ok = resetPoints(state, hero.id);
            ui.toast(ok ? 'Attributes refunded.' : 'Not enough gold, or nothing to refund.', ok ? '#8fd98f' : '#ff8f8f');
            if (ok) ui.engine.markPartyDirty();
            ui.refresh();
          },
        },
      }),
    ),

    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'Equipment' }),
      el(
        'div',
        { class: 'slot-grid' },
        ...slotsForClass(hero.classId).map((slot) => equipmentSlot(ui, hero, slot)),
      ),
      selectedSlot ? slotDetail(ui, hero, selectedSlot) : el('div', { class: 'muted small', text: 'Select a slot to inspect it.' }),
    ),

    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'Skills' }),
      ...cls.skills.map((skill) => {
        const unlocked = hero.level >= skill.unlockLevel;
        return el(
          'div',
          { class: `skill-row${unlocked ? '' : ' locked'}` },
          el(
            'div',
            {},
            el('strong', { text: skill.name }),
            el('span', { class: 'muted small', text: ` · every ${skill.cooldown}s` }),
            el('div', { class: 'muted small', text: skill.description }),
          ),
          el('span', { class: 'muted small', text: unlocked ? 'Ready' : `Lv ${skill.unlockLevel}` }),
        );
      }),
    ),

    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'Derived stats' }),
      el(
        'div',
        { class: 'stat-grid' },
        ...statRows.map(([k, v]) => el('div', { class: 'stat-cell' }, el('span', { class: 'muted', text: k }), el('strong', { text: v }))),
      ),
    ),
  );
}

function equipmentSlot(ui: UI, hero: Hero, slot: EquipSlot): HTMLElement {
  const { state } = ui;
  const itemId = hero.equipment[slot];
  const item = itemId ? state.items[itemId] : undefined;
  const def = SLOT_BY_ID[slot];
  const color = item ? GRADE_BY_ID[item.grade].color : '#3a4150';

  return el(
    'div',
    {
      class: `slot${selectedSlot === slot ? ' selected' : ''}${item ? '' : ' empty'}`,
      style: { borderColor: color },
      title: item ? item.name : `${def.name} — empty`,
      on: {
        click: () => {
          selectedSlot = selectedSlot === slot ? null : slot;
          ui.refresh();
        },
      },
    },
    el('span', { class: 'slot-name', text: def.name }),
    el('span', { class: 'slot-item', style: { color }, text: item ? item.name : '—' }),
  );
}

function slotDetail(ui: UI, hero: Hero, slot: EquipSlot): HTMLElement {
  const { state } = ui;
  const itemId = hero.equipment[slot];
  const item = itemId ? state.items[itemId] : undefined;

  if (!item) {
    return el('div', { class: 'muted small', text: `${SLOT_BY_ID[slot].name} is empty. Find or craft one, or run auto-equip.` });
  }

  return el(
    'div',
    { class: 'slot-detail' },
    itemDetail(item),
    el('button', {
      class: 'btn subtle',
      text: 'Unequip',
      on: {
        click: () => {
          unequipSlot(state, hero.id, slot);
          ui.engine.markPartyDirty();
          ui.refresh();
        },
      },
    }),
  );
}
