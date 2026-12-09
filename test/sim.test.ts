/**
 * Headless simulation checks. Run with `npm test`.
 * Every rules or movement change should add a check here.
 */
import { performance } from 'node:perf_hooks';
import { isBlocked } from '../src/sim/map';
import { UNIT_TYPES, type UnitTypeId } from '../src/sim/units';
import { aliveCount, battalionById, CORPSE_TIME, createWorld, flankMultiplier, isDead, isRouting, issue, isMoving, slotOffset, spawnBattalion, stateHash, step, TICK_RATE, type World } from '../src/sim/world';
import { duel } from './battle';
import { BUILDING_TYPES, incomeOf, isComplete, isDestroyed, landIncome, placementProblem, type BuildingTypeId } from '../src/sim/buildings';
import { FACTIONS, fortressOf, fortressSpot, setupSandbox, setupSkirmish } from '../src/sim/scenario';
import { ROCK, WOODS } from '../src/sim/map';
import { canSee, exploredAt, knows, visibleAt } from '../src/sim/vision';
import type { Faction } from '../src/sim/buildings';
import { addBuilding, buildingById, hpFraction, STARTING_RESOURCES } from '../src/sim/world';
import { ABILITIES, abilityState, grantXp, LEVEL_XP, maxHp, spellsFor, spellState } from '../src/sim/heroes';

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
    w.projectiles.push({ owner: 0, from: -1, cls: 'archer', damage: 50, x0: 40, z0: 64, x1: s.x, z1: s.z, tick0: 0, tick1: 1 });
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
section('Bases: every map has room for both fortresses');
for (let seed = 1; seed <= 50; seed++) {
  const w = createWorld(seed);
  for (const owner of [0, 1]) {
    const f = fortressSpot(w, owner);
    const type: BuildingTypeId = owner ? 'orc_fortress' : 'human_fortress';
    check(`seed ${seed} fortress ${owner} fits`, placementProblem(w, owner, type, f.x, f.z, true) === null, String(placementProblem(w, owner, type, f.x, f.z, true)));
  }
  setupSandbox(w);
  const stranded = w.battalions.reduce((n, b) => n + b.soldiers.filter((s) => isBlocked(w.map, s.x, s.z)).length, 0);
  check(`seed ${seed} starting armies stand on open ground`, stranded === 0, `${stranded} soldiers in trees or walls`);
  const f0 = fortressOf(w, 0)!, f1 = fortressOf(w, 1)!;
  const door = w.pathfinder.nearestPassable({ x: f0.x + 8, z: f0.z }, 6);
  const door1 = w.pathfinder.nearestPassable({ x: f1.x - 8, z: f1.z }, 6);
  const path = door && door1 ? w.pathfinder.find(door, door1) : null;
  check(`seed ${seed} fortresses connected`, !!path && Math.hypot(path[path.length - 1].x - door1!.x, path[path.length - 1].z - door1!.z) < 1.5);
}

