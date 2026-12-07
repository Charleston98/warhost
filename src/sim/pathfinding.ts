import type { GameMap } from './map';

export interface Point {
  x: number;
  z: number;
}

/**
 * Grid A* for battalions. Battalions are wider than one cell, so obstacles are
 * inflated by a clearance radius before searching; this keeps formations from
 * hugging tree lines.
 */
export class Pathfinder {
  readonly size: number;
  /** 1 = passable for a battalion leader. */
  readonly open: Uint8Array;
  private g: Float32Array;
  private parent: Int32Array;
  private seen: Uint32Array;
  private closed: Uint32Array;
  private stamp = 0;
  private heap: Int32Array;
  private heapF: Float32Array;
  private heapLen = 0;

  constructor(private map: GameMap, private clearance = 1) {
    const s = (this.size = map.size);
    this.open = new Uint8Array(s * s);
    this.refresh(0, 0, s - 1, s - 1);
    this.g = new Float32Array(s * s);
    this.parent = new Int32Array(s * s);
    this.seen = new Uint32Array(s * s);
    this.closed = new Uint32Array(s * s);
    this.heap = new Int32Array(s * s * 8);
    this.heapF = new Float32Array(s * s * 8);
  }

  /** Recompute passability for cells in a rectangle (after a building goes up or comes down). */
  refresh(i0: number, j0: number, i1: number, j1: number) {
    const s = this.size, c = this.clearance, map = this.map;
    const a0 = Math.max(0, i0 - c), a1 = Math.min(s - 1, i1 + c);
    const b0 = Math.max(0, j0 - c), b1 = Math.min(s - 1, j1 + c);
    for (let j = b0; j <= b1; j++) {
      for (let i = a0; i <= a1; i++) {
        let ok = 1;
        for (let dj = -c; dj <= c && ok; dj++) {
          for (let di = -c; di <= c; di++) {
            const a = i + di, b = j + dj;
            if (a < 0 || b < 0 || a >= s || b >= s || map.blocked[b * s + a]) {
              ok = 0;
              break;
            }
          }
        }
        this.open[j * s + i] = ok;
      }
    }
  }

  passable(x: number, z: number): boolean {
    const i = Math.floor(x), j = Math.floor(z);
    if (i < 0 || j < 0 || i >= this.size || j >= this.size) return false;
    return this.open[j * this.size + i] === 1;
  }

  /** Nearest passable cell centre to a point (breadth-first ring search). */
  nearestPassable(p: Point, maxRadius = 40): Point | null {
    const ci = Math.floor(p.x), cj = Math.floor(p.z);
    if (this.passable(p.x, p.z)) return p;
    for (let r = 1; r <= maxRadius; r++) {
      let best: Point | null = null;
      let bestD = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= this.size || j >= this.size || !this.open[j * this.size + i]) continue;
          const d = di * di + dj * dj;
          if (d < bestD) {
            bestD = d;
            best = { x: i + 0.5, z: j + 0.5 };
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /**
   * True if something of the given half-width can walk in a straight line
   * between two points. Three parallel rays stop the line squeezing through
   * the diagonal gap between two touching obstacles.
   */
  lineOfSight(a: Point, b: Point, halfWidth = 0.3): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const steps = Math.ceil(len / 0.25);
    const nx = len ? (-dz / len) * halfWidth : 0, nz = len ? (dx / len) * halfWidth : 0;
    for (let k = 0; k <= steps; k++) {
      const t = steps === 0 ? 0 : k / steps;
      const x = a.x + dx * t, z = a.z + dz * t;
      if (!this.passable(x, z) || !this.passable(x + nx, z + nz) || !this.passable(x - nx, z - nz)) return false;
    }
    return true;
  }

  /**
   * Path from start to goal as world waypoints (excluding start). If the goal
   * is blocked, walks to the nearest reachable spot instead. Returns null if
   * nothing is reachable.
   */
  find(start: Point, goal: Point): Point[] | null {
    const s = this.size;
    const from = this.nearestPassable(start);
    const to = this.nearestPassable(goal);
    if (!from || !to) return null;
    if (this.lineOfSight(from, to)) return from === start ? [to] : [from, to];

    const si = Math.floor(from.x), sj = Math.floor(from.z);
    const gi = Math.floor(to.x), gj = Math.floor(to.z);
    const startIdx = sj * s + si, goalIdx = gj * s + gi;

    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.stamp = 1;
    }
    const stamp = this.stamp;
    this.heapLen = 0;
    const h = (i: number, j: number) => {
      const dx = Math.abs(i - gi), dz = Math.abs(j - gj);
      return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz);
    };

