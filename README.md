# ⚔️ Warhost

A battle-focused real-time strategy game for the browser: battalions instead of single soldiers, heroes who level up, a power-point spellbook and fast base building. It is set in the same world as [Small Realms](https://github.com/Charleston98/Smallworld), with the same 14 races as factions. Humans and Orcs come first.

Unofficial and original: no names, art, music or rules text from any commercial game.

**Status:** Milestone 1 (combat). Eight battalion types (Humans and Orcs: pikes, swords, archers, cavalry) fight with hard counters, flanking, cavalry charges, morale and routing.

| Class | Beats | Loses to |
| --- | --- | --- |
| Pikes | Cavalry | Swords, archers |
| Swords | Pikes | Archers, cavalry |
| Archers | Swords, pikes | Cavalry |
| Cavalry | Archers, swords | Pikes |

Hits from behind do 50% more damage. Charging cavalry tramples anyone but braced pikes. A battalion that loses too many soldiers routs: it flees, ignores orders and takes extra damage until it rallies.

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
| Space | Centre on selection |

The **Orcs** button in the top-left corner switches the orcs between holding their ground and attacking. **Reset battle** starts again.

URL options: `?seed=12` picks a different map, `?stress` spawns four armies' worth of soldiers per side, and `?attack` starts with the orcs attacking.

## Development

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # headless simulation checks
npm run build    # type-check and build to dist/
```

- `src/sim/` is the game simulation. It is pure TypeScript with no rendering. It runs at a fixed 20 ticks a second, takes all player input as commands, and draws all randomness from a seeded generator, so a game can be replayed from its commands (and later played in lockstep online).
- `src/render/` is the Three.js view. It reads the simulation and interpolates between ticks.
- `src/data/` holds unit stats. Balance changes go there, not in code.
- `test/sim.test.ts` covers map invariants, pathfinding, formation movement, every counter matchup for both factions, combat rules, determinism and a 600-soldier performance budget. `test/battle.ts` stages 1-on-1 duels for tests and balance tuning. Every movement or rules change should add a check.

## Branches and deploys

Work happens on `dev`. When it's ready, merge `dev` into `main` and run `npm run deploy` from `main`. That runs the tests, builds the game and publishes `dist/` to the `gh-pages` branch, which GitHub Pages serves at https://charleston98.github.io/warhost/. The build stamp in the top-left corner shows which build is live.

## Asset licences

All models are made from primitives in code. Any third-party asset added later must be listed here with its licence.
