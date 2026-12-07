import data from '../data/buildings.json';
import { heightAt } from './map';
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
  /** New buildings may be placed within this distance of this one's centre. */
  buildRadius: number;
  trains: UnitTypeId[];
  builds: BuildingTypeId[];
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

export type Faction = 'humans' | 'orcs';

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

/**
 * Income for every building. A resource building earns its full rate only
 * with open land all around it; land is shared with neighbouring resource
 * buildings (each point goes to the nearest one).
 */
export function recomputeIncome(w: World) {
  const resource = w.buildings.filter((b) => !isDestroyed(b) && BUILDING_TYPES[b.type].kind === 'resource');
  for (const b of w.buildings) {
    const t = BUILDING_TYPES[b.type];
    if (t.kind === 'fortress') b.income = t.income;
    else if (t.kind !== 'resource') b.income = 0;
  }
  const s = w.map.size;
  for (const b of resource) {
    const t = BUILDING_TYPES[b.type];
    const r = t.incomeRadius!;
    let total = 0, mine = 0;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r) continue;
        total++;
        const x = b.x + dx, z = b.z + dz;
        if (insideFootprint(b, x, z, 0.01)) {
          mine++; // its own fields
          continue;
        }
        const i = Math.floor(x), j = Math.floor(z);
        if (i < 0 || j < 0 || i >= s || j >= s || w.map.blocked[j * s + i]) continue;
        const d = Math.hypot(dx, dz);
        if (resource.some((o) => o !== b && Math.hypot(o.x - x, o.z - z) < d)) continue;
        mine++;
      }
    }
    b.income = t.income * (mine / total);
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
