/**
 * Computer vs computer skirmishes, for tuning and the AI test.
 * Run: npx tsx tools/ai-game.ts [games]
 */
import { setupSkirmish } from '../src/sim/scenario';
import { SkirmishAi, type Difficulty } from '../src/sim/skirmish-ai';
import { createWorld, step, TICK_RATE, type World } from '../src/sim/world';
import type { Faction } from '../src/sim/buildings';

export interface GameResult {
  winner: number | null;
  minutes: number;
  world: World;
}

/** Play one game to the end (or the time limit). */
export function playAiGame(seed: number, a: Difficulty, b: Difficulty, factions: [Faction, Faction] = ['humans', 'orcs'], maxMinutes = 30): GameResult {
  const w = createWorld(seed);
  setupSkirmish(w, factions); // with fog of war: the computer plays blind like a person
  const ais = [new SkirmishAi(0, a), new SkirmishAi(1, b)];
  for (const ai of ais) ai.setup(w);
  const limit = maxMinutes * 60 * TICK_RATE;
  while (w.winner === null && w.tick < limit) {
    for (const ai of ais) ai.tick(w);
    step(w);
  }
  return { winner: w.winner, minutes: w.tick / TICK_RATE / 60, world: w };
}

if (process.argv[1]?.endsWith('ai-game.ts')) {
  const games = Number(process.argv[2] ?? 4);
  const pairs: [Difficulty, Difficulty][] = [['hard', 'easy'], ['normal', 'easy'], ['normal', 'normal'], ['hard', 'normal']];
  for (const [a, b] of pairs) {
    const line: string[] = [];
    for (let g = 0; g < games; g++) {
      // Swap sides and factions every other game.
      const swap = g % 2 === 1;
      const t0 = Date.now();
      const r = swap ? playAiGame(100 + g, b, a, ['orcs', 'humans']) : playAiGame(100 + g, a, b);
      const aWon = r.winner === null ? null : (r.winner === 0) !== swap;
      const s = r.world.players;
      line.push(`${aWon === null ? 'draw' : aWon ? a : b}@${r.minutes.toFixed(1)}m [${s[0].stats.trained}/${s[1].stats.trained} trained, ${Math.round((Date.now() - t0) / 100) / 10}s]`);
    }
    console.log(`${a} vs ${b}: ${line.join('  ')}`);
  }
}