section('Building: placement rules');
{
  const w = createWorld(4);
  setupSandbox(w, { orcBase: false });
  const f = fortressOf(w, 0)!;
  const spot = { x: f.x + 2, z: f.z + 13 };
  check('a farm fits next to the fortress', placementProblem(w, 0, 'human_farm', spot.x, spot.z) === null, String(placementProblem(w, 0, 'human_farm', spot.x, spot.z)));
  check('not on top of the fortress', placementProblem(w, 0, 'human_farm', f.x, f.z) === 'occupied');
  check('not far from your buildings', placementProblem(w, 0, 'human_farm', 64, 30) === 'too-far');
  check("not the other faction's buildings", placementProblem(w, 0, 'orc_pit', spot.x, spot.z) === 'not-allowed');
  const squatters = spawnBattalion(w, 0, 'human_archers', f.x + 3, f.z - 13);
  check('not on soldiers', placementProblem(w, 0, 'human_farm', squatters.x, squatters.z) === 'occupied', String(placementProblem(w, 0, 'human_farm', squatters.x, squatters.z)));
  w.battalions = w.battalions.filter((b) => b !== squatters);
  const tree = w.map.obstacles.find((o) => Math.hypot(o.x - f.x, o.z - f.z) < 28);
  if (tree) check('not on trees', placementProblem(w, 0, 'human_farm', tree.x, tree.z) === 'blocked');
  w.players[0].resources = 100;
  check('not without the resources', placementProblem(w, 0, 'human_farm', spot.x, spot.z) === 'cost');
  w.players[0].resources = 1000;
  issue(w, { type: 'build', owner: 0, building: 'human_farm', x: spot.x, z: spot.z });
  issue(w, { type: 'build', owner: 0, building: 'human_farm', x: spot.x, z: spot.z }); // same spot twice
  step(w);
  const farms = w.buildings.filter((b) => b.type === 'human_farm');
  check('building costs resources and only one fits a spot', farms.length === 1 && Math.round(w.players[0].resources) <= 800 && w.players[0].resources > 790);
  check('a new building starts as a construction site', !isComplete(farms[0]) && farms[0].hp < BUILDING_TYPES.human_farm.hp);
  for (let k = 0; k < TICK_RATE * BUILDING_TYPES.human_farm.buildTime; k++) step(w);
  check('construction completes on time at full health', isComplete(farms[0]) && Math.abs(farms[0].hp - BUILDING_TYPES.human_farm.hp) < 1);
  check('buildings block the ground', !w.pathfinder.passable(farms[0].x, farms[0].z));
  issue(w, { type: 'build', owner: 1, building: 'orc_pit', x: spot.x + 20, z: spot.z });
  step(w);
  check("can't build beside the enemy's fortress", !w.buildings.some((b) => b.type === 'orc_pit'));
}

section('Economy: income and how land is shared');
{
  const w = createWorld(1, 128, { flat: true });
  addBuilding(w, 0, 'human_fortress', 20, 64);
  const start = w.players[0].resources;
  for (let k = 0; k < TICK_RATE * 10; k++) step(w);
  check('a fortress earns a trickle', Math.abs(w.players[0].resources - start - BUILDING_TYPES.human_fortress.income * 10) < 0.5);

  const lone = addBuilding(w, 0, 'human_farm', 50, 40);
  const a = addBuilding(w, 0, 'human_farm', 50, 80);
  const b = addBuilding(w, 0, 'human_farm', 56, 80);
  const max = BUILDING_TYPES.human_farm.income;
  check('a farm in open land earns close to the most', lone.income > max * 0.95, lone.income.toFixed(2));
  check('crowded farms earn less', a.income < lone.income * 0.8 && b.income < lone.income * 0.8, `${a.income.toFixed(2)} ${b.income.toFixed(2)}`);
  check('two crowded farms still earn more than one', a.income + b.income > lone.income);
  const before = w.players[0].resources, rate = incomeOf(w, 0);
  for (let k = 0; k < TICK_RATE * 5; k++) step(w);
  check('resources grow at the income rate', Math.abs(w.players[0].resources - before - rate * 5) < 0.5);
}

section('Training: queues, costs, cancelling and rally points');
{
  const w = createWorld(1, 128, { flat: true });
  addBuilding(w, 0, 'human_fortress', 20, 64);
  const rax = addBuilding(w, 0, 'human_barracks', 34, 50);
  const site = addBuilding(w, 0, 'human_stables', 34, 78, false);
  w.players[0].resources = 2000;
  issue(w, { type: 'train', owner: 0, building: rax.id, unit: 'human_spearmen' });
  issue(w, { type: 'train', owner: 0, building: rax.id, unit: 'human_swordsmen' });
  issue(w, { type: 'train', owner: 0, building: rax.id, unit: 'human_knights' }); // wrong building
  issue(w, { type: 'train', owner: 0, building: site.id, unit: 'human_knights' }); // not built yet
  issue(w, { type: 'train', owner: 1, building: rax.id, unit: 'human_spearmen' }); // not theirs
  issue(w, { type: 'rally', owner: 0, building: rax.id, x: 60, z: 50 });
  step(w);
  check('queue takes only valid orders', rax.queue.length === 2 && site.queue.length === 0);
  check('training costs resources up front', Math.round(w.players[0].resources) === 2000 - 300 - 250);
  issue(w, { type: 'cancel', owner: 0, building: rax.id, index: 1 });
  step(w);
  check('cancelling refunds', rax.queue.length === 1 && Math.round(w.players[0].resources) === 2000 - 300);
  const before = w.battalions.length;
  for (let k = 0; k < TICK_RATE * UNIT_TYPES.human_spearmen.trainTime; k++) step(w);
  const fresh = w.battalions.slice(before);
  check('a trained battalion appears', fresh.length === 1 && fresh[0].type === 'human_spearmen' && fresh[0].owner === 0);
  for (let k = 0; k < TICK_RATE * 15; k++) step(w);
  check('and marches to the rally point', fresh.length === 1 && Math.hypot(fresh[0].x - 60, fresh[0].z - 50) < 3);
  w.players[0].resources = 0;
  issue(w, { type: 'train', owner: 0, building: rax.id, unit: 'human_spearmen' });
  step(w);
  check("can't train without the resources", rax.queue.length === 0);
  w.players[0].resources = 10000;
  for (let k = 0; k < 7; k++) issue(w, { type: 'train', owner: 0, building: rax.id, unit: 'human_spearmen' });
  step(w);
  check('queues hold at most five', rax.queue.length === 5);
}

