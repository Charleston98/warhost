/**
 * Headless simulation checks. Run with `npm test`.
 * Every rules or movement change should add a check here.
 */
import { performance } from 'node:perf_hooks';
import { isBlocked } from '../src/sim/map';
import { UNIT_TYPES, type UnitTypeId } from '../src/sim/units';
import { aliveCount, battalionById, CORPSE_TIME, createWorld, flankMultiplier, isDead, isRouting, issue, isMoving, slotOffset, spawnBattalion, stateHash, step, TICK_RATE, type World } from '../src/sim/world';
import { duel } from './battle';

let failures = 0;
let checks = 0;
function check(name: string, ok: boolean, detail = '') {
  checks++;
  if (!ok) {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
function section(name: string) {
  console.log(`• ${name}`);
}

/** Random passable point. */
function randomOpen(w: World, r: () => number) {
  for (;;) {
    const x = 4 + r() * (w.map.size - 8), z = 4 + r() * (w.map.size - 8);
    if (w.pathfinder.passable(x, z)) return { x, z };
  }
}

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------------------
section('Maps: spawns open, borders closed, obstacles on blocked cells');
for (let seed = 1; seed <= 50; seed++) {
  const w = createWorld(seed);
  const m = w.map;
  for (const s of m.spawns) check(`seed ${seed} spawn passable`, w.pathfinder.passable(s.x, s.z));
  check(`seed ${seed} border blocked`, isBlocked(m, 0.5, 0.5) && isBlocked(m, m.size - 0.5, m.size / 2));
  check(`seed ${seed} obstacles on blocked cells`, m.obstacles.every((o) => isBlocked(m, o.x, o.z)));
  const p = w.pathfinder.find(m.spawns[0], m.spawns[1]);
  check(`seed ${seed} spawns connected`, !!p && Math.hypot(p[p.length - 1].x - m.spawns[1].x, p[p.length - 1].z - m.spawns[1].z) < 1.5);
}

// ---------------------------------------------------------------------------
section('Pathfinding: 2000 random paths never cross blocked ground');
{
  let bad = 0, unreachable = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const w = createWorld(seed);
    const r = lcg(seed * 77);
    for (let k = 0; k < 100; k++) {
      const a = randomOpen(w, r), b = randomOpen(w, r);
      const path = w.pathfinder.find(a, b);
      if (!path) {
        unreachable++;
        continue;
      }
      // The first and last steps touch arbitrary points, so check those with a thin ray.
      let prev = a;
      path.forEach((p, i) => {
        const thin = i === 0 || i === path.length - 1;
        if (!w.pathfinder.lineOfSight(prev, p, thin ? 0 : 0.3)) bad++;
        prev = p;
      });
    }
  }
  check('no path segment crosses blocked cells', bad === 0, `${bad} bad segments`);
  check('paths found between open points', unreachable === 0, `${unreachable} unreachable`);
}
{
  const w = createWorld(3);
  const inside = w.map.obstacles.find((o) => o.kind === 'tree')!;
  const path = w.pathfinder.find(w.map.spawns[0], inside);
  check('path to a blocked goal stops next to it', !!path && w.pathfinder.passable(path[path.length - 1].x, path[path.length - 1].z));
}

// ---------------------------------------------------------------------------
section('Movement: battalions arrive in formation and face the ordered way');
for (let seed = 1; seed <= 30; seed++) {
  const w = createWorld(seed);
  const [s0, s1] = w.map.spawns;
  const a = spawnBattalion(w, 0, 'human_spearmen', s0.x, s0.z - 4);
  const b = spawnBattalion(w, 0, 'human_spearmen', s0.x, s0.z + 4);
  const facing = Math.PI; // face west on arrival
  issue(w, { type: 'move', owner: 0, battalions: [a.id, b.id], x: s1.x, z: s1.z, facing });
  step(w); // the order takes effect on the next tick
  let t = 1;
  while ((isMoving(a) || isMoving(b)) && t < TICK_RATE * 120) {
    step(w);
    t++;
  }
  for (let k = 0; k < TICK_RATE * 4; k++) step(w); // let the ranks settle and turn
  check(`seed ${seed} both arrive`, !isMoving(a) && !isMoving(b), `${t} ticks`);
  for (const bt of [a, b]) {
    check(`seed ${seed} near target`, Math.hypot(bt.x - s1.x, bt.z - s1.z) < 14, `${Math.hypot(bt.x - s1.x, bt.z - s1.z).toFixed(1)}`);
    check(`seed ${seed} faces west`, Math.abs(Math.atan2(Math.sin(bt.facing - facing), Math.cos(bt.facing - facing))) < 0.05);
    check(`seed ${seed} all alive`, aliveCount(bt) === 15);
    check(`seed ${seed} no soldier on blocked ground`, bt.soldiers.every((s) => !isBlocked(w.map, s.x, s.z)));
    // Soldiers should be close to their formation slots.
    let worst = 0;
    bt.soldiers.forEach((s, i) => {
      const [f, l] = slotOffset(bt.type, i, 15);
      const sx = bt.x + Math.cos(bt.facing) * f - Math.sin(bt.facing) * l;
      const sz = bt.z + Math.sin(bt.facing) * f + Math.cos(bt.facing) * l;
      if (isBlocked(w.map, sx, sz)) return; // slot is inside an obstacle
      worst = Math.max(worst, Math.hypot(sx - s.x, sz - s.z));
    });
    check(`seed ${seed} formation holds`, worst < 1.5, `worst slot error ${worst.toFixed(2)}`);
  }
  check(`seed ${seed} battalions side by side, not stacked`, Math.hypot(a.x - b.x, a.z - b.z) > 5);
}
{
  const w = createWorld(5);
  const s = w.map.spawns[0];
  const mine = spawnBattalion(w, 0, 'human_spearmen', s.x, s.z);
  issue(w, { type: 'move', owner: 1, battalions: [mine.id], x: s.x + 10, z: s.z });
  for (let k = 0; k < 40; k++) step(w);
  check("a player can't order another player's battalion", Math.hypot(mine.x - s.x, mine.z - s.z) < 0.01);
}

// ---------------------------------------------------------------------------
section('Counters: each class beats the one it should, for both factions');
{
  const byClass = (c: string) => (Object.keys(UNIT_TYPES) as UnitTypeId[]).filter((t) => UNIT_TYPES[t].class === c);
  const beats: [string, string][] = [
    ['pike', 'cavalry'],
    ['cavalry', 'archer'],
    ['cavalry', 'infantry'],
    ['archer', 'infantry'],
    ['archer', 'pike'],
    ['infantry', 'pike'],
  ];
  for (const [w1, l1] of beats) {
    for (const a of byClass(w1)) {
      for (const b of byClass(l1)) {
        for (let seed = 1; seed <= 3; seed++) {
          // Either side may start the fight.
          const r1 = duel(a, b, seed);
          check(`${a} beats ${b} (seed ${seed})`, r1.winner === 'a', JSON.stringify(r1));
          const r2 = duel(b, a, seed);
          check(`${a} beats ${b} when attacked (seed ${seed})`, r2.winner === 'b', JSON.stringify(r2));
        }
      }
    }
  }
}

section('Battles end: every pairing is decided within three minutes');
{
  const types = Object.keys(UNIT_TYPES) as UnitTypeId[];
  for (const a of types) for (const b of types) {
    const r = duel(a, b, 2);
    check(`${a} vs ${b} decided`, r.winner !== 'draw', JSON.stringify(r));
  }
}

section('Combat rules');
{
  // Arrows never hurt their own side.
  const w = createWorld(1, 128, { flat: true });
  const friend = spawnBattalion(w, 0, 'human_swordsmen', 60, 64);
  for (const s of friend.soldiers) {
    w.projectiles.push({ owner: 0, cls: 'archer', damage: 50, x0: 40, z0: 64, x1: s.x, z1: s.z, tick0: 0, tick1: 1 });
  }
  step(w);
  step(w);
  check('arrows never hit friends', friend.soldiers.every((s) => s.hp === UNIT_TYPES.human_swordsmen.hp));
}
{
  // Attacks from behind do more damage than attacks from the front.
  const w = createWorld(1, 128, { flat: true });
  const b = spawnBattalion(w, 1, 'orc_pikes', 60, 64, 0); // facing east
  check('hit from the front: normal damage', flankMultiplier(b, 63, 64) === 1);
  check('hit from the side: normal damage', flankMultiplier(b, 60, 70) === 1);
  check('hit from behind: extra damage', flankMultiplier(b, 56, 64) > 1);
}
{
  // Losing badly makes a battalion rout: it flees and ignores orders until it recovers.
  const w = createWorld(3, 128, { flat: true });
  const a = spawnBattalion(w, 0, 'human_archers', 50, 64, 0);
  const b = spawnBattalion(w, 1, 'orc_wargs', 75, 64, Math.PI);
  issue(w, { type: 'attack', owner: 1, battalions: [b.id], target: a.id });
  let t = 0;
  while (!isRouting(a) && !isDead(a) && t++ < TICK_RATE * 60) step(w);
  check('archers charged by cavalry rout', isRouting(a), `alive ${aliveCount(a)}`);
  if (isRouting(a)) {
    // Order it straight back at the enemy; it should keep running the other way.
    const x0 = a.x, z0 = a.z, awayX = a.x - b.x, awayZ = a.z - b.z;
    issue(w, { type: 'move', owner: 0, battalions: [a.id], x: b.x, z: b.z });
    for (let k = 0; k < TICK_RATE * 2; k++) step(w);
    const fled = ((a.x - x0) * awayX + (a.z - z0) * awayZ) / (Math.hypot(awayX, awayZ) || 1);
    check('routing battalion flees and ignores orders', fled > 3, `fled ${fled.toFixed(1)}`);
  }
}
{
  // Idle battalions engage nearby enemies; marching battalions keep marching.
  const w = createWorld(1, 128, { flat: true });
  const idle = spawnBattalion(w, 0, 'human_swordsmen', 50, 64, 0);
  const enemy = spawnBattalion(w, 1, 'orc_warriors', 62, 64, Math.PI);
  for (let k = 0; k < 3; k++) step(w);
  check('idle battalion engages an enemy that comes close', idle.target === enemy.id && enemy.target === idle.id);

  const w2 = createWorld(1, 128, { flat: true });
  const marcher = spawnBattalion(w2, 0, 'human_knights', 30, 70, 0);
  const bystander = spawnBattalion(w2, 1, 'orc_warriors', 64, 64, Math.PI);
  issue(w2, { type: 'move', owner: 0, battalions: [marcher.id], x: 100, z: 70 });
  let fought = false;
  for (let k = 0; k < TICK_RATE * 20; k++) {
    step(w2);
    // Once it arrives it may turn and fight; only the march itself counts.
    if (marcher.forced) fought ||= marcher.target !== null || marcher.soldiers.some((s) => s.foe >= 0);
  }
  // The orcs may chase and hit the riders (and get trampled), but the riders keep marching.
  check('a battalion on a move order does not stop to fight', !fought, `bystander lost ${bystander.soldiers.filter((s) => !s.alive).length}`);
  check('a battalion on a move order keeps marching', marcher.x > 70, `x ${marcher.x.toFixed(1)}`);
}
{
  // Several battalions attacking one target spread around it instead of piling onto its banner.
  for (let seed = 1; seed <= 5; seed++) {
    const w = createWorld(seed, 128, { flat: true });
    const target = spawnBattalion(w, 1, 'orc_warriors', 70, 64, Math.PI);
    const attackers = [56, 64, 72].map((z) => spawnBattalion(w, 0, 'human_swordsmen', 40, z, 0));
    issue(w, { type: 'attack', owner: 0, battalions: attackers.map((a) => a.id), target: target.id });
    let t = 0;
    while (t++ < TICK_RATE * 20 && !attackers.every((a) => a.side >= 0 && !isMoving(a))) step(w);
    const sides = new Set(attackers.map((a) => a.side));
    let closest = Infinity;
    for (let i = 0; i < attackers.length; i++)
      for (let j = i + 1; j < attackers.length; j++)
        closest = Math.min(closest, Math.hypot(attackers[i].x - attackers[j].x, attackers[i].z - attackers[j].z));
    check(`seed ${seed} attackers take different sides`, sides.size === 3, `sides ${[...sides]}`);
    check(`seed ${seed} attackers' banners stay apart`, closest > 4, `closest ${closest.toFixed(1)}`);
  }
}
{
  // Soldiers fight back against enemies hitting them from the side, not just their own target.
  const w = createWorld(2, 128, { flat: true });
  const a = spawnBattalion(w, 0, 'human_swordsmen', 50, 64, 0);
  const b = spawnBattalion(w, 1, 'orc_warriors', 62, 64, Math.PI);
  const c = spawnBattalion(w, 1, 'orc_warriors', 50, 80, -Math.PI / 2);
  issue(w, { type: 'attack', owner: 0, battalions: [a.id], target: b.id });
  for (let k = 0; k < TICK_RATE * 3; k++) step(w);
  issue(w, { type: 'attack', owner: 1, battalions: [c.id], target: a.id });
  let turned = 0;
  for (let k = 0; k < TICK_RATE * 8; k++) {
    step(w);
    turned = Math.max(turned, a.soldiers.filter((s) => s.alive && s.foeB === c.id).length);
  }
  const cLost = c.soldiers.reduce((n, s) => n + (UNIT_TYPES.orc_warriors.hp - s.hp), 0);
  check('soldiers turn to fight a flanking battalion', turned >= 2 && cLost > 0, `turned ${turned}, flankers lost ${cLost.toFixed(0)} hp`);
}
{
  // The fallen stay on the field for a while, then the battalion is cleared away.
  const w = createWorld(1, 128, { flat: true });
  const a = spawnBattalion(w, 0, 'human_knights', 50, 64, 0);
  const b = spawnBattalion(w, 1, 'orc_archers', 70, 64, Math.PI);
  issue(w, { type: 'attack', owner: 0, battalions: [a.id], target: b.id });
  let t = 0;
  while (!isDead(b) && t++ < TICK_RATE * 120) {
    step(w);
    if (isRouting(b)) issue(w, { type: 'attack', owner: 0, battalions: [a.id], target: b.id });
  }
  check('a battalion can be wiped out', isDead(b));
  const deadAt = w.tick;
  step(w);
  check('the fallen stay on the field', !!battalionById(w, b.id));
  while (w.tick - deadAt <= CORPSE_TIME) step(w);
  check('then the battalion is cleared away', !battalionById(w, b.id));
  check('the attacker goes idle', a.target === null);
}

// ---------------------------------------------------------------------------
section('Determinism: the same commands give the same state');
for (let seed = 1; seed <= 10; seed++) {
  const run = () => {
    const w = createWorld(seed);
    const r = lcg(seed);
    const ids: number[] = [];
    for (let k = 0; k < 8; k++) {
      const p = randomOpen(w, r);
      ids.push(spawnBattalion(w, k % 2, (['human_spearmen', 'orc_warriors', 'human_archers', 'orc_wargs', 'human_knights', 'orc_archers', 'human_swordsmen', 'orc_pikes'] as const)[k], p.x, p.z).id);
    }
    for (let t = 0; t < 1200; t++) {
      if (t % 60 === 0) {
        const p = randomOpen(w, r);
        issue(w, { type: 'move', owner: 0, battalions: ids.filter((_, i) => i % 2 === 0), x: p.x, z: p.z, facing: r() * 6 });
        const q = randomOpen(w, r);
        issue(w, { type: 'move', owner: 1, battalions: ids.filter((_, i) => i % 2 === 1), x: q.x, z: q.z });
      }
      step(w);
    }
    return stateHash(w);
  };
  const h1 = run(), h2 = run();
  check(`seed ${seed} replay matches`, h1 === h2, `${h1} vs ${h2}`);
}

// ---------------------------------------------------------------------------
section('Performance: 600 soldiers, 30 seconds of marching and fighting');
{
  const w = createWorld(7);
  const r = lcg(7);
  const ids: number[] = [];
  for (let k = 0; k < 40; k++) {
    const p = randomOpen(w, r);
    ids.push(spawnBattalion(w, k % 2, k % 2 ? 'orc_warriors' : 'human_spearmen', p.x, p.z).id);
  }
  const t0 = performance.now();
  const ticks = TICK_RATE * 30;
  for (let t = 0; t < ticks; t++) {
    if (t % 100 === 0) {
      for (const owner of [0, 1]) {
        const p = randomOpen(w, r);
        issue(w, { type: 'move', owner, battalions: ids.filter((_, i) => i % 2 === owner), x: p.x, z: p.z });
      }
    }
    step(w);
  }
  const msPerTick = (performance.now() - t0) / ticks;
  console.log(`  ${msPerTick.toFixed(2)} ms per tick (budget 50 ms at ${TICK_RATE} Hz; aim for under 5)`);
  check('sim tick under 5 ms with 600 soldiers', msPerTick < 5, `${msPerTick.toFixed(2)} ms`);
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
