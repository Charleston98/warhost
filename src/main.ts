import * as THREE from 'three';
import { ArmyView } from './render/army';
import { RtsCamera } from './render/camera';
import { Input } from './render/input';
import { buildProps } from './render/props';
import { buildTerrain } from './render/terrain';
import { BuildingView } from './render/buildings';
import { runBattleAi } from './sim/ai';
import { fortressOf, setupSandbox, setupSkirmish } from './sim/scenario';
import { SkirmishAi } from './sim/skirmish-ai';
import { readOptions, showEndScreen, showMainMenu, showPauseMenu } from './ui/menus';
import { CommandPanel } from './ui/panel';
import { Spellbook } from './ui/spellbook';
import { Minimap } from './ui/minimap';
import { Feed, Notifier } from './ui/feed';
import { installTips } from './ui/tip';
import { EffectsView } from './render/effects';
import { FogView } from './render/fog';
import { canSee, knows, visibleAt } from './sim/vision';
import { aliveCount, createWorld, DT, issue, step, type Battalion, type Projectile } from './sim/world';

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
  setupSkirmish(world, [options.faction, options.foe], { fog: options.fog });
  ai = new SkirmishAi(1, options.difficulty);
  ai.setup(world);
} else {
  setupSandbox(world, { reps: stress ? 4 : 1, factions: options ? [options.faction, options.foe] : ['humans', 'orcs'], fog: options?.fog ?? false });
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
// A filmic response, a little under-exposed: deeper shadows and calmer colours.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
// Hazy grey-blue distance, a cool sky and a low warm sun.
const HAZE = '#a9b4b4';
scene.background = new THREE.Color(HAZE);
scene.fog = new THREE.Fog(HAZE, 55, 190);
scene.add(new THREE.HemisphereLight('#c9d6e6', '#5b5a40', 1.25));
const sun = new THREE.DirectionalLight('#ffd9a0', 2.6);
const size = world.map.size;
sun.position.set(size * 0.5 - 50, 80, size * 0.5 - 30);
sun.target.position.set(size / 2, 0, size / 2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -size * 0.75, right: size * 0.75, top: size * 0.75, bottom: -size * 0.75, near: 1, far: 260 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const fog = new FogView(world.map.size);
const terrain = buildTerrain(world.map, fog.apply);
scene.add(terrain, buildProps(world.map, fog.apply));
const army = new ArmyView();
const buildingView = new BuildingView(fog.apply);
// What the player can see: enemy battalions, arrows and effects out of sight aren't drawn.
const vision = {
  battalion: (b: Battalion) => canSee(world, PLAYER, b),
  projectile: (p: Projectile) => p.owner === PLAYER || visibleAt(world, PLAYER, p.x1, p.z1) || visibleAt(world, PLAYER, p.x0, p.z0),
};
const effects = new EffectsView();
scene.add(army.group, buildingView.group, effects.group);

const rts = new RtsCamera(world.map, canvas);
rts.lookAt(west.x + 6, west.z);

const input = new Input(world, PLAYER, rts.camera, terrain, scene, canvas);
const panel = new CommandPanel(world, PLAYER, input);
input.onGhost = (type, x, z, ok) => buildingView.showGhost(world, type, x, z, ok);
input.onNotice = (text) => panel.say(text);
const spellbook = new Spellbook(world, PLAYER, input);
installTips();
const feed = new Feed();
const notifier = new Notifier(feed, PLAYER);
const minimap = new Minimap(world, PLAYER, rts, () => [...input.selected]);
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
  fog.update(world, PLAYER, dt);
  army.update(world, acc / DT, input.selected, now / 1000, rts.camera, input.hovered, vision);
  buildingView.update(world, acc / DT, input.selectedBuilding, input.hoveredBuilding, rts.camera, (b) => knows(world, PLAYER, b));
  panel.update();
  effects.update(world, acc / DT, (e) => e.owner === PLAYER || visibleAt(world, PLAYER, e.x, e.z));
  spellbook.update();
  minimap.update(now);
  notifier.update(world);
  renderer.render(scene, rts.camera);

  frames++;
  if (now - fpsTime > 500) {
    fps = (frames * 1000) / (now - fpsTime);
    frames = 0;
    fpsTime = now;
    const alive = world.battalions.reduce((n, b) => n + aliveCount(b), 0);
    statsEl.textContent = `${fps.toFixed(0)} fps · ${alive} soldiers · sim ${simMs.toFixed(2)} ms · tick ${world.tick}`;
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
