import { generateMap, isBlocked, type GameMap, type MapOptions } from './map';
import { Pathfinder, type Point } from './pathfinding';
import { Rng } from './rng';
import {
  BUILDING_TYPES, canTrain, destroyBuilding, doorPoint, footprint, incomeOf, insideFootprint, isComplete, isDestroyed,
  MAX_QUEUE, nearestOnBuilding, placeBuilding, placementProblem, type Building, type BuildingTypeId, type Player,
} from './buildings';
import { counter, UNIT_TYPES, VS_BUILDING, type UnitClass, type UnitTypeId } from './units';
import { FACTIONS } from './scenario';
import { canSee, exploredAt, FOG_PERIOD, updateVision } from './vision';
import { castSpell, damageMultiplier, defenseMultiplier, grantXp, hasteMultiplier, isSteadfast, maxHp, useAbility, type Buffs, type Effect } from './heroes';

/** Simulation ticks per second. The sim always advances in whole ticks. */
export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;

const TURN_RATE = Math.PI * 1.2; // radians per second
const CATCH_UP = 1.35; // soldiers run this much faster than the banner to reach their slot
const MELEE_ACQUIRE = 16; // idle melee battalions engage enemies this close
const ENGAGE_DIST = 9; // inside this, soldiers leave formation and pick their own foes
const FOE_SEARCH = 4; // a soldier only leaves his rank to fight foes this close
const REPATH_TICKS = 20;
const CORPSE_TICKS = TICK_RATE * 12; // how long the fallen stay on the field
const ROUT_TICKS = TICK_RATE * 8;
const ROUT_MORALE = 15;
const CHARGE_TICKS = 15; // cavalry must gallop this long before a charge tramples
const ARROW_SPEED = 28;
const FLANK_BONUS = 1.5;
export const STARTING_RESOURCES = 1000;
const BUILDING_CORPSE_TICKS = TICK_RATE * 6; // ruins linger, then vanish

export interface Soldier {
  x: number;
  z: number;
  /** Position at the previous tick, for render interpolation. */
  px: number;
  pz: number;
  alive: boolean;
  hp: number;
  /** Ticks until the next attack. */
  cooldown: number;
  /** The soldier this one is fighting: battalion id and soldier index, or -1. */
  foeB: number;
  foe: number;
  /** Ticks left stunned after being trampled. */
  stun: number;
  /** Ticks before this soldier can be trampled again. */
  trampleCd: number;
  /** Tick of the last attack, for the lunge animation. */
  attackTick: number;
  deathTick: number;
  /** Own route back to the formation, used only after getting stuck. */
  route: Point[];
  /** Ticks spent far from target without making progress. */
  stuck: number;
}

export interface Battalion {
  id: number;
  owner: number;
  type: UnitTypeId;
  /** Banner position: the centre of the formation. */
  x: number;
  z: number;
  px: number;
  pz: number;
  /** Direction the formation faces, radians. 0 = +x (east), PI/2 = +z (south). */
  facing: number;
  /** Facing to turn to on arrival. */
  endFacing: number;
  path: Point[];
  /** Recent banner positions; soldiers cut off from their slot follow this trail. */
  trail: Point[];
  soldiers: Soldier[];
  /** Enemy battalion being attacked, or null. */
  target: number | null;
  /** Enemy building being attacked, or null. Fighting enemy soldiers comes first. */
  siege: number | null;
  /** True while carrying out a move order: enemies are ignored until arrival. */
  forced: boolean;
  /** 0..100. Below ROUT_MORALE the battalion breaks and flees. */
  morale: number;
  routTicks: number;
  lastCombatTick: number;
  /** Ticks the banner has been moving at speed (cavalry charge). */
  chargeTicks: number;
  repathTick: number;
  /** Tick the last soldier fell, or -1. */
  deadTick: number;
  /** Which side of the target this battalion attacks (0 front, 1 left, 2 rear, 3 right), or -1. */
  side: number;
  /** Position among attackers sharing that side. */
  sideSlot: number;
  /** The target the side was chosen for. */
  sideTarget: number;
  /** Heroes: experience and level (1-5). Everyone: temporary effects from abilities and spells. */
  xp: number;
  level: number;
  buffs: Buffs;
  /** Heroes: tick each ability is ready again. */
  abilityReady: number[];
}

export interface Projectile {
  owner: number;
  /** Battalion that fired it (for kill credit), or -1 for spells. */
  from: number;
  cls: UnitClass | 'magic';
  damage: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  tick0: number;
  tick1: number;
}

export type Command =
  | {
      type: 'move';
      owner: number;
      battalions: number[];
      x: number;
      z: number;
      /** Facing on arrival; if omitted, face the direction of travel. */
      facing?: number;
    }
  | { type: 'attack'; owner: number; battalions: number[]; target: number }
  | { type: 'stop'; owner: number; battalions: number[] }
  | { type: 'build'; owner: number; building: BuildingTypeId; x: number; z: number }
  | { type: 'train'; owner: number; building: number; unit: UnitTypeId }
  | { type: 'cancel'; owner: number; building: number; index: number }
  | { type: 'rally'; owner: number; building: number; x: number; z: number }
  | { type: 'ability'; owner: number; battalion: number; index: number }
  | { type: 'spell'; owner: number; spell: string; x: number; z: number };

export interface World {
  tick: number;
  seed: number;
  map: GameMap;
  pathfinder: Pathfinder;
  /** Pathfinder with no clearance, for single soldiers. */
  soldierPaths: Pathfinder;
  rng: Rng;
  battalions: Battalion[];
  buildings: Building[];
  players: Player[];
  projectiles: Projectile[];
  /** Fog of war: when on, each player sees only what their battalions and buildings can. */
  fogEnabled: boolean;
  /** Per player, one cell state each (see vision.ts): unseen, explored or visible. */
  fog: Uint8Array[];
  /** The player who won (their enemy's fortress fell), or null while the game goes on. */
  winner: number | null;
  /** Recent ability and spell effects, for drawing only (not part of the game state). */
  effects: Effect[];
  nextId: number;
  /** Commands to apply at the start of the next tick. */
  pending: Command[];
}

export function createWorld(seed: number, mapSize = 128, mapOpts: MapOptions = {}): World {
  const map = generateMap(seed, mapSize, mapOpts);
  return {
    tick: 0,
    seed,
    map,
    pathfinder: new Pathfinder(map, 1),
    soldierPaths: new Pathfinder(map, 0),
    rng: new Rng(seed ^ 0x9e3779b9),
    battalions: [],
    buildings: [],
    players: [0, 1, 2, 3].map((i) => ({
      resources: STARTING_RESOURCES, power: 0, faction: i % 2 ? 'orcs' : 'humans', defeated: false, incomeMult: 1, spellReady: {},
      stats: { trained: 0, killed: 0, lost: 0, buildingsLost: 0 },
    })),
    winner: null,
    fogEnabled: false,
    fog: [0, 1, 2, 3].map(() => new Uint8Array(mapSize * mapSize)),
    projectiles: [],
    effects: [],
    nextId: 1,
    pending: [],
  };
}