section('Sieges: battalions can tear down buildings');
{
  const w = createWorld(1, 128, { flat: true });
  const farm = addBuilding(w, 1, 'orc_slaughterhouse', 70, 64);
  const swords = spawnBattalion(w, 0, 'human_swordsmen', 40, 64, 0);
  const archers = spawnBattalion(w, 0, 'human_archers', 40, 76, 0);
  issue(w, { type: 'attack', owner: 0, battalions: [swords.id, archers.id], target: farm.id });
  let t = 0;
  const hp0 = farm.hp;
  let archerOnly = 0;
  while (!isDestroyed(farm) && t++ < TICK_RATE * 120) {
    step(w);
    if (t === TICK_RATE * 5) archerOnly = hp0 - farm.hp; // before the swords arrive, only arrows hit
  }
  check('a building can be destroyed', isDestroyed(farm), `hp ${farm.hp.toFixed(0)} after ${t / TICK_RATE}s`);
  check('arrows barely scratch buildings', archerOnly < hp0 * 0.1, `${archerOnly.toFixed(0)}`);
  check('the ground is free again', w.pathfinder.passable(farm.x, farm.z));
  check('attackers go idle', swords.siege === null && archers.siege === null);
  for (let k = 0; k < TICK_RATE * 7; k++) step(w);
  check('ruins are cleared away', !buildingById(w, farm.id));
}
{
  // Soldiers never end up inside a building's walls.
  const w = createWorld(2, 128, { flat: true });
  addBuilding(w, 0, 'human_barracks', 64, 64);
  const b = spawnBattalion(w, 1, 'orc_warriors', 40, 64, 0);
  issue(w, { type: 'move', owner: 1, battalions: [b.id], x: 90, z: 64 });
  let inside = 0;
  for (let k = 0; k < TICK_RATE * 20; k++) {
    step(w);
    inside += b.soldiers.filter((s) => s.x > 61 && s.x < 67 && s.z > 61 && s.z < 67).length;
  }
  check('soldiers walk around buildings', inside === 0 && Math.hypot(b.x - 90, b.z - 64) < 3, `inside ${inside}`);
}
{
  const w = createWorld(1);
  setupSandbox(w);
  check('both sides start with the same resources', w.players[0].resources === STARTING_RESOURCES && w.players[1].resources === STARTING_RESOURCES);
}

