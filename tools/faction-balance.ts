/**
 * Faction balance: every pair of factions plays computer vs computer (normal),
 * on both sides of the map. Prints each faction's win rate and average game length.
 * Run: npx tsx tools/faction-balance.ts [games per pairing]
 */
import type { Faction } from '../src/sim/buildings';
import { playAiGame } from './ai-game';

const factions: Faction[] = ['humans', 'orcs', 'dwarves', 'elves'];
const games = Number(process.argv[2] ?? 4);
const wins = new Map<Faction, number>(), played = new Map<Faction, number>();
const lines: string[] = [];
let seed = 500;
for (let a = 0; a < factions.length; a++) {
  for (let b = a + 1; b < factions.length; b++) {
    const fa = factions[a], fb = factions[b];
    let aw = 0, draws = 0, mins = 0;
    for (let g = 0; g < games; g++) {
      const swap = g % 2 === 1;
      const r = playAiGame(seed++, 'normal', 'normal', swap ? [fb, fa] : [fa, fb]);
      mins += r.minutes;
      if (r.winner === null) draws++;
      else if ((r.winner === 0) !== swap) aw++;
    }
    for (const f of [fa, fb]) played.set(f, (played.get(f) ?? 0) + games);
    wins.set(fa, (wins.get(fa) ?? 0) + aw);
    wins.set(fb, (wins.get(fb) ?? 0) + games - aw - draws);
    lines.push(`${fa} ${aw} – ${games - aw - draws} ${fb}${draws ? ` (${draws} draws)` : ''}, ${(mins / games).toFixed(1)} min avg`);
  }
}
console.log(lines.join('\n'));
console.log('\nWin rates:');
for (const f of factions) console.log(`  ${f.padEnd(8)} ${Math.round(((wins.get(f) ?? 0) / (played.get(f) ?? 1)) * 100)}%`);