const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** Formation slot offset for soldier i: [forward, lateral]. */
export function slotOffset(type: UnitTypeId, i: number, count: number): [number, number] {
  const u = UNIT_TYPES[type];
  const cols = Math.min(u.cols, count);
  const rows = Math.ceil(count / cols);
  const r = Math.floor(i / cols), c = i % cols;
  // The last row may be short; centre it.
  const inRow = r === rows - 1 ? count - r * cols : cols;
  return [((rows - 1) / 2 - r) * u.spacing, (c - (inRow - 1) / 2) * u.spacing];
}

function slotPos(b: Battalion, i: number, count: number): Point {
  const [fwd, lat] = slotOffset(b.type, i, count);
  const cos = Math.cos(b.facing), sin = Math.sin(b.facing);
  return { x: b.x + cos * fwd - sin * lat, z: b.z + sin * fwd + cos * lat };
}

export const aliveCount = (b: Battalion) => b.soldiers.reduce((n, s) => n + (s.alive ? 1 : 0), 0);
export const isDead = (b: Battalion) => b.deadTick >= 0;
export const isRouting = (b: Battalion) => b.routTicks > 0;
export const isMoving = (b: Battalion) => b.path.length > 0;
export const hpFraction = (b: Battalion) => {
  const u = UNIT_TYPES[b.type];
  return b.soldiers.reduce((n, s) => n + (s.alive ? s.hp : 0), 0) / (maxHp(b) * u.soldiers);
};

/**
 * Where a battalion's soldiers actually are (their average position), which
 * can lag its banner. Stragglers far from the banner are left out, so one
 * lost soldier can't drag the whole battalion back.
 */
export function bodyCenter(b: Battalion): Point {
  for (const r of [15, Infinity]) {
    let x = 0, z = 0, n = 0;
    for (const s of b.soldiers) {
      if (!s.alive || dist(s.x, s.z, b.x, b.z) > r) continue;
      x += s.x;
      z += s.z;
      n++;
    }
    if (n) return { x: x / n, z: z / n };
  }
  return { x: b.x, z: b.z };
}

export function formationWidth(b: Battalion): number {
  const u = UNIT_TYPES[b.type];
  return Math.min(u.cols, aliveCount(b)) * u.spacing;
}

function formationDepth(b: Battalion): number {
  const u = UNIT_TYPES[b.type];
  const n = Math.max(1, aliveCount(b));
  return Math.ceil(n / Math.min(u.cols, n)) * u.spacing;
}

export function battalionById(w: World, id: number | null): Battalion | undefined {
  return id === null ? undefined : w.battalions.find((b) => b.id === id);
}

export function buildingById(w: World, id: number | null): Building | undefined {
  return id === null ? undefined : w.buildings.find((b) => b.id === id);
}

export function spawnBattalion(w: World, owner: number, type: UnitTypeId, x: number, z: number, facing = 0): Battalion {
  const u = UNIT_TYPES[type];
  const b: Battalion = {
    id: w.nextId++, owner, type, x, z, px: x, pz: z, facing, endFacing: facing,
    path: [], trail: [{ x, z }], soldiers: [], target: null, siege: null, forced: false,
    morale: 100, routTicks: 0, lastCombatTick: -1000, chargeTicks: 0, repathTick: 0, deadTick: -1,
    side: -1, sideSlot: 0, sideTarget: -1, xp: 0, level: 1, buffs: {}, abilityReady: [0, 0, 0],
  };
  for (let i = 0; i < u.soldiers; i++) {
    const p = slotPos(b, i, u.soldiers);
    b.soldiers.push({
      x: p.x, z: p.z, px: p.x, pz: p.z, alive: true, hp: u.hp, cooldown: 0, foeB: -1, foe: -1,
      stun: 0, trampleCd: 0, attackTick: -100, deathTick: -1, route: [], stuck: 0,
    });
  }
  w.battalions.push(b);
  return b;
}

/** Queue a command. It takes effect at the start of the next tick (lockstep-friendly). */
export function issue(w: World, cmd: Command) {
  w.pending.push(cmd);
}

function commandable(w: World, cmd: Extract<Command, { battalions: number[] }>): Battalion[] {
  return cmd.battalions
    .map((id) => battalionById(w, id))
    .filter((b): b is Battalion => !!b && b.owner === cmd.owner && !isDead(b) && !isRouting(b));
}

function applyMove(w: World, cmd: Extract<Command, { type: 'move' }>) {
  const group = commandable(w, cmd);
  if (!group.length) return;

  const cx = group.reduce((s, b) => s + b.x, 0) / group.length;
  const cz = group.reduce((s, b) => s + b.z, 0) / group.length;
  const facing = cmd.facing ?? (dist(cmd.x, cmd.z, cx, cz) > 0.5 ? Math.atan2(cmd.z - cz, cmd.x - cx) : group[0].facing);

  // Line the battalions up side by side, perpendicular to the facing. Sort by
  // where they stand along that line now, so their paths don't cross.
  const latX = -Math.sin(facing), latZ = Math.cos(facing);
  group.sort((a, b) => a.x * latX + a.z * latZ - (b.x * latX + b.z * latZ) || a.id - b.id);
  const gap = 2;
  const widths = group.map(formationWidth);
  const total = widths.reduce((s, x) => s + x, 0) + gap * (group.length - 1);
  let offset = -total / 2;
  for (let k = 0; k < group.length; k++) {
    const b = group[k];
    const mid = offset + widths[k] / 2;
    offset += widths[k] + gap;
    const dest = { x: cmd.x + latX * mid, z: cmd.z + latZ * mid };
    b.path = w.pathfinder.find({ x: b.x, z: b.z }, dest) ?? [];
    b.endFacing = facing;
    b.trail = [{ x: b.x, z: b.z }];
    b.target = null;
    b.siege = null;
    b.forced = true;
    for (const s of b.soldiers) s.foeB = s.foe = -1;
  }
}

