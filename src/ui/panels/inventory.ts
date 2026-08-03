import { GRADES, GRADE_BY_ID, INVENTORY_CAP, fmt } from '../../game/balance';
import { SLOTS, SLOT_BY_ID, compatibleSlots } from '../../game/items';
import { transmute } from '../../game/cube';
import { autoEquipAll, equipItem, equippedIds, inventoryList } from '../../game/state';
import { bar, el } from '../dom';
import { itemDetail, itemRow } from '../itemview';
import type { UI } from '../app';
import type { EquipCategory, Grade, Item } from '../../game/types';

type SortKey = 'grade' | 'ilvl' | 'slot' | 'newest';

const filters = {
  category: 'all' as EquipCategory | 'all',
  minGrade: 'common' as Grade,
  hideEquipped: false,
  sort: 'grade' as SortKey,
};

let selectedId: string | null = null;

export function renderInventory(ui: UI): HTMLElement {
  const { state } = ui;
  const worn = equippedIds(state);
  const all = inventoryList(state);

  const visible = all
    .filter((item) => {
      if (filters.hideEquipped && worn.has(item.id)) return false;
      if (filters.category !== 'all' && SLOT_BY_ID[item.slot].category !== filters.category) return false;
      if (GRADE_BY_ID[item.grade].tier < GRADE_BY_ID[filters.minGrade].tier) return false;
      return true;
    })
    .sort(sorters[filters.sort]);

  if (selectedId && !state.items[selectedId]) selectedId = null;
  const selected = selectedId ? state.items[selectedId] : undefined;

  return el(
    'div',
    { class: 'panel-split' },
    el(
      'div',
      { class: 'panel-col' },
      toolbar(ui, visible, worn),
      el(
        'div',
        { class: 'item-list' },
        ...visible.map((item) =>
          itemRow(item, {
            selected: item.id === selectedId,
            equippedBy: wornBy(ui, item.id),
            onClick: () => {
              selectedId = selectedId === item.id ? null : item.id;
              ui.refresh();
            },
          }),
        ),
        visible.length === 0 ? el('div', { class: 'muted', text: 'Nothing matches those filters.' }) : null,
      ),
    ),
    el('div', { class: 'panel-col narrow' }, selected ? selectedPane(ui, selected) : el('div', { class: 'card muted', text: 'Select an item.' })),
  );
}

const sorters: Record<SortKey, (a: Item, b: Item) => number> = {
  grade: (a, b) => GRADE_BY_ID[b.grade].tier - GRADE_BY_ID[a.grade].tier || b.ilvl - a.ilvl,
  ilvl: (a, b) => b.ilvl - a.ilvl,
  slot: (a, b) => SLOTS.findIndex((s) => s.id === a.slot) - SLOTS.findIndex((s) => s.id === b.slot),
  // Item ids are base36 counters, so lexical length-then-value ordering is chronological.
  newest: (a, b) => b.id.length - a.id.length || b.id.localeCompare(a.id),
};

function wornBy(ui: UI, itemId: string): string | undefined {
  for (const hero of ui.state.heroes) {
    for (const id of Object.values(hero.equipment)) {
      if (id === itemId) return hero.name;
    }
  }
  return undefined;
}

