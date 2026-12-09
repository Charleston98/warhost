import { BUILDING_TYPES, isComplete, isDestroyed, type Building } from './buildings';
import { UNIT_TYPES } from './units';
import { aliveCount, isDead, type Battalion, type World } from './world';

/** Cell states in a player's fog grid. */
export const UNSEEN = 0, EXPLORED = 1, VISIBLE = 2;

/** Vision is recomputed this often (5 times a second). */
export const FOG_PERIOD = 4;

/**
 * Recompute what each player can see. Every battalion and building lights a
 * circle of its own radius. Cells that were seen before stay EXPLORED (known
 * terrain and last-seen buildings) when no longer in sight.
 */
export function updateVision(w: World) {
  const s = w.map.size;
  const owners = new Set<number>();
  for (const b of w.battalions) owners.add(b.owner);
  for (const b of w.buildings) owners.add(b.owner);
  for (const owner of owners) {
    const grid = w.fog[owner];
    for (let i = 0; i < grid.length; i++) if (grid[i] === VISIBLE) grid[i] = EXPLORED;
    for (const b of w.battalions) {
      if (b.owner === owner && !isDead(b) && aliveCount(b) > 0) reveal(grid, s, b.x, b.z, UNIT_TYPES[b.type].sight);
    }
    for (const b of w.buildings) {
      if (b.owner !== owner || isDestroyed(b)) continue;
      const r = BUILDING_TYPES[b.type].sight * (isComplete(b) ? 1 : 0.5);
      reveal(grid, s, b.x, b.z, r);
    }
  }
}

function reveal(grid: Uint8Array, size: number, x: number, z: number, r: number) {
  const i0 = Math.max(0, Math.floor(x - r)), i1 = Math.min(size - 1, Math.ceil(x + r));
  const j0 = Math.max(0, Math.floor(z - r)), j1 = Math.min(size - 1, Math.ceil(z + r));
  const r2 = r * r;
  for (let j = j0; j <= j1; j++) {
    const dz = j + 0.5 - z;
    for (let i = i0; i <= i1; i++) {
      const dx = i + 0.5 - x;
      if (dx * dx + dz * dz <= r2) grid[j * size + i] = VISIBLE;
    }
  }
}

function cell(w: World, x: number, z: number): number {
  const s = w.map.size;
  const i = Math.floor(x), j = Math.floor(z);
  return i < 0 || j < 0 || i >= s || j >= s ? UNSEEN : j * s + i;
}

/** Can this player see the point right now? (Always, when fog is off.) */
export function visibleAt(w: World, owner: number, x: number, z: number): boolean {
  if (!w.fogEnabled) return true;
  const c = cell(w, x, z);
  return w.fog[owner][c] === VISIBLE;
}

/** Has this player ever seen the point? */
export function exploredAt(w: World, owner: number, x: number, z: number): boolean {
  if (!w.fogEnabled) return true;
  return w.fog[owner][cell(w, x, z)] >= EXPLORED;
}

/** Is the battalion in sight? (A player's own battalions always are.) */
export function canSee(w: World, owner: number, b: Battalion): boolean {
  if (!w.fogEnabled || b.owner === owner) return true;
  if (visibleAt(w, owner, b.x, b.z)) return true;
  // The banner may be in the dark while the soldiers are not.
  return b.soldiers.some((s) => s.alive && visibleAt(w, owner, s.x, s.z));
}

/** Enemy buildings are remembered once seen, so they count as known when explored. */
export function knows(w: World, owner: number, b: Building): boolean {
  return b.owner === owner || exploredAt(w, owner, b.x, b.z);
}
