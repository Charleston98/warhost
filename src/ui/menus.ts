import type { Faction } from '../sim/buildings';
import { FACTIONS } from '../sim/scenario';
import { kit, portrait } from './icons';
import type { Difficulty } from '../sim/skirmish-ai';
import type { World } from '../sim/world';
import { TICK_RATE } from '../sim/world';

export type Mode = 'skirmish' | 'sandbox';

export interface GameOptions {
  mode: Mode;
  faction: Faction;
  foe: Faction;
  difficulty: Difficulty;
  seed: number;
  /** Fog of war: you see only as far as your buildings and units do. */
  fog: boolean;
}

/** Game options live in the URL, so a reload restarts the same game and links can be shared. */
export function readOptions(): GameOptions | null {
  const p = new URLSearchParams(location.search);
  const mode = p.get('mode');
  if (mode !== 'skirmish' && mode !== 'sandbox') return null;
  const f = (v: string | null, d: Faction): Faction => (v && v in FACTIONS ? (v as Faction) : d);
  const d = p.get('ai');
  return {
    mode,
    faction: f(p.get('faction'), 'humans'),
    foe: f(p.get('foe'), 'orcs'),
    difficulty: d === 'easy' || d === 'hard' ? d : 'normal',
    seed: Number(p.get('seed')) || 7,
    fog: p.get('fog') ? p.get('fog') === 'on' : mode === 'skirmish',
  };
}

function go(o: GameOptions) {
  const p = new URLSearchParams({ mode: o.mode, faction: o.faction, foe: o.foe, ai: o.difficulty, seed: String(o.seed), fog: o.fog ? 'on' : 'off' });
  location.search = p.toString();
}

const randomSeed = () => 1 + Math.floor(Math.random() * 9999);

function overlay(id: string, html: string, cls = 'menu'): HTMLDivElement {
  document.getElementById(id)?.remove();
  const el = document.createElement('div');
  el.id = id;
  el.className = 'overlay';
  el.innerHTML = `<div class="sheet ${cls}">${html}</div>`;
  // Keep clicks on menus away from the game underneath.
  for (const ev of ['mousedown', 'mouseup', 'click', 'contextmenu', 'wheel'] as const) el.addEventListener(ev, (e) => e.stopPropagation());
  document.body.appendChild(el);
  return el;
}

const LEVELS: [Difficulty, string, string][] = [
  ['easy', 'Easy', 'A gentle foe: slow to build and slow to attack.'],
  ['normal', 'Normal', 'A fair fight. It counters your army and uses its hero and spells.'],
  ['hard', 'Hard', 'Relentless and efficient, with 20% more income.'],
];

