import { BUILDING_TYPES, canTrain, incomeOf, isComplete, isDestroyed, MAX_QUEUE, type BuildingTypeId } from '../sim/buildings';
import { UNIT_TYPES, COUNTERS, type UnitClass, type UnitTypeId } from '../sim/units';
import { aliveCount, hpFraction, isDead, isMoving, isRouting, issue, type Battalion, type World } from '../sim/world';
import type { Input } from '../render/input';
import { buildingIcon, esc, icon, unitIcon } from './icons';

const fmt = (n: number) => Math.floor(n).toLocaleString('en-GB');
const CLASS_NAME: Record<UnitClass, string> = { pike: 'pikes', infantry: 'swords', archer: 'archers', cavalry: 'cavalry', hero: 'heroes' };
const CLASS_LABEL: Record<UnitClass, string> = { pike: 'Pikemen', infantry: 'Foot soldiers', archer: 'Archers', cavalry: 'Cavalry', hero: 'Hero' };

/** Strong and weak matchups, for tooltips. */
function matchups(cls: UnitClass): string {
  const row = COUNTERS[cls];
  const strong = (Object.keys(row) as UnitClass[]).filter((c) => row[c] >= 1.4).map((c) => CLASS_NAME[c]);
  const weak = (Object.keys(row) as UnitClass[]).filter((c) => row[c] <= 0.7).map((c) => CLASS_NAME[c]);
  let s = '';
  if (strong.length) s += `<span>Strong vs <b>${strong.join(', ')}</b></span>`;
  if (weak.length) s += `<span>Weak vs <b>${weak.join(', ')}</b></span>`;
  return s;
}

export function unitTip(id: UnitTypeId): string {
  const u = UNIT_TYPES[id];
  const stats = [
    `<span><b>${u.soldiers}</b> soldiers</span>`,
    `<span><b>${Math.round(u.hp)}</b> health each</span>`,
    u.range ? `<span>Range <b>${u.range}</b></span>` : '',
    `<span><b>${u.trainTime}s</b> to train</span>`,
    matchups(u.class),
  ].join('');
  return `<b>${esc(u.name)}</b><p>${CLASS_LABEL[u.class]}.</p><div class="stats">${stats}</div>`;
}

export function buildingTip(id: BuildingTypeId): string {
  const t = BUILDING_TYPES[id];
  const what =
    t.kind === 'resource'
      ? `Earns up to <b>${t.income}</b> a second. ${t.incomeFrom === 'rock' ? 'Best beside rock.' : t.incomeFrom === 'trees' ? 'Best beside woods.' : 'Best on open land, away from other farms.'}`
      : t.kind === 'production'
        ? `Trains ${t.trains.map((u) => UNIT_TYPES[u].name).join(' and ')}.`
        : 'The heart of your realm.';
  return `<b>${esc(t.name)}</b><p>${what}</p><div class="stats"><span><b>${t.buildTime}s</b> to build</span><span><b>${fmt(t.hp)}</b> health</span></div>`;
}

/**
 * The player's view of their realm: resources (bottom left), the build column
 * (left edge), and the card for what is selected: a building and its queue, or
 * the battalions in the selection.
 */
export class CommandPanel {
  private res: HTMLDivElement;
  private builds: HTMLDivElement;
  private card: HTMLDivElement;
  private army: HTMLDivElement;
  private notice: HTMLDivElement;
  private noticeTimer = 0;
  private lastCard = '';
  private lastArmy = '';
  private lastBuilds = '';
  private lastRes = '';