function applyAttack(w: World, cmd: Extract<Command, { type: 'attack' }>) {
  const building = buildingById(w, cmd.target);
  if (building) {
    if (isDestroyed(building) || building.owner === cmd.owner || !exploredAt(w, cmd.owner, building.x, building.z)) return;
    for (const b of commandable(w, cmd)) {
      b.siege = building.id;
      b.target = null;
      b.forced = false;
      b.path = [];
      b.repathTick = -1000;
      b.trail = [{ x: b.x, z: b.z }];
    }
    return;
  }
  const target = battalionById(w, cmd.target);
  // You can only order an attack on what you can see.
  if (!target || isDead(target) || target.owner === cmd.owner || !canSee(w, cmd.owner, target)) return;
  for (const b of commandable(w, cmd)) {
    b.target = target.id;
    b.siege = null;
    b.forced = false;
    b.path = [];
    b.repathTick = -1000; // plan a route on the next step
    b.trail = [{ x: b.x, z: b.z }];
  }
}

function applyStop(w: World, cmd: Extract<Command, { type: 'stop' }>) {
  for (const b of commandable(w, cmd)) {
    b.path = [];
    b.target = null;
    b.siege = null;
    b.forced = false;
    b.endFacing = b.facing;
  }
}

function applyBuild(w: World, cmd: Extract<Command, { type: 'build' }>) {
  if (BUILDING_TYPES[cmd.building].kind === 'fortress') return;
  if (placementProblem(w, cmd.owner, cmd.building, cmd.x, cmd.z)) return;
  w.players[cmd.owner].resources -= BUILDING_TYPES[cmd.building].cost;
  placeBuilding(w, cmd.owner, cmd.building, cmd.x, cmd.z);
}

function ownBuilding(w: World, owner: number, id: number): Building | undefined {
  const b = buildingById(w, id);
  return b && b.owner === owner && !isDestroyed(b) ? b : undefined;
}

function applyTrain(w: World, cmd: Extract<Command, { type: 'train' }>) {
  const b = ownBuilding(w, cmd.owner, cmd.building);
  if (!b || !canTrain(w, b, cmd.unit)) return;
  const u = UNIT_TYPES[cmd.unit];
  w.players[cmd.owner].resources -= u.cost;
  const ticks = Math.round(u.trainTime * TICK_RATE);
  b.queue.push({ unit: cmd.unit, ticksLeft: ticks, total: ticks });
}

function applyCancel(w: World, cmd: Extract<Command, { type: 'cancel' }>) {
  const b = ownBuilding(w, cmd.owner, cmd.building);
  if (!b || cmd.index < 0 || cmd.index >= b.queue.length) return;
  const [item] = b.queue.splice(cmd.index, 1);
  w.players[cmd.owner].resources += UNIT_TYPES[item.unit].cost;
}

function applyRally(w: World, cmd: Extract<Command, { type: 'rally' }>) {
  const b = ownBuilding(w, cmd.owner, cmd.building);
  if (b && BUILDING_TYPES[b.type].trains.length) b.rally = { x: cmd.x, z: cmd.z };
}

/** Construction, income and training. */
function stepEconomy(w: World) {
  for (const b of w.buildings) {
    if (isDestroyed(b)) continue;
    const t = BUILDING_TYPES[b.type];
    if (!isComplete(b)) {
      const rate = DT / t.buildTime;
      b.progress = Math.min(1, b.progress + rate);
      b.hp = Math.min(t.hp, b.hp + t.hp * 0.9 * rate);
      continue;
    }
    if (t.arrows && (w.tick + b.id) % Math.round(t.arrowInterval! * TICK_RATE) === 0) towerVolley(w, b);
    const item = b.queue[0];
    if (item && --item.ticksLeft <= 0) {
      b.queue.shift();
      const p = w.pathfinder.nearestPassable(doorPoint(b), 12) ?? doorPoint(b);
      const fresh = spawnBattalion(w, b.owner, item.unit, p.x, p.z, b.door);
      w.players[b.owner].stats.trained++;
      if (b.rally) applyMove(w, { type: 'move', owner: b.owner, battalions: [fresh.id], x: b.rally.x, z: b.rally.z });
    }
  }
  for (let owner = 0; owner < w.players.length; owner++) w.players[owner].resources += incomeOf(w, owner) * DT * w.players[owner].incomeMult;
}

/** Fortress towers shoot at enemy soldiers in range. */
function towerVolley(w: World, b: Building) {
  const t = BUILDING_TYPES[b.type];
  const r = t.arrowRange!;
  const inRange: Soldier[] = [];
  for (const o of w.battalions) {
    if (o.owner === b.owner || isDead(o)) continue;
    if (Math.hypot(o.x - b.x, o.z - b.z) > r + 12) continue;
    for (const s of o.soldiers) if (s.alive && Math.hypot(s.x - b.x, s.z - b.z) <= r) inRange.push(s);
  }
  if (!inRange.length) return;
  const n = t.size / 2 - 0.5;
  for (let k = 0; k < t.arrows!; k++) {
    const s = inRange[w.rng.int(inRange.length)];
    // From the four corner towers.
    const x0 = b.x + (k & 1 ? n : -n), z0 = b.z + (k & 2 ? n : -n);
    const d = Math.hypot(s.x - x0, s.z - z0);
    w.projectiles.push({
      owner: b.owner, from: -1, cls: 'archer', damage: t.arrowDamage!, x0, z0, x1: s.x, z1: s.z,
      tick0: w.tick, tick1: w.tick + Math.max(1, Math.round((d / ARROW_SPEED) * TICK_RATE)),
    });
  }
}

function damageBuilding(w: World, b: Building, damage: number) {
  if (isDestroyed(b)) return;
  b.hp -= damage;
  if (b.hp <= 0) {
    destroyBuilding(w, b);
    w.players[b.owner].stats.buildingsLost++;
    for (const o of w.battalions) if (o.siege === b.id) o.siege = null;
  }
}

/** A building placed by the scenario, already built (fortresses, test setups). */
export function addBuilding(w: World, owner: number, type: BuildingTypeId, x: number, z: number, complete = true): Building {
  return placeBuilding(w, owner, type, x, z, complete);
}

function moveToward(s: { x: number; z: number }, tx: number, tz: number, maxStep: number): number {
  const dx = tx - s.x, dz = tz - s.z;
  const d = Math.hypot(dx, dz);
  if (d <= maxStep) {
    s.x = tx;
    s.z = tz;
    return d;
  }
  s.x += (dx / d) * maxStep;
  s.z += (dz / d) * maxStep;
  return maxStep;
}

/** True if nothing blocks a straight walk between two points. */
function clearLine(w: World, ax: number, az: number, bx: number, bz: number): boolean {
  return w.soldierPaths.lineOfSight({ x: ax, z: az }, { x: bx, z: bz }, 0.3);
}

