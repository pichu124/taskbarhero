import { GROUND_Y as LANE_GROUND_Y, LANE_HEIGHT, fmt } from '../game/balance';
import { CLASS_BY_ID } from '../game/classes';
import { ELITE_MODS, MONSTER_BY_ID, ZONE_BY_ID } from '../game/monsters';
import { drawWeapon, heroSprite, monsterSprite } from './sprites';
import type { CombatState } from '../game/combat';
import type { Engine } from '../game/engine';
import type { Combatant, MonsterShape, ZoneDef } from '../game/types';

const GROUND_Y = LANE_GROUND_Y;

/**
 * Draws the combat lane. Renders at a fixed virtual resolution and scales to
 * the element, so the pixel art stays crisp at any strip width.
 */
export class StripRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scroll = 0;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d canvas unavailable');
    this.ctx = ctx;
  }

  /** Match the backing store to the element's CSS size. */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dpr = dpr;
  }

  render(engine: Engine, dt: number): void {
    const { ctx } = this;
    this.resize();

    const rect = this.canvas.getBoundingClientRect();
    const viewW = Math.max(1, rect.width);
    const viewH = Math.max(1, rect.height);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Fit the virtual lane height to the element; the lane widens to fill.
    const scale = (viewH / LANE_HEIGHT) * this.dpr;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;

    const laneW = viewW / (viewH / LANE_HEIGHT);
    const zone = ZONE_BY_ID[engine.stage.def.zoneId];

    this.scroll = (this.scroll + dt * 9) % 512;

    this.drawBackground(zone, laneW);
    this.drawScenery(zone, laneW);
    this.drawGround(zone, laneW);

    if (engine.blockedReason) {
      this.drawBlocked(engine.blockedReason, laneW);
      return;
    }

    const combat = engine.combat;
    this.drawCombatants(combat, laneW);
    this.drawProjectiles(combat);
    this.drawParticles(combat);
    this.drawFloats(combat);
    if (engine.stage.def.isBoss) this.drawBossBar(combat, laneW);
    else this.drawWaveBanner(engine, laneW);
  }

  /* ------------------------------------------------------------ background */

  private drawBackground(zone: ZoneDef | undefined, laneW: number): void {
    const { ctx } = this;
    const sky = zone?.sky ?? ['#20242e', '#39404f'];
    const g = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    g.addColorStop(0, sky[0]);
    g.addColorStop(1, sky[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, laneW, GROUND_Y);
  }

  /**
   * Parallax silhouettes. Deterministic from x so the scenery is stable while
   * still scrolling — no per-frame allocation, no stored particle list.
   */
  private drawScenery(zone: ZoneDef | undefined, laneW: number): void {
    const { ctx } = this;
    const kind = zone?.scenery ?? 'grass';
    const off = this.scroll * 0.35;

    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#000000';

    const step = 34;
    for (let i = -1; i * step - (off % step) < laneW + step; i++) {
      const x = i * step - (off % step);
      // Stable pseudo-random height per column index.
      const seed = Math.abs(Math.sin((i + Math.floor(off / step)) * 12.9898) * 43758.5453) % 1;

      switch (kind) {
        case 'grass': {
          const h = 10 + seed * 14;
          ctx.beginPath();
          ctx.moveTo(x, GROUND_Y);
          ctx.lineTo(x + 12, GROUND_Y - h);
          ctx.lineTo(x + 24, GROUND_Y);
          ctx.closePath();
          ctx.fill();
          break;
        }
        case 'ruins':
        case 'tomb': {
          const h = 14 + seed * 22;
          ctx.fillRect(x + 4, GROUND_Y - h, 12, h);
          if (seed > 0.6) ctx.fillRect(x + 2, GROUND_Y - h - 3, 16, 3);
          break;
        }
        case 'dunes': {
          const h = 8 + seed * 12;
          ctx.beginPath();
          ctx.ellipse(x + 16, GROUND_Y + 4, 26, h, 0, Math.PI, 0);
          ctx.fill();
          break;
        }
        case 'ice': {
          const h = 16 + seed * 24;
          ctx.beginPath();
          ctx.moveTo(x, GROUND_Y);
          ctx.lineTo(x + 9, GROUND_Y - h);
          ctx.lineTo(x + 18, GROUND_Y);
          ctx.closePath();
          ctx.fill();
          break;
        }
        case 'hell': {
          const h = 12 + seed * 26;
          ctx.fillRect(x + 5, GROUND_Y - h, 9, h);
          ctx.beginPath();
          ctx.moveTo(x + 5, GROUND_Y - h);
          ctx.lineTo(x + 9.5, GROUND_Y - h - 7);
          ctx.lineTo(x + 14, GROUND_Y - h);
          ctx.closePath();
          ctx.fill();
          break;
        }
      }
    }
    ctx.restore();
  }

  private drawGround(zone: ZoneDef | undefined, laneW: number): void {
    const { ctx } = this;
    ctx.fillStyle = zone?.ground ?? '#2a2f3a';
    ctx.fillRect(0, GROUND_Y, laneW, LANE_HEIGHT - GROUND_Y);

    // A lighter lip plus scrolling speckle sells the motion.
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, GROUND_Y, laneW, 1);

    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    const off = this.scroll % 16;
    for (let x = -off; x < laneW; x += 16) {
      ctx.fillRect(x, GROUND_Y + 5, 5, 1);
      ctx.fillRect(x + 8, GROUND_Y + 11, 3, 1);
    }
  }

  /* ----------------------------------------------------------- combatants */

  private drawCombatants(combat: CombatState, laneW: number): void {
    const { ctx } = this;
    // Back-to-front so overlapping sprites layer sensibly.
    const ordered = [...combat.combatants].sort((a, b) => a.x - b.x);

    for (const c of ordered) {
      if (c.x < -40 || c.x > laneW + 40) continue;
      if (c.side === 'hero') this.drawHero(c);
      else this.drawMonster(c);
    }
    void ctx;
  }

  private drawShadow(x: number, w: number): void {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(x, GROUND_Y + 2, w, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawHero(c: Combatant): void {
    const { ctx } = this;
    const classId = c.classId ?? 'knight';
    const palette = c.palette ?? CLASS_BY_ID[classId].palette;
    const down = c.hp <= 0;
    const sprite = heroSprite(classId, palette, 2);

    this.drawShadow(c.x, 7);

    ctx.save();
    ctx.translate(c.x, GROUND_Y);
    if (down) {
      // Fallen heroes lie on their side, dimmed.
      ctx.globalAlpha = 0.4;
      ctx.rotate(-Math.PI / 2);
      ctx.translate(6, 0);
    } else {
      // Idle bob plus a forward lunge while swinging.
      const bob = Math.sin(this.scroll * 0.35 + c.uid) * 0.6;
      ctx.translate(c.swingAnim > 0 ? 2 : 0, bob);
    }
    if (c.hurtAnim > 0) ctx.globalAlpha *= 0.55;

    ctx.drawImage(sprite, -sprite.width / 2, -sprite.height);
    ctx.restore();

    if (!down) {
      ctx.save();
      ctx.translate(c.x + 6, GROUND_Y - 15);
      drawWeapon(ctx, classId, palette, c.swingAnim / 0.18);
      ctx.restore();

      if (c.shield > 0) this.drawShieldBubble(c);
      this.drawHpBar(c.x, GROUND_Y - 34, 20, c.hp / c.maxHp, '#5fd35f');
    }
  }

  private drawShieldBubble(c: Combatant): void {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = 'rgba(126,200,255,0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(c.x, GROUND_Y - 14, 11, 16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawMonster(c: Combatant): void {
    const { ctx } = this;
    const def = MONSTER_BY_ID[c.refId];
    const shape: MonsterShape = c.shape ?? (def?.sprite.shape as MonsterShape) ?? 'blob';
    const body = c.elite ? ELITE_MODS[c.elite].color : (def?.sprite.body ?? '#8a8a8a');
    const detail = def?.sprite.detail ?? '#444444';
    const scale = 2;
    const sprite = monsterSprite(shape, body, detail, scale);

    this.drawShadow(c.x, c.isBoss ? 13 : 7);

    ctx.save();
    ctx.translate(c.x, GROUND_Y);
    const bob = Math.sin(this.scroll * 0.4 + c.uid * 1.7) * 0.7;
    ctx.translate(c.swingAnim > 0 ? -2 : 0, bob);
    if (c.hurtAnim > 0) {
      ctx.globalAlpha = 0.6;
      ctx.translate(1.5, 0);
    }
    ctx.drawImage(sprite, -sprite.width / 2, -sprite.height);
    ctx.restore();

    if (c.elite) {
      // A small crown pip marks elites.
      ctx.fillStyle = ELITE_MODS[c.elite].color;
      ctx.fillRect(c.x - 2, GROUND_Y - sprite.height - 5, 4, 3);
    }

    // Bosses get a dedicated bar across the top of the lane instead; a strip
    // this short has no room for a label above a sprite that tall.
    if (!c.isBoss) {
      const y = Math.max(4, GROUND_Y - sprite.height - 8);
      this.drawHpBar(c.x, y, 18, c.hp / c.maxHp, '#e07070');
    }
  }

  /** Full-width name plate and health bar for an Act boss. */
  private drawBossBar(combat: CombatState, laneW: number): void {
    const boss = combat.combatants.find((c) => c.side === 'monster' && c.isBoss && c.hp > 0);
    if (!boss) return;

    const { ctx } = this;
    const w = Math.min(laneW - 24, 220);
    const x = laneW / 2;

    ctx.textAlign = 'center';
    ctx.font = '7px monospace';
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(x - w / 2 - 3, 2, w + 6, 17);
    ctx.fillStyle = '#ffd45a';
    ctx.fillText(boss.name, x, 10);
    this.drawHpBar(x, 13, w, boss.hp / boss.maxHp, '#ff5f5f');
  }

  private drawHpBar(x: number, y: number, w: number, frac: number, color: string): void {
    const { ctx } = this;
    const f = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 4);
    ctx.fillStyle = '#301820';
    ctx.fillRect(x - w / 2, y, w, 2);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y, w * f, 2);
  }

  /* -------------------------------------------------------------- effects */

  private drawProjectiles(combat: CombatState): void {
    const { ctx } = this;
    for (const p of combat.projectiles) {
      const x = p.x + (p.tx - p.x) * p.t;
      const y = p.y + (p.ty - p.y) * p.t - Math.sin(p.t * Math.PI) * 8;
      ctx.fillStyle = p.color;
      if (p.kind === 'orb') {
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x - 3, y - 0.5, 6, 1);
      }
    }
  }

  private drawParticles(combat: CombatState): void {
    const { ctx } = this;
    for (const p of combat.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawFloats(combat: CombatState): void {
    const { ctx } = this;
    ctx.textAlign = 'center';
    for (const f of combat.floats) {
      const a = Math.max(0, f.life / f.maxLife);
      ctx.globalAlpha = a;
      ctx.font = `${Math.round(6 * f.scale)}px monospace`;
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillText(f.text, f.x + 0.6, f.y + 0.6);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawWaveBanner(engine: Engine, laneW: number): void {
    const { ctx } = this;
    const combat = engine.combat;
    ctx.font = '7px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(2, 2, 92, 11);
    ctx.fillStyle = '#e8eef5';
    const label = engine.stage.def.isBoss
      ? `${engine.stage.def.id}  BOSS`
      : `${engine.stage.def.id}  wave ${combat.wave}/${combat.totalWaves}`;
    ctx.fillText(label, 5, 10);

    if (combat.wipeTimer > 0) {
      ctx.textAlign = 'center';
      ctx.font = '10px monospace';
      ctx.fillStyle = '#ff5f5f';
      ctx.fillText('WIPED — REGROUPING', laneW / 2, 34);
    }
  }

  private drawBlocked(reason: string, laneW: number): void {
    const { ctx } = this;
    ctx.textAlign = 'center';
    ctx.font = '9px monospace';
    ctx.fillStyle = '#ff6b6b';
    ctx.fillText(reason, laneW / 2, 40);
    ctx.fillStyle = '#b8c2cc';
    ctx.font = '7px monospace';
    ctx.fillText('Farm a stage or use Cube → Offering to find one.', laneW / 2, 54);
  }
}

/** Tiny helper the HUD uses for the same number formatting as the canvas. */
export { fmt };
