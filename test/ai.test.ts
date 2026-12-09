/**
 * Computer opponent checks: whole games, computer against computer.
 * Slower than the main suite (about a minute). Run with `npm run test:ai`.
 */
import { BUILDING_TYPES } from '../src/sim/buildings';
import { setupSkirmish } from '../src/sim/scenario';
import { SkirmishAi, type Difficulty } from '../src/sim/skirmish-ai';
import { createWorld, stateHash, step, TICK_RATE } from '../src/sim/world';
import { playAiGame } from '../tools/ai-game';

let failures = 0, checks = 0;
function check(name: string, ok: boolean, detail = '') {
  checks++;
  if (!ok) {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('• The computer builds a base and an army, with every faction');
for (const faction of ['humans', 'orcs', 'dwarves', 'elves'] as const) {
  const w = createWorld(7);
  setupSkirmish(w, ['humans', faction]);
  const ai = new SkirmishAi(1, 'normal');
  ai.setup(w);
  for (let t = 0; t < TICK_RATE * 240; t++) {
    ai.tick(w);
    step(w);
  }
  const mine = w.buildings.filter((b) => b.owner === 1 && b.destroyedTick < 0);
  const kinds = new Set(mine.map((b) => BUILDING_TYPES[b.type].kind));
  const income = mine.filter((b) => BUILDING_TYPES[b.type].kind === 'resource').reduce((n, b) => n + b.income, 0);
  check(`${faction}: builds resource and production buildings`, kinds.has('resource') && kinds.has('production') && mine.length >= 6, `${mine.length} buildings`);
  check(`${faction}: its resource buildings earn well`, income >= 15, `${income.toFixed(1)}/s`);
  check(`${faction}: trains an army`, w.players[1].stats.trained >= 6, `${w.players[1].stats.trained} trained`);
  // It banks once its army is at the cap, but shouldn't sit on a fortune.
  check(`${faction}: keeps spending`, w.players[1].resources < 2500, `${Math.round(w.players[1].resources)} banked`);
}

console.log('• The computer defends its base');
{
  const w = createWorld(8);
  setupSkirmish(w);
  const ai = new SkirmishAi(1, 'normal');
  ai.setup(w);
  for (let t = 0; t < TICK_RATE * 120; t++) {
    ai.tick(w);
    step(w);
  }
  // March the player's starting units into the computer's base.
  const raiders = w.battalions.filter((b) => b.owner === 0).map((b) => b.id);
  const fort = w.buildings.find((b) => b.owner === 1 && BUILDING_TYPES[b.type].kind === 'fortress')!;
  w.pending.push({ type: 'move', owner: 0, battalions: raiders, x: fort.x - 16, z: fort.z });
  for (let t = 0; t < TICK_RATE * 40; t++) {
    ai.tick(w);
    step(w);
  }
  check('defenders fight off the raiders', w.players[0].stats.lost > 10, `raiders lost ${w.players[0].stats.lost}`);
}

console.log('• A computer left alone wins against a player who does nothing');
{
  const r = playAiGame(9, 'easy', 'normal', ['humans', 'orcs'], 30);
  // Player 0 here is also a computer; for the passive case, play one side with no AI at all.
  const w = createWorld(9);
  setupSkirmish(w);
  const ai = new SkirmishAi(1, 'easy');
  ai.setup(w);
  while (w.winner === null && w.tick < TICK_RATE * 60 * 20) {
    ai.tick(w);
    step(w);
  }
  check('even the easy computer destroys an idle fortress', w.winner === 1, `after ${(w.tick / TICK_RATE / 60).toFixed(1)} min`);
  check('normal beats easy', r.winner === 1, `${r.winner} after ${r.minutes.toFixed(1)} min`);
}

console.log('• Difficulty order and game length (computer vs computer, both sides and factions)');
{
  const pairs: [Difficulty, Difficulty, number][] = [['hard', 'easy', 4], ['normal', 'easy', 4], ['hard', 'normal', 4]];
  for (const [a, b, games] of pairs) {
    let wins = 0;
    for (let g = 0; g < games; g++) {
      const swap = g % 2 === 1;
      const r = swap ? playAiGame(200 + g, b, a, ['orcs', 'humans']) : playAiGame(200 + g, a, b);
      if (r.winner !== null && (r.winner === 0) !== swap) wins++;
    }
    check(`${a} beats ${b} in most games`, wins >= games - 1, `${wins}/${games}`);
  }
  const lengths: number[] = [];
  for (let g = 0; g < 4; g++) {
    const r = playAiGame(300 + g, 'normal', 'normal', g % 2 ? ['orcs', 'humans'] : ['humans', 'orcs']);
    check(`normal vs normal game ${g + 1} ends`, r.winner !== null, `${r.minutes.toFixed(1)} min`);
    lengths.push(r.minutes);
  }
  const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  console.log(`  normal vs normal: ${lengths.map((m) => m.toFixed(1)).join(', ')} minutes`);
  check('normal vs normal games last 8 minutes or more on average', avg >= 8, `${avg.toFixed(1)} min`);
}

console.log('• Computer games are deterministic');
{
  const a = playAiGame(42, 'normal', 'hard', ['humans', 'orcs'], 6);
  const b = playAiGame(42, 'normal', 'hard', ['humans', 'orcs'], 6);
  check('same seed, same game', stateHash(a.world) === stateHash(b.world));
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
