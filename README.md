# Task Bar Hero

An idle hack-and-slash ARPG that lives in a taskbar strip. Your three-hero party
fights automatically along a thin lane pinned to the bottom of the page while
you get on with something else; you come back to spend the loot.

A from-scratch homage to *TBH: Task Bar Hero*. All code, art, and balance here
are original — the pixel art is generated procedurally at runtime and no assets
from the original game are used.

```
┌─ desktop ──────────────────────────────────────────────┐
│                                                        │
│              (panels open here)                        │
│                                                        │
├────────────────────────────────────────────────────────┤
│ TBH │ party │ ▓ combat lane ▓ │ stage gold ☩ │ ⚔🎒◈🗺📜⚙ │
└────────────────────────────────────────────────────────┘
```

## Running it

```bash
npm install
npm run dev        # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Simulation test suite (vitest) |
| `npm run typecheck` | `tsc --noEmit` |

No runtime dependencies — the whole game is ~33 kB gzipped.

## The game

**Combat** runs itself. Heroes advance up the lane, monsters walk in from the
right, and everything swings on its own cooldown. You never click an attack;
what you control is who is in the party, what they wear, and where they fight.

**Stages** — 3 Acts × 10 stages × 4 difficulties = **120 stages**. Stages 1–9 of
an Act are wave fights; **X-10 is always the Act boss**. Difficulties are
Normal → Nightmare → Hell → Torment, unlocked by clearing 3-10 on the one below.
A stage that runs 10 waves on Normal runs 29 on Torment.

**Soul Stones** gate the Act bosses. You need one in hand to enter an X-10, and
it is only consumed when you actually clear it — a failed attempt costs nothing.
They drop from stage chests and elites, so the gate is never a dead end: with
auto-advance on, a stone-less party falls back to farm the previous stage and
returns the moment one turns up.

**Loot** — 20 equipment slots across weapons, armour, accessories, and relics,
and **10 rarity grades** from Common to Cosmic. An item's grade *is* its number
of affix slots: a Common rolls one stat, a Cosmic rolls ten. Flat affixes scale
hard with item level; percentage affixes barely do, so a well-rolled percentage
roll stays relevant deep into Torment.

**Heroes** — six classes. Knight, Ranger, and Sorcerer are free; the Priest is
unlocked by clearing Act 1; the Hunter and Slayer are bought with gold. Each has
three skills that fire on cooldown, and each scales off a different attribute.

**The Hero-dric Cube** has eight functions that unlock with level:

| Function | Level | Effect |
| --- | --- | --- |
| Synthesis | 1 | 9 items of one grade → 1 of the next grade up |
| Alchemy | 1 | Transmute gear into gold and materials |
| Crafting | 5 | Spend materials on a random item in a chosen slot |
| Decoration | 8 | Reroll an item's implicit bonus |
| Extraction | 10 | Break items down into Essence |
| Engraving | 15 | Reroll a single affix's value, or reforge its stat |
| Offering | 20 | Sacrifice Legendary+ gear for Soul Stones |
| Inscription | 25 | Raise an item one full grade, adding an affix slot |

**Idle progress** — the party keeps fighting while the tab is closed. Offline
time is capped at 12 hours and paid out at 60%, with a report when you return.
The game autosaves to `localStorage` every 10 seconds; Settings has save
export/import via a copyable code.

Panels open with the tray buttons, the number keys `1`–`6`, or the **TBH**
button. `Esc` closes.

## How it's put together

```
src/
  game/          platform-agnostic simulation — no DOM anywhere in here
    rng.ts         seeded, serialisable PRNG (saves replay identically)
    balance.ts     every tuning constant and curve
    types.ts       shared vocabulary
    classes.ts     the six classes and their skills
    items.ts       20 slots, 10 grades, affix pool, item generation
    stats.ts       stat aggregation, damage maths, auto-equip scoring
    monsters.ts    6 zones, 20 monsters, 3 Act bosses
    stages.ts      the 120-stage layout and difficulty scaling
    combat.ts      the fixed-timestep fight simulation
    cube.ts        the eight Cube functions
    state.ts       root game state and its reducers
    engine.ts      drives combat, applies outcomes, offline catch-up
    save.ts        serialise, migrate, import/export
  ui/
    strip.ts       canvas renderer for the combat lane
    sprites.ts     procedural pixel-art sprite generation
    app.ts         taskbar shell, panel host, game loop
    panels/        heroes, inventory, cube, stages, log, settings
```

The simulation never touches the DOM, which is what makes it testable —
`npm test` runs hours of simulated play in about two seconds. The UI polls the
engine; the engine bumps a revision counter, and panels only re-render when
something actually changed.

Combat steps at a fixed 30 Hz regardless of frame rate or speed multiplier, so
behaviour is identical whether you are watching it, running at 4×, or catching
up on twelve hours offline.

### Design notes

A few decisions that are load-bearing:

- **Monster curves are steeper than the item-power curve on purpose.** Gear
  multiplies — grade × item level × twenty slots — so a gentler monster curve
  gets trivially outpaced and the game stops resisting about an hour in.
- **Nothing is ever a dead end.** Three wipes in a row on a stage drops the
  party back one stage to farm; auto-advance walks them forward again once the
  gear catches up. The same fallback covers a missing Soul Stone.
- **The party rests between stages.** Health carries across waves *within* a
  stage — that is where the pressure belongs — but a stage cleared at 5% health
  would otherwise roll into the next one and die on wave 1, cascading into an
  unrecoverable spiral.
- **The bag culls in batches, not per drop.** At capacity the worst unlocked,
  unworn items are transmuted down to 90% of the cap, so a full bag produces one
  log line every few hundred drops instead of one per drop.

A rough pacing target, from a fresh save with default settings: Act 1 in about
half an hour, all of Normal in a couple of hours, and the full 120 stages in
something like eight hours of active play — after which Torment is the farm.

## Debugging

The live game is exposed on `window.taskbarhero` as `{ app, engine, state }`.

```js
taskbarhero.engine.setStage('3-10', 'hell');   // jump to a boss
taskbarhero.state.currencies.soulstone = 9;    // stock up
taskbarhero.engine.markPartyDirty();           // recompute after editing heroes
```