/** A slot inside an obstacle is pulled towards the banner until it is on open ground. */
function openSlot(w: World, b: Battalion, slot: Point): Point {
  if (!isBlocked(w.map, slot.x, slot.z)) return slot;
  const dx = b.x - slot.x, dz = b.z - slot.z;
  const d = Math.hypot(dx, dz);
  for (let t = 0.3; t < d; t += 0.3) {
    const q = { x: slot.x + (dx / d) * t, z: slot.z + (dz / d) * t };
    if (!isBlocked(w.map, q.x, q.z)) return q;
  }
  return { x: b.x, z: b.z };
}

/**
 * Where a soldier should walk to keep formation. Normally straight to its
 * slot; if the way is blocked it follows the banner's trail instead.
 */
function soldierTarget(w: World, b: Battalion, s: Soldier, slot: Point): Point {
  const p = openSlot(w, b, slot);
  if (dist(p.x, p.z, s.x, s.z) < 1.5 || clearLine(w, s.x, s.z, p.x, p.z)) return p;
  for (let k = b.trail.length - 1; k >= 0; k--) {
    const t = b.trail[k];
    if (clearLine(w, s.x, s.z, t.x, t.z)) return t;
  }
  return { x: b.x, z: b.z };
}

/** Keep a soldier out of blocked cells, sliding along walls. */
function collideTerrain(w: World, s: Soldier, ox: number, oz: number) {
  if (!isBlocked(w.map, s.x, s.z)) return;
  if (isBlocked(w.map, ox, oz)) {
    // Already inside something (knocked into it, or it went up around him): step out.
    const out = w.soldierPaths.nearestPassable({ x: s.x, z: s.z }, 12);
    if (out) {
      s.x = out.x;
      s.z = out.z;
    }
    return;
  }
  if (!isBlocked(w.map, s.x, oz)) {
    s.z = oz;
  } else if (!isBlocked(w.map, ox, s.z)) {
    s.x = ox;
  } else {
    s.x = ox;
    s.z = oz;
  }
}

// ---------------------------------------------------------------------------
// Damage and morale

/** Hits from behind the formation's front rank do extra damage (not on a battalion that is already fleeing). */
export function flankMultiplier(b: Battalion, fromX: number, fromZ: number): number {
  if (isRouting(b)) return 1;
  const ax = fromX - b.x, az = fromZ - b.z;
  return ax * Math.cos(b.facing) + az * Math.sin(b.facing) < -formationDepth(b) / 2 ? FLANK_BONUS : 1;
}

/** Power points a player earns for each enemy soldier killed: a share of its battalion's cost. */
const POWER_PER_COST = 1 / 16;

/**
 * Damage a soldier. `attacker` (the battalion that struck, if any) gets the
 * kill credit: power points for its player, experience if it is a hero.
 */
export function hurt(w: World, b: Battalion, s: Soldier, damage: number, fromX: number, fromZ: number, attacker?: Battalion | null) {
  if (!s.alive) return;
  const flank = flankMultiplier(b, fromX, fromZ);
  const fromBehind = flank > 1;
  let d = damage * flank * defenseMultiplier(w, b);
  if (isRouting(b)) d *= 1.5;
  s.hp -= d;
  b.lastCombatTick = w.tick;
  if (fromBehind) b.morale -= 0.4;
  if (s.hp <= 0) {
    s.alive = false;
    s.hp = 0;
    s.deathTick = w.tick;
    s.route = [];
    b.morale -= (100 / UNIT_TYPES[b.type].soldiers) * 1.3;
    w.players[b.owner].stats.lost++;
    if (attacker && attacker.owner !== b.owner) {
      const killer = w.players[attacker.owner];
      killer.stats.killed++;
      const worth = UNIT_TYPES[b.type].cost / UNIT_TYPES[b.type].soldiers;
      killer.power += worth * POWER_PER_COST;
      killer.resources += worth * (FACTIONS[killer.faction].killBounty ?? 0);
      if (UNIT_TYPES[attacker.type].class === 'hero') grantXp(attacker, worth);
    }
    if (aliveCount(b) === 0) {
      b.deadTick = w.tick;
      const owner = w.players[b.owner];
      owner.resources += UNIT_TYPES[b.type].cost * (FACTIONS[owner.faction].refund ?? 0);
      b.path = [];
      b.target = null;
    }
  }
  if (!isDead(b) && !isRouting(b) && b.morale < ROUT_MORALE && !isSteadfast(w, b)) rout(w, b);
  // An idle battalion that is hit fights back.
  if (!isDead(b) && b.target === null && !b.forced && !isRouting(b)) {
    const attacker = nearestEnemy(w, b, 40, fromX, fromZ);
    if (attacker) b.target = attacker.id;
  }
}

/** The battalion breaks and runs away from the nearest enemy. */
function rout(w: World, b: Battalion) {
  b.routTicks = ROUT_TICKS;
  b.target = null;
  b.forced = false;
  const enemy = nearestEnemy(w, b, 60);
  let dx = -Math.cos(b.facing), dz = -Math.sin(b.facing);
  if (enemy) {
    const d = dist(b.x, b.z, enemy.x, enemy.z) || 1;
    dx = (b.x - enemy.x) / d;
    dz = (b.z - enemy.z) / d;
  }
  const dest = { x: b.x + dx * 30, z: b.z + dz * 30 };
  b.path = w.pathfinder.find({ x: b.x, z: b.z }, dest) ?? [];
  b.trail = [{ x: b.x, z: b.z }];
  for (const s of b.soldiers) s.foeB = s.foe = -1;
}

