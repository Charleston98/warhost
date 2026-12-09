# ⚔️ War of the Realms

A battle-focused real-time strategy game for the browser: battalions instead of single soldiers, heroes who level up, a power-point spellbook and fast base building. It is set in the same world as [Small Realms](https://github.com/Charleston98/Smallworld), with the same 14 races as factions. Humans and Orcs come first.

Unofficial and original: no names, art, music or rules text from any commercial game.

**Status:** Milestone 5: four factions (Humans, Orcs, Dwarves, Elves). Pick a side and a difficulty, and destroy the computer's fortress before it destroys yours. Milestone 3 (heroes and spells): Each side has a hero who levels up from kills and unlocks three abilities, and a spellbook paid for with power points earned in battle. Milestone 2 (base and economy): Each side has a fortress; build farms for income and barracks, archery ranges and stables to train battalions. Milestone 1 (combat): Eight battalion types (Humans and Orcs: pikes, swords, archers, cavalry) fight with hard counters, flanking, cavalry charges, morale and routing.

| Class | Beats | Loses to |
| --- | --- | --- |
| Pikes | Cavalry | Swords, archers |
| Swords | Pikes | Archers, cavalry |
| Archers | Swords, pikes | Cavalry |
| Cavalry | Archers, swords | Pikes |

Hits from behind do 50% more damage. Charging cavalry tramples anyone but braced pikes. A battalion that loses too many soldiers routs: it flees, ignores orders and takes extra damage until it rallies.

## Playing

Open the game and choose **Start skirmish**: you lead the Humans or the Orcs against a computer opponent on Easy, Normal or Hard (Hard earns 20% more). Each side starts with a fortress, its hero and two battalions. Build farms and barracks, train an army, and destroy the enemy fortress to win. Fortresses shoot arrows at enemies nearby, so bring enough soldiers.

**Battle sandbox** starts both sides with full armies and no computer opponent; the **Enemy** button sets them attacking. Press **P** for the pause menu.

The game's settings are in the URL (`?mode=skirmish&faction=orcs&foe=humans&ai=hard&seed=42`), so a link reopens the same game.

## Factions

| Faction | Style | Income | Trait |
| --- | --- | --- | --- |
| Humans | Balanced all-rounders | Farms on open land (up to 9.5/s) | Farms earn the most |
| Orcs | Cheap and aggressive | Slaughterhouses on open land (up to 8/s) | Every kill pays a 30% of the fallen soldier's cost |
| Dwarves | Few, slow, very tough (10-strong battalions) | Mines: half rate on open ground, full rate next to rock (up to 12.5/s) | Toughest soldiers, cheaper for their strength |
| Elves | Fast and fragile; longbows outrange everyone | Groves: half rate on open ground, full rate next to woods (up to 11/s) | A battalion wiped out refunds 30% of its cost |

Every base has a wood on one flank and an outcrop of rock on the other, so any faction can start on either side. `npx tsx tools/faction-balance.ts` plays every pairing computer-vs-computer to check balance.

## Fog of war

In a skirmish you see only as far as your battalions and buildings do. Each has its own sight radius (infantry about 21, archers 25, cavalry 31, heroes 27, a fortress 38; elves see a little further), and buildings under construction see half as far. Ground you've seen stays on your map, dimmed; buildings you've seen stay marked. You can't select or order an attack on enemies you can't see. The computer plays under the same fog: it reacts to what it sees, remembers what kinds of soldiers it has met, and marches on the enemy's starting position to find out what's there. Turn it off in the menu (or `&fog=off`); the battle sandbox starts with it off.

## Heroes and spells

- **Aldric, Captain of the Guard** (Humans) and **Gorrak the Warchief** (Orcs) start on the field and can be retrained at the fortress (one at a time). Heroes never rout.
- Heroes gain experience from kills: levels 2–5 add 12% health and damage each. Abilities unlock at levels 1, 3 and 5 (keys **1**, **2**, **3** with the hero selected):
  - Aldric: **Rally** (morale and +25% damage nearby), **Cleave** (hits everyone in reach), **Hold the Line** (half damage, no routing).
  - Gorrak: **War Cry** (enemies lose morale, orcs hit harder), **Brutal Sweep**, **Frenzy** (orcs attack 60% faster).
- Every enemy soldier killed earns **power points**. Spend them in the spellbook (bottom left): heal, a storm of arrows, a rally that stops routing (Humans) or terror that breaks enemies (Orcs), and a summoned battalion of knights or warg riders. Click a spell, then click where it should land.

## Look and feel

The interface is a hybrid: dark carved walnut and brass in the HUD (a round minimap with the treasury beneath it, the build column down the left edge, the hero and selection cards, the spellbook and an event log in the corner), with Small Realms parchment for menus and dialogs. Battlefield colours are muted, with a warm low sun, haze and a soft vignette.

Credits and licences: the interface art is original, from the Small Realms kit (`public/kit`) plus icons and frames generated by `tools/make-icons.py` and `tools/make-hud.py`. Fonts are Cinzel, Cinzel Decorative and EB Garamond (SIL Open Font Licence, in `public/fonts`).

## Base building

- Press **Space** with nothing selected to jump to your fortress. Its panel builds a **Farm** (income), **Barracks** (spearmen, swordsmen), **Archery Range** (archers) or **Stables** (knights). Buildings go within 30 of the fortress or 14 of another building.
- A farm earns up to 8 per second, but only with open land around it: farms placed close together share their land and each earns less. The fortress adds 4 per second.
- Select a barracks, range or stables to queue up to five battalions. Click a queued item to cancel it for a full refund. Right click the ground to set a rally point.
- Right click an enemy building with battalions selected to attack it. Foot soldiers tear buildings down; arrows barely scratch them.

## Controls

| Input | Action |
| --- | --- |
| Left click / drag | Select battalions (Shift adds, ⌘A / Ctrl+A selects all, Esc clears) |
| Right click | Move, or attack the enemy under the cursor |
| Right drag | Move, and face the direction of the drag |
| WASD / arrows / screen edge | Pan |
| Q / E or middle-drag | Rotate |
| Mouse wheel | Zoom |
| H | Halt |
| 1 2 3 | Hero abilities (hero selected) |
| Space | Centre on selection, or jump to your fortress |
| P | Pause menu |

In the sandbox, `&stress` spawns four armies per side and `&attack` starts with the enemy attacking.

## Development

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # headless simulation checks (about 20 seconds)
npm run test:ai  # whole computer-vs-computer games (about 2 minutes)
npm run build    # type-check and build to dist/
```

- `src/sim/` is the game simulation. It is pure TypeScript with no rendering. It runs at a fixed 20 ticks a second, takes all player input as commands, and draws all randomness from a seeded generator, so a game can be replayed from its commands (and later played in lockstep online).
- `src/render/` is the Three.js view. It reads the simulation and interpolates between ticks.
- `src/data/` holds unit stats. Balance changes go there, not in code.
- `src/sim/skirmish-ai.ts` is the computer opponent. It plays through the same commands as a person. `tools/ai-game.ts` runs computer-vs-computer games for tuning.
- `test/sim.test.ts` covers map invariants, pathfinding, formation movement, every counter matchup for both factions, combat rules, determinism and a 600-soldier performance budget. `test/battle.ts` stages 1-on-1 duels for tests and balance tuning. Every movement or rules change should add a check.

## Branches and deploys

Work happens on `dev`. When it's ready, merge `dev` into `main` and run `npm run deploy` from `main`. That runs the tests, builds the game and publishes `dist/` to the `gh-pages` branch, which GitHub Pages serves at https://charleston98.github.io/warhost/. The build stamp in the top-left corner shows which build is live.

## Asset licences

All models are made from primitives in code. Any third-party asset added later must be listed here with its licence.
