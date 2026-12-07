import * as THREE from 'three';
import { ArmyView } from './render/army';
import { RtsCamera } from './render/camera';
import { Input } from './render/input';
import { buildProps } from './render/props';
import { buildTerrain } from './render/terrain';
import { runBattleAi } from './sim/ai';
import { UNIT_TYPES, type UnitTypeId } from './sim/units';
import { aliveCount, createWorld, DT, hpFraction, isDead, isMoving, isRouting, issue, spawnBattalion, step, type Battalion } from './sim/world';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 7);
const stress = params.has('stress');
const PLAYER = 0;

// --- Simulation -------------------------------------------------------------
const world = createWorld(seed);
const [west, east] = world.map.spawns;
// Each side: a front line of pikes and swords, archers behind, cavalry on the wings.
const ARMIES: Record<number, { pike: UnitTypeId; sword: UnitTypeId; archer: UnitTypeId; cav: UnitTypeId }> = {
  0: { pike: 'human_spearmen', sword: 'human_swordsmen', archer: 'human_archers', cav: 'human_knights' },
  1: { pike: 'orc_pikes', sword: 'orc_warriors', archer: 'orc_archers', cav: 'orc_wargs' },
};
function deploy(owner: number, at: { x: number; z: number }, facing: number, reps: number) {
  const a = ARMIES[owner];
  const fwdX = Math.cos(facing), fwdZ = Math.sin(facing);
  const latX = -fwdZ, latZ = fwdX;
  const place = (type: UnitTypeId, fwd: number, lat: number) =>
    spawnBattalion(world, owner, type, at.x + fwdX * fwd + latX * lat, at.z + fwdZ * fwd + latZ * lat, facing);
  for (let r = 0; r < reps; r++) {
    const back = -r * 16;
    place(a.pike, back, -4);
    place(a.sword, back, 4);
    place(a.sword, back, -12);
    place(a.pike, back, 12);
    place(a.archer, back - 8, -5);
    place(a.archer, back - 8, 5);
    place(a.cav, back - 4, -21);
    place(a.cav, back - 4, 21);
  }
}
deploy(0, west, 0, stress ? 4 : 1);
deploy(1, east, Math.PI, stress ? 4 : 1);
let orcsAttack = params.has('attack');

// --- Scene ------------------------------------------------------------------
const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#9cc3d9');
scene.fog = new THREE.Fog('#9cc3d9', 90, 220);
scene.add(new THREE.HemisphereLight('#dfefff', '#5a6b3a', 1.4));
const sun = new THREE.DirectionalLight('#fff1d6', 2.2);
const size = world.map.size;
sun.position.set(size * 0.5 - 50, 80, size * 0.5 - 30);
sun.target.position.set(size / 2, 0, size / 2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -size * 0.75, right: size * 0.75, top: size * 0.75, bottom: -size * 0.75, near: 1, far: 260 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const terrain = buildTerrain(world.map);
scene.add(terrain, buildProps(world.map));
const army = new ArmyView();
scene.add(army.group);

const rts = new RtsCamera(world.map, canvas);
rts.lookAt(west.x + 12, west.z);

const input = new Input(world, PLAYER, rts.camera, terrain, scene, canvas);
const selectionEl = document.getElementById('selection')!;
function status(b: Battalion): string {
  if (isRouting(b)) return 'routing!';
  if (b.target !== null) return 'fighting';
  if (isMoving(b)) return 'marching';
  return 'idle';
}
function updateSelection() {
  const mine = world.battalions.filter((b) => input.selected.has(b.id) && !isDead(b));
  if (!mine.length) {
    selectionEl.textContent = 'No battalions selected';
    return;
  }
  if (mine.length === 1) {
    const b = mine[0], u = UNIT_TYPES[b.type];
    selectionEl.textContent = `${u.name} · ${aliveCount(b)}/${u.soldiers} · health ${Math.round(hpFraction(b) * 100)}% · morale ${Math.max(0, Math.round(b.morale))}% · ${status(b)}`;
    return;
  }
  const byType = new Map<string, number>();
  for (const b of mine) byType.set(UNIT_TYPES[b.type].name, (byType.get(UNIT_TYPES[b.type].name) ?? 0) + 1);
  selectionEl.textContent = [...byType].map(([n, c]) => `${c} × ${n}`).join(', ');
}
input.onChange = updateSelection;
const aiBtn = document.getElementById('ai') as HTMLButtonElement;
const syncAiBtn = () => (aiBtn.textContent = orcsAttack ? 'Orcs: attacking' : 'Orcs: holding');
aiBtn.addEventListener('click', () => {
  orcsAttack = !orcsAttack;
  syncAiBtn();
  aiBtn.blur();
});
syncAiBtn();
document.getElementById('reset')!.addEventListener('click', () => location.reload());
addEventListener('keydown', (e) => {
  if (e.key === ' ') {
    const sel = world.battalions.filter((b) => input.selected.has(b.id));
    if (sel.length) rts.lookAt(sel.reduce((s, b) => s + b.x, 0) / sel.length, sel.reduce((s, b) => s + b.z, 0) / sel.length);
  }
});
input.selectAll();

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  rts.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

document.getElementById('build')!.textContent = `build ${__BUILD__}`;
const statsEl = document.getElementById('stats')!;
const soldierCount = world.battalions.reduce((n, b) => n + b.soldiers.length, 0);

// --- Loop: fixed-step simulation, interpolated rendering -------------------
let last = performance.now();
let acc = 0;
let frames = 0, fpsTime = last, fps = 0, simMs = 0;
function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  acc += dt;
  const t0 = performance.now();
  while (acc >= DT) {
    if (orcsAttack) runBattleAi(world, 1);
    step(world);
    acc -= DT;
  }
  input.prune();
  simMs = simMs * 0.9 + (performance.now() - t0) * 0.1;
  rts.update(dt);
  input.update();
  army.update(world, acc / DT, input.selected, now / 1000, rts.camera, input.hovered);
  renderer.render(scene, rts.camera);

  frames++;
  if (now - fpsTime > 500) {
    fps = (frames * 1000) / (now - fpsTime);
    frames = 0;
    fpsTime = now;
    const alive = world.battalions.reduce((n, b) => n + aliveCount(b), 0);
    statsEl.textContent = `${fps.toFixed(0)} fps · ${alive}/${soldierCount} soldiers · sim ${simMs.toFixed(2)} ms · tick ${world.tick}`;
    updateSelection();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Debug handle for play-testing from the console.
Object.assign(window, {
  warhost: {
    world, input, rts, issue, renderer, scene,
    advance: (ticks: number) => {
      for (let k = 0; k < ticks; k++) {
        if (orcsAttack) runBattleAi(world, 1);
        step(world);
      }
    },
    setOrcsAttack: (on: boolean) => { orcsAttack = on; syncAiBtn(); },
  },
});
