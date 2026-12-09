import data from '../data/buildings.json';
import { heightAt, ROCK, WOODS, type GameMap } from './map';
import type { Point } from './pathfinding';
import { UNIT_TYPES, type UnitTypeId } from './units';
import type { World } from './world';

export type BuildingKind = 'fortress' | 'resource' | 'production';

export interface BuildingType {
  faction: string;
  name: string;
  kind: BuildingKind;
  /** Footprint is size x size cells. */
  size: number;
  hp: number;
  cost: number;
  /** Seconds to construct. */
  buildTime: number;
  /** Resources per second: fixed for a fortress, the most a resource building can earn. */
  income: number;
  /** Resource buildings: radius of land they draw on. */
  incomeRadius?: number;
  /** What land pays: open fields (farms), woods (groves) or rock (mines). */
  incomeFrom?: 'open' | 'trees' | 'rock';
  /** New buildings may be placed within this distance of this one's centre. */
  buildRadius: number;
  trains: UnitTypeId[];
  builds: BuildingTypeId[];
  /** How far this building sees, in world units (half while under construction). */
  sight: number;
  /** Towers: arrows per volley, range, damage per arrow and seconds between volleys. */
  arrows?: number;
  arrowRange?: number;
  arrowDamage?: number;
  arrowInterval?: number;
}

export type BuildingTypeId = keyof typeof data;
export const BUILDING_TYPES = data as Record<BuildingTypeId, BuildingType>;

export const MAX_QUEUE = 5;

export interface QueueItem {
  unit: UnitTypeId;
  ticksLeft: number;
  total: number;
}

export interface Building {
  id: number;
  owner: number;
  type: BuildingTypeId;
  /** Centre of the footprint. */
  x: number;
  z: number;
  /** First footprint cell. */
  i0: number;
  j0: number;
  hp: number;
  /** Construction progress, 0..1. A building works only when complete. */
  progress: number;
  queue: QueueItem[];
  /** Where trained battalions march to. */
  rally: Point | null;
  /** Direction trained battalions come out of. */
  door: number;
  /** Current income in resources per second. */
  income: number;
  /** Tick the building was destroyed, or -1. */
  destroyedTick: number;
}

export type Faction = 'humans' | 'orcs' | 'dwarves' | 'elves';

export interface PlayerStats {
  trained: number;
  killed: number;
  lost: number;
  buildingsLost: number;
}

export interface Player {
  resources: number;
  /** Spellbook currency, earned from kills. */
  power: number;
  faction: Faction;
  /** True once the player's fortress has fallen. */
  defeated: boolean;
  /** Income multiplier (1 for people; the hard computer gets a bonus). */
  incomeMult: number;
  stats: PlayerStats;
  /** Tick each spell is ready again. */
  spellReady: Record<string, number>;
}

export const isComplete = (b: Building) => b.progress >= 1;
export const isDestroyed = (b: Building) => b.destroyedTick >= 0;

/** Footprint cells for a building of a given size centred near (x, z), snapped to the grid. */
export function footprint(type: BuildingTypeId, x: number, z: number) {
  const n = BUILDING_TYPES[type].size;
  const i0 = Math.round(x - n / 2), j0 = Math.round(z - n / 2);
  return { i0, j0, n, x: i0 + n / 2, z: j0 + n / 2 };
}

export type PlacementProblem = 'blocked' | 'occupied' | 'too-far' | 'too-steep' | 'cost' | 'not-allowed' | null;

