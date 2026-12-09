import abilityData from '../data/abilities.json';
import spellData from '../data/spells.json';
import type { Faction } from './buildings';
import { isBlocked } from './map';
import { UNIT_TYPES, type UnitTypeId } from './units';
import {
  aliveCount, collideTerrain, hurt, isDead, spawnBattalion, TICK_RATE, type Battalion, type World,
} from './world';

// ---------------------------------------------------------------------------
// Data

export type AbilityKind = 'rally' | 'cleave' | 'guard' | 'warcry' | 'frenzy';

export interface Ability {
  name: string;
  /** Hero level needed. */
  level: number;
  /** Seconds. */
  cooldown: number;
  kind: AbilityKind;
  radius: number;
  /** Damage for cleaves; otherwise the strength of the buff. */
  amount: number;
  morale?: number;
  /** Seconds the buff lasts. */
  duration: number;
  desc: string;
}

export type SpellKind = 'heal' | 'volley' | 'inspire' | 'terror' | 'summon';

export interface Spell {
  id: string;
  name: string;
  /** Power points. */
  cost: number;
  /** Seconds. */
  cooldown: number;
  kind: SpellKind;
  radius: number;
  amount?: number;
  count?: number;
  duration?: number;
  unit?: UnitTypeId;
  desc: string;
}

export const ABILITIES = abilityData as Record<string, Ability>;
export const SPELLS = spellData as Record<Faction, Spell[]>;

/** Experience needed to reach each level (index = level - 1). */
export const LEVEL_XP = [0, 150, 400, 800, 1400];
export const MAX_LEVEL = LEVEL_XP.length;
/** Each level above the first adds this much to a hero's health and damage. */
const PER_LEVEL = 0.12;

/** A drawing hint for the renderer: something happened here. */
export interface Effect {
  kind: AbilityKind | SpellKind;
  owner: number;
  x: number;
  z: number;
  radius: number;
  tick: number;
}

// ---------------------------------------------------------------------------
// Buffs: temporary multipliers on a battalion.

export interface Buff {
  value: number;
  until: number;
}

export interface Buffs {
  damage?: Buff;
  defense?: Buff;
  haste?: Buff;
  steadfast?: Buff;
}

const active = (w: World, b: Buff | undefined) => !!b && w.tick < b.until;

function addBuff(w: World, b: Battalion, key: keyof Buffs, value: number, seconds: number) {
  const until = w.tick + Math.round(seconds * TICK_RATE);
  const cur = b.buffs[key];
  // A stronger or longer buff replaces a weaker one; they don't stack.
  if (!cur || !active(w, cur) || value >= cur.value) b.buffs[key] = { value, until: Math.max(until, active(w, cur) && cur!.value === value ? cur!.until : 0) };
}

export const isHero = (b: Battalion) => UNIT_TYPES[b.type].class === 'hero';

/** Outgoing damage: hero level and any damage buff. */
export function damageMultiplier(w: World, b: Battalion): number {
  const level = isHero(b) ? 1 + PER_LEVEL * (b.level - 1) : 1;
  return level * (active(w, b.buffs.damage) ? 1 + b.buffs.damage!.value : 1);
}

/** Incoming damage: reduced while guarded. */
export function defenseMultiplier(w: World, b: Battalion): number {
  return active(w, b.buffs.defense) ? 1 - b.buffs.defense!.value : 1;
}

/** Attack speed: more than 1 while frenzied. */
export function hasteMultiplier(w: World, b: Battalion): number {
  return active(w, b.buffs.haste) ? 1 + b.buffs.haste!.value : 1;
}

/** Heroes never rout; nor do battalions under Hold the Line or Banners High. */
export function isSteadfast(w: World, b: Battalion): boolean {
  return isHero(b) || active(w, b.buffs.steadfast);
}

/** Health of one soldier at full strength (heroes grow with level). */
export function maxHp(b: Battalion): number {
  const hp = UNIT_TYPES[b.type].hp;
  return isHero(b) ? hp * (1 + PER_LEVEL * (b.level - 1)) : hp;
}

// ---------------------------------------------------------------------------
// Heroes

/** Experience from a kill; levelling up also raises the hero's health. */
export function grantXp(b: Battalion, xp: number) {
  b.xp += xp;
  while (b.level < MAX_LEVEL && b.xp >= LEVEL_XP[b.level]) {
    const before = maxHp(b);
    b.level++;
    const gain = maxHp(b) - before;
    for (const s of b.soldiers) if (s.alive) s.hp += gain;
  }
}

export function abilitiesOf(b: Battalion): Ability[] {
  return (UNIT_TYPES[b.type].abilities ?? []).map((id) => ABILITIES[id]);
}

export type AbilityState = 'ready' | 'locked' | 'cooldown';

export function abilityState(w: World, b: Battalion, index: number): AbilityState {
  const a = abilitiesOf(b)[index];
  if (!a || b.level < a.level) return 'locked';
  return w.tick < b.abilityReady[index] ? 'cooldown' : 'ready';
}

/** Allied (or enemy) battalions with a soldier within r of a point. */
function battalionsNear(w: World, owner: number, allies: boolean, x: number, z: number, r: number): Battalion[] {
  return w.battalions.filter(
    (b) => !isDead(b) && (b.owner === owner) === allies && b.soldiers.some((s) => s.alive && Math.hypot(s.x - x, s.z - z) <= r),
  );
}

