import { BUILDING_TYPES, isComplete, isDestroyed } from '../sim/buildings';
import { UNIT_TYPES } from '../sim/units';
import { isDead, TICK_RATE, type World } from '../sim/world';

export type FeedKind = 'info' | 'good' | 'warn' | 'bad';

/** The yellow-and-white event log in the top right corner. */
export class Feed {
  private el: HTMLDivElement;
  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'feed';
    document.body.appendChild(this.el);
  }
  push(text: string, kind: FeedKind = 'info') {
    const line = document.createElement('div');
    line.className = `line ${kind}`;
    line.textContent = text;
    this.el.appendChild(line);
    while (this.el.children.length > 6) this.el.firstChild!.remove();
    setTimeout(() => line.classList.add('out'), 9000);
    setTimeout(() => line.remove(), 9800);
  }
}

/** Watches the world and reports what happened to the player. */
export class Notifier {
  private seenBattalions = new Set<number>();
  private buildingDone = new Map<number, boolean>();
  private heroLevel = new Map<number, number>();
  private heroDead = new Set<number>();
  private lastAlert = -1000;
  private lastHp = new Map<number, number>();
  private primed = false;

  constructor(private feed: Feed, private player: number) {}

  update(w: World) {
    if (!this.primed) {
      // Don't announce the starting position.
      for (const b of w.battalions) this.seenBattalions.add(b.id);
      for (const b of w.buildings) this.buildingDone.set(b.id, isComplete(b));
      this.primed = true;
    }
    for (const b of w.buildings) {
      if (b.owner !== this.player) continue;
      if (!isDestroyed(b) && isComplete(b) && this.buildingDone.get(b.id) === false) this.feed.push(`Construction Complete: ${BUILDING_TYPES[b.type].name}`, 'good');
      this.buildingDone.set(b.id, isComplete(b));
      const hp = this.lastHp.get(b.id) ?? b.hp;
      if (b.hp < hp - 1 && w.tick - this.lastAlert > TICK_RATE * 12) {
        this.lastAlert = w.tick;
        this.feed.push(`Your ${BUILDING_TYPES[b.type].name} is under attack!`, 'bad');
      }
      this.lastHp.set(b.id, b.hp);
    }
    for (const b of w.battalions) {
      if (b.owner !== this.player) continue;
      const u = UNIT_TYPES[b.type];
      if (!this.seenBattalions.has(b.id)) {
        this.seenBattalions.add(b.id);
        this.feed.push(`Training Complete: ${u.name.split(',')[0]}`, 'good');
      }
      if (u.class === 'hero') {
        const prev = this.heroLevel.get(b.id);
        if (prev !== undefined && b.level > prev) this.feed.push(`${u.name.split(',')[0]} reached level ${b.level}`, 'good');
        this.heroLevel.set(b.id, b.level);
        if (isDead(b) && !this.heroDead.has(b.id)) {
          this.heroDead.add(b.id);
          this.feed.push(`${u.name.split(',')[0]} has fallen!`, 'bad');
        }
      } else if (isDead(b) && !this.heroDead.has(b.id)) {
        this.heroDead.add(b.id);
        if (w.tick - this.lastAlert > TICK_RATE * 8) {
          this.lastAlert = w.tick;
          this.feed.push(`${u.name} destroyed`, 'warn');
        }
      }
    }
  }
}