/** The start screen. */
export function showMainMenu() {
  const saved = JSON.parse(localStorage.getItem('realms-options') ?? '{}') as Partial<GameOptions>;
  const o: GameOptions = { mode: 'skirmish', faction: saved.faction ?? 'humans', foe: saved.foe ?? 'orcs', difficulty: saved.difficulty ?? 'normal', seed: randomSeed(), fog: saved.fog ?? true };
  const names = Object.keys(FACTIONS) as Faction[];
  const el = overlay(
    'main-menu',
    `<img class="crest" src="${kit('crest.svg')}" alt="">
     <h1>War of the Realms</h1>
     <p class="tag">Battalions, heroes and spells. Break the enemy's fortress to win.</p>
     <h2>You lead</h2>
     <div class="factions" role="radiogroup" aria-label="Your faction">${names
       .map((f) => `<button class="faction" data-key="faction" data-v="${f}" role="radio"><span class="portrait"><img src="${portrait(f)}" alt=""></span><b>${FACTIONS[f].name}</b><span class="trait">${FACTIONS[f].blurb}</span></button>`)
       .join('')}</div>
     <div class="setup">
       <div>
         <h2>Against</h2>
         <div class="foes" role="radiogroup" aria-label="Opponent">${names.map((f) => `<button class="foe" data-key="foe" data-v="${f}" role="radio"><span class="portrait"><img src="${portrait(f)}" alt=""></span>${FACTIONS[f].name}</button>`).join('')}</div>
         <h2>Map</h2>
         <div class="mapline"><input id="seed" type="number" min="1" max="99999" value="${o.seed}" aria-label="Map number"><button id="reroll" class="die" aria-label="Random map"><img src="${kit('marker-die.svg')}" alt=""></button></div>
         <label class="check"><input id="fog" type="checkbox" ${o.fog ? 'checked' : ''}><span>Fog of war <i>You see only as far as your buildings and units do.</i></span></label>
       </div>
       <div>
         <h2>Difficulty</h2>
         <div class="levels" role="radiogroup" aria-label="Difficulty">${LEVELS.map(([v, n, d]) => `<button class="level" data-key="difficulty" data-v="${v}" role="radio"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
       </div>
     </div>
     <div class="actions"><button id="start" class="btn">March to war</button><button id="sandbox" class="btn btn--leather">Battle sandbox</button></div>
     <p class="foot">The sandbox starts both sides with full armies and no computer opponent.</p>`,
  );
  const sync = () => {
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-key]')) {
      const on = b.dataset.v === (o as unknown as Record<string, string>)[b.dataset.key!];
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  };
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-key]');
    if (!b) return;
    (o as unknown as Record<string, string>)[b.dataset.key!] = b.dataset.v!;
    sync();
  });
  sync();
  const seedEl = el.querySelector<HTMLInputElement>('#seed')!;
  el.querySelector('#reroll')!.addEventListener('click', () => (seedEl.value = String(randomSeed())));
  const start = (mode: Mode) => {
    o.mode = mode;
    o.seed = Math.max(1, Math.floor(Number(seedEl.value)) || randomSeed());
    o.fog = (el.querySelector('#fog') as HTMLInputElement).checked && mode === 'skirmish';
    localStorage.setItem('realms-options', JSON.stringify({ faction: o.faction, foe: o.foe, difficulty: o.difficulty, fog: (el.querySelector('#fog') as HTMLInputElement).checked }));
    go(o);
  };
  el.querySelector('#start')!.addEventListener('click', () => start('skirmish'));
  el.querySelector('#sandbox')!.addEventListener('click', () => start('sandbox'));
}

const toMenu = () => (location.search = '');

/** Pause menu. Calls onResume when closed. */
export function showPauseMenu(o: GameOptions, onResume: () => void) {
  const el = overlay(
    'pause-menu',
    `<h2 class="banner">Paused</h2>
     <div class="stack"><button id="resume" class="btn">Resume</button><button id="restart" class="btn btn--leather">Restart</button><button id="quit" class="btn btn--leather">Main menu</button></div>
     <p class="fine">${o.mode === 'skirmish' ? `${FACTIONS[o.faction].name} against ${o.difficulty} ${FACTIONS[o.foe].name} · map ${o.seed}` : `Battle sandbox · map ${o.seed}`}</p>`,
    'dialog',
  );
  const close = () => {
    el.remove();
    onResume();
  };
  el.querySelector('#resume')!.addEventListener('click', close);
  el.querySelector('#restart')!.addEventListener('click', () => location.reload());
  el.querySelector('#quit')!.addEventListener('click', toMenu);
  return close;
}

/** Victory or defeat, with a summary of the battle. */
export function showEndScreen(w: World, player: number, o: GameOptions) {
  const won = w.winner === player;
  const foe = player === 0 ? 1 : 0;
  const me = w.players[player].stats, them = w.players[foe].stats;
  const mins = Math.floor(w.tick / TICK_RATE / 60), secs = Math.floor((w.tick / TICK_RATE) % 60);
  const row = (label: string, a: number, b: number) => `<tr><td>${label}</td><td>${a}</td><td>${b}</td></tr>`;
  const el = overlay(
    'end-screen',
    `<img class="crest" src="${kit('crest.svg')}" alt="" style="width:64px">
     <div class="result ${won ? 'win' : 'lose'}">${won ? 'Victory' : 'Defeat'}</div>
     <p class="sub">${won ? 'The enemy fortress has fallen.' : 'Your fortress has fallen.'} The battle lasted ${mins}:${String(secs).padStart(2, '0')}.</p>
     <table><tr><th></th><th>You</th><th>Enemy</th></tr>
     ${row('Battalions trained', me.trained, them.trained)}${row('Soldiers slain', me.killed, them.killed)}${row('Soldiers lost', me.lost, them.lost)}${row('Buildings lost', me.buildingsLost, them.buildingsLost)}</table>
     <div class="btnrow"><button id="again" class="btn">Fight again</button><button id="menu" class="btn btn--leather">Main menu</button></div>`,
    'dialog',
  );
  el.querySelector('#again')!.addEventListener('click', () => go({ ...o, seed: randomSeed() }));
  el.querySelector('#menu')!.addEventListener('click', toMenu);
}