    this.g[startIdx] = 0;
    this.parent[startIdx] = -1;
    this.seen[startIdx] = stamp;
    this.push(startIdx, h(si, sj));

    let found = false;
    let bestIdx = startIdx, bestH = h(si, sj);
    while (this.heapLen > 0) {
      const cur = this.pop();
      if (this.closed[cur] === stamp) continue;
      this.closed[cur] = stamp;
      if (cur === goalIdx) {
        found = true;
        break;
      }
      const ci = cur % s, cj = (cur - ci) / s;
      const hc = h(ci, cj);
      if (hc < bestH) {
        bestH = hc;
        bestIdx = cur;
      }
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= s || nj >= s) continue;
          const n = nj * s + ni;
          if (!this.open[n] || this.closed[n] === stamp) continue;
          // No cutting corners past blocked cells.
          if (di && dj && (!this.open[cj * s + ni] || !this.open[nj * s + ci])) continue;
          const ng = this.g[cur] + (di && dj ? Math.SQRT2 : 1);
          if (this.seen[n] !== stamp || ng < this.g[n]) {
            this.seen[n] = stamp;
            this.g[n] = ng;
            this.parent[n] = cur;
            this.push(n, ng + h(ni, nj));
          }
        }
      }
    }

    // If the goal is in a separate region, go as close as we can get.
    let idx = found ? goalIdx : bestIdx;
    const cells: Point[] = [];
    while (idx !== -1) {
      const i = idx % s;
      cells.push({ x: i + 0.5, z: (idx - i) / s + 0.5 });
      idx = this.parent[idx];
    }
    cells.reverse();
    const out = this.smooth(from, cells);
    if (found) {
      // End on the exact goal point. Skip the goal cell's centre if the goal is in clear view.
      const before = out.length > 1 ? out[out.length - 2] : from;
      if (this.lineOfSight(before, to)) out[out.length - 1] = to;
      else out.push(to);
    }
    return out;
  }

  /** String-pulling: drop waypoints that can be skipped in a straight line. */
  private smooth(from: Point, cells: Point[]): Point[] {
    const out: Point[] = [];
    let anchor = from;
    let k = 0;
    // An off-centre start may not see the next cell; step to its own cell centre first.
    if (cells.length > 1 && !this.lineOfSight(from, cells[1])) {
      out.push(cells[0]);
      anchor = cells[0];
    }
    while (k < cells.length - 1) {
      let far = k + 1;
      while (far + 1 < cells.length && this.lineOfSight(anchor, cells[far + 1])) far++;
      out.push(cells[far]);
      anchor = cells[far];
      k = far;
    }
    if (out.length === 0) out.push(cells[cells.length - 1]);
    return out;
  }

  private push(idx: number, f: number) {
    let i = this.heapLen++;
    this.heap[i] = idx;
    this.heapF[i] = f;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heapF[p] <= this.heapF[i]) break;
      this.swap(i, p);
      i = p;
    }
  }

  private pop(): number {
    const top = this.heap[0];
    const last = --this.heapLen;
    this.heap[0] = this.heap[last];
    this.heapF[0] = this.heapF[last];
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < this.heapLen && this.heapF[l] < this.heapF[m]) m = l;
      if (r < this.heapLen && this.heapF[r] < this.heapF[m]) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }

  private swap(a: number, b: number) {
    const t = this.heap[a];
    this.heap[a] = this.heap[b];
    this.heap[b] = t;
    const f = this.heapF[a];
    this.heapF[a] = this.heapF[b];
    this.heapF[b] = f;
  }
}