// ---------------------------------------------------------------------------
section('Heroes: training, levels and abilities');
{
  const w = createWorld(1, 128, { flat: true });
  const fort = addBuilding(w, 0, 'human_fortress', 20, 64);
  w.players[0].resources = 5000;
  issue(w, { type: 'train', owner: 0, building: fort.id, unit: 'human_captain' });
  issue(w, { type: 'train', owner: 0, building: fort.id, unit: 'human_captain' }); // only one at a time
  step(w);
  check('the fortress trains the hero, once', fort.queue.length === 1 && Math.round(w.players[0].resources) === 5000 - 1200 + 0);
  for (let k = 0; k < TICK_RATE * 30; k++) step(w);
  const hero = w.battalions.find((b) => b.type === 'human_captain')!;
  check('the hero arrives', !!hero && hero.level === 1);
  issue(w, { type: 'train', owner: 0, building: fort.id, unit: 'human_captain' });
  step(w);
  check("can't train a second hero while the first lives", fort.queue.length === 0);
  check('only the first ability is unlocked at level 1', abilityState(w, hero, 0) === 'ready' && abilityState(w, hero, 1) === 'locked' && abilityState(w, hero, 2) === 'locked');

  const hp1 = maxHp(hero);
  grantXp(hero, LEVEL_XP[2]);
  check('experience raises level', hero.level === 3);
  check('levels raise health', maxHp(hero) > hp1 * 1.2 && Math.abs(hero.soldiers[0].hp - maxHp(hero)) < 0.01);
  check('level 3 unlocks the second ability', abilityState(w, hero, 1) === 'ready' && abilityState(w, hero, 2) === 'locked');
}
{
  // Heroes earn experience by killing.
  const w = createWorld(1, 128, { flat: true });
  const hero = spawnBattalion(w, 0, 'orc_warchief', 50, 64, 0);
  const prey = spawnBattalion(w, 1, 'human_archers', 58, 64, Math.PI);
  issue(w, { type: 'attack', owner: 0, battalions: [hero.id], target: prey.id });
  for (let k = 0; k < TICK_RATE * 20 && !isDead(prey) && !isRouting(prey); k++) step(w);
  check('a hero gains experience from kills', hero.xp > 0 && hero.level >= 1, `xp ${hero.xp.toFixed(0)}`);
  check('kills earn power points', w.players[0].power > 0, `power ${w.players[0].power.toFixed(1)}`);
}
{
  // Rally restores morale and boosts damage; cooldown applies.
  const w = createWorld(1, 128, { flat: true });
  const hero = spawnBattalion(w, 0, 'human_captain', 50, 64, 0);
  const friend = spawnBattalion(w, 0, 'human_swordsmen', 52, 70, 0);
  const far = spawnBattalion(w, 0, 'human_swordsmen', 100, 100, 0);
  friend.morale = far.morale = 30;
  issue(w, { type: 'ability', owner: 0, battalion: hero.id, index: 0 });
  step(w);
  check('rally lifts nearby morale', friend.morale >= 79 && far.morale < 40, `${friend.morale.toFixed(0)} / ${far.morale.toFixed(0)}`);
  check('rally boosts nearby damage', !!friend.buffs.damage && !far.buffs.damage);
  check('abilities go on cooldown', abilityState(w, hero, 0) === 'cooldown');
  friend.morale = 30;
  issue(w, { type: 'ability', owner: 0, battalion: hero.id, index: 0 });
  step(w);
  check('a used ability does nothing until ready', friend.morale < 40);
  for (let k = 0; k < TICK_RATE * ABILITIES.rally.cooldown; k++) step(w);
  check('then it is ready again', abilityState(w, hero, 0) === 'ready');
  issue(w, { type: 'ability', owner: 1, battalion: hero.id, index: 0 });
  step(w);
  check("players can't use enemy heroes' abilities", abilityState(w, hero, 0) === 'ready');
}
{
  // Cleave hurts enemies within reach, not friends or enemies further away.
  const w = createWorld(1, 128, { flat: true });
  const hero = spawnBattalion(w, 0, 'human_captain', 50, 64, 0);
  grantXp(hero, LEVEL_XP[2]);
  const foe = spawnBattalion(w, 1, 'orc_warriors', 53, 64, Math.PI);
  const friend = spawnBattalion(w, 0, 'human_swordsmen', 47, 64, 0);
  // Freeze everyone for the tick the blow lands, so we can compare distances.
  step(w);
  const before = foe.soldiers.map((s) => ({ hp: s.hp, x: s.x, z: s.z }));
  const me = { x: hero.soldiers[0].x, z: hero.soldiers[0].z };
  issue(w, { type: 'ability', owner: 0, battalion: hero.id, index: 1 });
  step(w);
  const r = ABILITIES.cleave.radius;
  const wasNear = (i: number) => Math.hypot(before[i].x - me.x, before[i].z - me.z);
  const hit = foe.soldiers.map((s, i) => (s.hp < before[i].hp - 50 ? i : -1)).filter((i) => i >= 0);
  check('cleave hits enemies within reach', hit.length >= 3 && hit.every((i) => wasNear(i) < r + 0.8), `${hit.length} hit`);
  check('cleave spares enemies out of reach', foe.soldiers.every((s, i) => s.hp >= before[i].hp - 50 || wasNear(i) < r + 0.8));
  check('cleave spares friends', friend.soldiers.every((s) => s.hp === UNIT_TYPES.human_swordsmen.hp));
}
{
  // Hold the Line halves damage and stops a rout; War Cry shakes enemies.
  const w = createWorld(1, 128, { flat: true });
  const hero = spawnBattalion(w, 0, 'human_captain', 50, 64, 0);
  grantXp(hero, LEVEL_XP[4]);
  const guarded = spawnBattalion(w, 0, 'human_spearmen', 54, 64, 0);
  issue(w, { type: 'ability', owner: 0, battalion: hero.id, index: 2 });
  step(w);
  const s0 = guarded.soldiers[0], hp0 = s0.hp;
  // From the front, so no flank bonus.
  w.projectiles.push({ owner: 1, from: -1, cls: 'magic', damage: 20, x0: s0.x + 10, z0: s0.z, x1: s0.x, z1: s0.z, tick0: w.tick, tick1: w.tick + 1 });
  step(w);
  step(w);
  check('hold the line halves damage', Math.abs(hp0 - s0.hp - 10) < 0.01, `${(hp0 - s0.hp).toFixed(1)}`);
  guarded.morale = 5;
  s0.hp = 1;
  w.projectiles.push({ owner: 1, from: -1, cls: 'magic', damage: 100, x0: s0.x - 10, z0: s0.z, x1: s0.x, z1: s0.z, tick0: w.tick, tick1: w.tick + 1 });
  step(w);
  step(w);
  check('guarded battalions do not rout', !isRouting(guarded));

  const orc = spawnBattalion(w, 1, 'orc_warchief', 80, 64, Math.PI);
  const shaken = spawnBattalion(w, 0, 'human_swordsmen', 84, 64, 0);
  issue(w, { type: 'ability', owner: 1, battalion: orc.id, index: 0 });
  step(w);
  check('war cry shakes nearby enemies', shaken.morale <= 61, `${shaken.morale.toFixed(0)}`);
  check('heroes never rout', (() => { orc.morale = -50; step(w); return !isRouting(orc); })());
}