function toolbar(ui: UI, visible: Item[], worn: Set<string>): HTMLElement {
  const { state } = ui;
  const total = inventoryList(state).length;

  return el(
    'div',
    { class: 'card toolbar' },
    el(
      'div',
      { class: 'toolbar-row' },
      el('strong', { text: `Bag ${total} / ${INVENTORY_CAP}` }),
      bar(total / INVENTORY_CAP, total > INVENTORY_CAP * 0.9 ? '#ff5f5f' : '#4da6ff'),
    ),
    el(
      'div',
      { class: 'toolbar-row' },
      select(
        'Category',
        [['all', 'All'], ...(['weapon', 'armor', 'accessory', 'relic'] as const).map((c) => [c, c] as [string, string])],
        filters.category,
        (v) => {
          filters.category = v as EquipCategory | 'all';
          ui.refresh();
        },
      ),
      select(
        'Min grade',
        GRADES.map((g) => [g.id, g.name] as [string, string]),
        filters.minGrade,
        (v) => {
          filters.minGrade = v as Grade;
          ui.refresh();
        },
      ),
      select(
        'Sort',
        [
          ['grade', 'Grade'],
          ['ilvl', 'Item level'],
          ['slot', 'Slot'],
          ['newest', 'Newest'],
        ],
        filters.sort,
        (v) => {
          filters.sort = v as SortKey;
          ui.refresh();
        },
      ),
      el(
        'label',
        { class: 'check' },
        el('input', {
          type: 'checkbox',
          checked: filters.hideEquipped,
          on: {
            change: (ev) => {
              filters.hideEquipped = (ev.target as HTMLInputElement).checked;
              ui.refresh();
            },
          },
        }),
        'Hide equipped',
      ),
    ),
    el(
      'div',
      { class: 'toolbar-row' },
      el('button', {
        class: 'btn',
        text: 'Auto-equip party',
        on: {
          click: () => {
            const n = autoEquipAll(state);
            ui.engine.markPartyDirty();
            ui.toast(n > 0 ? `Reassigned ${n} equipment slots.` : 'Everyone already has their best gear.', '#8fd98f');
            ui.refresh();
          },
        },
      }),
      el('button', {
        class: 'btn danger',
        text: `Transmute ${visible.filter((i) => !worn.has(i.id) && !i.locked).length} shown`,
        on: {
          click: () => {
            const ids = visible.filter((i) => !worn.has(i.id) && !i.locked).map((i) => i.id);
            if (ids.length === 0) {
              ui.toast('Nothing eligible — equipped and locked items are protected.', '#ff8f8f');
              return;
            }
            const result = transmute(state, ids);
            ui.toast(result.message, result.ok ? '#f7c94b' : '#ff8f8f');
            ui.refresh();
          },
        },
      }),
    ),
  );
}

function select(label: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLElement {
  const node = el('select', {
    class: 'select',
    on: { change: (ev) => onChange((ev.target as HTMLSelectElement).value) },
  });
  for (const [v, text] of options) {
    const opt = el('option', { value: v, text });
    if (v === value) opt.selected = true;
    node.append(opt);
  }
  return el('label', { class: 'field' }, el('span', { class: 'muted small', text: label }), node);
}

function selectedPane(ui: UI, item: Item): HTMLElement {
  const { state } = ui;
  const worn = wornBy(ui, item.id);

  return el(
    'div',
    { class: 'card' },
    itemDetail(item),
    worn ? el('div', { class: 'muted small', text: `Equipped by ${worn}.` }) : null,
    el(
      'div',
      { class: 'button-row' },
      el('button', {
        class: 'btn',
        text: item.locked ? 'Unlock' : 'Lock',
        title: 'Locked items are never auto-transmuted or consumed by the Cube.',
        on: {
          click: () => {
            item.locked = !item.locked;
            ui.refresh();
          },
        },
      }),
      el('button', {
        class: 'btn danger',
        text: `Transmute (${fmt(GRADE_BY_ID[item.grade].value)}×)`,
        disabled: item.locked,
        on: {
          click: () => {
            const result = transmute(state, [item.id]);
            ui.toast(result.message, result.ok ? '#f7c94b' : '#ff8f8f');
            selectedId = null;
            ui.refresh();
          },
        },
      }),
    ),
    el('div', { class: 'equip-to' }, el('span', { class: 'muted small', text: 'Equip on:' })),
    el(
      'div',
      { class: 'button-row wrap' },
      ...state.heroes.map((hero) => {
        const slots = compatibleSlots(item);
        const usable = slots.some((s) => {
          const def = SLOT_BY_ID[s];
          return !def.classes || def.classes.includes(hero.classId);
        });
        return el('button', {
          class: 'btn small',
          text: hero.name,
          disabled: !usable,
          title: usable ? `Equip on ${hero.name}` : `${hero.name} cannot use this`,
          on: {
            click: () => {
              const ok = equipItem(state, hero.id, item.id);
              ui.engine.markPartyDirty();
              ui.toast(ok ? `Equipped on ${hero.name}.` : 'Could not equip.', ok ? '#8fd98f' : '#ff8f8f');
              ui.refresh();
            },
          },
        });
      }),
    ),
  );
}
