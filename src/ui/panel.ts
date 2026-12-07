import { BUILDING_TYPES, canTrain, incomeOf, isComplete, isDestroyed, MAX_QUEUE, type BuildingTypeId } from '../sim/buildings';
import { UNIT_TYPES, type UnitTypeId } from '../sim/units';
import { issue, type World } from '../sim/world';
import type { Input } from '../render/input';

const fmt = (n: number) => Math.floor(n).toLocaleString('en-GB');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * The resource counter (top right) and the command panel for the selected
 * building (bottom): what it trains or builds, its queue, its health.
 */
export class CommandPanel {
  private panel: HTMLDivElement;
  private res: HTMLDivElement;
  private notice: HTMLDivElement;
  private noticeTimer = 0;
  private last = '';

  constructor(private world: World, private player: number, private input: Input) {
    this.res = document.createElement('div');
    this.res.id = 'resources';
    this.panel = document.createElement('div');
    this.panel.id = 'panel';
    this.notice = document.createElement('div');
    this.notice.id = 'notice';
    document.body.append(this.res, this.panel, this.notice);

    // Act on mousedown: the panel redraws as training progresses, and a
    // redraw between mousedown and mouseup would swallow a click.
    this.panel.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (e.button !== 0) return;
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el || el.hasAttribute('disabled')) return;
      const b = this.selected();
      if (!b) return;
      const act = el.dataset.act!;
      if (act === 'train') issue(this.world, { type: 'train', owner: this.player, building: b.id, unit: el.dataset.unit as UnitTypeId });
      if (act === 'cancel') issue(this.world, { type: 'cancel', owner: this.player, building: b.id, index: Number(el.dataset.index) });
      if (act === 'build') {
        this.input.startPlacing(el.dataset.type as BuildingTypeId);
        this.say('Left click to place · Shift to place more · Right click to cancel');
      }
    });
  }

  private selected() {
    return this.world.buildings.find((b) => b.id === this.input.selectedBuilding && !isDestroyed(b));
  }

  say(text: string) {
    this.notice.textContent = text;
    this.notice.style.opacity = '1';
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (this.notice.style.opacity = '0'), 2200);
  }

  update() {
    const w = this.world;
    const me = w.players[this.player];
    const income = incomeOf(w, this.player);
    this.res.innerHTML = `<span class="coin">⚜</span> ${fmt(me.resources)} <span class="rate">+${income.toFixed(1)}/s</span>`;

    const b = this.selected();
    if (!b) {
      if (this.last !== '') this.panel.style.display = 'none';
      this.last = '';
      return;
    }
    const t = BUILDING_TYPES[b.type];
    const mine = b.owner === this.player;
    const affordable = (cost: number) => me.resources >= cost;
    // Only redraw when something visible changed.
    const sig = JSON.stringify([
      b.id, Math.round(b.hp), Math.round(b.progress * 100), b.queue.map((q) => [q.unit, Math.round((1 - q.ticksLeft / q.total) * 50)]),
      t.trains.map((u) => canTrain(w, b, u)), t.builds.map((x) => affordable(BUILDING_TYPES[x].cost)), Math.round(b.income * 10), b.rally !== null,
    ]);
    if (sig === this.last) return;
    this.last = sig;
    this.panel.style.display = 'block';

    let html = `<div class="head"><b>${esc(t.name)}</b>${mine ? '' : ' <span class="enemy">enemy</span>'}`;
    html += `<span class="hp">${fmt(b.hp)} / ${fmt(t.hp)}</span></div>`;
    if (!isComplete(b)) {
      html += `<div class="row">Under construction · ${Math.floor(b.progress * 100)}%</div>`;
    } else if (mine) {
      if (t.kind === 'resource') html += `<div class="row">Earning ${b.income.toFixed(1)} per second (best with open land around it)</div>`;
      if (t.kind === 'fortress') html += `<div class="row">Earning ${b.income.toFixed(1)} per second · build within ${t.buildRadius} of your buildings</div>`;
      if (t.trains.length) {
        html += '<div class="buttons">';
        for (const u of t.trains) {
          const ut = UNIT_TYPES[u];
          const why = b.queue.length >= MAX_QUEUE ? 'Queue full' : !affordable(ut.cost) ? 'Not enough resources' : '';
          html += `<button data-act="train" data-unit="${u}" aria-label="Train ${esc(ut.name)}, ${ut.cost}" ${canTrain(w, b, u) ? '' : 'disabled'} title="${esc(why || `${ut.trainTime}s to train`)}">${esc(ut.name)}<span>⚜ ${ut.cost}</span></button>`;
        }
        html += '</div>';
        if (b.queue.length) {
          html += '<div class="queue">';
          b.queue.forEach((q, i) => {
            const pct = i === 0 ? Math.round((1 - q.ticksLeft / q.total) * 100) : 0;
            html += `<div class="item" role="button" aria-label="Cancel ${esc(UNIT_TYPES[q.unit].name)}" data-act="cancel" data-index="${i}" title="Click to cancel and refund">${esc(UNIT_TYPES[q.unit].name)}<i style="width:${pct}%"></i></div>`;
          });
          html += '</div>';
        }
        html += `<div class="hint">${b.rally ? 'Right click the ground to move the rally point' : 'Right click the ground to set a rally point'}</div>`;
      }
      if (t.builds.length) {
        html += '<div class="buttons">';
        for (const x of t.builds) {
          const bt = BUILDING_TYPES[x];
          html += `<button data-act="build" data-type="${x}" aria-label="Build ${esc(bt.name)}, ${bt.cost}" ${affordable(bt.cost) ? '' : 'disabled'} title="${esc(bt.kind === 'resource' ? `Earns up to ${bt.income}/s` : `Trains ${bt.trains.map((u) => UNIT_TYPES[u].name).join(', ')}`)}">${esc(bt.name)}<span>⚜ ${bt.cost}</span></button>`;
        }
        html += '</div>';
      }
    }
    this.panel.innerHTML = html;
  }
}