section('Spellbook: power points, costs and effects');
{
  const w = createWorld(1, 128, { flat: true });
  const [heal, volley, inspire, summon] = spellsFor(w, 0);
  const mine = spawnBattalion(w, 0, 'human_swordsmen', 50, 64, 0);
  const theirs = spawnBattalion(w, 1, 'orc_warriors', 70, 64, Math.PI);
  check('spells need power points', spellState(w, 0, heal) === 'cost');
  issue(w, { type: 'spell', owner: 0, spell: 'heal', x: 50, z: 64 });
  step(w);
  check('casting without points does nothing', w.players[0].power === 0 && !w.effects.length);

  w.players[0].power = 100;
  for (const s of mine.soldiers) s.hp = 10;
  for (const s of theirs.soldiers) s.hp = 10;
  issue(w, { type: 'spell', owner: 0, spell: 'heal', x: 50, z: 64 });
  step(w);
  check('heal restores your soldiers', mine.soldiers.every((s) => s.hp > 50));
  check('heal leaves enemies alone', theirs.soldiers.every((s) => s.hp === 10));
  check('spells cost power points', w.players[0].power === 100 - heal.cost);
  check('spells go on cooldown', spellState(w, 0, heal) === 'cooldown');

  for (const s of mine.soldiers) s.hp = UNIT_TYPES.human_swordsmen.hp;
  for (const s of theirs.soldiers) s.hp = UNIT_TYPES.orc_warriors.hp;
  issue(w, { type: 'spell', owner: 0, spell: 'volley', x: 70, z: 64 });
  for (let k = 0; k < TICK_RATE * 4; k++) step(w);
  check('arrow storm hurts enemies badly', hpFraction(theirs) < 0.7, `${hpFraction(theirs).toFixed(2)}`);
  {
    // Rain it on your own men: nobody is hurt.
    const w2 = createWorld(1, 128, { flat: true });
    const own = spawnBattalion(w2, 0, 'human_archers', 60, 64, 0);
    w2.players[0].power = 50;
    issue(w2, { type: 'spell', owner: 0, spell: 'volley', x: 60, z: 64 });
    for (let k = 0; k < TICK_RATE * 4; k++) step(w2);
    check('arrow storm spares friends', own.soldiers.every((s) => s.hp === UNIT_TYPES.human_archers.hp));
  }

  mine.morale = 20;
  issue(w, { type: 'spell', owner: 0, spell: 'inspire', x: 50, z: 64 });
  step(w);
  check('banners high fully rallies', mine.morale === 100 && !!mine.buffs.steadfast);

  const count = w.battalions.length;
  issue(w, { type: 'spell', owner: 0, spell: 'summon', x: 40, z: 40 });
  step(w);
  const knights = w.battalions.slice(count);
  check('summoning brings a battalion', knights.length === 1 && knights[0].type === summon.unit && knights[0].owner === 0);
  check('volley and inspire were on separate cooldowns', spellState(w, 0, volley) === 'cooldown' && spellState(w, 0, inspire) === 'cooldown');
}
{
  const w = createWorld(1, 128, { flat: true });
  const victims = spawnBattalion(w, 0, 'human_swordsmen', 50, 64, 0);
  victims.morale = 60;
  w.players[1].power = 50;
  issue(w, { type: 'spell', owner: 1, spell: 'terror', x: 50, z: 64 });
  step(w);
  step(w);
  check('terror breaks shaken enemies', isRouting(victims));
  check('each faction has its own spellbook', spellsFor(w, 1).some((s) => s.id === 'terror') && !spellsFor(w, 0).some((s) => s.id === 'terror'));
}

