import * as THREE from 'three';
import { heightAt } from '../sim/map';
import { BUILDING_TYPES, insideFootprint, isDestroyed, placementProblem, type Building, type BuildingTypeId, type PlacementProblem } from '../sim/buildings';
import { UNIT_TYPES } from '../sim/units';
import { canSee, exploredAt } from '../sim/vision';
import { isDead, issue, type Battalion, type World } from '../sim/world';

const PROBLEM_TEXT: Record<Exclude<PlacementProblem, null>, string> = {
  blocked: "Can't build there",
  occupied: 'Something is in the way',
  'too-far': 'Too far from your buildings',
  'too-steep': 'The ground is too steep',
  cost: 'Not enough resources',
  'not-allowed': "You can't build that",
};

const DRAG_PX = 6;
const FACING_DRAG = 1.5; // world units of right-drag before it sets facing

/**
 * Mouse controls:
 * - Left click / drag: select battalions (Shift adds).
 * - Right click: move, or attack the enemy battalion under the cursor.
 * - Right drag: move and face the drag direction.
 * - Click a building to select it; right click with it selected sets its rally point.
 * - While placing a building: left click places it (Shift places another), right click cancels.
 */
export class Input {
  readonly selected = new Set<number>();
  /** Battalion under the mouse cursor, if any. */
  hovered: number | null = null;
  /** Selected building (yours or an enemy's), if any. Exclusive with battalions. */
  selectedBuilding: number | null = null;
  hoveredBuilding: number | null = null;
  /** Building type being placed, if any. */
  placing: BuildingTypeId | null = null;
  /** Spell being aimed, if any. */
  casting: { id: string; radius: number } | null = null;
  onAim: (x: number | null, z: number, radius: number) => void = () => {};
  onGhost: (type: BuildingTypeId | null, x: number, z: number, ok: boolean) => void = () => {};
  onNotice: (text: string) => void = () => {};
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private boxEl: HTMLDivElement;
  private leftDown: { x: number; y: number } | null = null;
  private rightDown: { x: number; z: number; enemy: Battalion | null; enemyBuilding: Building | null } | null = null;
  private arrow: THREE.ArrowHelper;
  private markers: { mesh: THREE.Mesh; born: number }[] = [];
  onChange = () => {};