function nearestEnemy(w: World, b: Battalion, maxDist: number, fromX = b.x, fromZ = b.z): Battalion | undefined {
  let best: Battalion | undefined, bestD = maxDist;
  for (const o of w.battalions) {
    if (o.owner === b.owner || isDead(o)) continue;
    const d = dist(fromX, fromZ, o.x, o.z);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

/** Distance from a point to the nearest living soldier of a battalion. */
function nearestSoldierDist(b: Battalion, x: number, z: number): number {
  let best = Infinity;
  for (const s of b.soldiers) if (s.alive) best = Math.min(best, dist(s.x, s.z, x, z));
  return best;
}

// ---------------------------------------------------------------------------
// Spatial hash of living soldiers, rebuilt each tick.

interface Entry {
  b: Battalion;
  s: Soldier;
}

class Grid {
  private cells = new Map<number, Entry[]>();
  constructor(w: World) {
    for (const b of w.battalions) {
      if (isDead(b)) continue;
      for (const s of b.soldiers) if (s.alive) this.add({ b, s });
    }
  }
  private key(i: number, j: number) {
    return j * 4096 + i;
  }
  private add(e: Entry) {
    const k = this.key(Math.floor(e.s.x / 2), Math.floor(e.s.z / 2));
    let list = this.cells.get(k);
    if (!list) this.cells.set(k, (list = []));
    list.push(e);
  }
  /** Soldiers within r (r <= 2) of a point, in a deterministic order. */
  near(x: number, z: number, r: number, out: Entry[] = []): Entry[] {
    out.length = 0;
    const i0 = Math.floor(x / 2), j0 = Math.floor(z / 2);
    const span = Math.max(1, Math.ceil(r / 2));
    for (let dj = -span; dj <= span; dj++) {
      for (let di = -span; di <= span; di++) {
        const list = this.cells.get(this.key(i0 + di, j0 + dj));
        if (!list) continue;
        for (const e of list) if (e.s.alive && dist(e.s.x, e.s.z, x, z) <= r) out.push(e);
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Per-tick behaviour

/** Decide where the banner is heading this tick. */
function planBattalion(w: World, b: Battalion) {
  const u = UNIT_TYPES[b.type];
  if (isRouting(b)) {
    b.routTicks--;
    if (b.routTicks === 0) {
      b.morale = 40;
      b.path = [];
      b.endFacing = b.facing;
    }
    return;
  }

  // The banner never wanders off from its own soldiers: if it has, regroup.
  const body = bodyCenter(b);
  if (dist(b.x, b.z, body.x, body.z) > 8) {
    b.path = [w.pathfinder.nearestPassable(body, 6) ?? body];
    return;
  }

  // Morale lost to anything (not just wounds, e.g. war cries and terror) can break a battalion.
  if (b.morale < ROUT_MORALE && !isSteadfast(w, b)) {
    rout(w, b);
    return;
  }
  // Morale recovers out of combat.
  if (w.tick - b.lastCombatTick > TICK_RATE * 3) b.morale = Math.min(100, b.morale + 2 * DT);

  let target = battalionById(w, b.target);
  if (target && isDead(target)) {
    b.target = null;
    target = undefined;
    b.path = [];
  }
  // Idle battalions engage enemies that come close.
  if (!target && !b.forced && !isMoving(b)) {
    const reach = u.range ? u.range + 2 : MELEE_ACQUIRE;
    const near = nearestEnemy(w, b, reach + 6);
    if (near && nearestSoldierDist(near, b.x, b.z) < reach) {
      b.target = near.id;
      target = near;
    }
  }
  if (!target) {
    if (b.siege !== null) planSiege(w, b);
    return;
  }

  const d = nearestSoldierDist(target, b.x, b.z);
  const face = Math.atan2(target.z - b.z, target.x - b.x);
  if (u.range) {
    // Archers close to range, then hold and shoot.
    if (d > u.range - 2) {
      if (w.tick - b.repathTick >= REPATH_TICKS || !b.path.length) {
        b.path = w.pathfinder.find({ x: b.x, z: b.z }, { x: target.x, z: target.z }) ?? [];
        b.repathTick = w.tick;
      }
    } else {
      b.path = [];
      b.endFacing = face;
    }
    return;
  }
  if (b.sideTarget !== target.id) {
    b.side = -1;
    b.sideTarget = target.id;
  }
  const tc = bodyCenter(target);
  if (dist(b.x, b.z, tc.x, tc.z) > ENGAGE_DIST + 8) {
    if (w.tick - b.repathTick >= REPATH_TICKS || !b.path.length) {
      b.path = w.pathfinder.find({ x: b.x, z: b.z }, tc) ?? [];
      b.repathTick = w.tick;
    }
    return;
  }
  // Close in on our own side of the target, so several attackers surround it
  // instead of piling onto its banner.
  if (b.side < 0) chooseSide(w, b, target);
  const ap = approachPoint(b, target);
  const p = w.pathfinder.nearestPassable(ap, 4) ?? ap;
  if (dist(b.x, b.z, p.x, p.z) > 0.6) {
    b.path = [p];
  } else if (!b.soldiers.some((s) => s.alive && s.foe >= 0)) {
    // In position but nobody to fight (the target's men are scattered): go for the nearest of them.
    let near: Point | null = null, nd = Infinity;
    for (const o of target.soldiers) {
      const od = o.alive ? dist(o.x, o.z, b.x, b.z) : Infinity;
      if (od < nd) {
        nd = od;
        near = { x: o.x, z: o.z };
      }
    }
    b.path = near ? [w.pathfinder.nearestPassable(near, 4) ?? near] : [];
  } else {
    b.path = [];
    b.endFacing = face;
  }
}

/** March on a building and stand at its wall (or within bowshot). */
function planSiege(w: World, b: Battalion) {
  const u = UNIT_TYPES[b.type];
  const bld = buildingById(w, b.siege);
  if (!bld || isDestroyed(bld)) {
    b.siege = null;
    b.path = [];
    return;
  }
  const edge = nearestOnBuilding(bld, b.x, b.z);
  const d = dist(b.x, b.z, edge.x, edge.z);
  b.endFacing = Math.atan2(edge.z - b.z, edge.x - b.x);
  const want = u.range ? u.range - 3 : formationDepth(b) / 2 + 0.8;
  if (d <= want) {
    b.path = [];
    return;
  }
  if (w.tick - b.repathTick >= REPATH_TICKS || !b.path.length) {
    // Head for the spot outside the wall nearest to us.
    const k = (d - want * 0.9) / d;
    const goal = w.pathfinder.nearestPassable({ x: b.x + (edge.x - b.x) * k, z: b.z + (edge.z - b.z) * k }, 8) ?? edge;
    b.path = w.pathfinder.find({ x: b.x, z: b.z }, goal) ?? [];
    b.repathTick = w.tick;
  }
}

/** Side directions relative to the target's facing: front, left, rear, right. */
const SIDES = [0, -Math.PI / 2, Math.PI, Math.PI / 2];

/**
 * Pick the side of the target to attack: the one nearest our approach,
 * avoiding sides other attackers have already taken.
 */
function chooseSide(w: World, b: Battalion, target: Battalion) {
  const taken = [0, 0, 0, 0];
  for (const o of w.battalions) {
    if (o === b || isDead(o) || o.target !== target.id || o.sideTarget !== target.id || o.side < 0) continue;
    taken[o.side]++;
  }
  const tc = bodyCenter(target);
  const natural = Math.atan2(b.z - tc.z, b.x - tc.x);
  let best = 0, bestScore = Infinity;
  for (let k = 0; k < 4; k++) {
    const score = Math.abs(angleDiff(natural, target.facing + SIDES[k])) + taken[k] * 1.6;
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }
  b.side = best;
  b.sideSlot = taken[best];
}

/** Where the banner should stand to fight on its chosen side of the target. */
function approachPoint(b: Battalion, target: Battalion): Point {
  const dir = target.facing + SIDES[b.side];
  const flank = b.side === 1 || b.side === 3;
  const extent = (flank ? formationWidth(target) : formationDepth(target)) / 2;
  // Cavalry rides through the target and comes out the far side; foot
  // soldiers stop at its edge.
  const d = UNIT_TYPES[b.type].class === 'cavalry' ? -(extent + 1) : extent + formationDepth(b) / 2 + 0.4;
  // A second attacker on the same side lines up beside the first.
  const lateral = b.sideSlot === 0 ? 0 : (b.sideSlot % 2 ? 1 : -1) * Math.ceil(b.sideSlot / 2) * (formationWidth(b) + 1);
  const cx = Math.cos(dir), cz = Math.sin(dir);
  const tc = bodyCenter(target);
  return { x: tc.x + cx * d - cz * lateral, z: tc.z + cz * d + cx * lateral };
}

function stepBanner(w: World, b: Battalion) {
  const u = UNIT_TYPES[b.type];
  b.px = b.x;
  b.pz = b.z;
  if (isDead(b)) return;

  // How far behind are the soldiers? Slow the banner so the formation holds,
  // unless it is fighting (soldiers have left their slots) or fleeing.
  const alive = b.soldiers.filter((s) => s.alive);
  let lag = 0;
  const engaged = alive.some((s) => s.foe >= 0);
  if (!engaged && !isRouting(b)) {
    alive.forEach((s, i) => {
      const p = openSlot(w, b, slotPos(b, i, alive.length));
      lag = Math.max(lag, dist(p.x, p.z, s.x, s.z));
    });
  }
  // Never stop completely, so one stuck soldier can't freeze the battalion.
  const pace = lag > 6 ? 0.25 : lag > 3 ? 0.5 : lag > 2 ? 0.75 : 1;
  const routPace = isRouting(b) ? 1.1 : 1;

  const ox = b.x, oz = b.z;
  // While its soldiers are fighting, the banner doesn't move further away from them.
  let hold = false;
  if (engaged && b.path.length) {
    const body = bodyCenter(b), wp = b.path[0];
    hold = dist(body.x, body.z, b.x, b.z) > 4 && dist(body.x, body.z, wp.x, wp.z) > dist(body.x, body.z, b.x, b.z);
  }
  if (b.path.length && !hold) {
    const wp = b.path[0];
    const want = Math.atan2(wp.z - b.z, wp.x - b.x);
    const diff = angleDiff(b.facing, want);
    const maxTurn = TURN_RATE * DT * (isRouting(b) ? 3 : 1);
    b.facing += Math.max(-maxTurn, Math.min(maxTurn, diff));
    // Wheel on the spot for sharp turns, then march.
    const turnPace = Math.abs(diff) > 1.2 && !isRouting(b) ? 0.25 : 1;
    moveToward(b, wp.x, wp.z, u.speed * DT * pace * turnPace * routPace);
    if (b.x === wp.x && b.z === wp.z) {
      b.path.shift();
      if (!b.path.length && b.forced) b.forced = false;
    }
    const last = b.trail[b.trail.length - 1];
    if (dist(last.x, last.z, b.x, b.z) > 1) {
      b.trail.push({ x: b.x, z: b.z });
      if (b.trail.length > 80) b.trail.shift();
    }
  } else {
    b.forced = false;
    const diff = angleDiff(b.facing, b.endFacing);
    const maxTurn = TURN_RATE * DT;
    b.facing += Math.max(-maxTurn, Math.min(maxTurn, diff));
  }
  const moved = dist(ox, oz, b.x, b.z);
  b.chargeTicks = moved > u.speed * DT * 0.7 ? b.chargeTicks + 1 : 0;
}

const scratch: Entry[] = [];


function stepSoldiers(w: World, b: Battalion, grid: Grid) {
  const u = UNIT_TYPES[b.type];
  const alive = b.soldiers.filter((s) => s.alive);
  const target = battalionById(w, b.target);
  const tc = target ? bodyCenter(target) : null;
  const engaged = !!target && !isRouting(b) && dist(b.x, b.z, tc!.x, tc!.z) < ENGAGE_DIST + formationDepth(target);
  const charging = u.class === 'cavalry' && b.chargeTicks >= CHARGE_TICKS && !isRouting(b);
  const interval = Math.max(4, Math.round((u.attackInterval * TICK_RATE) / hasteMultiplier(w, b)));

  alive.forEach((s, i) => {
    s.px = s.x;
    s.pz = s.z;
    if (s.cooldown > 0) s.cooldown--;
    if (s.trampleCd > 0) s.trampleCd--;
    if (s.stun > 0) {
      s.stun--;
      return;
    }
    const ox = s.x, oz = s.z;
    let goal: Point | null = null;
    let speed = u.speed * CATCH_UP;

    // Melee: fight whoever is close enough to strike, otherwise close in on
    // the target battalion. Marching and fleeing battalions don't stop to fight.
    if (!u.range && !isRouting(b) && !(b.forced && isMoving(b))) {
      let foeB = s.foeB >= 0 ? battalionById(w, s.foeB) : undefined;
      let foe = foeB && s.foe >= 0 ? foeB.soldiers[s.foe] : undefined;
      const canStrike = (e: { b: Battalion; s: Soldier }) =>
        dist(e.s.x, e.s.z, s.x, s.z) <= u.radius + UNIT_TYPES[e.b.type].radius + u.reach + 0.1;
      // 1. Anyone we can strike right now (in a crush, that beats chasing).
      const keepCurrent = !!foe && !!foeB && foe.alive && canStrike({ b: foeB, s: foe });
      if (!keepCurrent) {
        let best: { b: Battalion; s: Soldier } | undefined, bestD = Infinity;
        for (const e of grid.near(s.x, s.z, u.radius + 0.8 + u.reach, scratch)) {
          if (e.b.owner === b.owner || !canStrike(e)) continue;
          const d = dist(e.s.x, e.s.z, s.x, s.z);
          if (d < bestD) {
            bestD = d;
            best = e;
          }
        }
        if (best) {
          foeB = best.b;
          foe = best.s;
        } else if (!(foe && foeB && foe.alive && dist(foe.x, foe.z, s.x, s.z) <= FOE_SEARCH)) {
          // 2. Keep chasing the current foe while it's close; otherwise
          // 3. the nearest soldier of the battalion we're attacking, or
          // 4. any enemy close by, once the fighting has started.
          foeB = foe = undefined;
          if (engaged && target) {
            let d0 = FOE_SEARCH;
            for (const o of target.soldiers) {
              const d = o.alive ? dist(o.x, o.z, s.x, s.z) : Infinity;
              if (d < d0) {
                d0 = d;
                foeB = target;
                foe = o;
              }
            }
          }
          if (!foe && (engaged || w.tick - b.lastCombatTick < TICK_RATE * 2)) {
            let d0 = FOE_SEARCH;
            for (const e of grid.near(s.x, s.z, FOE_SEARCH, scratch)) {
              const d = e.b.owner === b.owner ? Infinity : dist(e.s.x, e.s.z, s.x, s.z);
              if (d < d0) {
                d0 = d;
                foeB = e.b;
                foe = e.s;
              }
            }
          }
        }
        s.foeB = foe && foeB ? foeB.id : -1;
        s.foe = foe && foeB ? foeB.soldiers.indexOf(foe) : -1;
      }
      if (foe && foeB) {
        const reach = u.radius + UNIT_TYPES[foeB.type].radius + u.reach;
        const d = dist(foe.x, foe.z, s.x, s.z);
        if (d <= reach) {
          if (s.cooldown === 0) {
            const mult = counter(u.class, UNIT_TYPES[foeB.type].class) * damageMultiplier(w, b);
            hurt(w, foeB, foe, u.damage * mult, s.x, s.z, b);
            s.cooldown = interval;
            s.attackTick = w.tick;
          }
        } else {
          // Step up to just inside reach.
          const k = (d - reach * 0.8) / d;
          goal = { x: s.x + (foe.x - s.x) * k, z: s.z + (foe.z - s.z) * k };
        }
      }
    }

    // Archers: shoot at the target if it is in range; fight back in melee if touched.
    if (u.range && target && !isRouting(b) && !isMoving(b)) {
      const touching = grid.near(s.x, s.z, u.radius + 0.9, scratch).find((e) => e.b.owner !== b.owner);
      if (touching) {
        if (s.cooldown === 0) {
          const mult = counter(u.class, UNIT_TYPES[touching.b.type].class) * damageMultiplier(w, b);
          hurt(w, touching.b, touching.s, u.damage * mult, s.x, s.z, b);
          s.cooldown = interval;
          s.attackTick = w.tick;
        }
      } else if (s.cooldown === 0) {
        const inRange = target.soldiers.filter((o) => o.alive && dist(o.x, o.z, s.x, s.z) <= u.range!);
        if (inRange.length) {
          const o = inRange[w.rng.int(inRange.length)];
          const d = dist(o.x, o.z, s.x, s.z);
          // Aim where the target is heading, with some scatter.
          const lead = d / ARROW_SPEED;
          const spread = 0.35 + d * 0.025;
          w.projectiles.push({
            owner: b.owner,
            from: b.id,
            cls: u.class,
            damage: u.rangedDamage! * damageMultiplier(w, b),
            x0: s.x,
            z0: s.z,
            x1: o.x + (o.x - o.px) * TICK_RATE * lead + w.rng.range(-spread, spread),
            z1: o.z + (o.z - o.pz) * TICK_RATE * lead + w.rng.range(-spread, spread),
            tick0: w.tick,
            tick1: w.tick + Math.max(1, Math.round(lead * TICK_RATE)),
          });
          s.cooldown = Math.round(u.rangedInterval! * TICK_RATE) + w.rng.int(8);
          s.attackTick = w.tick;
        }
      }
    }

    // Siege: soldiers with nobody to fight attack the building's walls.
    const bld = !target && b.siege !== null ? buildingById(w, b.siege) : undefined;
    if (bld && !goal && s.foe < 0 && !isRouting(b) && !isDestroyed(bld)) {
      const edge = nearestOnBuilding(bld, s.x, s.z);
      const d = dist(edge.x, edge.z, s.x, s.z);
      if (u.range) {
        if (!isMoving(b) && d <= u.range && s.cooldown === 0) {
          const n = BUILDING_TYPES[bld.type].size;
          const lead = d / ARROW_SPEED;
          w.projectiles.push({
            owner: b.owner, from: b.id, cls: u.class, damage: u.rangedDamage!, x0: s.x, z0: s.z,
            x1: bld.i0 + 0.5 + w.rng.next() * (n - 1), z1: bld.j0 + 0.5 + w.rng.next() * (n - 1),
            tick0: w.tick, tick1: w.tick + Math.max(1, Math.round(lead * TICK_RATE)),
          });
          s.cooldown = Math.round(u.rangedInterval! * TICK_RATE) + w.rng.int(8);
          s.attackTick = w.tick;
        }
      } else if (dist(b.x, b.z, edge.x, edge.z) < ENGAGE_DIST + 4 || d < 3) {
        if (d <= u.radius + u.reach + 0.3) {
          if (s.cooldown === 0) {
            damageBuilding(w, bld, u.damage * VS_BUILDING[u.class] * damageMultiplier(w, b));
            s.cooldown = interval;
            s.attackTick = w.tick;
          }
          goal = { x: s.x, z: s.z };
        } else {
          goal = edge;
        }
      }
    }

    // Otherwise hold formation.
    if (!goal && s.foe < 0) {
      const slot = slotPos(b, i, alive.length);
      if (s.route.length) {
        // Following a private route after getting stuck; drop it once the slot is in sight.
        if (clearLine(w, s.x, s.z, slot.x, slot.z)) s.route = [];
        goal = s.route.length ? s.route[0] : soldierTarget(w, b, s, slot);
      } else {
        goal = soldierTarget(w, b, s, slot);
      }
      if (isRouting(b)) speed *= 1.1;
    }

    if (goal) {
      const want = dist(goal.x, goal.z, s.x, s.z);
      moveToward(s, goal.x, goal.z, speed * DT);
      collideTerrain(w, s, ox, oz);
      if (s.route.length && dist(s.route[0].x, s.route[0].z, s.x, s.z) < 0.2) s.route.shift();
      // Stuck: far from where it wants to be and barely moving. Plan a route.
      const moved = dist(s.x, s.z, ox, oz);
      s.stuck = want > 1 && moved < u.speed * DT * 0.2 ? s.stuck + 1 : 0;
      if (s.stuck > 10) {
        s.stuck = 0;
        const slotGoal = openSlot(w, b, slotPos(b, i, alive.length));
        s.route = w.soldierPaths.find({ x: s.x, z: s.z }, slotGoal) ?? [];
      }
    }

    // Charging cavalry tramples anyone in its way, except braced pikes.
    if (charging) {
      for (const e of grid.near(s.x, s.z, u.radius + 0.6, scratch)) {
        if (e.b.owner === b.owner || e.s.trampleCd > 0) continue;
        const victim = UNIT_TYPES[e.b.type];
        if (victim.class === 'pike' && !isRouting(e.b)) {
          // Riding onto a wall of spears.
          hurt(w, b, s, victim.damage * counter('pike', 'cavalry') * 1.5, e.s.x, e.s.z, e.b);
          e.s.trampleCd = TICK_RATE;
          continue;
        }
        if (victim.class === 'cavalry' || victim.class === 'hero') continue;
        hurt(w, e.b, e.s, u.trample! * counter('cavalry', victim.class) * 0.6 * damageMultiplier(w, b), s.x, s.z, b);
        e.b.morale -= 1.2;
        e.s.trampleCd = TICK_RATE;
        e.s.stun = 12;
        // Knock the victim aside.
        const dx = e.s.x - s.x, dz = e.s.z - s.z;
        const d = Math.hypot(dx, dz) || 1;
        const kx = e.s.x, kz = e.s.z;
        e.s.x += (dx / d) * 1.3;
        e.s.z += (dz / d) * 1.3;
        collideTerrain(w, e.s, kx, kz);
      }
    }
  });
}

function stepProjectiles(w: World, grid: Grid) {
  const keep: Projectile[] = [];
  for (const p of w.projectiles) {
    if (w.tick < p.tick1) {
      keep.push(p);
      continue;
    }
    // Hit the closest enemy soldier near where the arrow lands.
    let hit: Entry | undefined, bestD = 0.75;
    for (const e of grid.near(p.x1, p.z1, 0.75, scratch)) {
      if (e.b.owner === p.owner) continue;
      const d = dist(e.s.x, e.s.z, p.x1, p.z1);
      if (d < bestD) {
        bestD = d;
        hit = e;
      }
    }
    if (hit) {
      hurt(w, hit.b, hit.s, p.damage * counter(p.cls, UNIT_TYPES[hit.b.type].class), p.x0, p.z0, battalionById(w, p.from));
      continue;
    }
    const bld = w.buildings.find((b) => b.owner !== p.owner && !isDestroyed(b) && insideFootprint(b, p.x1, p.z1, 0.2));
    if (bld) damageBuilding(w, bld, p.damage * VS_BUILDING[p.cls]);
  }
  w.projectiles = keep;
}

/** Push overlapping soldiers apart. */
function separate(w: World, grid: Grid) {
  for (const b of w.battalions) {
    if (isDead(b)) continue;
    const rs = UNIT_TYPES[b.type].radius;
    for (const s of b.soldiers) {
      if (!s.alive) continue;
      for (const e of grid.near(s.x, s.z, rs + 0.7, scratch)) {
        const o = e.s;
        if (o === s) continue;
        const dx = s.x - o.x, dz = s.z - o.z;
        const min = rs + UNIT_TYPES[e.b.type].radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const push = ((min - d) / d) * 0.25;
        const ox = s.x, oz = s.z;
        s.x += dx * push;
        s.z += dz * push;
        collideTerrain(w, s, ox, oz);
      }
    }
  }
}

/**
 * A player whose fortress has fallen is defeated. When only one player with
 * a fortress remains, they win. (Worlds without fortresses never end.)
 */
function checkVictory(w: World) {
  if (w.winner !== null) return;
  const owners = [...new Set(w.buildings.map((b) => b.owner))];
  const alive: number[] = [];
  for (const o of owners) {
    const standing = w.buildings.some((b) => b.owner === o && !isDestroyed(b) && BUILDING_TYPES[b.type].kind === 'fortress');
    const hadOne = w.buildings.some((b) => b.owner === o && BUILDING_TYPES[b.type].kind === 'fortress');
    if (!hadOne) continue;
    if (standing) alive.push(o);
    else w.players[o].defeated = true;
  }
  if (alive.length === 1 && owners.some((o) => w.players[o].defeated)) w.winner = alive[0];
}

export function step(w: World) {
  const cmds = w.pending;
  w.pending = [];
  for (const c of cmds) {
    if (c.type === 'move') applyMove(w, c);
    else if (c.type === 'attack') applyAttack(w, c);
    else if (c.type === 'stop') applyStop(w, c);
    else if (c.type === 'build') applyBuild(w, c);
    else if (c.type === 'train') applyTrain(w, c);
    else if (c.type === 'cancel') applyCancel(w, c);
    else if (c.type === 'rally') applyRally(w, c);
    else if (c.type === 'ability') {
      const b = battalionById(w, c.battalion);
      if (b && b.owner === c.owner && !isDead(b)) useAbility(w, b, c.index);
    } else castSpell(w, c.owner, c.spell, c.x, c.z);
  }
  stepEconomy(w);
  for (const b of w.battalions) if (!isDead(b)) planBattalion(w, b);
  for (const b of w.battalions) stepBanner(w, b);
  const grid = new Grid(w);
  // Alternate the update order every tick so no side always strikes first.
  const order = w.tick % 2 ? [...w.battalions].reverse() : w.battalions;
  for (const b of order) if (!isDead(b)) stepSoldiers(w, b, grid);
  stepProjectiles(w, new Grid(w));
  separate(w, new Grid(w));
  // Clear away battalions whose last soldier fell long ago.
  w.battalions = w.battalions.filter((b) => !isDead(b) || w.tick - b.deadTick < CORPSE_TICKS);
  if (w.fogEnabled && w.tick % FOG_PERIOD === 0) updateVision(w);
  checkVictory(w);
  w.buildings = w.buildings.filter((b) => !isDestroyed(b) || w.tick - b.destroyedTick < BUILDING_CORPSE_TICKS);
  if (w.effects.length) w.effects = w.effects.filter((e) => w.tick - e.tick < TICK_RATE * 3);
  w.tick++;
}

export const CORPSE_TIME = CORPSE_TICKS;
export { collideTerrain, nearestEnemy };
export { MAX_QUEUE, footprint };

/** Deterministic fingerprint of the simulation state, for tests and desync checks. */
export function stateHash(w: World): string {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => {
    h ^= Math.round(n * 1000) | 0;
    h = Math.imul(h, 16777619) >>> 0;
  };
  mix(w.tick);
  mix(w.rng.state);
  mix(w.projectiles.length);
  for (const p of w.players) {
    mix(p.resources);
    mix(p.power);
  }
  for (const b of w.buildings) {
    mix(b.id);
    mix(b.hp);
    mix(b.progress);
    for (const q of b.queue) mix(q.ticksLeft);
  }
  for (const b of w.battalions) {
    mix(b.id);
    mix(b.x);
    mix(b.z);
    mix(b.facing);
    mix(b.morale);
    mix(b.xp);
    for (const s of b.soldiers) {
      mix(s.x);
      mix(s.z);
      mix(s.hp);
      mix(s.route.length);
    }
  }
  return h.toString(16).padStart(8, '0');
}