/** Why a building can't go here, or null if it can. */
export function placementProblem(w: World, owner: number, type: BuildingTypeId, x: number, z: number, ignoreRules = false): PlacementProblem {
  const t = BUILDING_TYPES[type];
  const f = footprint(type, x, z);
  const s = w.map.size;
  if (!ignoreRules) {
    const mine = w.buildings.filter((b) => b.owner === owner && !isDestroyed(b));
    const fortress = mine.find((b) => BUILDING_TYPES[b.type].kind === 'fortress');
    if (!fortress || !BUILDING_TYPES[fortress.type].builds.includes(type)) return 'not-allowed';
    if (w.players[owner].resources < t.cost) return 'cost';
    const inRange = mine.some((b) => Math.hypot(b.x - f.x, b.z - f.z) <= BUILDING_TYPES[b.type].buildRadius);
    if (!inRange) return 'too-far';
  }
  // Ground must be open, fairly flat, and clear of other buildings and soldiers.
  let lo = Infinity, hi = -Infinity;
  for (let j = f.j0; j < f.j0 + f.n; j++) {
    for (let i = f.i0; i < f.i0 + f.n; i++) {
      if (i < 1 || j < 1 || i >= s - 1 || j >= s - 1) return 'blocked';
      if (w.map.blocked[j * s + i]) return w.buildings.some((b) => !isDestroyed(b) && insideFootprint(b, i + 0.5, j + 0.5, 0)) ? 'occupied' : 'blocked';
      const h = heightAt(w.map, i + 0.5, j + 0.5);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  if (hi - lo > 2.2) return 'too-steep';
  // Keep a one-cell lane between buildings.
  for (const b of w.buildings) {
    if (isDestroyed(b)) continue;
    const bn = BUILDING_TYPES[b.type].size;
    if (f.i0 < b.i0 + bn + 1 && b.i0 < f.i0 + f.n + 1 && f.j0 < b.j0 + bn + 1 && b.j0 < f.j0 + f.n + 1) return 'occupied';
  }
  for (const bt of w.battalions) {
    for (const so of bt.soldiers) {
      if (so.alive && so.x > f.i0 - 0.5 && so.x < f.i0 + f.n + 0.5 && so.z > f.j0 - 0.5 && so.z < f.j0 + f.n + 0.5) return 'occupied';
    }
  }
  return null;
}

export function insideFootprint(b: Building, x: number, z: number, margin: number): boolean {
  const n = BUILDING_TYPES[b.type].size;
  return x >= b.i0 - margin && x <= b.i0 + n + margin && z >= b.j0 - margin && z <= b.j0 + n + margin;
}

/** Nearest point on a building's outline to (x, z). */
export function nearestOnBuilding(b: Building, x: number, z: number): Point {
  const n = BUILDING_TYPES[b.type].size;
  return { x: Math.min(Math.max(x, b.i0), b.i0 + n), z: Math.min(Math.max(z, b.j0), b.j0 + n) };
}

function setFootprint(w: World, b: Building, value: 0 | 1) {
  const n = BUILDING_TYPES[b.type].size, s = w.map.size;
  for (let j = b.j0; j < b.j0 + n; j++) for (let i = b.i0; i < b.i0 + n; i++) w.map.blocked[j * s + i] = value;
  w.pathfinder.refresh(b.i0, b.j0, b.i0 + n - 1, b.j0 + n - 1);
  w.soldierPaths.refresh(b.i0, b.j0, b.i0 + n - 1, b.j0 + n - 1);
}

/** Put a building on the map. Validation is the caller's job. */
export function placeBuilding(w: World, owner: number, type: BuildingTypeId, x: number, z: number, complete = false): Building {
  const t = BUILDING_TYPES[type];
  const f = footprint(type, x, z);
  // Clear any trees or rocks under a building placed by the scenario.
  w.map.obstacles = w.map.obstacles.filter((o) => !(o.x >= f.i0 && o.x < f.i0 + f.n && o.z >= f.j0 && o.z < f.j0 + f.n));
  // Doors face the middle of the map.
  const door = Math.atan2(w.map.size / 2 - f.z, w.map.size / 2 - f.x);
  const b: Building = {
    id: w.nextId++, owner, type, x: f.x, z: f.z, i0: f.i0, j0: f.j0,
    hp: complete ? t.hp : Math.max(1, t.hp * 0.1), progress: complete || t.buildTime === 0 ? 1 : 0,
    queue: [], rally: null, door, income: 0, destroyedTick: -1,
  };
  w.buildings.push(b);
  setFootprint(w, b, 1);
  recomputeIncome(w);
  return b;
}

/** Where trained battalions appear: just outside the door. */
export function doorPoint(b: Building): Point {
  const n = BUILDING_TYPES[b.type].size;
  const d = n / 2 + 3;
  return { x: b.x + Math.cos(b.door) * d, z: b.z + Math.sin(b.door) * d };
}

/** Does this cell pay a resource building that draws on `from`? */
function paysOut(map: GameMap, i: number, j: number, from: 'open' | 'trees' | 'rock'): boolean {
  const k = j * map.size + i;
  if (from === 'open') return !map.blocked[k];
  // Woods and rock pay even though they're impassable; a building on top of them doesn't.
  return map.ground[k] === (from === 'trees' ? WOODS : ROCK);
}

/**
 * Income a resource building of `type` would earn at (x, z), sharing land with
 * the given neighbours (each piece of land goes to the nearest one).
 */
export function landIncome(w: World, type: BuildingTypeId, x: number, z: number, neighbours: { x: number; z: number }[], self?: Building): number {
  const t = BUILDING_TYPES[type];
  const r = t.incomeRadius!, from = t.incomeFrom ?? 'open', s = w.map.size;
  const f = self ?? footprint(type, x, z);
  const cx = self ? self.x : f.x, cz = self ? self.z : f.z;
  const n = t.size, i0 = self ? self.i0 : (f as { i0: number }).i0, j0 = self ? self.j0 : (f as { j0: number }).j0;
  let total = 0, open = 0, special = 0;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dz * dz > r * r) continue;
      total++;
      const px = cx + dx, pz = cz + dz;
      if (px >= i0 && px <= i0 + n && pz >= j0 && pz <= j0 + n) {
        open++; // its own grounds
        continue;
      }
      const i = Math.floor(px), j = Math.floor(pz);
      if (i < 0 || j < 0 || i >= s || j >= s) continue;
      // A building standing on the land takes it (unless it's the one being measured).
      if (w.map.blocked[j * s + i] && w.buildings.some((o) => o !== self && !isDestroyed(o) && insideFootprint(o, px, pz, 0))) continue;
      const d = Math.hypot(dx, dz);
      if (neighbours.some((o) => Math.hypot(o.x - px, o.z - pz) < d)) continue;
      if (from !== 'open' && paysOut(w.map, i, j, from)) special++;
      else if (!w.map.blocked[j * s + i]) open++;
    }
  }
  if (from === 'open') return t.income * (open / total);
  // Mines and groves earn half rate from open ground and the rest from rock
  // or woods nearby: about a third of the circle being rock or woods is enough.
  return t.income * Math.min(1, (0.5 * open) / total + special / (total * 0.33));
}

