import { BUILDING_TYPES, canTrain, footprint, heroBusy, isComplete, isDestroyed, landIncome, placementProblem, type Building, type BuildingTypeId } from './buildings';
import { abilitiesOf, abilityState, isHero, spellsFor, spellState } from './heroes';
import { fortressOf, fortressSpot, kitOf } from './scenario';
import { canSee, knows } from './vision';
import { COUNTERS, UNIT_TYPES, type UnitClass, type UnitTypeId } from './units';
import { battalionById, hpFraction, isDead, isMoving, isRouting, issue, TICK_RATE, type Battalion, type World } from './world';

export type Difficulty = 'easy' | 'normal' | 'hard';

interface Params {
  /** Ticks between decisions. */
  think: number;
  farms: number;
  /** Second barracks. */
  extraBarracks: boolean;
  /** Pick units that counter the enemy's army. */
  counters: boolean;
  spells: boolean;
  /** Seconds before the first attack. */
  firstAttack: number;
  /** Army value (resources, scaled by health) needed to launch the first wave. Later waves need more. */
  waveStrength: number;
  maxBattalions: number;
  /** Income multiplier: the hard AI gets a modest bonus. */
  income: number;
}

export const DIFFICULTY: Record<Difficulty, Params> = {
  easy: { think: 40, farms: 3, extraBarracks: false, counters: false, spells: false, firstAttack: 420, waveStrength: 2400, maxBattalions: 8, income: 0.8 },
  normal: { think: 20, farms: 5, extraBarracks: false, counters: true, spells: true, firstAttack: 300, waveStrength: 2800, maxBattalions: 14, income: 1 },
  hard: { think: 10, farms: 7, extraBarracks: true, counters: true, spells: true, firstAttack: 210, waveStrength: 2600, maxBattalions: 20, income: 1.2 },
};

type Mode = 'gather' | 'attack' | 'defend';

const DEFEND_RADIUS = 34;
const ENGAGE_RADIUS = 20;

/**
 * The computer opponent. It plays under the same fog of war as a person: it
 * reacts to enemies it can see, remembers what kinds of units it has met, and
 * knows where the enemy starts but not what they have built until it finds
 * it. It plays by issuing the same commands a player would. One instance per
 * computer player; call tick() every sim tick.
 */
export class SkirmishAi {
  readonly params: Params;
  mode: Mode = 'gather';
  wave = 0;
  private waveStart = 0;
  private heroRetreatUntil = 0;
  private rallySet = new Set<number>();
  private unitTurn = 0;
  /** The most of each class of enemy it has seen at once. */
  private seenClasses = new Map<UnitClass, number>();

  constructor(readonly owner: number, readonly difficulty: Difficulty = 'normal') {
    this.params = DIFFICULTY[difficulty];
  }

  /** Apply the difficulty's income multiplier. Call once at the start. */
  setup(w: World) {
    w.players[this.owner].incomeMult = this.params.income;
  }

  tick(w: World) {
    const me = w.players[this.owner];
    this.bank = () => me.resources;
    if (w.winner !== null || me.defeated) return;
    if (w.tick % this.params.think !== (this.owner * 3) % this.params.think) return;
    const fortress = fortressOf(w, this.owner);
    if (!fortress) return;
    this.build(w, fortress);
    this.train(w, fortress);
    this.command(w, fortress);
    this.useHero(w, fortress);
    if (this.params.spells) this.castSpells(w);
  }

  // -------------------------------------------------------------------------
  // Economy

  private mine(w: World) {
    return w.buildings.filter((b) => b.owner === this.owner && !isDestroyed(b));
  }

  /** What to build, in order. */
  private plan(w: World): BuildingTypeId[] {
    const k = kitOf(w, this.owner);
    const p = this.params;
    const order: BuildingTypeId[] = [k.resource, k.barracks, k.resource, k.range];
    if (p.farms >= 3) order.push(k.resource);
    order.push(k.stables);
    for (let i = 3; i < p.farms; i++) order.push(k.resource);
    if (p.extraBarracks) order.splice(6, 0, k.barracks);
    // Money piling up: more barracks, to turn it into soldiers faster.
    const extra = Math.min(2, Math.floor(w.players[this.owner].resources / 1500));
    for (let i = 0; i < extra; i++) order.push(k.barracks, k.range);
    return order;
  }

