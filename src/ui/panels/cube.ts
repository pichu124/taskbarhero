import { CURRENCIES, GRADES, GRADE_BY_ID, fmt } from '../../game/balance';
import { SLOTS, SLOT_BY_ID } from '../../game/items';
import {
  CUBE_FUNCTIONS,
  OFFERING_COUNT,
  OFFERING_MIN_TIER,
  SYNTHESIS_COUNT,
  craft,
  craftCost,
  decorate,
  decorationCost,
  engrave,
  engraveCost,
  extract,
  inscribe,
  inscriptionCost,
  isCubeUnlocked,
  offer,
  reforgeAffix,
  synthesize,
  transmute,
} from '../../game/cube';
import type { CubeFunctionId } from '../../game/cube';
import { accountLevel, equippedIds, inventoryList, protectedItems } from '../../game/state';
import { resolveStage } from '../../game/stages';
import { formatAffix } from '../../game/items';
import { el } from '../dom';
import { itemDetail, itemRow } from '../itemview';
import type { UI } from '../app';
import type { CurrencyId, EquipSlot, Grade, Item } from '../../game/types';

let activeFn: CubeFunctionId = 'synthesis';
let selection = new Set<string>();

/**
 * Mirror the current selection into the shared protection set so the bag-full
 * auto-cull cannot transmute items out from under an in-progress Cube
 * operation. Every mutation of `selection` goes through here.
 */
function setSelection(ids: Iterable<string>): void {
  selection = new Set(ids);
  protectedItems.clear();
  for (const id of selection) protectedItems.add(id);
}

function toggleSelected(id: string, add: boolean): void {
  if (add) {
    selection.add(id);
    protectedItems.add(id);
  } else {
    selection.delete(id);
    protectedItems.delete(id);
  }
}

let craftSlot: EquipSlot = 'helmet';
let craftIlvl = 10;
let synthGrade: Grade = 'common';

export function renderCube(ui: UI): HTMLElement {
  const { state } = ui;
  const level = accountLevel(state);

  return el(
    'div',
    { class: 'panel-col' },
    el(
      'div',
      { class: 'card' },
      el('h2', { text: 'Hero-dric Cube' }),
      el('div', { class: 'muted small', text: 'Everything you feed it comes back changed. Locked and equipped items are never consumed.' }),
      el('div', { class: 'currency-row' }, ...CURRENCIES.map((c) => currencyChip(state.currencies[c.id], c.symbol, c.name, c.color))),
      el(
        'div',
        { class: 'button-row wrap' },
        ...CUBE_FUNCTIONS.map((fn) => {
          const unlocked = level >= fn.unlockLevel;
          return el('button', {
            class: `btn chip${activeFn === fn.id ? ' active' : ''}`,
            text: unlocked ? fn.name : `${fn.name} (Lv ${fn.unlockLevel})`,
            disabled: !unlocked,
            title: fn.blurb,
            on: {
              click: () => {
                activeFn = fn.id;
                setSelection([]);
                ui.refresh();
              },
            },
          });
        }),
      ),
      el('div', { class: 'muted small', text: CUBE_FUNCTIONS.find((f) => f.id === activeFn)?.blurb ?? '' }),
    ),
    body(ui),
  );
}

function currencyChip(amount: number, symbol: string, name: string, color: string): HTMLElement {
  return el(
    'span',
    { class: 'currency-chip', title: name },
    el('span', { style: { color }, text: symbol }),
    el('strong', { text: fmt(amount) }),
  );
}

function body(ui: UI): HTMLElement {
  if (!isCubeUnlocked(ui.state, activeFn)) return el('div', { class: 'card muted', text: 'Locked.' });

  switch (activeFn) {
    case 'synthesis':
      return synthesisView(ui);
    case 'alchemy':
      return bulkView(ui, 'Transmute for gold and materials', 'alchemy');
    case 'crafting':
      return craftingView(ui);
    case 'decoration':
      return singleItemView(ui, 'Reroll implicit', (item) => decorationCost(item), (state, id) => decorate(state, id));
    case 'extraction':
      return bulkView(ui, 'Break down into Essence', 'extraction');
    case 'engraving':
      return engravingView(ui);
    case 'offering':
      return offeringView(ui);
    case 'inscription':
      return singleItemView(ui, 'Raise one grade', (item) => inscriptionCost(item), (state, id) => inscribe(state, id));
  }
}

/** Items the Cube is allowed to touch. */
function candidates(ui: UI, filter?: (i: Item) => boolean): Item[] {
  const worn = equippedIds(ui.state);
  return inventoryList(ui.state)
    .filter((i) => !worn.has(i.id) && !i.locked)
    .filter((i) => (filter ? filter(i) : true))
    .sort((a, b) => GRADE_BY_ID[b.grade].tier - GRADE_BY_ID[a.grade].tier || b.ilvl - a.ilvl);
}