  constructor(
    private world: World,
    private player: number,
    private camera: THREE.PerspectiveCamera,
    private terrain: THREE.Mesh,
    private scene: THREE.Scene,
    private dom: HTMLElement,
  ) {
    this.boxEl = document.createElement('div');
    this.boxEl.className = 'select-box';
    document.body.appendChild(this.boxEl);
    this.arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0xffd66b, 1.2, 0.9);
    this.arrow.visible = false;
    scene.add(this.arrow);

    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('mousedown', (e) => this.down(e));
    addEventListener('mousemove', (e) => this.move(e));
    addEventListener('mouseup', (e) => this.up(e));
    addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        this.selectAll();
      }
      // 1-3: the selected hero's abilities.
      if (['1', '2', '3'].includes(e.key) && !e.metaKey && !e.ctrlKey) {
        const hero = this.world.battalions.find((b) => this.selected.has(b.id) && UNIT_TYPES[b.type].class === 'hero');
        if (hero) issue(this.world, { type: 'ability', owner: this.player, battalion: hero.id, index: Number(e.key) - 1 });
      }
      if (e.key === 'Escape') {
        if (this.casting) this.startCasting(null);
        else if (this.placing) this.startPlacing(null);
        else {
          this.selectedBuilding = null;
          this.setSelection([]);
        }
      }
      if (e.key.toLowerCase() === 'h' && this.selected.size) {
        issue(this.world, { type: 'stop', owner: this.player, battalions: [...this.selected] });
      }
    });
  }

  /** Point on the terrain under a screen position. */
  groundAt(clientX: number, clientY: number): { x: number; z: number } | null {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.intersectObject(this.terrain, false)[0];
    return hit ? { x: hit.point.x, z: hit.point.z } : null;
  }

  /** Nearest battalion under a screen position, optionally filtered. */
  pickBattalion(cx: number, cy: number, filter: (b: Battalion) => boolean): Battalion | null {
    let best: Battalion | null = null, bestD = 22;
    for (const b of this.world.battalions) {
      if (isDead(b) || !filter(b) || !canSee(this.world, this.player, b)) continue;
      for (const s of b.soldiers) {
        if (!s.alive) continue;
        const p = this.screenOf(s.x, s.z);
        const d = Math.hypot(p.x - cx, p.y - cy);
        if (p.visible && d < bestD) {
          bestD = d;
          best = b;
        }
      }
    }
    return best;
  }

  /** Drop selected battalions that no longer exist or have been wiped out. */
  prune() {
    let changed = false;
    const sb = this.world.buildings.find((b) => b.id === this.selectedBuilding);
    if (this.selectedBuilding !== null && (!sb || isDestroyed(sb))) {
      this.selectedBuilding = null;
      changed = true;
    }
    for (const id of this.selected) {
      const b = this.world.battalions.find((x) => x.id === id);
      if (!b || isDead(b)) {
        this.selected.delete(id);
        changed = true;
      }
    }
    if (changed) this.onChange();
  }

  /** Building under a screen position. */
  pickBuilding(cx: number, cy: number): Building | null {
    const g = this.groundAt(cx, cy);
    if (!g) return null;
    return this.world.buildings.find((b) => !isDestroyed(b) && insideFootprint(b, g.x, g.z, 0.3) && (b.owner === this.player || exploredAt(this.world, this.player, b.x, b.z))) ?? null;
  }

  selectBuilding(id: number | null) {
    this.selected.clear();
    this.selectedBuilding = id;
    this.onChange();
  }

  /** Start (or with null, stop) placing a building. */
  startPlacing(type: BuildingTypeId | null) {
    if (type) this.startCasting(null);
    this.placing = type;
    if (!type) this.onGhost(null, 0, 0, false);
  }

  /** Start (or with null, stop) aiming a spell. */
  startCasting(spell: { id: string; radius: number } | null) {
    if (spell) this.startPlacing(null);
    this.casting = spell;
    if (!spell) this.onAim(null, 0, 0);
  }

  setSelection(ids: number[], add = false) {
    if (ids.length || !add) this.selectedBuilding = null;
    if (!add) this.selected.clear();
    for (const id of ids) this.selected.add(id);
    this.onChange();
  }

  selectAll() {
    this.setSelection(this.world.battalions.filter((b) => b.owner === this.player && !isDead(b)).map((b) => b.id));
  }

  /** Order the current selection to move. */
  order(x: number, z: number, facing?: number) {
    if (!this.selected.size) return;
    issue(this.world, { type: 'move', owner: this.player, battalions: [...this.selected], x, z, facing });
    this.marker(x, z);
  }

  private down(e: MouseEvent) {
    if (this.casting) {
      if (e.button === 2) this.startCasting(null);
      if (e.button === 0) {
        const g = this.groundAt(e.clientX, e.clientY);
        if (g) {
          issue(this.world, { type: 'spell', owner: this.player, spell: this.casting.id, x: g.x, z: g.z });
          this.startCasting(null);
        }
      }
      return;
    }
    if (this.placing) {
      if (e.button === 2) this.startPlacing(null);
      if (e.button === 0) this.place(e.clientX, e.clientY, e.shiftKey);
      return;
    }
    if (e.button === 0) this.leftDown = { x: e.clientX, y: e.clientY };
    if (e.button === 2) {
      const g = this.groundAt(e.clientX, e.clientY);
      if (!g) return;
      // A selected building of ours: set its rally point.
      const own = this.world.buildings.find((b) => b.id === this.selectedBuilding && b.owner === this.player);
      if (own && !this.selected.size) {
        if (BUILDING_TYPES[own.type].trains.length) {
          issue(this.world, { type: 'rally', owner: this.player, building: own.id, x: g.x, z: g.z });
          this.marker(g.x, g.z);
        }
        return;
      }
      const enemy = this.pickBattalion(e.clientX, e.clientY, (b) => b.owner !== this.player);
      const bld = this.pickBuilding(e.clientX, e.clientY);
      const enemyBuilding = bld && bld.owner !== this.player ? bld : null;
      if (this.selected.size) this.rightDown = { ...g, enemy, enemyBuilding };
    }
  }

  private place(cx: number, cy: number, keep: boolean) {
    const g = this.groundAt(cx, cy);
    if (!g || !this.placing) return;
    const problem = placementProblem(this.world, this.player, this.placing, g.x, g.z);
    if (problem) {
      this.onNotice(PROBLEM_TEXT[problem]);
      return;
    }
    issue(this.world, { type: 'build', owner: this.player, building: this.placing, x: g.x, z: g.z });
    if (!keep) this.startPlacing(null);
  }

  private move(e: MouseEvent) {
    // Crosshair over enemies when there is something to send at them.
    if (e.target === this.dom) {
      const under = this.pickBattalion(e.clientX, e.clientY, () => true);
      const bld = under ? null : this.pickBuilding(e.clientX, e.clientY);
      this.hovered = under?.id ?? null;
      this.hoveredBuilding = bld?.id ?? null;
      const hostile = (under && under.owner !== this.player) || (bld && bld.owner !== this.player);
      this.dom.style.cursor = hostile && this.selected.size ? 'crosshair' : 'default';
      if (this.casting) {
        const g = this.groundAt(e.clientX, e.clientY);
        if (g) this.onAim(g.x, g.z, this.casting.radius);
      }
      if (this.placing) {
        const g = this.groundAt(e.clientX, e.clientY);
        if (g) this.onGhost(this.placing, g.x, g.z, placementProblem(this.world, this.player, this.placing, g.x, g.z) === null);
      }
    }
    if (this.leftDown) {
      const x0 = Math.min(this.leftDown.x, e.clientX), y0 = Math.min(this.leftDown.y, e.clientY);
      const w = Math.abs(e.clientX - this.leftDown.x), h = Math.abs(e.clientY - this.leftDown.y);
      const show = w > DRAG_PX || h > DRAG_PX;
      this.boxEl.style.display = show ? 'block' : 'none';
      Object.assign(this.boxEl.style, { left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` });
    }
    if (this.rightDown) {
      const g = this.groundAt(e.clientX, e.clientY);
      if (!g) return;
      const dx = g.x - this.rightDown.x, dz = g.z - this.rightDown.z;
      const len = Math.hypot(dx, dz);
      this.arrow.visible = len > FACING_DRAG;
      if (this.arrow.visible) {
        const y = heightAt(this.world.map, this.rightDown.x, this.rightDown.z) + 0.6;
        this.arrow.position.set(this.rightDown.x, y, this.rightDown.z);
        this.arrow.setDirection(new THREE.Vector3(dx / len, 0, dz / len));
        this.arrow.setLength(Math.max(len, 2.5), 1.2, 0.9);
      }
    }
  }

  private up(e: MouseEvent) {
    if (e.button === 0 && this.leftDown) {
      const start = this.leftDown;
      this.leftDown = null;
      this.boxEl.style.display = 'none';
      const dragged = Math.abs(e.clientX - start.x) > DRAG_PX || Math.abs(e.clientY - start.y) > DRAG_PX;
      if (dragged) this.boxSelect(start.x, start.y, e.clientX, e.clientY, e.shiftKey);
      else this.clickSelect(e.clientX, e.clientY, e.shiftKey);
    }
    if (e.button === 2 && this.rightDown) {
      const start = this.rightDown;
      this.rightDown = null;
      this.arrow.visible = false;
      const g = this.groundAt(e.clientX, e.clientY);
      const dragged = !!g && Math.hypot(g.x - start.x, g.z - start.z) > FACING_DRAG;
      if (start.enemy && !dragged) {
        issue(this.world, { type: 'attack', owner: this.player, battalions: [...this.selected], target: start.enemy.id });
        this.marker(start.enemy.x, start.enemy.z, '#ff6a4d');
        return;
      }
      if (start.enemyBuilding && !dragged) {
        issue(this.world, { type: 'attack', owner: this.player, battalions: [...this.selected], target: start.enemyBuilding.id });
        this.marker(start.x, start.z, '#ff6a4d');
        return;
      }
      const facing = dragged ? Math.atan2(g!.z - start.z, g!.x - start.x) : undefined;
      this.order(start.x, start.z, facing);
    }
  }

  private screenOf(x: number, z: number): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, heightAt(this.world.map, x, z) + 0.8, z).project(this.camera);
    const r = this.dom.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, visible: v.z < 1 };
  }

  private boxSelect(x0: number, y0: number, x1: number, y1: number, add: boolean) {
    const [l, rr] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [t, bb] = [Math.min(y0, y1), Math.max(y0, y1)];
    const ids = this.world.battalions
      .filter((b) => b.owner === this.player && !isDead(b))
      .filter((b) =>
        b.soldiers.some((s) => {
          if (!s.alive) return false;
          const p = this.screenOf(s.x, s.z);
          return p.visible && p.x >= l && p.x <= rr && p.y >= t && p.y <= bb;
        }),
      )
      .map((b) => b.id);
    this.setSelection(ids, add);
  }

  private clickSelect(cx: number, cy: number, add: boolean) {
    const b = this.pickBattalion(cx, cy, (x) => x.owner === this.player);
    if (!b) {
      const bld = this.pickBuilding(cx, cy);
      if (bld) this.selectBuilding(bld.id);
      else if (!add) this.setSelection([]);
      return;
    }
    if (add && this.selected.has(b.id)) {
      this.selected.delete(b.id);
      this.onChange();
    } else this.setSelection([b.id], add);
  }

  private marker(x: number, z: number, color = '#ffd66b') {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.9, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
    );
    mesh.position.set(x, heightAt(this.world.map, x, z) + 0.1, z);
    this.scene.add(mesh);
    this.markers.push({ mesh, born: performance.now() });
  }

  /** Fade out move markers. */
  update() {
    const now = performance.now();
    this.markers = this.markers.filter((m) => {
      const t = (now - m.born) / 700;
      if (t >= 1) {
        this.scene.remove(m.mesh);
        m.mesh.geometry.dispose();
        (m.mesh.material as THREE.Material).dispose();
        return false;
      }
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      m.mesh.scale.setScalar(1 + t * 0.8);
      return true;
    });
  }
}
