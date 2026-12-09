import * as THREE from 'three';
import { EXPLORED, VISIBLE } from '../sim/vision';
import type { World } from '../sim/world';

/**
 * The fog of war as a texture over the map. Terrain, trees, rocks and
 * buildings multiply their colour by it: black where never seen, dim where
 * seen before, bright where in sight right now. It eases between states so
 * the edge of sight glides as units move.
 */
export class FogView {
  readonly texture: THREE.DataTexture;
  private data: Uint8Array;
  private target: Float32Array;
  private current: Float32Array;
  private lastStamp = -1;
  private frames = 0;

  constructor(private size: number) {
    this.data = new Uint8Array(size * size).fill(255);
    this.target = new Float32Array(size * size).fill(1);
    this.current = new Float32Array(size * size).fill(1);
    this.texture = new THREE.DataTexture(this.data, size, size, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
  }

  /** Make a material respect the fog. */
  apply = (material: THREE.Material) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.fogMap = { value: this.texture };
      shader.uniforms.fogSize = { value: this.size };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFogWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvFogWorld = (inverse(viewMatrix) * mvPosition).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFogWorld;\nuniform sampler2D fogMap;\nuniform float fogSize;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb *= mix(0.04, 1.0, texture2D(fogMap, vFogWorld.xz / fogSize).r);');
    };
    material.customProgramCacheKey = () => 'realms-fog';
    material.needsUpdate = true;
  };

  update(w: World, player: number, dt: number) {
    const n = this.size;
    if (!w.fogEnabled) {
      if (this.lastStamp !== -2) {
        this.target.fill(1);
        this.lastStamp = -2;
      }
    } else if (w.tick !== this.lastStamp) {
      this.lastStamp = w.tick;
      const grid = w.fog[player];
      // Target brightness per cell, softened with a 3x3 average so edges are smooth.
      const raw = (i: number, j: number) => {
        const v = grid[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
        return v === VISIBLE ? 1 : v === EXPLORED ? 0.42 : 0;
      };
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) sum += raw(i + di, j + dj);
          this.target[j * n + i] = sum / 9;
        }
      }
    }
    const k = Math.min(1, dt * 7);
    for (let i = 0; i < this.current.length; i++) {
      this.current[i] += (this.target[i] - this.current[i]) * k;
      this.data[i] = Math.round(this.current[i] * 255);
    }
    // Uploading 16 KB is cheap, but every other frame is plenty.
    if (++this.frames % 2 === 0) this.texture.needsUpdate = true;
  }
}