function selectionList(ui: UI, items: Item[], max: number): HTMLElement {
  return el(
    'div',
    { class: 'item-list tall' },
    ...items.map((item) =>
      itemRow(item, {
        selected: selection.has(item.id),
        onClick: () => {
          if (selection.has(item.id)) toggleSelected(item.id, false);
          else if (selection.size < max) toggleSelected(item.id, true);
          else ui.toast(`That is already ${max} items.`, '#ff8f8f');
          ui.refresh();
        },
      }),
    ),
    items.length === 0 ? el('div', { class: 'muted', text: 'No eligible items.' }) : null,
  );
}

/* ------------------------------------------------------------- synthesis */

function synthesisView(ui: UI): HTMLElement {
  // Open on a grade the player can actually fuse. Commons get auto-transmuted
  // away once the bag fills, so defaulting to Common shows an empty list.
  if (selection.size === 0 && candidates(ui, (i) => i.grade === synthGrade).length < SYNTHESIS_COUNT) {
    let best = synthGrade;
    let bestCount = 0;
    for (const g of GRADES.slice(0, 9)) {
      const n = candidates(ui, (i) => i.grade === g.id).length;
      if (n > bestCount) {
        bestCount = n;
        best = g.id;
      }
    }
    if (bestCount >= SYNTHESIS_COUNT) synthGrade = best;
  }

  const items = candidates(ui, (i) => i.grade === synthGrade);
  const chosen = [...selection].map((id) => ui.state.items[id]).filter((i): i is Item => !!i);
  const ready = chosen.length === SYNTHESIS_COUNT;
  const up = GRADES[GRADE_BY_ID[synthGrade].tier];

  return el(
    'div',
    { class: 'panel-split' },
    el(
      'div',
      { class: 'panel-col' },
      el(
        'div',
        { class: 'card' },
        el('h3', { text: 'Input grade' }),
        el(
          'div',
          { class: 'button-row wrap' },
          ...GRADES.slice(0, 9).map((g) =>
            el('button', {
              class: `btn chip${synthGrade === g.id ? ' active' : ''}`,
              text: g.name,
              style: { color: g.color },
              on: {
                click: () => {
                  synthGrade = g.id;
                  setSelection([]);
                  ui.refresh();
                },
              },
            }),
          ),
        ),
        el('div', {
          class: 'muted small',
          text: `Select ${SYNTHESIS_COUNT} ${GRADE_BY_ID[synthGrade].name} items to make one ${up?.name ?? '—'}. The result takes the highest item level of the inputs.`,
        }),
        el('button', {
          class: 'btn primary',
          text: `Synthesize (${chosen.length}/${SYNTHESIS_COUNT})`,
          disabled: !ready,
          on: {
            click: () => {
              const result = synthesize(ui.state, [...selection]);
              ui.toast(result.message, result.ok ? GRADE_BY_ID[result.produced?.[0]?.grade ?? 'common'].color : '#ff8f8f');
              setSelection([]);
              ui.refresh();
            },
          },
        }),
        el('button', {
          class: 'btn subtle',
          text: 'Auto-select oldest 9',
          on: {
            click: () => {
              setSelection(items.slice(0, SYNTHESIS_COUNT).map((i) => i.id));
              ui.refresh();
            },
          },
        }),
      ),
      selectionList(ui, items, SYNTHESIS_COUNT),
    ),
    el('div', { class: 'panel-col narrow' }, el('div', { class: 'card' }, el('h3', { text: 'Selected' }), ...chosen.map((i) => itemRow(i)))),
  );
}

/* ----------------------------------------------------------- bulk actions */