// ---------------------------------------------------------------------------
section('Factions: kits, traits and land');
{
  for (const f of Object.keys(FACTIONS) as Faction[]) {
    const kit = FACTIONS[f];
    const types = [kit.army.pike, kit.army.sword, kit.army.archer, kit.army.cav, kit.army.hero];
    check(`${f}: army has one of each class`, types.map((u) => UNIT_TYPES[u].class).join() === 'pike,infantry,archer,cavalry,hero');
    check(`${f}: fortress builds the kit`, [kit.resource, kit.barracks, kit.range, kit.stables].every((b) => BUILDING_TYPES[kit.fortress].builds.includes(b)));
    check(`${f}: buildings train the army`, BUILDING_TYPES[kit.barracks].trains.length === 2 && BUILDING_TYPES[kit.range].trains[0] === kit.army.archer && BUILDING_TYPES[kit.stables].trains[0] === kit.army.cav && BUILDING_TYPES[kit.fortress].trains[0] === kit.army.hero);
    check(`${f}: has a spellbook`, spellsFor({ players: [{ faction: f }] } as unknown as World, 0).length === 4);
  }
}
for (let seed = 1; seed <= 20; seed++) {
  // Every base has woods and rock close by, the same for both sides.
  const w = createWorld(seed);
  setupSkirmish(w, ['dwarves', 'elves']);
  for (const owner of [0, 1]) {
    const fort = fortressOf(w, owner)!;
    let woods = 0, rock = 0;
    for (let j = 0; j < w.map.size; j++) for (let i = 0; i < w.map.size; i++) {
      const d = Math.hypot(i + 0.5 - fort.x, j + 0.5 - fort.z);
      if (d > 42) continue;
      if (w.map.ground[j * w.map.size + i] === WOODS) woods++;
      if (w.map.ground[j * w.map.size + i] === ROCK) rock++;
    }
    check(`seed ${seed} base ${owner} has woods and rock near`, woods > 40 && rock > 40, `woods ${woods}, rock ${rock}`);
  }
}
{
  const w = createWorld(3);
  setupSkirmish(w, ['dwarves', 'elves']);
  const best = (owner: number, type: BuildingTypeId) => {
    const fort = fortressOf(w, owner)!;
    let top = 0;
    for (let r = 8; r <= 30; r += 2) for (let k = 0; k < 32; k++) {
      const x = fort.x + Math.cos((k / 32) * Math.PI * 2) * r, z = fort.z + Math.sin((k / 32) * Math.PI * 2) * r;
      if (!placementProblem(w, owner, type, x, z)) top = Math.max(top, landIncome(w, type, x, z, []));
    }
    return top;
  };
  check('mines find rich rock near the base', best(0, 'dwarf_mine') > 4, best(0, 'dwarf_mine').toFixed(1));
  check('groves find rich woods near the base', best(1, 'elf_grove') > 4, best(1, 'elf_grove').toFixed(1));
  const flat = createWorld(1, 128, { flat: true });
  addBuilding(flat, 0, 'dwarf_fortress', 20, 64);
  const mine = addBuilding(flat, 0, 'dwarf_mine', 50, 64);
  const farm = addBuilding(flat, 0, 'human_farm', 50, 30);
  check('a mine on open plain earns half rate', Math.abs(mine.income - BUILDING_TYPES.dwarf_mine.income / 2) < 0.6, mine.income.toFixed(2));
  check('a farm on open plain earns the most', Math.abs(farm.income - BUILDING_TYPES.human_farm.income) < 0.01);
}
{
  // Orc kills pay resources; elves get part of a lost battalion back.
  const w = createWorld(1, 128, { flat: true });
  w.players[0].faction = 'orcs';
  w.players[1].faction = 'elves';
  const orcs = spawnBattalion(w, 0, 'orc_warriors', 50, 64, 0);
  const elves = spawnBattalion(w, 1, 'elf_archers', 53, 64, Math.PI);
  const r0 = w.players[0].resources, r1 = w.players[1].resources;
  issue(w, { type: 'attack', owner: 0, battalions: [orcs.id], target: elves.id });
  for (let k = 0; k < TICK_RATE * 60 && !isDead(elves); k++) {
    step(w);
    if (isRouting(elves)) elves.routTicks = 0; // fight to the last
  }
  const kills = w.players[0].stats.killed;
  const bounty = (UNIT_TYPES.elf_archers.cost / UNIT_TYPES.elf_archers.soldiers) * FACTIONS.orcs.killBounty! * kills;
  check('orc kills pay resources', kills > 0 && Math.abs(w.players[0].resources - r0 - bounty) < 0.01, `${(w.players[0].resources - r0).toFixed(1)} vs ${bounty.toFixed(1)}`);
  check('a wiped-out elven battalion refunds part of its cost', isDead(elves) && Math.abs(w.players[1].resources - r1 - UNIT_TYPES.elf_archers.cost * FACTIONS.elves.refund!) < 0.01, `${(w.players[1].resources - r1).toFixed(1)}`);
}
{
  // The elven hero fights with a bow.
  const w = createWorld(1, 128, { flat: true });
  const hero = spawnBattalion(w, 0, 'elf_warden', 40, 64, 0);
  const prey = spawnBattalion(w, 1, 'orc_warriors', 62, 64, Math.PI);
  issue(w, { type: 'attack', owner: 0, battalions: [hero.id], target: prey.id });
  for (let k = 0; k < TICK_RATE * 1.5; k++) step(w);
  check('the elven warden shoots from range', hpFraction(prey) < 1 && Math.hypot(hero.x - prey.x, hero.z - prey.z) > 15, `hp ${hpFraction(prey).toFixed(2)}, gap ${Math.hypot(hero.x - prey.x, hero.z - prey.z).toFixed(1)}`);
}

