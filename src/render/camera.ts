import * as THREE from 'three';
import { heightAt, type GameMap } from '../sim/map';

/** RTS camera: pans over the ground, zooms, and rotates around the point it looks at. */
export class RtsCamera {
  readonly camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3();
  distance = 45;
  yaw = 0; // looking east, towards the enemy
  pitch = 0.95;
  private keys = new Set<string>();
  private mouse = { x: -1, y: -1, inside: false };
  private rotating: { x: number; yaw: number } | null = null;

  constructor(private map: GameMap, private dom: HTMLElement) {
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 600);
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.key.toLowerCase());
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('mousemove', (e) => {
      this.mouse = { x: e.clientX, y: e.clientY, inside: true };
      if (this.rotating) this.yaw = this.rotating.yaw + (e.clientX - this.rotating.x) * 0.008;
    });
    dom.addEventListener('mouseleave', () => (this.mouse.inside = false));
    dom.addEventListener('mousedown', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        this.rotating = { x: e.clientX, yaw: this.yaw };
      }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 1) this.rotating = null;
    });
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.distance = THREE.MathUtils.clamp(this.distance * Math.pow(1.0015, e.deltaY), 14, 110);
      },
      { passive: false },
    );
  }

  lookAt(x: number, z: number) {
    this.target.set(x, 0, z);
  }

  update(dt: number) {
    const k = this.keys;
    const panSpeed = this.distance * 1.1 * dt;
    let fx = 0, fz = 0;
    if (k.has('w') || k.has('arrowup')) fz += 1;
    if (k.has('s') || k.has('arrowdown')) fz -= 1;
    if (k.has('a') || k.has('arrowleft')) fx -= 1;
    if (k.has('d') || k.has('arrowright')) fx += 1;
    if (this.mouse.inside && !this.rotating) {
      const edge = 14, r = this.dom.getBoundingClientRect();
      if (this.mouse.x - r.left < edge) fx -= 1;
      if (r.right - this.mouse.x < edge) fx += 1;
      if (this.mouse.y - r.top < edge) fz += 1;
      if (r.bottom - this.mouse.y < edge) fz -= 1;
    }
    if (k.has('q')) this.yaw -= 1.6 * dt;
    if (k.has('e')) this.yaw += 1.6 * dt;
    // Forward is the direction the camera looks, flattened onto the ground.
    const fwdX = Math.cos(this.yaw), fwdZ = Math.sin(this.yaw);
    const rightX = -fwdZ, rightZ = fwdX;
    this.target.x += (fwdX * fz + rightX * fx) * panSpeed;
    this.target.z += (fwdZ * fz + rightZ * fx) * panSpeed;
    const s = this.map.size;
    this.target.x = THREE.MathUtils.clamp(this.target.x, 8, s - 8);
    this.target.z = THREE.MathUtils.clamp(this.target.z, 8, s - 8);
    this.target.y = heightAt(this.map, this.target.x, this.target.z);

    const horiz = Math.cos(this.pitch) * this.distance;
    this.camera.position.set(
      this.target.x - fwdX * horiz,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z - fwdZ * horiz,
    );
    this.camera.lookAt(this.target);
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
