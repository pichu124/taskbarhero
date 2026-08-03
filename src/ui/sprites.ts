/**
 * Procedural pixel-art. Every sprite is a small character grid rendered once
 * into an offscreen canvas and cached, so the strip stays cheap to draw even
 * with a screen full of monsters.
 *
 * Grid legend:
 *   `.` transparent   `k` skin      `p` primary
 *   `s` secondary     `a` accent    `d` dark outline
 *   `w` white/eye
 */

import type { ClassId, MonsterShape } from '../game/types';

export interface Palette {
  skin: string;
  primary: string;
  secondary: string;
  accent: string;
}

type Grid = readonly string[];

/* ------------------------------------------------------------------ heroes */

const HUMANOID: Grid = [
  '...dddd...',
  '..daaaad..',
  '..dakkad..',
  '..dakwad..',
  '...dkkd...',
  '..dppppd..',
  '.dsppppsd.',
  '.dsppppsd.',
  '.dspppps..',
  '..dppppd..',
  '..dpppd...',
  '..ds.sd...',
  '..ds.sd...',
  '..da.ad...',
];

const HOODED: Grid = [
  '...dddd...',
  '..dppppd..',
  '..dpppppd.',
  '..dpkkpd..',
  '..dpkwpd..',
  '...dppd...',
  '..dppppd..',
  '.dspppppd.',
  '.dspppppd.',
  '.dsppppsd.',
  '..dppppd..',
  '..dppppd..',
  '...dppd...',
  '...da.d...',
];

const BULKY: Grid = [
  '..dddddd..',
  '.daaaaaad.',
  '.dakkkkad.',
  '.dakwwkad.',
  '..dkkkkd..',
  '.dppppppd.',
  'dsppppppsd',
  'dsppppppsd',
  'dsppppppsd',
  '.dppppppd.',
  '.dpppppd..',
  '.ds.d.sd..',
  '.ds.d.sd..',
  '.da.d.ad..',
];

/** Which body each class uses, and what it carries. */
const CLASS_BODY: Record<ClassId, { grid: Grid; weapon: WeaponKind }> = {
  knight: { grid: BULKY, weapon: 'sword' },
  ranger: { grid: HUMANOID, weapon: 'bow' },
  sorcerer: { grid: HOODED, weapon: 'staff' },
  priest: { grid: HOODED, weapon: 'staff' },
  hunter: { grid: HUMANOID, weapon: 'crossbow' },
  slayer: { grid: BULKY, weapon: 'axe' },
};

type WeaponKind = 'sword' | 'bow' | 'staff' | 'crossbow' | 'axe';

/* ---------------------------------------------------------------- monsters */

const MONSTER_GRIDS: Record<MonsterShape, Grid> = {
  blob: [
    '..dddd..',
    '.dppppd.',
    'dpwppwpd',
    'dppppppd',
    'dpsppspd',
    'dppppppd',
    '.dppppd.',
    '..dddd..',
  ],
  imp: [
    '.d....d.',
    '.dd..dd.',
    '.dpppdd.',
    'dpwppwpd',
    'dppsspdd',
    '.dppppd.',
    '.dsppsd.',
    '.dp..pd.',
    '.dd..dd.',
    '.d....d.',
  ],
  skeleton: [
    '..dddd..',
    '.dppppd.',
    '.dpddpd.',
    '.dpwwpd.',
    '..dppd..',
    '..dppd..',
    '.dpppppd',
    'dspppppd',
    '.dsppsd.',
    '..dppd..',
    '..dppd..',
    '..d..d..',
    '..d..d..',
    '..dd.dd.',
  ],
  beast: [
    '..............',
    'dd..........dd',
    'dpd.dddddd.dpd',
    'dppddppppddppd',
    'dpwppppppppwpd',
    'dppppssppppppd',
    '.dpppppppppppd',
    '.dpdd.dd.ddpd.',
    '.dd.d.dd.d.dd.',
    '..d...dd...d..',
  ],
  knight: [
    '..dddddd..',
    '.daaaaaad.',
    '.dapwwpad.',
    '.dappppad.',
    '..daaaad..',
    '.dppppppd.',
    'dspppppspd',
    'dspppppspd',
    '.dppppppd.',
    '.dpppppd..',
    '.ds.d.sd..',
    '.ds.d.sd..',
    '.da.d.ad..',
    '.dd...dd..',
  ],
  flyer: [
    '.s......s.',
    'ds.d..d.sd',
    'dss dd ssd',
    '.dspppsd..',
    '.dpwppwpd.',
    '.dppsspdd.',
    '..dppppd..',
    '..dsppsd..',
    '...dppd...',
    '....dd....',
  ],
  colossus: [
    '....dddddd....',
    '...daaaaaad...',
    '..daapwwpaad..',
    '..daapppppad..',
    '...daaaaaad...',
    '....dppppd....',
    '..dppppppppd..',
    '.dspppppppspd.',
    'dsspppppppsspd',
    'dsspppppppsspd',
    '.dspppppppspd.',
    '..dppppppppd..',
    '..dpppppppd...',
    '..ds.dddd.sd..',
    '..ds.d..d.sd..',
    '..da.d..d.ad..',
    '..dd.d..d.dd..',
    '.....d..d.....',
  ],
};