  private build(w: World, fortress: Building) {
    const mine = this.mine(w);
    if (mine.filter((b) => !isComplete(b)).length >= 2) return;
    // The first planned building we don't have enough of yet.
    const have = new Map<BuildingTypeId, number>();
    let next: BuildingTypeId | null = null;
    for (const t of this.plan(w)) {
      const owned = mine.filter((b) => b.type === t).length;
      const want = (have.get(t) ?? 0) + 1;
      have.set(t, want);
      if (owned < want) {
        next = t;
        break;
      }
    }
    if (!next || w.players[this.owner].resources < BUILDING_TYPES[next].cost) return;
    const spot = this.findSpot(w, fortress, next);
    if (spot) issue(w, { type: 'build', owner: this.owner, building: next, x: spot.x, z: spot.z });
  }

  /**
   * A place for a new building: farms behind the fortress with room to
   * spread, production buildings towards the enemy.
   */
  private findSpot(w: World, fortress: Building, type: BuildingTypeId): { x: number; z: number } | null {
    const t = BUILDING_TYPES[type];
    const enemy = this.enemyHome(w);
    const toEnemy = Math.atan2(enemy.z - fortress.z, enemy.x - fortress.x);
    const farms = this.mine(w).filter((b) => BUILDING_TYPES[b.type].kind === 'resource');
    let best: { x: number; z: number } | null = null, bestScore = -Infinity;
    for (let r = 11; r <= 29; r += 3) {
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * Math.PI * 2;
        const f = footprint(type, fortress.x + Math.cos(a) * r, fortress.z + Math.sin(a) * r);
        if (placementProblem(w, this.owner, type, f.x, f.z)) continue;
        const forward = Math.cos(a - toEnemy); // 1 = towards the enemy
        let score: number;
        if (t.kind === 'resource') {
          // Where the land pays best, preferably not on the side facing the enemy.
          score = landIncome(w, type, f.x, f.z, farms) * 3 - forward * 2 - r * 0.1;
        } else {
          score = forward * 8 - r * 0.3;
        }
        if (score > bestScore) {
          bestScore = score;
          best = f;
        }
      }
    }
    return best;
  }

  /** The enemy fortress if it has been seen; otherwise where the enemy starts (everyone knows that). */
  private enemyHome(w: World) {
    const foe = w.buildings.find((b) => b.owner !== this.owner && !isDestroyed(b) && BUILDING_TYPES[b.type].kind === 'fortress' && knows(w, this.owner, b));
    return foe ?? fortressSpot(w, this.owner === 0 ? 1 : 0);
  }

  /** Where the army gathers between attacks: in front of the base. */
  private gatherPoint(w: World, fortress: Building) {
    const enemy = this.enemyHome(w);
    const d = Math.hypot(enemy.x - fortress.x, enemy.z - fortress.z) || 1;
    const p = { x: fortress.x + ((enemy.x - fortress.x) / d) * 20, z: fortress.z + ((enemy.z - fortress.z) / d) * 20 };
    return w.pathfinder.nearestPassable(p, 10) ?? p;
  }

  // -------------------------------------------------------------------------
  // Training

  /** The army grows a little with each wave, and when money is piling up. */
  private maxBattalions() {
    return this.params.maxBattalions + Math.min(8, 2 * this.wave) + (this.wave === 0 && this.bank() > 1500 ? 2 : 0);
  }

  private bank = () => 0;

  private army(w: World): Battalion[] {
    return w.battalions.filter((b) => b.owner === this.owner && !isDead(b));
  }

  private train(w: World, fortress: Building) {
    const me = w.players[this.owner];
    const kit = kitOf(w, this.owner);
    const army = this.army(w);
    const production = this.mine(w).filter((b) => isComplete(b) && BUILDING_TYPES[b.type].kind === 'production');

    // The hero, once there's a barracks to back them up.
    const hero = kit.army.hero;
    if (production.length && !heroBusy(w, this.owner, hero) && me.resources >= UNIT_TYPES[hero].cost + 150) {
      issue(w, { type: 'train', owner: this.owner, building: fortress.id, unit: hero });
      return;
    }

    // Keep money for the next building early on.
    const reserve = this.mine(w).length < 4 ? 200 : 0;
    const queued = production.reduce((n, b) => n + b.queue.length, 0);
    if (army.length + queued >= this.maxBattalions()) return;

    const gather = this.gatherPoint(w, fortress);
    for (const b of production) {
      if (!this.rallySet.has(b.id)) {
        issue(w, { type: 'rally', owner: this.owner, building: b.id, x: gather.x, z: gather.z });
        this.rallySet.add(b.id);
      }
      if (b.queue.length >= 2) continue;
      const unit = this.chooseUnit(w, BUILDING_TYPES[b.type].trains);
      if (unit && canTrain(w, b, unit) && me.resources - UNIT_TYPES[unit].cost >= reserve) {
        issue(w, { type: 'train', owner: this.owner, building: b.id, unit });
      }
    }
  }

  /** The unit that best counters what the enemy has, or simply the next in turn. */
  private chooseUnit(w: World, options: UnitTypeId[]): UnitTypeId | null {
    if (!options.length) return null;
    if (!this.params.counters || options.length === 1) return options[this.unitTurn++ % options.length];
    const enemy = this.seenClasses;
    const mine = new Map<UnitTypeId, number>();
    for (const b of this.army(w)) mine.set(b.type, (mine.get(b.type) ?? 0) + 1);
    let best = options[0], bestScore = -Infinity;
    for (const u of options) {
      const cls = UNIT_TYPES[u].class;
      let score = 1;
      for (const [e, n] of enemy) score += (COUNTERS[cls][e] - 1) * n;
      score -= (mine.get(u) ?? 0) * 0.35; // keep some variety
      if (score > bestScore) {
        bestScore = score;
        best = u;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // The army

  /** Army value: resources spent, scaled by how healthy each battalion is. */
  private strength(army: Battalion[]) {
    return army.reduce((n, b) => n + UNIT_TYPES[b.type].cost * hpFraction(b), 0);
  }

  /** The enemy battalion this one should fight: close, and one it counters. */
  private pickFoe(b: Battalion, foes: Battalion[], maxDist: number): Battalion | null {
    const cls = UNIT_TYPES[b.type].class;
    let best: Battalion | null = null, bestScore = Infinity;
    for (const f of foes) {
      const d = Math.hypot(f.x - b.x, f.z - b.z);
      if (d > maxDist) continue;
      const score = d / (this.params.counters ? COUNTERS[cls][UNIT_TYPES[f.type].class] : 1);
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  /** Enemy battalions in sight right now. */
  private visibleFoes(w: World): Battalion[] {
    return w.battalions.filter((b) => b.owner !== this.owner && !isDead(b) && canSee(w, this.owner, b));
  }

  /** Remember the mix of enemy units seen so far, to choose counters. */
  private remember(foes: Battalion[]) {
    const now = new Map<UnitClass, number>();
    for (const f of foes) now.set(UNIT_TYPES[f.type].class, (now.get(UNIT_TYPES[f.type].class) ?? 0) + 1);
    for (const [c, n] of now) this.seenClasses.set(c, Math.max(this.seenClasses.get(c) ?? 0, n));
  }

  private command(w: World, fortress: Building) {
    const army = this.army(w).filter((b) => !isRouting(b) && !(isHero(b) && w.tick < this.heroRetreatUntil));
    const foes = this.visibleFoes(w);
    this.remember(foes);
    const mine = this.mine(w);

    // Defend: enemies near our buildings come first.
    const threats = foes.filter((f) => mine.some((b) => Math.hypot(f.x - b.x, f.z - b.z) < DEFEND_RADIUS));
    if (threats.length) {
      if (this.mode !== 'defend') this.mode = 'defend';
      for (const b of army) {
        const cur = battalionById(w, b.target);
        if (cur && threats.includes(cur)) continue;
        const foe = this.pickFoe(b, threats, 80);
        if (foe) issue(w, { type: 'attack', owner: this.owner, battalions: [b.id], target: foe.id });
      }
      return;
    }
    if (this.mode === 'defend') this.mode = 'gather';

    const gather = this.gatherPoint(w, fortress);
    if (this.mode === 'gather') {
      const strength = this.strength(army);
      // Later waves wait for a bigger army, but never more than the army cap allows.
      const needed = this.params.waveStrength * (1 + 0.15 * Math.min(this.wave, 4));
      const full = army.length >= this.maxBattalions() - 1;
      if (w.tick >= this.params.firstAttack * TICK_RATE && (strength >= needed || full)) {
        this.mode = 'attack';
        this.wave++;
        this.waveStart = strength;
      } else {
        // Hold at the gathering point.
        const idle = army.filter((b) => b.target === null && b.siege === null && !isMoving(b) && Math.hypot(b.x - gather.x, b.z - gather.z) > 10);
        if (idle.length) issue(w, { type: 'move', owner: this.owner, battalions: idle.map((b) => b.id), x: gather.x, z: gather.z });
        return;
      }
    }

    // Attack: fall back if the wave has been mauled.
    if (this.strength(army) < this.waveStart * 0.35) {
      this.mode = 'gather';
      issue(w, { type: 'move', owner: this.owner, battalions: army.map((b) => b.id), x: gather.x, z: gather.z });
      return;
    }
    const target = this.attackTarget(w, army);
    const home = this.enemyHome(w);
    const idleNoTarget: Battalion[] = [];
    for (const b of army) {
      const foe = this.pickFoe(b, foes, ENGAGE_RADIUS);
      if (foe) {
        if (b.target !== foe.id && (b.target === null || !battalionById(w, b.target) || isDead(battalionById(w, b.target)!))) {
          issue(w, { type: 'attack', owner: this.owner, battalions: [b.id], target: foe.id });
        }
      } else if (target && b.target === null && b.siege !== target.id) {
        issue(w, { type: 'attack', owner: this.owner, battalions: [b.id], target: target.id });
      } else if (!target && b.target === null && !isMoving(b) && b.siege === null) {
        // No known target: march to where the enemy starts and see what's there.
        idleNoTarget.push(b);
      }
    }
    if (idleNoTarget.length) issue(w, { type: 'move', owner: this.owner, battalions: idleNoTarget.map((b) => b.id), x: home.x - Math.sign(home.x - fortress.x) * 12, z: home.z });
  }

  /**
   * What to tear down. The first wave raids farms and barracks; later waves
   * go for the fortress itself, since farms can always be rebuilt.
   */
  private attackTarget(w: World, army: Battalion[]): Building | null {
    if (!army.length) return null;
    const cx = army.reduce((n, b) => n + b.x, 0) / army.length, cz = army.reduce((n, b) => n + b.z, 0) / army.length;
    // Only buildings it has actually seen.
    const theirs = w.buildings.filter((b) => b.owner !== this.owner && !isDestroyed(b) && knows(w, this.owner, b));
    const fort = theirs.find((b) => BUILDING_TYPES[b.type].kind === 'fortress');
    if (fort && this.wave >= 2) return fort;
    const rank = (b: Building) => ({ resource: 0, production: 1, fortress: 2 })[BUILDING_TYPES[b.type].kind];
    theirs.sort((a, b) => rank(a) - rank(b) || Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz) || a.id - b.id);
    const first = theirs[0];
    // Don't wander across the map for a farm when the fortress is closer.
    if (first && fort && Math.hypot(first.x - cx, first.z - cz) > Math.hypot(fort.x - cx, fort.z - cz) + 25) return fort;
    return first ?? null;
  }

  // -------------------------------------------------------------------------
  // Hero and spells

  private useHero(w: World, fortress: Building) {
    const hero = this.army(w).find(isHero);
    if (!hero) return;
    if (hpFraction(hero) < 0.25 && w.tick >= this.heroRetreatUntil) {
      this.heroRetreatUntil = w.tick + TICK_RATE * 25;
      issue(w, { type: 'move', owner: this.owner, battalions: [hero.id], x: fortress.x + 8, z: fortress.z });
      return;
    }
    const foe = battalionById(w, hero.target);
    if (!foe || Math.hypot(foe.x - hero.x, foe.z - hero.z) > 8) return;
    abilitiesOf(hero).forEach((_, i) => {
      if (abilityState(w, hero, i) === 'ready') issue(w, { type: 'ability', owner: this.owner, battalion: hero.id, index: i });
    });
  }

  private castSpells(w: World) {
    const army = this.army(w);
    const fighting = army.filter((b) => b.target !== null && w.tick - b.lastCombatTick < TICK_RATE * 2);
    if (!fighting.length) return;
    for (const spell of spellsFor(w, this.owner)) {
      if (spellState(w, this.owner, spell) !== 'ready') continue;
      if (spell.kind === 'heal') {
        const hurt = fighting.find((b) => hpFraction(b) < 0.5 && !isHero(b));
        if (hurt) return void issue(w, { type: 'spell', owner: this.owner, spell: spell.id, x: hurt.x, z: hurt.z });
      } else if (spell.kind === 'volley' || spell.kind === 'terror') {
        const foe = battalionById(w, fighting[0].target);
        if (foe && !isDead(foe)) return void issue(w, { type: 'spell', owner: this.owner, spell: spell.id, x: foe.x, z: foe.z });
      } else if (spell.kind === 'inspire') {
        const shaken = fighting.find((b) => b.morale < 40 && !isHero(b));
        if (shaken) return void issue(w, { type: 'spell', owner: this.owner, spell: spell.id, x: shaken.x, z: shaken.z });
      } else if (spell.kind === 'summon' && this.mode !== 'gather') {
        const b = fighting[0];
        return void issue(w, { type: 'spell', owner: this.owner, spell: spell.id, x: b.x - Math.cos(b.facing) * 6, z: b.z - Math.sin(b.facing) * 6 });
      }
    }
  }
}
