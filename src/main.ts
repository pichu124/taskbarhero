import './ui/styles.css';
import { Engine } from './game/engine';
import { loadGame, saveGame } from './game/save';
import { App } from './ui/app';

function boot(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app missing from the document');

  const { state, awaySeconds, isNew } = loadGame();
  const engine = new Engine(state);

  // Pay out time spent away before the first frame renders, so the report the
  // player sees matches the numbers already in the HUD.
  const offline = isNew ? null : engine.runOffline(awaySeconds);

  const app = new App(root, engine, offline);
  saveGame(state);

  // A handle for the browser console — handy for poking at a live game.
  (window as unknown as { taskbarhero: unknown }).taskbarhero = { app, engine, state };
}

boot();