/* ------------------------------------------------------------------ render */

const cache = new Map<string, HTMLCanvasElement>();

function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const r = Math.round(Math.min(255, Math.max(0, ((n >> 16) & 255) * amount)));
  const g = Math.round(Math.min(255, Math.max(0, ((n >> 8) & 255) * amount)));
  const b = Math.round(Math.min(255, Math.max(0, (n & 255) * amount)));
  return `rgb(${r},${g},${b})`;
}

function paintGrid(grid: Grid, palette: Palette, scale: number, flip: boolean): HTMLCanvasElement {
  const h = grid.length;
  const w = Math.max(...grid.map((r) => r.length));
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;

  const colors: Record<string, string> = {
    k: palette.skin,
    p: palette.primary,
    s: palette.secondary,
    a: palette.accent,
    d: shade(palette.secondary, 0.35),
    w: '#ffffff',
  };

  for (let y = 0; y < h; y++) {
    const row = grid[y]!;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === '.' || ch === ' ') continue;
      const color = colors[ch];
      if (!color) continue;
      // Cheap top-light: the upper half of the sprite is slightly brighter.
      ctx.fillStyle = ch === 'd' || ch === 'w' ? color : shade(color, y < h / 2 ? 1.08 : 0.88);
      const px = flip ? w - 1 - x : x;
      ctx.fillRect(px * scale, y * scale, scale, scale);
    }
  }
  return canvas;
}

function cached(key: string, build: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) {
    c = build();
    cache.set(key, c);
  }
  return c;
}

export function heroSprite(classId: ClassId, palette: Palette, scale = 2): HTMLCanvasElement {
  const key = `hero:${classId}:${scale}:${palette.primary}`;
  return cached(key, () => paintGrid(CLASS_BODY[classId].grid, palette, scale, false));
}

export function monsterSprite(shape: MonsterShape, body: string, detail: string, scale = 2): HTMLCanvasElement {
  const key = `mon:${shape}:${body}:${detail}:${scale}`;
  return cached(key, () =>
    paintGrid(
      MONSTER_GRIDS[shape],
      { skin: body, primary: body, secondary: detail, accent: shade(body, 1.25) },
      scale,
      // Monsters walk left, so mirror them to face the party.
      true,
    ),
  );
}

/* ----------------------------------------------------------------- weapons */

/**
 * Weapons are drawn as vector strokes rather than pixels so the swing
 * animation can rotate them smoothly without a sprite sheet per frame.
 */
export function drawWeapon(
  ctx: CanvasRenderingContext2D,
  classId: ClassId,
  palette: Palette,
  swing: number,
): void {
  const kind = CLASS_BODY[classId].weapon;
  ctx.save();
  ctx.lineCap = 'butt';

  switch (kind) {
    case 'sword':
    case 'axe': {
      // Swings forward and down as `swing` goes 1 -> 0.
      const angle = -0.9 + (1 - swing) * 1.5;
      ctx.rotate(angle);
      ctx.fillStyle = '#d8dde8';
      ctx.fillRect(0, -2, kind === 'axe' ? 13 : 16, 3);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(-3, -3, 4, 5);
      if (kind === 'axe') {
        ctx.fillStyle = '#b8c2cc';
        ctx.beginPath();
        ctx.moveTo(9, -2);
        ctx.lineTo(15, -7);
        ctx.lineTo(16, 3);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'bow': {
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(2, 0, 9, -1.25, 1.25);
      ctx.stroke();
      ctx.strokeStyle = '#e8e2d0';
      ctx.lineWidth = 1;
      const pull = swing * 4;
      ctx.beginPath();
      ctx.moveTo(-0.8, -8.6);
      ctx.lineTo(-0.8 - pull, 0);
      ctx.lineTo(-0.8, 8.6);
      ctx.stroke();
      break;
    }
    case 'crossbow': {
      ctx.fillStyle = shade(palette.secondary, 1.4);
      ctx.fillRect(-2, -1, 15, 3);
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(8, -7);
      ctx.lineTo(10, 0);
      ctx.lineTo(8, 7);
      ctx.stroke();
      break;
    }
    case 'staff': {
      ctx.fillStyle = shade(palette.secondary, 1.5);
      ctx.fillRect(-1, -14, 3, 26);
      // Orb brightens as the cast lands.
      const glow = 3 + swing * 3;
      const g = ctx.createRadialGradient(0.5, -15, 0, 0.5, -15, glow + 3);
      g.addColorStop(0, palette.accent);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0.5, -15, glow + 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0.5, -15, glow * 0.45, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

/**
 * A detached copy safe to insert into the DOM.
 *
 * `cloneNode` on a canvas copies the element but NOT its bitmap, so cloning a
 * cached sprite yields a blank square. Blit through drawImage instead.
 */
export function spriteNode(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  copy.getContext('2d')?.drawImage(source, 0, 0);
  return copy;
}

/** Small icon used by the roster and party strip. */
export function classIcon(classId: ClassId, palette: Palette, scale = 2): HTMLCanvasElement {
  return spriteNode(heroSprite(classId, palette, scale));
}

export function clearSpriteCache(): void {
  cache.clear();
}
