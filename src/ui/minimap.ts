import * as THREE from 'three';
import { BUILDING_TYPES, isDestroyed } from '../sim/buildings';
import { ROCK, WOODS, type GameMap } from '../sim/map';
import { UNIT_TYPES } from '../sim/units';
import { aliveCount, isDead, issue, type World } from '../sim/world';
import { canSee, EXPLORED, knows, VISIBLE } from '../sim/vision';
import { TEAM_COLORS } from '../render/army';
import type { RtsCamera } from '../render/camera';
import { kit } from './icons';

/** Canvas size on screen (the frame's opening) and its backing resolution. */
const CSS = 208, BACK = 416;

/**
 * The round minimap: terrain, buildings, battalions and the area the camera
 * can see. Left click moves the camera; right click sends the selection there.
 */
export class Minimap {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement;
  private last = 0;
  private fogCanvas = document.createElement('canvas');

  constructor(private world: World, private player: number, private rts: RtsCamera, getSelection: () => number[]) {
    this.el = document.createElement('div');
    this.el.id = 'minimap';
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = BACK;
    this.canvas.style.width = this.canvas.style.height = `${CSS}px`;
    const frame = document.createElement('img');
    frame.src = kit('hud-minimap-frame.svg');
    frame.alt = '';
    frame.draggable = false;
    this.el.append(this.canvas, frame);
    this.ctx = this.canvas.getContext('2d')!;
    this.base = this.paintTerrain(world.map);

    let dragging = false;
    const at = (e: MouseEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * world.map.size, z = ((e.clientY - r.top) / r.height) * world.map.size;
      return { x: Math.min(Math.max(x, 0), world.map.size), z: Math.min(Math.max(z, 0), world.map.size) };
    };
    this.canvas.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      const p = at(e);
      if (e.button === 0) {
        dragging = true;
        rts.lookAt(p.x, p.z);
      } else if (e.button === 2) {
        const ids = getSelection();
        if (ids.length) issue(world, { type: 'move', owner: player, battalions: ids, x: p.x, z: p.z });
      }
    });
    addEventListener('mousemove', (e) => dragging && rts.lookAt(at(e).x, at(e).z));
    addEventListener('mouseup', () => (dragging = false));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.body.appendChild(this.el);
  }

  /** The ground, shaded by height with woods and rock picked out, drawn once. */
  private paintTerrain(map: GameMap): HTMLCanvasElement {
    const s = map.size, W = s + 1;
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d')!;
    const img = g.createImageData(s, s);
    const h = (i: number, j: number) => map.heights[Math.min(s, j) * W + Math.min(s, i)];
    for (let j = 0; j < s; j++) {
      for (let i = 0; i < s; i++) {
        const k = j * s + i;
        const height = (h(i, j) + h(i + 1, j) + h(i, j + 1) + h(i + 1, j + 1)) / 4;
        // Light from the north-west: slopes facing it are brighter.
        const shade = Math.max(-0.35, Math.min(0.35, (h(i, j) - h(i + 1, j + 1)) * 0.12));
        let r: number, gr: number, b: number;
        if (map.ground[k] === WOODS) [r, gr, b] = [58, 94, 52];
        else if (map.ground[k] === ROCK) [r, gr, b] = [128, 122, 112];
        else {
          const t = Math.min(1, Math.max(0, (height - 3.5) / 7));
          [r, gr, b] = [96 + t * 80, 140 + t * 6 - t * 20, 74 + t * 24];
        }
        const f = 1 + shade;
        const o = k * 4;
        img.data[o] = Math.min(255, r * f);
        img.data[o + 1] = Math.min(255, gr * f);
        img.data[o + 2] = Math.min(255, b * f);
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  /** Black over what has never been seen; a haze over what is out of sight now. */
  private drawFog(g: CanvasRenderingContext2D) {
    const w = this.world;
    if (!w.fogEnabled) return;
    const n = w.map.size, c = this.fogCanvas;
    if (c.width !== n) c.width = c.height = n;
    const f = c.getContext('2d')!;
    const img = f.createImageData(n, n);
    const grid = w.fog[this.player];
    for (let i = 0; i < n * n; i++) {
      img.data[i * 4 + 3] = grid[i] === VISIBLE ? 0 : grid[i] === EXPLORED ? 120 : 236;
      img.data[i * 4] = 12;
      img.data[i * 4 + 1] = 9;
      img.data[i * 4 + 2] = 6;
    }
    f.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(c, 0, 0, BACK, BACK);
  }

  /** Where the camera's four screen corners land on the ground. */
  private frustum(): { x: number; z: number }[] {
    const cam = this.rts.camera;
    cam.updateMatrixWorld();
    const out: { x: number; z: number }[] = [];
    const y = this.rts.target.y;
    for (const [nx, ny] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const p = new THREE.Vector3(nx, ny, 0.5).unproject(cam).sub(cam.position);
      // Rays that never reach the ground (above the horizon) are cut off at a distance.
      const t = p.y < -0.01 ? Math.min((y - cam.position.y) / p.y, 160 / Math.hypot(p.x, p.z)) : 160 / Math.hypot(p.x, p.z);
      out.push({ x: cam.position.x + p.x * t, z: cam.position.z + p.z * t });
    }
    return out;
  }

  update(now: number) {
    if (now - this.last < 120) return;
    this.last = now;
    const w = this.world, s = w.map.size, k = BACK / s, g = this.ctx;
    g.clearRect(0, 0, BACK, BACK);
    g.save();
    g.beginPath();
    g.arc(BACK / 2, BACK / 2, BACK / 2, 0, Math.PI * 2);
    g.clip();
    g.imageSmoothingEnabled = true;
    g.drawImage(this.base, 0, 0, BACK, BACK);
    this.drawFog(g);

    for (const b of w.buildings) {
      if (isDestroyed(b) || !knows(w, this.player, b)) continue;
      const n = BUILDING_TYPES[b.type].size;
      g.fillStyle = TEAM_COLORS[b.owner % TEAM_COLORS.length];
      g.strokeStyle = '#2b1d12';
      g.lineWidth = 2;
      g.fillRect(b.i0 * k, b.j0 * k, n * k, n * k);
      g.strokeRect(b.i0 * k, b.j0 * k, n * k, n * k);
    }
    for (const b of w.battalions) {
      if (isDead(b) || aliveCount(b) === 0 || !canSee(w, this.player, b)) continue;
      const hero = UNIT_TYPES[b.type].class === 'hero';
      g.fillStyle = TEAM_COLORS[b.owner % TEAM_COLORS.length];
      g.strokeStyle = '#2b1d12';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(b.x * k, b.z * k, hero ? 6 : 4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    // The camera's view.
    const f = this.frustum();
    g.beginPath();
    f.forEach((p, i) => (i ? g.lineTo(p.x * k, p.z * k) : g.moveTo(p.x * k, p.z * k)));
    g.closePath();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.5;
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fill();
    g.restore();
  }
}
