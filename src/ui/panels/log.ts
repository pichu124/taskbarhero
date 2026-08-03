import { fmt, fmtDuration } from '../../game/balance';
import { el } from '../dom';
import type { UI } from '../app';
import type { LogKind } from '../../game/types';

const KIND_LABEL: Record<LogKind, string> = {
  loot: 'Loot',
  level: 'Level',
  stage: 'Stage',
  death: 'Death',
  cube: 'Cube',
  system: 'System',
};

let kindFilter: LogKind | 'all' = 'all';

export function renderLog(ui: UI): HTMLElement {
  const { state } = ui;
  const entries = [...state.log].reverse().filter((e) => kindFilter === 'all' || e.kind === kindFilter);

  const stats: [string, string][] = [
    ['Monsters slain', fmt(state.totals.kills)],
    ['Bosses slain', fmt(state.totals.bossKills)],
    ['Stages cleared', fmt(state.totals.stagesCleared)],
    ['Items found', fmt(state.totals.itemsFound)],
    ['Gold earned', fmt(state.totals.goldEarned)],
    ['Party wipes', fmt(state.totals.wipes)],
    ['Time played', fmtDuration(state.totals.playSeconds)],
  ];

  return el(
    'div',
    { class: 'panel-split' },
    el(
      'div',
      { class: 'panel-col' },
      el(
        'div',
        { class: 'card' },
        el('h3', { text: 'Adventure log' }),
        el(
          'div',
          { class: 'button-row wrap' },
          ...(['all', 'loot', 'level', 'stage', 'death', 'cube', 'system'] as const).map((k) =>
            el('button', {
              class: `btn chip${kindFilter === k ? ' active' : ''}`,
              text: k === 'all' ? 'All' : KIND_LABEL[k],
              on: {
                click: () => {
                  kindFilter = k;
                  ui.refresh();
                },
              },
            }),
          ),
        ),
      ),
      el(
        'div',
        { class: 'log-list' },
        ...entries.map((e) =>
          el(
            'div',
            { class: `log-entry ${e.kind}` },
            el('span', { class: 'log-time', text: new Date(e.at).toLocaleTimeString() }),
            el('span', { class: 'log-text', style: e.color ? { color: e.color } : {}, text: e.text }),
          ),
        ),
        entries.length === 0 ? el('div', { class: 'muted', text: 'Nothing logged yet.' }) : null,
      ),
    ),
    el(
      'div',
      { class: 'panel-col narrow' },
      el(
        'div',
        { class: 'card' },
        el('h3', { text: 'Lifetime' }),
        el(
          'div',
          { class: 'stat-grid' },
          ...stats.map(([k, v]) => el('div', { class: 'stat-cell' }, el('span', { class: 'muted', text: k }), el('strong', { text: v }))),
        ),
      ),
    ),
  );
}
