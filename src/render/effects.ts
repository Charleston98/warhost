import * as THREE from 'three';
import type { Effect } from '../sim/heroes';
import { heightAt } from '../sim/map';
import { TICK_RATE, type World } from '../sim/world';

const COLORS: Record<Effect['kind'], string> = {
  rally: '#ffd66b',
  warcry: '#ff5a3c',
  guard: '#7fb4ff',
  frenzy: '#ff7a2e',
  cleave: '#ffffff',
  heal: '#7dff9a',
  volley: '#ffcf80',
  inspire: '#ffe9a6',
  terror: '#b26bff',
  summon: '#e8c877',
};

const LIFE = TICK_RATE * 1.2;

/** Expanding rings where abilities and spells land. */
export class EffectsView {
  readonly group = new THREE.Group();
  private rings = new Map<Effect, THREE.Mesh>();
  private geo = new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2);

  update(w: World, alpha: number, shown: (e: Effect) => boolean = () => true) {
    const now = w.tick - 1 + alpha;
    const live = new Set<Effect>();
    for (const e of w.effects) {
      const t = (now - e.tick) / LIFE;
      if (t < 0 || t > 1 || !shown(e)) continue;
      live.add(e);
      let m = this.rings.get(e);
      if (!m) {
        m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: COLORS[e.kind], transparent: true, depthWrite: false, side: THREE.DoubleSide }));
        m.renderOrder = 3;
        this.rings.set(e, m);
        this.group.add(m);
      }
      const r = e.radius * (0.25 + 0.75 * Math.sqrt(t));
      m.position.set(e.x, heightAt(w.map, e.x, e.z) + 0.3, e.z);
      m.scale.set(r, 1, r);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t);
    }
    for (const [e, m] of this.rings) {
      if (live.has(e)) continue;
      this.group.remove(m);
      (m.material as THREE.Material).dispose();
      this.rings.delete(e);
    }
  }

  /** A circle showing where a spell will land, while aiming. */
  private aim = (() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e8c877', transparent: true, opacity: 0.9, depthTest: false }));
    m.renderOrder = 6;
    m.visible = false;
    this.group.add(m);
    return m;
  })();

  showAim(w: World | null, x = 0, z = 0, radius = 0) {
    this.aim.visible = !!w;
    if (!w) return;
    this.aim.position.set(x, heightAt(w.map, x, z) + 0.3, z);
    this.aim.scale.set(radius, 1, radius);
  }
}