// ---------------------------------------------------------------------------
section('Fog of war: sight radii, exploration and orders');
{
  const w = createWorld(1, 128, { flat: true });
  w.fogEnabled = true;
  const sight = UNIT_TYPES.human_swordsmen.sight;
  const mine = spawnBattalion(w, 0, 'human_swordsmen', 40, 64, 0);
  const near = spawnBattalion(w, 1, 'orc_warriors', 40 + sight - 3, 64, Math.PI);
  const far = spawnBattalion(w, 1, 'orc_warriors', 40 + sight + 8, 90, Math.PI);
  step(w);
  check('you see enemies inside your sight radius', canSee(w, 0, near));
  check('you do not see enemies beyond it', !canSee(w, 0, far));
  check('you always see your own', canSee(w, 0, mine));
  check('and the enemy sees you when you are in their sight', canSee(w, 1, mine));
  check('terrain in sight is visible', visibleAt(w, 0, 40 + sight - 1, 64) && !visibleAt(w, 0, 40 + sight + 2, 64));

  // Orders need a target in sight.
  issue(w, { type: 'attack', owner: 0, battalions: [mine.id], target: far.id });
  step(w);
  check("you can't order an attack on what you can't see", mine.target === null);
  issue(w, { type: 'attack', owner: 0, battalions: [mine.id], target: near.id });
  step(w);
  check('but you can on what you can', mine.target === near.id);
}
{
  // Walking reveals ground that stays on the map afterwards.
  const w = createWorld(1, 128, { flat: true });
  w.fogEnabled = true;
  const scout = spawnBattalion(w, 0, 'human_knights', 30, 64, 0);
  step(w);
  check('ground far ahead is unexplored', !exploredAt(w, 0, 90, 64));
  issue(w, { type: 'move', owner: 0, battalions: [scout.id], x: 95, z: 64 });
  for (let k = 0; k < TICK_RATE * 14; k++) step(w);
  check('ground the scout passed is explored', exploredAt(w, 0, 60, 64) && exploredAt(w, 0, 90, 64));
  check('but only visible where it is now', visibleAt(w, 0, 95, 64) && !visibleAt(w, 0, 40, 64));
  check('the enemy knows nothing of it', !exploredAt(w, 1, 60, 64));
}
{
  // Buildings see too, and less while they are going up.
  const w = createWorld(1, 128, { flat: true });
  w.fogEnabled = true;
  const fort = addBuilding(w, 0, 'human_fortress', 30, 64);
  const farm = addBuilding(w, 0, 'human_farm', 30, 118, false);
  step(w);
  const r = BUILDING_TYPES.human_fortress.sight;
  check('a fortress sees far', visibleAt(w, 0, fort.x + r - 2, fort.z) && !visibleAt(w, 0, fort.x + r + 3, fort.z));
  const half = BUILDING_TYPES.human_farm.sight * 0.5;
  check('a building under construction sees half as far', visibleAt(w, 0, farm.x + half - 2, farm.z) && !visibleAt(w, 0, farm.x + half + 3, farm.z));
  const spy = spawnBattalion(w, 1, 'orc_warriors', fort.x + 20, 64, 0);
  step(w);
  check('buildings spot enemies', canSee(w, 0, spy));
  // Enemy buildings seen once are remembered.
  const theirs = addBuilding(w, 1, 'orc_pit', 30 + r - 6, 64);
  step(w);
  check('a building seen is known', knows(w, 0, theirs));
  const far2 = addBuilding(w, 1, 'orc_pit', 110, 20);
  step(w);
  check("a building not yet seen isn't known", !knows(w, 0, far2));
}
{
  // With fog off everything is visible and attacks work at any range.
  const w = createWorld(1, 128, { flat: true });
  const a = spawnBattalion(w, 0, 'human_swordsmen', 20, 64, 0);
  const b = spawnBattalion(w, 1, 'orc_warriors', 100, 64, Math.PI);
  step(w);
  check('no fog: you see everything', canSee(w, 0, b));
  issue(w, { type: 'attack', owner: 0, battalions: [a.id], target: b.id });
  step(w);
  check('no fog: you can attack anywhere', a.target === b.id);
}
{
  // The vision update stays cheap with a full battlefield.
  const w = createWorld(7);
  setupSandbox(w, { reps: 4, fog: true });
  const t0 = performance.now();
  for (let k = 0; k < 200; k++) step(w);
  const per = (performance.now() - t0) / 200;
  check('600 soldiers with fog still tick fast', per < 5, `${per.toFixed(2)} ms`);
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
      if (t === 0) {
        addBuilding(w, 0, 'human_fortress', 20, 64);
        const rax = addBuilding(w, 0, 'human_barracks', 30, 40);
        for (let k = 0; k < 3; k++) issue(w, { type: 'train', owner: 0, building: rax.id, unit: 'human_archers' });
        issue(w, { type: 'build', owner: 0, building: 'human_farm', x: 28, z: 84 });
        w.players[0].power = w.players[1].power = 100;
      }
      if (t === 300) {
        issue(w, { type: 'spell', owner: 0, spell: 'volley', x: w.battalions[1].x, z: w.battalions[1].z });
        issue(w, { type: 'spell', owner: 1, spell: 'terror', x: w.battalions[0].x, z: w.battalions[0].z });
      }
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