function bulkView(ui: UI, label: string, mode: 'alchemy' | 'extraction'): HTMLElement {
  const items = candidates(ui);
  const chosen = [...selection];

  return el(
    'div',
    { class: 'panel-split' },
    el(
      'div',
      { class: 'panel-col' },
      el(
        'div',
        { class: 'card' },
        el('h3', { text: label }),
        el(
          'div',
          { class: 'button-row wrap' },
          ...GRADES.slice(0, 6).map((g) =>
            el('button', {
              class: 'btn small',
              text: `All ≤ ${g.name}`,
              style: { color: g.color },
              on: {
                click: () => {
                  setSelection(items.filter((i) => GRADE_BY_ID[i.grade].tier <= g.tier).map((i) => i.id));
                  ui.refresh();
                },
              },
            }),
          ),
          el('button', {
            class: 'btn small',
            text: 'Clear',
            on: {
              click: () => {
                setSelection([]);
                ui.refresh();
              },
            },
          }),
        ),
        el('button', {
          class: 'btn primary',
          text: `${mode === 'alchemy' ? 'Transmute' : 'Extract'} ${chosen.length} items`,
          disabled: chosen.length === 0,
          on: {
            click: () => {
              const result = mode === 'alchemy' ? extractOrTransmute(ui, chosen, 'alchemy') : extractOrTransmute(ui, chosen, 'extraction');
              ui.toast(result, '#c79bff');
              setSelection([]);
              ui.refresh();
            },
          },
        }),
      ),
      selectionList(ui, items, Number.MAX_SAFE_INTEGER),
    ),
    el('div', { class: 'panel-col narrow' }, el('div', { class: 'card' }, el('h3', { text: `${chosen.length} selected` }))),
  );
}

function extractOrTransmute(ui: UI, ids: string[], mode: 'alchemy' | 'extraction'): string {
  return mode === 'extraction' ? extract(ui.state, ids).message : transmute(ui.state, ids).message;
}

/* -------------------------------------------------------------- crafting */

function craftingView(ui: UI): HTMLElement {
  const cost = craftCost(craftSlot, craftIlvl);
  const affordable = Object.entries(cost).every(([k, v]) => ui.state.currencies[k as CurrencyId] >= (v ?? 0));

  return el(
    'div',
    { class: 'card' },
    el('h3', { text: 'Craft an item' }),
    el(
      'div',
      { class: 'slot-grid compact' },
      ...SLOTS.map((s) =>
        el('button', {
          class: `btn chip${craftSlot === s.id ? ' active' : ''}`,
          text: s.name,
          on: {
            click: () => {
              craftSlot = s.id;
              ui.refresh();
            },
          },
        }),
      ),
    ),
    el('label', { class: 'field wide' }, el('span', { class: 'muted small', text: `Item level: ${craftIlvl}` }), craftLevelSlider(ui)),
    el('div', { class: 'muted small', text: `Cost: ${Object.entries(cost).map(([k, v]) => `${Math.round(v ?? 0)} ${k}`).join(', ')}` }),
    el('button', {
      class: 'btn primary',
      text: `Craft ${SLOT_BY_ID[craftSlot].name}`,
      disabled: !affordable,
      on: {
        click: () => {
          const result = craft(ui.state, craftSlot, craftIlvl);
          ui.toast(result.message, result.ok ? '#8fd98f' : '#ff8f8f');
          ui.refresh();
        },
      },
    }),
    el('div', { class: 'muted small', text: 'Craft odds favour Rare and Epic. Legendary and above are rare — farm bosses for those.' }),
  );
}

/**
 * Crafting is capped at the item level of the deepest stage reached, so it can
 * fill a gap in your gear but never leapfrog what you have actually earned.
 */
function craftLevelSlider(ui: UI): HTMLElement {
  const maxIlvl = Math.max(5, ...Object.keys(ui.state.progress.cleared).map((key) => {
    const [difficulty, stageId] = key.split('/');
    if (!difficulty || !stageId) return 5;
    return resolveStage(stageId, difficulty as never).ilvl;
  }));

  const input = el('input', {
    type: 'range',
    value: String(Math.min(craftIlvl, maxIlvl)),
    on: {
      input: (ev) => {
        craftIlvl = Number((ev.target as HTMLInputElement).value);
        ui.refresh();
      },
    },
  }) as HTMLInputElement;
  input.min = '1';
  input.max = String(maxIlvl);
  input.step = '1';
  if (craftIlvl > maxIlvl) craftIlvl = maxIlvl;
  return input;
}

/* ------------------------------------------------- single-item operations */