export function useAbility(w: World, hero: Battalion, index: number) {
  if (!isHero(hero) || abilityState(w, hero, index) !== 'ready') return;
  const a = abilitiesOf(hero)[index];
  const me = hero.soldiers.find((s) => s.alive);
  if (!me) return;
  hero.abilityReady[index] = w.tick + Math.round(a.cooldown * TICK_RATE);
  w.effects.push({ kind: a.kind, owner: hero.owner, x: me.x, z: me.z, radius: a.radius, tick: w.tick });

  switch (a.kind) {
    case 'rally':
      for (const b of battalionsNear(w, hero.owner, true, me.x, me.z, a.radius)) {
        b.morale = Math.min(100, b.morale + (a.morale ?? 0));
        addBuff(w, b, 'damage', a.amount, a.duration);
      }
      break;
    case 'warcry':
      for (const b of battalionsNear(w, hero.owner, false, me.x, me.z, a.radius)) b.morale -= a.morale ?? 0;
      for (const b of battalionsNear(w, hero.owner, true, me.x, me.z, a.radius)) addBuff(w, b, 'damage', a.amount, a.duration);
      break;
    case 'guard':
      for (const b of battalionsNear(w, hero.owner, true, me.x, me.z, a.radius)) {
        addBuff(w, b, 'defense', a.amount, a.duration);
        addBuff(w, b, 'steadfast', 1, a.duration);
      }
      break;
    case 'frenzy':
      for (const b of battalionsNear(w, hero.owner, true, me.x, me.z, a.radius)) addBuff(w, b, 'haste', a.amount, a.duration);
      break;
    case 'cleave': {
      const dmg = a.amount * damageMultiplier(w, hero);
      for (const b of battalionsNear(w, hero.owner, false, me.x, me.z, a.radius)) {
        for (const s of b.soldiers) {
          const d = Math.hypot(s.x - me.x, s.z - me.z);
          if (!s.alive || d > a.radius) continue;
          hurt(w, b, s, dmg, me.x, me.z, hero);
          if (!s.alive) continue;
          // Knocked down and back.
          s.stun = 15;
          const ox = s.x, oz = s.z;
          s.x += ((s.x - me.x) / (d || 1)) * 1.2;
          s.z += ((s.z - me.z) / (d || 1)) * 1.2;
          collideTerrain(w, s, ox, oz);
        }
      }
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Spellbook

export function spellsFor(w: World, owner: number): Spell[] {
  return SPELLS[w.players[owner].faction];
}

export type SpellState = 'ready' | 'cost' | 'cooldown';

export function spellState(w: World, owner: number, spell: Spell): SpellState {
  const p = w.players[owner];
  if (w.tick < (p.spellReady[spell.id] ?? 0)) return 'cooldown';
  return p.power >= spell.cost ? 'ready' : 'cost';
}

export function castSpell(w: World, owner: number, id: string, x: number, z: number) {
  const spell = spellsFor(w, owner).find((s) => s.id === id);
  if (!spell || spellState(w, owner, spell) !== 'ready') return;
  if (x < 2 || z < 2 || x > w.map.size - 2 || z > w.map.size - 2) return;
  const p = w.players[owner];
  p.power -= spell.cost;
  p.spellReady[spell.id] = w.tick + Math.round(spell.cooldown * TICK_RATE);
  w.effects.push({ kind: spell.kind, owner, x, z, radius: spell.radius, tick: w.tick });

  switch (spell.kind) {
    case 'heal':
      for (const b of battalionsNear(w, owner, true, x, z, spell.radius)) {
        const full = maxHp(b);
        for (const s of b.soldiers) if (s.alive && Math.hypot(s.x - x, s.z - z) <= spell.radius) s.hp = Math.min(full, s.hp + full * spell.amount!);
      }
      break;
    case 'volley':
      // Arrows fall over two seconds from high above.
      for (let k = 0; k < spell.count!; k++) {
        const a = w.rng.next() * Math.PI * 2, r = Math.sqrt(w.rng.next()) * spell.radius;
        const tx = x + Math.cos(a) * r, tz = z + Math.sin(a) * r;
        const t0 = w.tick + w.rng.int(TICK_RATE * 2);
        w.projectiles.push({ owner, from: -1, cls: 'magic', damage: spell.amount!, x0: tx - 14, z0: tz - 6, x1: tx, z1: tz, tick0: t0, tick1: t0 + 18 });
      }
      break;
    case 'inspire':
      for (const b of battalionsNear(w, owner, true, x, z, spell.radius)) {
        b.morale = 100;
        addBuff(w, b, 'steadfast', 1, spell.duration ?? 20);
      }
      break;
    case 'terror':
      for (const b of battalionsNear(w, owner, false, x, z, spell.radius)) b.morale -= spell.amount!;
      break;
    case 'summon': {
      const at = w.pathfinder.nearestPassable({ x, z }, 10);
      if (!at || isBlocked(w.map, at.x, at.z)) {
        // Nowhere to stand: refund.
        p.power += spell.cost;
        p.spellReady[spell.id] = 0;
        return;
      }
      const fresh = spawnBattalion(w, owner, spell.unit!, at.x, at.z, 0);
      // Face the nearest enemy.
      const foe = w.battalions.filter((b) => b.owner !== owner && !isDead(b) && aliveCount(b) > 0).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      if (foe) fresh.facing = fresh.endFacing = Math.atan2(foe.z - at.z, foe.x - at.x);
      break;
    }
  }
}
