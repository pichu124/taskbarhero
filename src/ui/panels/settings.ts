import { GRADES, OFFLINE_CAP_HOURS, OFFLINE_EFFICIENCY, fmt } from '../../game/balance';
import { clearSave, exportSave, importSave, saveGame } from '../../game/save';
import { autoAllocatePoints } from '../../game/state';
import { el } from '../dom';
import type { UI } from '../app';

export function renderSettings(ui: UI): HTMLElement {
  const { state } = ui;

  return el(
    'div',
    { class: 'panel-col' },
    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'Automation' }),
      toggle(ui, 'Auto-equip upgrades', state.settings.autoEquip, (v) => {
        state.settings.autoEquip = v;
      }),
      toggle(ui, 'Auto-advance to the next stage', state.settings.autoAdvance, (v) => {
        state.settings.autoAdvance = v;
      }),
      toggle(ui, 'Auto-spend attribute points on level-up', state.settings.autoAllocate, (v) => {
        state.settings.autoAllocate = v;
        if (v) {
          autoAllocatePoints(state);
          ui.engine.markPartyDirty();
        }
      }),
      el(
        'label',
        { class: 'field wide' },
        el('span', { class: 'muted small', text: 'Auto-transmute drops at or below' }),
        selectEl(
          [['0', 'Off'], ...GRADES.slice(0, 6).map((g) => [String(g.tier), g.name] as [string, string])],
          String(state.settings.autoTransmuteBelow),
          (v) => {
            state.settings.autoTransmuteBelow = Number(v);
            ui.refresh();
          },
        ),
      ),
    ),

    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'Simulation' }),
      el(
        'label',
        { class: 'field wide' },
        el('span', { class: 'muted small', text: `Game speed: ${state.settings.speed}×` }),
        speedSlider(ui),
      ),
      toggle(ui, 'Render the combat strip', state.settings.renderCombat, (v) => {
        state.settings.renderCombat = v;
        ui.engine.markPartyDirty();
      }),
      el('div', {
        class: 'muted small',
        text: `Offline progress is capped at ${OFFLINE_CAP_HOURS} hours and runs at ${Math.round(OFFLINE_EFFICIENCY * 100)}% rate.`,
      }),
    ),

    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'Save' }),
      el('div', { class: 'muted small', text: `Autosaves every 10 seconds to this browser. Gold banked: ${fmt(state.currencies.gold)}.` }),
      el(
        'div',
        { class: 'button-row wrap' },
        el('button', {
          class: 'btn',
          text: 'Save now',
          on: {
            click: () => {
              ui.engine.flush();
              ui.toast(saveGame(state) ? 'Saved.' : 'Save failed — storage may be full.', '#8fd98f');
            },
          },
        }),
        el('button', {
          class: 'btn',
          text: 'Copy save code',
          on: {
            click: () => {
              ui.engine.flush();
              const code = exportSave(state);
              navigator.clipboard?.writeText(code).then(
                () => ui.toast('Save code copied to clipboard.', '#8ce0ff'),
                () => ui.toast('Could not access the clipboard.', '#ff8f8f'),
              );
            },
          },
        }),
        el('button', {
          class: 'btn',
          text: 'Load from code',
          on: {
            click: () => {
              const code = prompt('Paste a save code:');
              if (!code) return;
              const loaded = importSave(code);
              if (!loaded) {
                ui.toast('That save code is not valid.', '#ff8f8f');
                return;
              }
              saveGame(loaded);
              ui.toast('Save loaded — reloading.', '#8fd98f');
              setTimeout(() => location.reload(), 500);
            },
          },
        }),
        el('button', {
          class: 'btn danger',
          text: 'Delete save',
          on: {
            click: () => {
              if (!confirm('Delete this save and start over? This cannot be undone.')) return;
              clearSave();
              location.reload();
            },
          },
        }),
      ),
    ),

    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'About' }),
      el('p', {
        class: 'muted small',
        text:
          'A from-scratch homage to TBH: Task Bar Hero — an idle hack-and-slash that lives in a taskbar strip. ' +
          'All code, art, and balance here are original; no assets from the original game are used.',
      }),
    ),
  );
}

function toggle(ui: UI, label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  return el(
    'label',
    { class: 'check wide' },
    el('input', {
      type: 'checkbox',
      checked: value,
      on: {
        change: (ev) => {
          onChange((ev.target as HTMLInputElement).checked);
          ui.refresh();
        },
      },
    }),
    label,
  );
}

function selectEl(options: [string, string][], value: string, onChange: (v: string) => void): HTMLElement {
  const node = el('select', { class: 'select', on: { change: (ev) => onChange((ev.target as HTMLSelectElement).value) } });
  for (const [v, text] of options) {
    const opt = el('option', { value: v, text });
    if (v === value) opt.selected = true;
    node.append(opt);
  }
  return node;
}

function speedSlider(ui: UI): HTMLElement {
  const input = el('input', {
    type: 'range',
    value: String(ui.state.settings.speed),
    on: {
      input: (ev) => {
        ui.state.settings.speed = Number((ev.target as HTMLInputElement).value);
        ui.refresh();
      },
    },
  }) as HTMLInputElement;
  input.min = '0.5';
  input.max = '4';
  input.step = '0.5';
  return input;
}
