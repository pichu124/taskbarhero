import { CURRENCY_BY_ID, DIFFICULTY_BY_ID, fmt, fmtDuration } from '../game/balance';
import { CLASS_BY_ID } from '../game/classes';
import { Engine } from '../game/engine';
import { saveGame } from '../game/save';
import { fullHeroStats } from '../game/stats';
import type { GameState } from '../game/state';
import type { OfflineReport } from '../game/engine';
import { clear, el } from './dom';
import { heroSprite, spriteNode } from './sprites';
import { StripRenderer } from './strip';
import { renderCube } from './panels/cube';
import { renderHeroes } from './panels/heroes';
import { renderInventory } from './panels/inventory';
import { renderLog } from './panels/log';
import { renderSettings } from './panels/settings';
import { renderStages } from './panels/stages';
import { GRADE_BY_ID } from '../game/balance';

export interface UI {
  engine: Engine;
  state: GameState;
  refresh(): void;
  toast(message: string, color?: string): void;
}

type TabId = 'heroes' | 'inventory' | 'cube' | 'stages' | 'log' | 'settings';

const TABS: { id: TabId; name: string; icon: string; render: (ui: UI) => HTMLElement }[] = [
  { id: 'heroes', name: 'Heroes', icon: '⚔', render: renderHeroes },
  { id: 'inventory', name: 'Inventory', icon: '🎒', render: renderInventory },
  { id: 'cube', name: 'Cube', icon: '◈', render: renderCube },
  { id: 'stages', name: 'Stages', icon: '🗺', render: renderStages },
  { id: 'log', name: 'Log', icon: '📜', render: renderLog },
  { id: 'settings', name: 'Settings', icon: '⚙', render: renderSettings },
];

const AUTOSAVE_INTERVAL = 10;
/** Panels re-render at most this often, and only when something changed. */
const PANEL_REFRESH_MIN = 0.35;

export class App implements UI {
  engine: Engine;
  state: GameState;

  private root: HTMLElement;
  private windowEl!: HTMLElement;
  private windowBody!: HTMLElement;
  private tabBar!: HTMLElement;
  private hudEl!: HTMLElement;
  private partyEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private strip!: StripRenderer;

  private openTab: TabId | null = null;
  private lastFrame = 0;
  private sinceSave = 0;
  private sincePanel = 0;
  private renderedRevision = -1;
  private panelDirty = true;