  constructor(private world: World, private player: number, private input: Input) {
    const ctx = document.getElementById('context')!;
    this.res = document.createElement('div');
    this.res.id = 'resources';
    this.res.className = 'plaque';
    this.builds = document.createElement('div');
    this.builds.id = 'builds';
    this.card = document.createElement('div');
    this.card.id = 'panel';
    this.card.className = 'plaque dark';
    this.army = document.createElement('div');
    this.army.id = 'army';
    this.army.className = 'plaque dark';
    this.notice = document.createElement('div');
    this.notice.id = 'notice';
    ctx.append(this.army, this.card);
    document.body.append(this.res, this.builds, this.notice);

    // Act on mousedown: these redraw as numbers change, which would swallow a click.
    for (const el of [this.card, this.builds, this.army]) {
      el.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
        if (!t || t.hasAttribute('disabled')) return;
        this.act(t);
      });
    }
  }

  private act(el: HTMLElement) {
    const act = el.dataset.act!;
    if (act === 'build') {
      this.input.startPlacing(el.dataset.type as BuildingTypeId);
      this.say('Left click to place · Shift to place more · Right click to cancel');
      return;
    }
    if (act === 'select') {
      this.input.setSelection([Number(el.dataset.id)]);
      return;
    }
    const b = this.selected();
    if (!b) return;
    if (act === 'train') issue(this.world, { type: 'train', owner: this.player, building: b.id, unit: el.dataset.unit as UnitTypeId });
    if (act === 'cancel') issue(this.world, { type: 'cancel', owner: this.player, building: b.id, index: Number(el.dataset.index) });
  }

  private selected() {
    return this.world.buildings.find((b) => b.id === this.input.selectedBuilding && !isDestroyed(b));
  }

  say(text: string) {
    this.notice.textContent = text;
    this.notice.style.opacity = '1';
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (this.notice.style.opacity = '0'), 2400);
  }

  update() {
    this.updateResources();
    this.updateBuilds();
    this.updateCard();
    this.updateArmy();
  }

  private updateResources() {
    const w = this.world, me = w.players[this.player];
    const html = `<img src="${icon('h-coin')}" alt="Resources"><span>${fmt(me.resources)}</span><small>+${incomeOf(w, this.player).toFixed(1)}/s</small>`;
    if (html !== this.lastRes) {
      this.lastRes = html;
      this.res.innerHTML = html;
    }
  }

  /** The build column down the left edge: always there while you have a fortress. */
  private updateBuilds() {
    const w = this.world, me = w.players[this.player];
    const fort = w.buildings.find((b) => b.owner === this.player && !isDestroyed(b) && BUILDING_TYPES[b.type].kind === 'fortress');
    const sig = JSON.stringify([fort?.type, fort && BUILDING_TYPES[fort.type].builds.map((t) => me.resources >= BUILDING_TYPES[t].cost), this.input.placing]);
    if (sig === this.lastBuilds) return;
    this.lastBuilds = sig;
    if (!fort) {
      this.builds.style.display = 'none';
      return;
    }
    this.builds.style.display = 'flex';
    this.builds.innerHTML = BUILDING_TYPES[fort.type].builds
      .map((t) => {
        const bt = BUILDING_TYPES[t];
        const ok = me.resources >= bt.cost;
        return `<button class="slot ${this.input.placing === t ? 'on' : ''}" data-act="build" data-type="${t}" ${ok ? '' : 'disabled'} aria-label="Build ${esc(bt.name)}, ${bt.cost}" data-tip="${esc(buildingTip(t) + `<div class="stats"><span class="${ok ? '' : 'bad'}">Cost <b>${bt.cost}</b></span></div>`)}"><img src="${buildingIcon(t)}" alt=""><span class="c">${bt.cost}</span></button>`;
      })
      .join('');
  }

  private updateCard() {
    const w = this.world, me = w.players[this.player];
    const b = this.selected();
    if (!b) {
      if (this.lastCard !== '') this.card.style.display = 'none';
      this.lastCard = '';
      return;
    }
    const t = BUILDING_TYPES[b.type];
    const mine = b.owner === this.player;
    const sig = JSON.stringify([
      b.id, Math.round(b.hp / 10), Math.round(b.progress * 100), b.queue.map((q) => [q.unit, Math.round((1 - q.ticksLeft / q.total) * 50)]),
      t.trains.map((u) => canTrain(w, b, u)), Math.round(b.income * 10), b.rally !== null,
    ]);
    if (sig === this.lastCard) return;
    this.lastCard = sig;
    this.card.style.display = 'block';

    const frac = b.hp / t.hp;
    let html = `<div class="head"><img class="tab" src="${buildingIcon(b.type)}" alt=""><div><div class="name">${esc(t.name)}${mine ? '' : '<span class="enemy">enemy</span>'}</div>`;
    html += `<div class="sub">${!isComplete(b) ? `Under construction · ${Math.floor(b.progress * 100)}%` : t.kind === 'resource' ? `Earning ${b.income.toFixed(1)} a second` : t.kind === 'fortress' ? `Earning ${b.income.toFixed(1)} a second` : 'Ready'}</div></div>`;
    html += `<div class="meter"><div class="bar"><i class="${frac < 0.3 ? 'low' : frac < 0.6 ? 'mid' : ''}" style="width:${Math.round(frac * 100)}%"></i></div>${fmt(b.hp)} / ${fmt(t.hp)}</div></div>`;

    if (isComplete(b) && mine && t.trains.length) {
      html += '<div class="cards">';
      for (const u of t.trains) {
        const ut = UNIT_TYPES[u];
        const ok = canTrain(w, b, u);
        const why = b.queue.length >= MAX_QUEUE ? 'Queue full' : me.resources < ut.cost ? 'Not enough resources' : UNIT_TYPES[u].class === 'hero' ? 'Already fielded or in training' : '';
        html += `<button class="card" data-act="train" data-unit="${u}" ${ok ? '' : 'disabled'} aria-label="Train ${esc(ut.name)}, ${ut.cost}" data-tip="${esc(unitTip(u) + (why ? `<div class="stats"><span class="bad">${why}</span></div>` : ''))}"><img src="${unitIcon(u)}" alt=""><span class="n">${esc(ut.name.split(',')[0])}</span><span class="cost"><img src="${icon('h-coin')}" alt="">${ut.cost}</span></button>`;
      }
      html += '</div>';
      html += '<div class="queue">';
      for (let i = 0; i < MAX_QUEUE; i++) {
        const q = b.queue[i];
        if (!q) {
          html += '<div class="slot empty"></div>';
          continue;
        }
        const pct = i === 0 ? Math.round((1 - q.ticksLeft / q.total) * 100) : 0;
        html += `<div class="slot" role="button" aria-label="Cancel ${esc(UNIT_TYPES[q.unit].name)}" data-act="cancel" data-index="${i}" data-tip="${esc(`<b>${esc(UNIT_TYPES[q.unit].name)}</b><p>Click to cancel and get your resources back.</p>`)}"><img src="${unitIcon(q.unit)}" alt=""><i style="width:${pct}%"></i></div>`;
      }
      html += '</div>';
      html += `<div class="hint">${b.rally ? 'Right click the ground to move the rally point.' : 'Right click the ground to set a rally point.'}</div>`;
    }
    this.card.innerHTML = html;
  }

  /** What the selected battalions are doing. */
  private updateArmy() {
    const w = this.world;
    const sel = w.battalions.filter((b) => this.input.selected.has(b.id) && !isDead(b));
    const sig = JSON.stringify(sel.map((b) => [b.id, aliveCount(b), Math.round(hpFraction(b) * 20), Math.round(b.morale / 10), b.target !== null, isMoving(b), isRouting(b)]));
    if (sig === this.lastArmy) return;
    this.lastArmy = sig;
    if (!sel.length || this.input.selectedBuilding !== null) {
      this.army.style.display = 'none';
      return;
    }
    this.army.style.display = 'block';
    const state = (b: Battalion) => (isRouting(b) ? 'Routing!' : b.target !== null || b.siege !== null ? 'Fighting' : isMoving(b) ? 'Marching' : 'Ready');
    const chips = sel
      .slice(0, 10)
      .map((b) => {
        const u = UNIT_TYPES[b.type], f = hpFraction(b);
        return `<button class="chip" data-act="select" data-id="${b.id}" aria-label="Select ${esc(u.name)} only" data-tip="${esc(`<b>${esc(u.name)}</b><p>${state(b)}.</p><div class="stats"><span><b>${aliveCount(b)}</b> / ${u.soldiers} soldiers</span><span>Morale <b>${Math.max(0, Math.round(b.morale))}%</b></span></div>`)}"><img src="${unitIcon(b.type)}" alt=""><span class="n">${aliveCount(b)}</span><span class="bar"><i class="${f < 0.3 ? 'low' : f < 0.6 ? 'mid' : ''}" style="width:${Math.round(f * 100)}%"></i></span></button>`;
      })
      .join('');
    const names = new Set(sel.map((b) => UNIT_TYPES[b.type].name));
    const title = sel.length === 1 ? UNIT_TYPES[sel[0].type].name : `${sel.length} battalions`;
    const sub = sel.length === 1 ? `${state(sel[0])} · morale ${Math.max(0, Math.round(sel[0].morale))}%` : [...names].slice(0, 3).join(', ') + (names.size > 3 ? '…' : '');
    this.army.innerHTML = `<div class="head"><div><div class="name">${esc(title)}</div><div class="sub">${esc(sub)}</div></div></div><div class="chips">${chips}${sel.length > 10 ? `<span class="more">+${sel.length - 10}</span>` : ''}</div>`;
  }
}
