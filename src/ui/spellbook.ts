import { abilitiesOf, abilityState, isHero, LEVEL_XP, MAX_LEVEL, spellsFor, spellState } from '../sim/heroes';
import { UNIT_TYPES } from '../sim/units';
import { hpFraction, isDead, issue, TICK_RATE, type Battalion, type World } from '../sim/world';
import type { Input } from '../render/input';
import { ABILITIES } from '../sim/heroes';
import { abilityIcon, esc, heroPortrait, icon, spellIcon } from './icons';

const secs = (ticks: number) => Math.ceil(Math.max(0, ticks) / TICK_RATE);

/**
 * Bottom right: the spellbook, paid for in power points earned from kills,
 * and a button for your hero. When a hero is selected its portrait, level and
 * abilities appear in the hero panel beside the selection card.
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
    this.book.className = 'plaque dark';
    this.heroPanel = document.createElement('div');
    this.heroPanel.id = 'hero-panel';
    this.heroPanel.className = 'plaque dark';
    document.getElementById('context')!.prepend(this.heroPanel);
    document.body.append(this.book);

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
      let html = `<div class="top"><h3>Spellbook</h3><div class="power" data-tip="${esc('<b>Power points</b><p>Earned by defeating enemy soldiers. Spend them on spells.</p>')}"><img src="${icon('h-power')}" alt="">${Math.floor(p.power)}</div></div>`;
      if (hero) {
        const u = UNIT_TYPES[hero.type];
        html += `<button class="heroline" data-act="hero" aria-label="Select ${esc(u.name)}"><span class="portrait"><img src="${heroPortrait(hero.type)}" alt=""><span class="lvl">${hero.level}</span></span><span><b>${esc(u.name.split(',')[0])}</b><span>${Math.round(hpFraction(hero) * 100)}% health</span></span></button>`;
      } else {
        html += `<div class="none">No hero in the field. Train one at your fortress.</div>`;
      }
      html += '<div class="seals">';
      for (const s of spells) {
        const state = spellState(w, this.player, s);
        const cd = secs((p.spellReady[s.id] ?? 0) - w.tick);
        const aiming = this.input.casting?.id === s.id;
        const tip = `<b>${esc(s.name)}</b><p>${esc(s.desc)}</p><div class="stats"><span class="${state === 'cost' ? 'bad' : ''}">Costs <b>${s.cost}</b> power</span><span>Recharge <b>${s.cooldown}s</b></span></div>`;
        html += `<button class="seal ${aiming ? 'aiming' : ''}" data-act="spell" data-id="${s.id}" ${state === 'ready' ? '' : 'disabled'} aria-label="${esc(s.name)}, ${s.cost} power" data-tip="${esc(tip)}"><img src="${spellIcon(s.kind)}" alt="">${state === 'cooldown' ? `<span class="cd">${cd}</span>` : ''}<span class="s">${s.cost}</span></button>`;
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
    const hp = hpFraction(sel);
    let html = `<div class="hero-head"><span class="portrait"><img src="${heroPortrait(sel.type)}" alt=""><span class="lvl">${sel.level}</span></span>`;
    html += `<div class="meta"><div class="name">${esc(u.name)}</div><div class="bar" title="Health"><i class="${hp < 0.3 ? 'low' : hp < 0.6 ? 'mid' : ''}" style="width:${Math.round(hp * 100)}%"></i></div>`;
    html += `<div class="bar xpbar" data-tip="${esc(next === null ? '<b>Highest level</b>' : `<b>Experience</b><p>${Math.floor(sel.xp)} / ${next} to level ${sel.level + 1}. Earned by defeating enemies.</p>`)}"><i class="xp" style="width:${xpPct}%"></i></div></div></div>`;
    html += '<div class="seals">';
    abilities.forEach((a, i) => {
      const state = abilityState(w, sel, i);
      const id = u.abilities![i];
      const tip = `<b>${esc(a.name)}</b><p>${esc(a.desc)}</p><div class="stats"><span>Unlocks at level <b>${a.level}</b></span><span>Recharge <b>${a.cooldown}s</b></span></div>`;
      const over = state === 'locked' ? `<span class="cd lock"><img src="${icon('h-lock')}" alt=""></span>` : state === 'cooldown' ? `<span class="cd">${secs(sel.abilityReady[i] - w.tick)}</span>` : '';
      html += `<button class="seal" data-act="ability" data-index="${i}" ${state === 'ready' ? '' : 'disabled'} aria-label="${esc(a.name)}" data-tip="${esc(tip)}"><img src="${abilityIcon(id, ABILITIES[id].kind)}" alt="">${over}<span class="t">${esc(a.name)}</span><span class="s"><span class="kbd">${i + 1}</span></span></button>`;
    });
    html += '</div>';
    this.heroPanel.innerHTML = html;
  }
}