/** Income for every building: fortresses earn a fixed trickle, resource buildings by their land. */
export function recomputeIncome(w: World) {
  const resource = w.buildings.filter((b) => !isDestroyed(b) && BUILDING_TYPES[b.type].kind === 'resource');
  for (const b of w.buildings) {
    const t = BUILDING_TYPES[b.type];
    if (t.kind === 'fortress') b.income = t.income;
    else if (t.kind !== 'resource') b.income = 0;
  }
  for (const b of resource) {
    const from = BUILDING_TYPES[b.type].incomeFrom ?? 'open';
    // Land is shared only with resource buildings that draw on the same kind.
    const rivals = resource.filter((o) => o !== b && (BUILDING_TYPES[o.type].incomeFrom ?? 'open') === from);
    b.income = landIncome(w, b.type, b.x, b.z, rivals, b);
  }
}

export function incomeOf(w: World, owner: number): number {
  return w.buildings.reduce((n, b) => n + (b.owner === owner && isComplete(b) && !isDestroyed(b) ? b.income : 0), 0);
}

export function destroyBuilding(w: World, b: Building) {
  b.destroyedTick = w.tick;
  b.hp = 0;
  b.queue = [];
  setFootprint(w, b, 0);
  recomputeIncome(w);
}

/** Trainable here, by this owner, right now? */
export function canTrain(w: World, b: Building, unit: UnitTypeId): boolean {
  if (UNIT_TYPES[unit].class === 'hero' && heroBusy(w, b.owner, unit)) return false;
  return isComplete(b) && !isDestroyed(b) && BUILDING_TYPES[b.type].trains.includes(unit) && b.queue.length < MAX_QUEUE && w.players[b.owner].resources >= UNIT_TYPES[unit].cost;
}

/** Each hero can only be on the field (or in training) once. */
export function heroBusy(w: World, owner: number, unit: UnitTypeId): boolean {
  return (
    w.battalions.some((x) => x.owner === owner && x.type === unit && x.deadTick < 0) ||
    w.buildings.some((x) => x.owner === owner && !isDestroyed(x) && x.queue.some((q) => q.unit === unit))
  );
}
