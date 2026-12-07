import * as THREE from 'three';
import { ArmyView } from './render/army';
import { RtsCamera } from './render/camera';
import { Input } from './render/input';
import { buildProps } from './render/props';
import { buildTerrain } from './render/terrain';
import { BuildingView } from './render/buildings';
import { runBattleAi } from './sim/ai';
import { BUILDING_TYPES } from './sim/buildings';
import { fortressOf, setupSandbox, setupSkirmish } from './sim/scenario';
import { SkirmishAi } from './sim/skirmish-ai';
import { readOptions, showEndScreen, showMainMenu, showPauseMenu } from './ui/menus';
import { CommandPanel } from './ui/panel';
import { Spellbook } from './ui/spellbook';
import { EffectsView } from './render/effects';
import { UNIT_TYPES } from './sim/units';
import { aliveCount, createWorld, DT, hpFraction, isDead, isMoving, isRouting, issue, step, type Battalion } from './sim/world';

const params = new URLSearchParams(location.search);
const options = readOptions();
// No game chosen yet: show the main menu over a sandbox battle that plays itself.
const inMenu = options === null;
const seed = options?.seed ?? Number(params.get('seed') ?? 7);
const stress = params.has('stress');
const PLAYER = 0;

// --- Simulation -------------------------------------------------------------
const world = createWorld(seed);
const [west] = world.map.spawns;
let ai: SkirmishAi | null = null;
if (options?.mode === 'skirmish') {
  setupSkirmish(world, [options.faction, options.foe]);
  ai = new SkirmishAi(1, options.difficulty);
  ai.setup(world);
} else {
  setupSandbox(world, { reps: stress ? 4 : 1, factions: options ? [options.faction, options.foe] : ['humans', 'orcs'] });
}
let enemyAttacks = params.has('attack') || inMenu;
let paused = false;
let ended = false;
document.body.classList.add(inMenu ? 'mode-menu' : `mode-${options!.mode}`);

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
const buildingView = new BuildingView();
const effects = new EffectsView();
scene.add(army.group, buildingView.group, effects.group);

const rts = new RtsCamera(world.map, canvas);
rts.lookAt(west.x + 6, west.z);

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
  const bld = world.buildings.find((b) => b.id === input.selectedBuilding);
  if (bld) {
    selectionEl.textContent = BUILDING_TYPES[bld.type].name + (bld.owner === PLAYER ? '' : ' (enemy)');
    return;
  }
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
const panel = new CommandPanel(world, PLAYER, input);
input.onGhost = (type, x, z, ok) => buildingView.showGhost(world, type, x, z, ok);
input.onNotice = (text) => panel.say(text);
const spellbook = new Spellbook(world, PLAYER, input);
spellbook.onFocusHero = (hero) => {
  input.setSelection([hero.id]);
  rts.lookAt(hero.x, hero.z);
};
input.onAim = (x, z, r) => effects.showAim(x === null ? null : world, x ?? 0, z, r);
const aiBtn = document.getElementById('ai') as HTMLButtonElement;
const syncAiBtn = () => (aiBtn.textContent = enemyAttacks ? 'Enemy: attacking' : 'Enemy: holding');
aiBtn.addEventListener('click', () => {
  enemyAttacks = !enemyAttacks;
  syncAiBtn();
  aiBtn.blur();
});
syncAiBtn();
document.getElementById('reset')!.addEventListener('click', () => location.reload());
const pause = () => {
  if (paused || ended || inMenu) return;
  paused = true;
  input.startPlacing(null);
  input.startCasting(null);
  showPauseMenu(options!, () => (paused = false));
};
document.getElementById('menu')!.addEventListener('click', (e) => {
  (e.target as HTMLElement).blur();
  pause();
});
addEventListener('keydown', (e) => {
  if (e.key === 'p' || e.key === 'F10') pause();
});
if (inMenu) showMainMenu();
addEventListener('keydown', (e) => {
  if (e.key === ' ') {
    const sel = world.battalions.filter((b) => input.selected.has(b.id));
    if (sel.length) rts.lookAt(sel.reduce((s, b) => s + b.x, 0) / sel.length, sel.reduce((s, b) => s + b.z, 0) / sel.length);
    else {
      // Nothing selected: jump home and select the fortress.
      const f = fortressOf(world, PLAYER);
      if (f) {
        rts.lookAt(f.x + 6, f.z);
        input.selectBuilding(f.id);
      }
    }
  }
});
if (!inMenu) input.selectAll();
if (options?.mode === 'skirmish') {
  // Start at home.
  const f = fortressOf(world, PLAYER);
  if (f) rts.lookAt(f.x + 14, f.z);
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  rts.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

document.getElementById('build')!.textContent = `build ${__BUILD__}`;
const statsEl = document.getElementById('stats')!;

// --- Loop: fixed-step simulation, interpolated rendering -------------------
let last = performance.now();
let acc = 0;
let frames = 0, fpsTime = last, fps = 0, simMs = 0;
function tick() {
  if (ai) ai.tick(world);
  if (enemyAttacks && !ai) {
    runBattleAi(world, 1);
    if (inMenu) runBattleAi(world, 0);
  }
  step(world);
}

function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  acc += dt;
  const t0 = performance.now();
  while (acc >= DT) {
    if (!paused && !ended) tick();
    acc -= DT;
  }
  if (!ended && world.winner !== null && !inMenu) {
    ended = true;
    showEndScreen(world, PLAYER, options!);
  }
  if (inMenu) {
    // Slowly circle the battle behind the menu.
    rts.yaw += dt * 0.05;
    rts.lookAt(world.map.size / 2, world.map.size / 2);
    rts.distance = 70;
  }
  input.prune();
  simMs = simMs * 0.9 + (performance.now() - t0) * 0.1;
  rts.update(dt);
  input.update();
  army.update(world, acc / DT, input.selected, now / 1000, rts.camera, input.hovered);
  buildingView.update(world, acc / DT, input.selectedBuilding, input.hoveredBuilding, rts.camera);
  panel.update();
  effects.update(world, acc / DT);
  spellbook.update();
  renderer.render(scene, rts.camera);

  frames++;
  if (now - fpsTime > 500) {
    fps = (frames * 1000) / (now - fpsTime);
    frames = 0;
    fpsTime = now;
    const alive = world.battalions.reduce((n, b) => n + aliveCount(b), 0);
    statsEl.textContent = `${fps.toFixed(0)} fps · ${alive} soldiers · sim ${simMs.toFixed(2)} ms · tick ${world.tick}`;
    updateSelection();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Debug handle for play-testing from the console.
Object.assign(window, {
  warhost: {
    world, input, rts, issue, renderer, scene, panel,
    ai,
    advance: (ticks: number) => {
      for (let k = 0; k < ticks; k++) tick();
    },
    setOrcsAttack: (on: boolean) => { enemyAttacks = on; syncAiBtn(); },
  },
});
