import { GRADE_BY_ID, fmt } from '../game/balance';
import { SLOT_BY_ID, formatAffix, itemQuality, itemValue } from '../game/items';
import { scoreItemForHero } from '../game/stats';
import { el } from './dom';
import type { Hero, Item } from '../game/types';

/** The coloured name line shared by every list and tooltip. */
export function itemNameEl(item: Item): HTMLElement {
  const g = GRADE_BY_ID[item.grade];
  return el('span', { class: 'item-name', style: { color: g.color }, text: item.name });
}

export function gradeBadge(item: Item): HTMLElement {
  const g = GRADE_BY_ID[item.grade];
  return el('span', {
    class: 'grade-badge',
    text: g.name,
    style: { color: g.color, borderColor: g.color },
  });
}

/**
 * A compact row for the inventory list.
 * `compare` renders the delta against whatever the hero currently wears.
 */
export function itemRow(
  item: Item,
  opts: {
    selected?: boolean;
    equippedBy?: string;
    compare?: { hero: Hero; current: Item | undefined };
    onClick?: (ev: MouseEvent) => void;
  } = {},
): HTMLElement {
  const g = GRADE_BY_ID[item.grade];
  const slot = SLOT_BY_ID[item.slot];

  const classes = ['item-row'];
  if (opts.selected) classes.push('selected');
  if (item.locked) classes.push('locked');

  let delta: HTMLElement | null = null;
  if (opts.compare) {
    const now = opts.compare.current ? scoreItemForHero(opts.compare.hero, opts.compare.current) : 0;
    const next = scoreItemForHero(opts.compare.hero, item);
    const diff = next - now;
    if (Math.abs(diff) > 0.5) {
      delta = el('span', {
        class: diff > 0 ? 'delta up' : 'delta down',
        text: `${diff > 0 ? '▲' : '▼'} ${fmt(Math.abs(diff))}`,
      });
    }
  }

  return el(
    'div',
    {
      class: classes.join(' '),
      style: { borderLeftColor: g.color },
      on: opts.onClick ? { click: opts.onClick as (ev: Event) => void } : {},
    },
    el(
      'div',
      { class: 'item-row-main' },
      itemNameEl(item),
      el('span', { class: 'item-meta', text: `${slot.name} · i${item.ilvl}` }),
    ),
    el(
      'div',
      { class: 'item-row-side' },
      item.locked ? el('span', { class: 'lock-pip', text: '🔒' }) : null,
      opts.equippedBy ? el('span', { class: 'worn-pip', text: opts.equippedBy }) : null,
      delta,
      el('span', { class: 'affix-count', text: `${item.affixes.length}` }),
    ),
  );
}

/** Full stat readout — used by the detail pane and the hover tooltip. */
export function itemDetail(item: Item): HTMLElement {
  const g = GRADE_BY_ID[item.grade];
  const slot = SLOT_BY_ID[item.slot];
  const quality = itemQuality(item);

  return el(
    'div',
    { class: 'item-detail', style: { borderColor: g.color } },
    el('div', { class: 'item-detail-head' }, itemNameEl(item), gradeBadge(item)),
    el('div', { class: 'item-detail-sub', text: `${slot.name} · ${slot.category} · item level ${item.ilvl}` }),
    el(
      'div',
      { class: 'implicit' },
      el('span', { text: formatAffix(item.implicit.stat, item.implicit.value) }),
      qualityPip(item.implicit.quality),
    ),
    el('div', { class: 'affix-divider' }),
    el(
      'div',
      { class: 'affix-list' },
      ...item.affixes.map((a) =>
        el('div', { class: 'affix' }, el('span', { text: formatAffix(a.stat, a.value) }), qualityPip(a.quality)),
      ),
      // Empty cube slots on a partly-rolled item read as unrealised potential.
      ...Array.from({ length: Math.max(0, g.tier - item.affixes.length) }, () =>
        el('div', { class: 'affix empty', text: '— empty cube slot —' }),
      ),
    ),
    el('div', { class: 'item-detail-foot' }, el('span', { text: `Transmutes for ${fmt(itemValue(item))} gold` }), qualityPip(quality, true)),
  );
}

/** A small bar showing how well a single affix rolled inside its range. */
function qualityPip(quality: number, wide = false): HTMLElement {
  const hue = Math.round(quality * 120); // red -> green
  return el(
    'span',
    { class: `quality-pip${wide ? ' wide' : ''}`, title: `roll quality ${(quality * 100).toFixed(0)}%` },
    el('span', {
      class: 'quality-fill',
      style: { width: `${quality * 100}%`, background: `hsl(${hue} 70% 50%)` },
    }),
  );
}
