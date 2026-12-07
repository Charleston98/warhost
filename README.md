# ⚔️ Warhost

A battle-focused real-time strategy game for the browser: battalions instead of single soldiers, heroes who level up, a power-point spellbook and fast base building. It is set in the same world as [Small Realms](https://github.com/Charleston98/Smallworld), with the same 14 races as factions. Humans and Orcs come first.

Unofficial and original: no names, art, music or rules text from any commercial game.

**Status:** Milestone 0 (sandbox). Terrain, RTS camera, selecting and moving battalions in formation, and pathfinding.

## Controls

| Input | Action |
| --- | --- |
| Left click / drag | Select battalions (Shift adds, ⌘A / Ctrl+A selects all, Esc clears) |
| Right click | Move |
| Right drag | Move, and face the direction of the drag |
| WASD / arrows / screen edge | Pan |
| Q / E or middle-drag | Rotate |
| Mouse wheel | Zoom |
| Space | Centre on selection |

URL options: `?seed=12` picks a different map, and `?stress` spawns 600 soldiers.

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
- `test/sim.test.ts` covers map invariants, pathfinding, formation movement, determinism and a 600-soldier performance budget. Every movement or rules change should add a check.

## Branches and deploys

Work happens on `dev`. When it's ready, merge `dev` into `main` and run `npm run deploy` from `main`. That runs the tests, builds the game and publishes `dist/` to the `gh-pages` branch, which GitHub Pages serves at https://charleston98.github.io/warhost/. The build stamp in the top-left corner shows which build is live.

## Asset licences

All models are made from primitives in code. Any third-party asset added later must be listed here with its licence.