function singleItemView(
  ui: UI,
  label: string,
  costOf: (item: Item) => Partial<Record<CurrencyId, number>>,
  run: (state: UI['state'], id: string) => { ok: boolean; message: string },
): HTMLElement {
  const items = candidates(ui);
  const chosen = [...selection][0];
  const item = chosen ? ui.state.items[chosen] : undefined;
  const cost = item ? costOf(item) : {};
  const affordable = Object.entries(cost).every(([k, v]) => ui.state.currencies[k as CurrencyId] >= (v ?? 0));

  return el(
    'div',
    { class: 'panel-split' },
    el(
      'div',
      { class: 'panel-col' },
      el('div', { class: 'card' }, el('h3', { text: 'Choose an item' })),
      el(
        'div',
        { class: 'item-list tall' },
        ...items.map((it) =>
          itemRow(it, {
            selected: selection.has(it.id),
            onClick: () => {
              setSelection([it.id]);
              ui.refresh();
            },
          }),
        ),
      ),
    ),
    el(
      'div',
      { class: 'panel-col narrow' },
      item
        ? el(
            'div',
            { class: 'card' },
            itemDetail(item),
            el('div', { class: 'muted small', text: `Cost: ${Object.entries(cost).map(([k, v]) => `${Math.round(v ?? 0)} ${k}`).join(', ')}` }),
            el('button', {
              class: 'btn primary',
              text: label,
              disabled: !affordable,
              on: {
                click: () => {
                  const result = run(ui.state, item.id);
                  ui.toast(result.message, result.ok ? '#8fd98f' : '#ff8f8f');
                  ui.engine.markPartyDirty();
                  ui.refresh();
                },
              },
            }),
          )
        : el('div', { class: 'card muted', text: 'Select an item.' }),
    ),
  );
}

/* ------------------------------------------------------------- engraving */

function engravingView(ui: UI): HTMLElement {
  const items = candidates(ui);
  const chosen = [...selection][0];
  const item = chosen ? ui.state.items[chosen] : undefined;

  return el(
    'div',
    { class: 'panel-split' },
    el(
      'div',
      { class: 'panel-col' },
      el('div', { class: 'card' }, el('h3', { text: 'Choose an item to engrave' })),
      el(
        'div',
        { class: 'item-list tall' },
        ...items.map((it) =>
          itemRow(it, {
            selected: selection.has(it.id),
            onClick: () => {
              setSelection([it.id]);
              ui.refresh();
            },
          }),
        ),
      ),
    ),
    el(
      'div',
      { class: 'panel-col narrow' },
      item
        ? el(
            'div',
            { class: 'card' },
            el('h3', { text: item.name, style: { color: GRADE_BY_ID[item.grade].color } }),
            ...item.affixes.map((affix, i) => {
              const cost = engraveCost(item, i);
              return el(
                'div',
                { class: 'engrave-row' },
                el(
                  'div',
                  {},
                  el('div', { text: formatAffix(affix.stat, affix.value) }),
                  el('div', { class: 'muted small', text: `roll ${(affix.quality * 100).toFixed(0)}% · ${Object.entries(cost).map(([k, v]) => `${Math.round(v ?? 0)} ${k}`).join(', ')}` }),
                ),
                el(
                  'div',
                  { class: 'button-row' },
                  el('button', {
                    class: 'btn tiny',
                    text: 'Reroll value',
                    on: {
                      click: () => {
                        const result = engrave(ui.state, item.id, i);
                        ui.toast(result.message, result.ok ? '#8fd98f' : '#ff8f8f');
                        ui.engine.markPartyDirty();
                        ui.refresh();
                      },
                    },
                  }),
                  el('button', {
                    class: 'btn tiny',
                    text: 'Reforge stat',
                    title: 'Replaces the stat entirely. Much more expensive.',
                    on: {
                      click: () => {
                        const result = reforgeAffix(ui.state, item.id, i);
                        ui.toast(result.message, result.ok ? '#8fd98f' : '#ff8f8f');
                        ui.engine.markPartyDirty();
                        ui.refresh();
                      },
                    },
                  }),
                ),
              );
            }),
          )
        : el('div', { class: 'card muted', text: 'Select an item.' }),
    ),
  );
}

/* --------------------------------------------------------------- offering */

function offeringView(ui: UI): HTMLElement {
  const items = candidates(ui, (i) => GRADE_BY_ID[i.grade].tier >= OFFERING_MIN_TIER);
  const chosen = [...selection];

  return el(
    'div',
    { class: 'panel-split' },
    el(
      'div',
      { class: 'panel-col' },
      el(
        'div',
        { class: 'card' },
        el('h3', { text: 'Offer to the Cube' }),
        el('div', { class: 'muted small', text: `Give up ${OFFERING_COUNT} Legendary-or-better items for Soul Stones. Better offerings return more.` }),
        el('button', {
          class: 'btn primary',
          text: `Offer (${chosen.length}/${OFFERING_COUNT})`,
          disabled: chosen.length < OFFERING_COUNT,
          on: {
            click: () => {
              const result = offer(ui.state, chosen);
              ui.toast(result.message, result.ok ? '#ff6b6b' : '#ff8f8f');
              setSelection([]);
              ui.refresh();
            },
          },
        }),
      ),
      selectionList(ui, items, OFFERING_COUNT),
    ),
    el('div', { class: 'panel-col narrow' }, el('div', { class: 'card' }, el('h3', { text: `Soul Stones: ${ui.state.currencies.soulstone}` }))),
  );
}
