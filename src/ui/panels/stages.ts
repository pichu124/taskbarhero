import { DIFFICULTIES, fmt } from '../../game/balance';
import { ZONE_BY_ID } from '../../game/monsters';
import { BASE_STAGES, resolveStage } from '../../game/stages';
import { el } from '../dom';
import type { UI } from '../app';
import type { DifficultyId } from '../../game/types';

let viewDifficulty: DifficultyId | null = null;

export function renderStages(ui: UI): HTMLElement {
  const { state } = ui;
  const difficulty = viewDifficulty ?? state.progress.difficulty;

  return el(
    'div',
    { class: 'panel-col' },
    el(
      'div',
      { class: 'card' },
      el('h3', { text: 'Difficulty' }),
      el(
        'div',
        { class: 'button-row wrap' },
        ...DIFFICULTIES.map((d) => {
          const unlocked = d.index <= state.progress.maxDifficulty;
          return el('button', {
            class: `btn chip${difficulty === d.id ? ' active' : ''}`,
            text: `${d.name}  (Lv ${d.levelRange[0]}–${d.levelRange[1]})`,
            disabled: !unlocked,
            style: difficulty === d.id ? { borderColor: d.color, color: d.color } : {},
            title: unlocked ? `${d.name}: ${d.hpMult}× monster life, ${d.rewardMult}× rewards` : 'Clear 3-10 on the difficulty below to unlock.',
            on: {
              click: () => {
                viewDifficulty = d.id;
                ui.refresh();
              },
            },
          });
        }),
      ),
      el('div', {
        class: 'muted small',
        text: `Soul Stones: ${state.currencies.soulstone} — one is consumed each time you clear an Act boss (X-10). Failed attempts cost nothing.`,
      }),
    ),

    ...[1, 2, 3].map((act) => actCard(ui, act, difficulty)),
  );
}

function actCard(ui: UI, act: number, difficulty: DifficultyId): HTMLElement {
  const { state, engine } = ui;
  const stages = BASE_STAGES.filter((s) => s.act === act);

  return el(
    'div',
    { class: 'card' },
    el('h3', { text: `Act ${act}` }),
    el(
      'div',
      { class: 'stage-grid' },
      ...stages.map((def) => {
        const resolved = resolveStage(def.id, difficulty);
        const zone = ZONE_BY_ID[def.zoneId];
        const clears = state.progress.cleared[`${difficulty}/${def.id}`] ?? 0;
        const playable = engine.canPlay(def.id, difficulty);
        const current = state.progress.stageId === def.id && state.progress.difficulty === difficulty;

        const classes = ['stage-cell'];
        if (current) classes.push('current');
        if (clears > 0) classes.push('cleared');
        if (!playable) classes.push('locked');
        if (def.isBoss) classes.push('boss');

        return el(
          'div',
          {
            class: classes.join(' '),
            title: playable
              ? `${zone?.name ?? ''} · monster level ${resolved.monsterLevel} · ${resolved.waves} wave${resolved.waves === 1 ? '' : 's'} · item level ${resolved.ilvl}`
              : 'Clear the previous stage first.',
            on: {
              click: () => {
                if (!playable) {
                  ui.toast('Clear the previous stage first.', '#ff8f8f');
                  return;
                }
                engine.setStage(def.id, difficulty);
                ui.toast(`Travelling to ${def.id} — ${def.name}.`, '#8ce0ff');
                ui.refresh();
              },
            },
          },
          el('div', { class: 'stage-id', text: def.id }),
          el('div', { class: 'stage-name', text: def.name }),
          el(
            'div',
            { class: 'stage-meta' },
            el('span', { text: def.isBoss ? 'BOSS' : `${resolved.waves}w` }),
            el('span', { text: `lv ${resolved.monsterLevel}` }),
          ),
          clears > 0 ? el('div', { class: 'stage-clears', text: `×${fmt(clears)}` }) : null,
        );
      }),
    ),
  );
}
