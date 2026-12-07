import { generateMap, isBlocked, type GameMap } from './map';
import { Pathfinder, type Point } from './pathfinding';
import { Rng } from './rng';
import { UNIT_TYPES, type UnitTypeId } from './units';

/** Simulation ticks per second. The sim always advances in whole ticks. */
export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;

const TURN_RATE = Math.PI * 1.2; // radians per second
const CATCH_UP = 1.35; // soldiers run this much faster than the banner to reach their slot

export interface Soldier {
  x: number;
  z: number;
  /** Position at the previous tick, for render interpolation. */
  px: number;
  pz: number;
  alive: boolean;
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
}

export type Command = {
  type: 'move';
  owner: number;
  battalions: number[];
  x: number;
  z: number;
  /** Facing on arrival; if omitted, face the direction of travel. */
  facing?: number;
};

export interface World {
  tick: number;
  seed: number;
  map: GameMap;
  pathfinder: Pathfinder;
  /** Pathfinder with no clearance, for single soldiers. */
  soldierPaths: Pathfinder;
  rng: Rng;
  battalions: Battalion[];
  nextId: number;
  /** Commands to apply at the start of the next tick. */
  pending: Command[];
}

export function createWorld(seed: number, mapSize = 128): World {
  const map = generateMap(seed, mapSize);
  return {
    tick: 0,
    seed,
    map,
    pathfinder: new Pathfinder(map, 1),
    soldierPaths: new Pathfinder(map, 0),
    rng: new Rng(seed ^ 0x9e3779b9),
    battalions: [],
    nextId: 1,
    pending: [],
  };
}

const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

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

export function formationWidth(b: Battalion): number {
  const u = UNIT_TYPES[b.type];
  return Math.min(u.cols, aliveCount(b)) * u.spacing;
}

export const aliveCount = (b: Battalion) => b.soldiers.reduce((n, s) => n + (s.alive ? 1 : 0), 0);

export function spawnBattalion(w: World, owner: number, type: UnitTypeId, x: number, z: number, facing = 0): Battalion {
  const u = UNIT_TYPES[type];
  const b: Battalion = { id: w.nextId++, owner, type, x, z, px: x, pz: z, facing, endFacing: facing, path: [], trail: [{ x, z }], soldiers: [] };
  for (let i = 0; i < u.soldiers; i++) {
    const p = slotPos(b, i, u.soldiers);
    b.soldiers.push({ x: p.x, z: p.z, px: p.x, pz: p.z, alive: true, route: [], stuck: 0 });
  }
  w.battalions.push(b);
  return b;
}

/** Queue a command. It takes effect at the start of the next tick (lockstep-friendly). */
export function issue(w: World, cmd: Command) {
  w.pending.push(cmd);
}

function applyMove(w: World, cmd: Command) {
  const group = cmd.battalions
    .map((id) => w.battalions.find((b) => b.id === id))
    .filter((b): b is Battalion => !!b && b.owner === cmd.owner);
  if (!group.length) return;

  const cx = group.reduce((s, b) => s + b.x, 0) / group.length;
  const cz = group.reduce((s, b) => s + b.z, 0) / group.length;
  const facing = cmd.facing ?? (Math.hypot(cmd.x - cx, cmd.z - cz) > 0.5 ? Math.atan2(cmd.z - cz, cmd.x - cx) : group[0].facing);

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
    const path = w.pathfinder.find({ x: b.x, z: b.z }, dest);
    b.path = path ?? [];
    b.endFacing = facing;
    b.trail = [{ x: b.x, z: b.z }];
  }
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

