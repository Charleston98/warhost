import { abilitiesOf, abilityState, isHero, LEVEL_XP, MAX_LEVEL, spellsFor, spellState } from '../sim/heroes';
import { UNIT_TYPES } from '../sim/units';
import { hpFraction, isDead, issue, TICK_RATE, type Battalion, type World } from '../sim/world';
import type { Input } from '../render/input';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const secs = (ticks: number) => Math.ceil(Math.max(0, ticks) / TICK_RATE);

/**
 * Bottom-left: your hero (click to select and centre on them) and the
 * spellbook, paid for with power points earned from kills. When a hero is
 * selected, its level, experience and abilities show in the hero panel.
 */
export class Spellbook {
  private book: HTMLDivElement;
  private heroPanel: HTMLDivElement;
  private lastBook = '';
  private lastHero = '';
  onFocusHero: (hero: Battalion) => void = () => {};

  constructor(private world: World, private player: number, private input: Input) {
    this.book = document.createElement('div');
    this.book.id = 'spellbook';
    this.heroPanel = document.createElement('div');
    this.heroPanel.id = 'hero-panel';
    document.body.append(this.book, this.heroPanel);

    // Act on mousedown: these redraw as cooldowns tick, which would swallow clicks.
    this.book.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el || el.hasAttribute('disabled') || e.button !== 0) return;
      if (el.dataset.act === 'hero') {
        const hero = this.hero();
        if (hero) this.onFocusHero(hero);
      }
      if (el.dataset.act === 'spell') {
        const spell = spellsFor(this.world, this.player).find((s) => s.id === el.dataset.id)!;
        this.input.startCasting({ id: spell.id, radius: spell.radius });
      }
    });
    this.heroPanel.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el || el.hasAttribute('disabled') || e.button !== 0) return;
      const hero = this.selectedHero();
      if (hero) issue(this.world, { type: 'ability', owner: this.player, battalion: hero.id, index: Number(el.dataset.index) });
    });
  }

  private hero(): Battalion | undefined {
    return this.world.battalions.find((b) => b.owner === this.player && isHero(b) && !isDead(b));
  }

  private selectedHero(): Battalion | undefined {
    return this.world.battalions.find((b) => this.input.selected.has(b.id) && isHero(b) && !isDead(b));
  }

  update() {
    const w = this.world;
    const p = w.players[this.player];
    const hero = this.hero();
    const spells = spellsFor(w, this.player);

    // Spellbook.
    const bookSig = JSON.stringify([
      Math.floor(p.power), hero?.level, hero && Math.round(hpFraction(hero) * 20), this.input.casting?.id,
      spells.map((s) => [spellState(w, this.player, s), secs((p.spellReady[s.id] ?? 0) - w.tick)]),
    ]);
    if (bookSig !== this.lastBook) {
      this.lastBook = bookSig;
      let html = '';
      if (hero) {
        const u = UNIT_TYPES[hero.type];
        html += `<button class="hero-btn" data-act="hero" aria-label="Select ${esc(u.name)}">${esc(u.name.split(',')[0])} <span>level ${hero.level} · ${Math.round(hpFraction(hero) * 100)}%</span></button>`;
      } else {
        html += `<div class="no-hero">No hero on the field · train one at your fortress</div>`;
      }
      html += `<div class="power"><b>✦ ${Math.floor(p.power)}</b> power</div><div class="spells">`;
      for (const s of spells) {
        const state = spellState(w, this.player, s);
        const cd = secs((p.spellReady[s.id] ?? 0) - w.tick);
        const aiming = this.input.casting?.id === s.id;
        html += `<button data-act="spell" data-id="${s.id}" class="${aiming ? 'aiming' : ''}" ${state === 'ready' ? '' : 'disabled'} aria-label="${esc(s.name)}, ${s.cost} power" title="${esc(s.desc)}">${esc(s.name)}<span>${state === 'cooldown' ? `${cd}s` : `✦ ${s.cost}`}</span></button>`;
      }
      html += '</div>';
      this.book.innerHTML = html;
    }

    // Hero panel, for the selected hero.
    const sel = this.selectedHero();
    if (!sel || this.input.selectedBuilding !== null) {
      if (this.lastHero) this.heroPanel.style.display = 'none';
      this.lastHero = '';
      return;
    }
    const abilities = abilitiesOf(sel);
    const heroSig = JSON.stringify([sel.id, sel.level, Math.floor(sel.xp), Math.round(hpFraction(sel) * 100), abilities.map((_, i) => [abilityState(w, sel, i), secs(sel.abilityReady[i] - w.tick)])]);
    if (heroSig === this.lastHero) return;
    this.lastHero = heroSig;
    this.heroPanel.style.display = 'block';
    const u = UNIT_TYPES[sel.type];
    const next = sel.level < MAX_LEVEL ? LEVEL_XP[sel.level] : null;
    const prev = LEVEL_XP[sel.level - 1];
    const xpPct = next === null ? 100 : Math.round(((sel.xp - prev) / (next - prev)) * 100);
    let html = `<div class="head"><b>${esc(u.name)}</b><span class="hp">Level ${sel.level} · ${Math.round(hpFraction(sel) * 100)}% health</span></div>`;
    html += `<div class="xp" title="${next === null ? 'Highest level' : `${Math.floor(sel.xp)} / ${next} experience`}"><i style="width:${xpPct}%"></i></div><div class="buttons">`;
    abilities.forEach((a, i) => {
      const state = abilityState(w, sel, i);
      const label = state === 'locked' ? `Level ${a.level}` : state === 'cooldown' ? `${secs(sel.abilityReady[i] - w.tick)}s` : `key ${i + 1}`;
      html += `<button data-act="ability" data-index="${i}" ${state === 'ready' ? '' : 'disabled'} aria-label="${esc(a.name)}" title="${esc(a.desc)}">${esc(a.name)}<span>${label}</span></button>`;
    });
    html += '</div>';
    this.heroPanel.innerHTML = html;
  }
}