  constructor(root: HTMLElement, engine: Engine, offline: OfflineReport | null) {
    this.root = root;
    this.engine = engine;
    this.state = engine.state;

    this.build();
    if (offline) this.showOfflineReport(offline);

    this.lastFrame = performance.now();
    requestAnimationFrame(this.frame);

    // Flush to storage when the tab goes away, so nothing is lost on close.
    window.addEventListener('beforeunload', () => {
      this.engine.flush();
      saveGame(this.state);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.engine.flush();
        saveGame(this.state);
      }
    });
  }

  /* ---------------------------------------------------------------- build */

  private build(): void {
    clear(this.root);

    this.windowBody = el('div', { class: 'window-body' });
    this.tabBar = el('div', { class: 'window-tabs' });
    this.windowEl = el(
      'div',
      { class: 'game-window hidden' },
      el(
        'div',
        { class: 'window-chrome' },
        this.tabBar,
        el('button', {
          class: 'window-close',
          text: '×',
          title: 'Close (Esc)',
          on: { click: () => this.setTab(null) },
        }),
      ),
      this.windowBody,
    );

    const wallpaper = el(
      'div',
      { class: 'wallpaper' },
      el('div', { class: 'wallpaper-title', text: 'TASK BAR HERO' }),
      el('div', { class: 'wallpaper-sub', text: 'Your party fights on while you work. Open a panel from the bar below.' }),
    );

    const canvas = el('canvas', { class: 'lane-canvas' }) as HTMLCanvasElement;
    this.strip = new StripRenderer(canvas);

    this.partyEl = el('div', { class: 'party-strip' });
    this.hudEl = el('div', { class: 'hud' });
    this.toastEl = el('div', { class: 'toast-host' });

    const taskbar = el(
      'div',
      { class: 'taskbar' },
      el('button', {
        class: 'start-button',
        text: 'TBH',
        title: 'Open / close the game window',
        on: { click: () => this.setTab(this.openTab ? null : 'heroes') },
      }),
      this.partyEl,
      el('div', { class: 'lane-wrap' }, canvas),
      this.hudEl,
      el(
        'div',
        { class: 'tray' },
        ...TABS.map((tab) =>
          el('button', {
            class: 'tray-button',
            text: tab.icon,
            title: tab.name,
            data: { tab: tab.id },
            on: { click: () => this.setTab(this.openTab === tab.id ? null : tab.id) },
          }),
        ),
      ),
    );

    this.root.append(el('div', { class: 'desktop' }, wallpaper, this.windowEl), taskbar, this.toastEl);

    for (const tab of TABS) {
      this.tabBar.append(
        el('button', {
          class: 'window-tab',
          text: tab.name,
          data: { tab: tab.id },
          on: { click: () => this.setTab(tab.id) },
        }),
      );
    }

    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') this.setTab(null);
      const n = Number(ev.key);
      if (n >= 1 && n <= TABS.length && !(ev.target instanceof HTMLInputElement)) {
        this.setTab(TABS[n - 1]!.id);
      }
    });
  }

  /* ----------------------------------------------------------------- tabs */

  private setTab(tab: TabId | null): void {
    this.openTab = tab;
    this.windowEl.classList.toggle('hidden', tab === null);
    for (const btn of this.tabBar.querySelectorAll<HTMLElement>('.window-tab')) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    for (const btn of this.root.querySelectorAll<HTMLElement>('.tray-button')) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    this.panelDirty = true;
    this.renderPanel();
  }

  refresh(): void {
    this.panelDirty = true;
  }

  private renderPanel(): void {
    if (!this.openTab) return;
    const tab = TABS.find((t) => t.id === this.openTab);
    if (!tab) return;

    // Preserve scroll position across re-renders so lists do not jump.
    const scroll = this.windowBody.scrollTop;
    clear(this.windowBody);
    this.windowBody.append(tab.render(this));
    this.windowBody.scrollTop = scroll;

    this.panelDirty = false;
    this.sincePanel = 0;
    this.renderedRevision = this.engine.revision;
  }

  /* ----------------------------------------------------------------- loop */

  private frame = (now: number): void => {
    const dt = Math.min(0.25, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    this.engine.update(dt);

    if (this.state.settings.renderCombat) {
      this.strip.render(this.engine, dt);
    }

    this.updateHud();
    this.updateParty();

    this.sincePanel += dt;
    if (this.openTab && this.sincePanel >= PANEL_REFRESH_MIN) {
      if (this.panelDirty || this.engine.revision !== this.renderedRevision) this.renderPanel();
    }

    this.sinceSave += dt;
    if (this.sinceSave >= AUTOSAVE_INTERVAL) {
      this.sinceSave = 0;
      this.engine.flush();
      saveGame(this.state);
    }

    requestAnimationFrame(this.frame);
  };

  /* ------------------------------------------------------------------ hud */

  private updateHud(): void {
    const s = this.state;
    const d = DIFFICULTY_BY_ID[s.progress.difficulty];
    const combat = this.engine.combat;
    const waveText = this.engine.stage.def.isBoss ? 'BOSS' : `${combat.wave}/${combat.totalWaves}`;

    clear(this.hudEl);
    this.hudEl.append(
      hudCell('Stage', `${s.progress.stageId}`, d.color, this.engine.stage.def.name),
      hudCell('Wave', waveText, '#8ce0ff'),
      hudCell(CURRENCY_BY_ID.gold.symbol, fmt(s.currencies.gold), CURRENCY_BY_ID.gold.color, 'Gold'),
      hudCell(CURRENCY_BY_ID.soulstone.symbol, String(s.currencies.soulstone), CURRENCY_BY_ID.soulstone.color, 'Soul Stones'),
      hudCell(CURRENCY_BY_ID.material.symbol, fmt(s.currencies.material), CURRENCY_BY_ID.material.color, 'Materials'),
    );
  }

  private updateParty(): void {
    const s = this.state;
    clear(this.partyEl);

    for (const hero of s.heroes) {
      const cls = CLASS_BY_ID[hero.classId];
      const { derived } = fullHeroStats(hero, (id) => s.items[id]);
      const frac = derived.maxHp > 0 ? Math.max(0, hero.currentHp) / derived.maxHp : 0;
      const down = hero.currentHp <= 0;

      const portrait = el('div', { class: `mini-portrait${down ? ' down' : ''}` });
      portrait.append(spriteNode(heroSprite(hero.classId, cls.palette, 2)));

      this.partyEl.append(
        el(
          'div',
          { class: 'party-member', title: `${hero.name} the ${cls.name} — level ${hero.level}` },
          portrait,
          el(
            'div',
            { class: 'party-bars' },
            el('div', { class: 'party-name', text: `${hero.name} ${hero.level}` }),
            el('div', { class: 'mini-bar' }, el('div', { class: 'mini-fill', style: { width: `${frac * 100}%`, background: down ? '#5a2a2a' : '#5fd35f' } })),
          ),
        ),
      );
    }
  }

  /* ---------------------------------------------------------------- toast */

  toast(message: string, color = '#e8eef5'): void {
    const node = el('div', { class: 'toast', style: { borderColor: color }, text: message });
    this.toastEl.append(node);
    setTimeout(() => node.classList.add('leaving'), 2600);
    setTimeout(() => node.remove(), 3200);
    // Keep the stack short so a burst of messages does not fill the screen.
    while (this.toastEl.childElementCount > 5) this.toastEl.firstElementChild?.remove();
  }

  /* -------------------------------------------------------------- offline */

  private showOfflineReport(report: OfflineReport): void {
    const best = report.bestDrop;
    const modal = el(
      'div',
      { class: 'modal-backdrop' },
      el(
        'div',
        { class: 'modal' },
        el('h2', { text: 'While you were away' }),
        el('p', { class: 'muted', text: `Your party kept fighting for ${fmtDuration(report.seconds)}.` }),
        el(
          'div',
          { class: 'stat-grid' },
          statCell('Gold', fmt(report.gold)),
          statCell('Monsters slain', fmt(report.kills)),
          statCell('Items found', fmt(report.items)),
          statCell('Stages cleared', fmt(report.stagesCleared)),
        ),
        best
          ? el(
              'p',
              { class: 'muted small' },
              'Best find: ',
              el('strong', { style: { color: GRADE_BY_ID[best.grade].color }, text: best.name }),
            )
          : null,
        el('button', {
          class: 'btn primary',
          text: 'Back to work',
          on: { click: () => modal.remove() },
        }),
      ),
    );
    this.root.append(modal);
  }
}

function hudCell(label: string, value: string, color: string, title?: string): HTMLElement {
  return el(
    'div',
    { class: 'hud-cell', title: title ?? label },
    el('span', { class: 'hud-label', style: { color }, text: label }),
    el('span', { class: 'hud-value', text: value }),
  );
}

function statCell(label: string, value: string): HTMLElement {
  return el('div', { class: 'stat-cell' }, el('span', { class: 'muted', text: label }), el('strong', { text: value }));
}