function stepBattalion(w: World, b: Battalion) {
  const u = UNIT_TYPES[b.type];
  b.px = b.x;
  b.pz = b.z;

  // How far behind are the soldiers? Slow the banner so the formation holds.
  const alive = b.soldiers.filter((s) => s.alive);
  let lag = 0;
  alive.forEach((s, i) => {
    const p = openSlot(w, b, slotPos(b, i, alive.length));
    lag = Math.max(lag, Math.hypot(p.x - s.x, p.z - s.z));
  });
  // Never stop completely, so one stuck soldier can't freeze the battalion.
  const pace = lag > 6 ? 0.25 : lag > 3 ? 0.5 : lag > 2 ? 0.75 : 1;

  if (b.path.length) {
    const wp = b.path[0];
    const want = Math.atan2(wp.z - b.z, wp.x - b.x);
    const diff = angleDiff(b.facing, want);
    const maxTurn = TURN_RATE * DT;
    b.facing += Math.max(-maxTurn, Math.min(maxTurn, diff));
    // Wheel on the spot for sharp turns, then march.
    const turnPace = Math.abs(diff) > 1.2 ? 0.25 : 1;
    const step = u.speed * DT * pace * turnPace;
    moveToward(b, wp.x, wp.z, step);
    if (b.x === wp.x && b.z === wp.z) b.path.shift();
    const last = b.trail[b.trail.length - 1];
    if (Math.hypot(last.x - b.x, last.z - b.z) > 1) {
      b.trail.push({ x: b.x, z: b.z });
      if (b.trail.length > 80) b.trail.shift();
    }
  } else {
    const diff = angleDiff(b.facing, b.endFacing);
    const maxTurn = TURN_RATE * DT;
    b.facing += Math.max(-maxTurn, Math.min(maxTurn, diff));
  }

  alive.forEach((s, i) => {
    s.px = s.x;
    s.pz = s.z;
    const slot = slotPos(b, i, alive.length);
    let p: Point;
    if (s.route.length) {
      // Following a private route after getting stuck; drop it once the slot is in sight.
      if (clearLine(w, s.x, s.z, slot.x, slot.z)) s.route = [];
      p = s.route.length ? s.route[0] : soldierTarget(w, b, s, slot);
    } else {
      p = soldierTarget(w, b, s, slot);
    }
    const ox = s.x, oz = s.z;
    const want = Math.hypot(p.x - s.x, p.z - s.z);
    moveToward(s, p.x, p.z, u.speed * CATCH_UP * DT);
    collideTerrain(w, s, ox, oz);
    if (s.route.length && Math.hypot(s.route[0].x - s.x, s.route[0].z - s.z) < 0.2) s.route.shift();

    // Stuck: far from where it wants to be and barely moving. Plan a route.
    const moved = Math.hypot(s.x - ox, s.z - oz);
    s.stuck = want > 1 && moved < u.speed * DT * 0.2 ? s.stuck + 1 : 0;
    if (s.stuck > 10) {
      s.stuck = 0;
      const goal = openSlot(w, b, slot);
      s.route = w.soldierPaths.find({ x: s.x, z: s.z }, goal) ?? [];
    }
  });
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
 * Where a soldier should walk this tick. Normally straight to its slot; if
 * the slot is inside an obstacle it is pulled towards the banner, and if the
 * way is blocked the soldier follows the banner's trail instead.
 */
function soldierTarget(w: World, b: Battalion, s: Soldier, slot: Point): Point {
  const p = openSlot(w, b, slot);
  if (Math.hypot(p.x - s.x, p.z - s.z) < 1.5 || clearLine(w, s.x, s.z, p.x, p.z)) return p;
  for (let k = b.trail.length - 1; k >= 0; k--) {
    const t = b.trail[k];
    if (clearLine(w, s.x, s.z, t.x, t.z)) return t;
  }
  return { x: b.x, z: b.z };
}

/** Keep a soldier out of blocked cells, sliding along walls. */
function collideTerrain(w: World, s: Soldier, ox: number, oz: number) {
  if (!isBlocked(w.map, s.x, s.z)) return;
  if (!isBlocked(w.map, s.x, oz)) {
    s.z = oz;
  } else if (!isBlocked(w.map, ox, s.z)) {
    s.x = ox;
  } else {
    s.x = ox;
    s.z = oz;
  }
}

/** Push overlapping soldiers apart using a spatial hash. */
function separate(w: World) {
  const cell = 1;
  const grid = new Map<number, Soldier[]>();
  const radius = new Map<Soldier, number>();
  const key = (i: number, j: number) => j * 4096 + i;
  for (const b of w.battalions) {
    const r = UNIT_TYPES[b.type].radius;
    for (const s of b.soldiers) {
      if (!s.alive) continue;
      radius.set(s, r);
      const k = key(Math.floor(s.x / cell), Math.floor(s.z / cell));
      let list = grid.get(k);
      if (!list) grid.set(k, (list = []));
      list.push(s);
    }
  }
  for (const b of w.battalions) {
    for (const s of b.soldiers) {
      if (!s.alive) continue;
      const i0 = Math.floor(s.x / cell), j0 = Math.floor(s.z / cell);
      const rs = radius.get(s)!;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const list = grid.get(key(i0 + di, j0 + dj));
          if (!list) continue;
          for (const o of list) {
            if (o === s) continue;
            const dx = s.x - o.x, dz = s.z - o.z;
            const min = rs + radius.get(o)!;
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
  }
}

export function step(w: World) {
  const cmds = w.pending;
  w.pending = [];
  for (const c of cmds) if (c.type === 'move') applyMove(w, c);
  for (const b of w.battalions) stepBattalion(w, b);
  separate(w);
  w.tick++;
}

export const isMoving = (b: Battalion) => b.path.length > 0;

/** Deterministic fingerprint of the simulation state, for tests and desync checks. */
export function stateHash(w: World): string {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => {
    h ^= Math.round(n * 1000) | 0;
    h = Math.imul(h, 16777619) >>> 0;
  };
  mix(w.tick);
  mix(w.rng.state);
  for (const b of w.battalions) {
    mix(b.id);
    mix(b.x);
    mix(b.z);
    mix(b.facing);
    for (const s of b.soldiers) {
      mix(s.x);
      mix(s.z);
      mix(s.route.length);
    }
  }
  return h.toString(16).padStart(8, '0');
}
