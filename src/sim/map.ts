import { Rng } from './rng';

export type ObstacleKind = 'tree' | 'rock';

export interface Obstacle {
  kind: ObstacleKind;
  x: number;
  z: number;
  scale: number;
  rot: number;
}

/**
 * The battlefield. World units: 1 unit = 1 grid cell. x runs east, z runs south.
 * Cell (i, j) covers [i, i+1] x [j, j+1].
 */
export const OPEN = 0, WOODS = 1, ROCK = 2;

export interface GameMap {
  size: number;
  /** Vertex heights, (size+1) x (size+1). */
  heights: Float32Array;
  /** 1 if the cell is impassable (cliff, rock, tree). size x size. */
  blocked: Uint8Array;
  /** What each cell is: open ground, woods, or rock (cliffs and boulders). Buildings don't change it. */
  ground: Uint8Array;
  obstacles: Obstacle[];
  /** Areas kept clear for each side's starting army. */
  spawns: { x: number; z: number }[];
}

function lattice(rng: Rng, n: number): Float32Array {
  const a = new Float32Array((n + 1) * (n + 1));
  for (let i = 0; i < a.length; i++) a[i] = rng.next();
  return a;
}

/** Smooth value noise sampled from a seeded lattice. */
function makeNoise(rng: Rng, cells: number) {
  const g = lattice(rng, cells);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    // u, v in [0, 1]
    const x = Math.min(u * cells, cells - 1e-6);
    const y = Math.min(v * cells, cells - 1e-6);
    const i = Math.floor(x), j = Math.floor(y);
    const fx = smooth(x - i), fy = smooth(y - j);
    const w = cells + 1;
    const a = g[j * w + i], b = g[j * w + i + 1];
    const c = g[(j + 1) * w + i], d = g[(j + 1) * w + i + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

export interface MapOptions {
  /** Flat, empty arena with only the border walls. For tests. */
  flat?: boolean;
}

export function generateMap(seed: number, size = 128, opts: MapOptions = {}): GameMap {
  const rng = new Rng(seed);
  const n1 = makeNoise(rng, 4);
  const n2 = makeNoise(rng, 9);
  const n3 = makeNoise(rng, 20);
  const forest = makeNoise(rng, 7);

  const spawns = [
    { x: size * 0.2, z: size * 0.5 },
    { x: size * 0.8, z: size * 0.5 },
  ];
  // Each side's base and deployment area: from behind the fortress to in
  // front of the army, and wide enough for the cavalry on the wings.
  const inBase = (x: number, z: number) =>
    spawns.some((s) => {
      const fwd = (x - s.x) * (s.x < size / 2 ? 1 : -1);
      return fwd > -16 && fwd < 22 && Math.abs(z - s.z) < 27;
    });

  const W = size + 1;
  const heights = new Float32Array(W * W);
  for (let j = 0; j <= size; j++) {
    for (let i = 0; i <= size; i++) {
      const u = i / size, v = j / size;
      let h = opts.flat ? 3.5 : n1(u, v) * 9 + n2(u, v) * 3.5 + n3(u, v) * 0.8;
      // Flatten the spawn plains and the central field.
      let flat = 0;
      for (const s of spawns) flat = Math.max(flat, 1 - Math.hypot(s.x - i, s.z - j) / 22);
      flat = Math.max(flat, 1 - Math.abs(j - size / 2) / 18);
      flat = Math.min(1, Math.max(0, flat));
      h = h * (1 - 0.6 * flat) + 3.5 * 0.6 * flat;
      // Level ground for each side's fortress, behind its spawn.
      for (const s of spawns) {
        const fx = s.x + (s.x < size / 2 ? -8 : 8);
        const d = Math.hypot(fx - i, s.z - j);
        const t = Math.min(1, Math.max(0, (16 - d) / 8));
        h = h * (1 - t) + 3.5 * t;
      }
      // Raise the rim so the map reads as a valley.
      const edge = Math.min(i, j, size - i, size - j) / size;
      if (edge < 0.08) h += (0.08 - edge) * 90;
      heights[j * W + i] = h;
    }
  }

  const blocked = new Uint8Array(size * size);
  const ground = new Uint8Array(size * size);
  const obstacles: Obstacle[] = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const hs = [heights[j * W + i], heights[j * W + i + 1], heights[(j + 1) * W + i], heights[(j + 1) * W + i + 1]];
      const slope = Math.max(...hs) - Math.min(...hs);
      const cx = i + 0.5, cz = j + 0.5;
      const edge = Math.min(i, j, size - 1 - i, size - 1 - j);
      if (edge < 2 || slope > 1.6) {
        blocked[j * size + i] = 1;
        ground[j * size + i] = ROCK;
        continue;
      }
      // Keep the spawns and a road between them clear of trees and rocks.
      if (opts.flat || inBase(cx, cz) || Math.abs(cz - size / 2) < 3) continue;
      const f = forest(i / size, j / size);
      if (f > 0.66 && rng.next() < 0.55) {
        blocked[j * size + i] = 1;
        ground[j * size + i] = WOODS;
        obstacles.push({ kind: 'tree', x: cx + rng.range(-0.2, 0.2), z: cz + rng.range(-0.2, 0.2), scale: rng.range(0.8, 1.3), rot: rng.range(0, Math.PI * 2) });
      } else if (slope > 1.0 && rng.next() < 0.25) {
        blocked[j * size + i] = 1;
        ground[j * size + i] = ROCK;
        obstacles.push({ kind: 'rock', x: cx, z: cz, scale: rng.range(0.6, 1.1), rot: rng.range(0, Math.PI * 2) });
      } else if (rng.next() < 0.004) {
        // Lone rocks scattered on open ground.
        blocked[j * size + i] = 1;
        ground[j * size + i] = ROCK;
        obstacles.push({ kind: 'rock', x: cx, z: cz, scale: rng.range(0.5, 0.9), rot: rng.range(0, Math.PI * 2) });
      }
    }
  }
  // Every base gets the same resources close by, so any faction can start
  // anywhere: a wood on one flank (for elven groves) and an outcrop of rock
  // on the other (for dwarven mines).
  if (!opts.flat) {
    for (const sp of spawns) {
      const back = sp.x < size / 2 ? -1 : 1;
      const patches: [number, number, 'tree' | 'rock'][] = [
        [sp.x + back * 4, sp.z + 31, 'tree'],
        [sp.x + back * 4, sp.z - 31, 'rock'],
      ];
      for (const [px, pz, kind] of patches) {
        for (let j = Math.floor(pz - 7); j <= pz + 7; j++) {
          for (let i = Math.floor(px - 9); i <= px + 9; i++) {
            if (i < 3 || j < 3 || i >= size - 3 || j >= size - 3) continue;
            const d = Math.hypot((i + 0.5 - px) / 9, (j + 0.5 - pz) / 7);
            if (d > 1 || blocked[j * size + i] || rng.next() > 0.85 - d * 0.3) continue;
            blocked[j * size + i] = 1;
            ground[j * size + i] = kind === 'tree' ? WOODS : ROCK;
            obstacles.push({ kind, x: i + 0.5 + rng.range(-0.2, 0.2), z: j + 0.5 + rng.range(-0.2, 0.2), scale: kind === 'tree' ? rng.range(0.8, 1.3) : rng.range(0.7, 1.2), rot: rng.range(0, Math.PI * 2) });
          }
        }
      }
    }
  }
  return { size, heights, blocked, ground, obstacles, spawns };
}

/** Bilinear terrain height at a world position. */
export function heightAt(map: GameMap, x: number, z: number): number {
  const s = map.size, W = s + 1;
  const cx = Math.min(Math.max(x, 0), s - 1e-6);
  const cz = Math.min(Math.max(z, 0), s - 1e-6);
  const i = Math.floor(cx), j = Math.floor(cz);
  const fx = cx - i, fz = cz - j;
  const a = map.heights[j * W + i], b = map.heights[j * W + i + 1];
  const c = map.heights[(j + 1) * W + i], d = map.heights[(j + 1) * W + i + 1];
  return a * (1 - fx) * (1 - fz) + b * fx * (1 - fz) + c * (1 - fx) * fz + d * fx * fz;
}

export function isBlocked(map: GameMap, x: number, z: number): boolean {
  const i = Math.floor(x), j = Math.floor(z);
  if (i < 0 || j < 0 || i >= map.size || j >= map.size) return true;
  return map.blocked[j * map.size + i] === 1;
}
