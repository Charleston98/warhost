/** Helpers for staging battles in tests and tuning scripts. */
import { UNIT_TYPES, type UnitTypeId } from '../src/sim/units';
import { aliveCount, createWorld, hpFraction, isDead, isRouting, issue, spawnBattalion, step, TICK_RATE, type Battalion } from '../src/sim/world';

export interface DuelResult {
  winner: 'a' | 'b' | 'draw';
  seconds: number;
  a: { alive: number; hp: number; routed: boolean };
  b: { alive: number; hp: number; routed: boolean };
}

const out = (b: Battalion) => isDead(b) || isRouting(b);

/** Two battalions on a flat field, `gap` apart, both ordered to attack. */
export function duel(aType: UnitTypeId, bType: UnitTypeId, seed = 1, gap = 40, bAttacks = true): DuelResult {
  const w = createWorld(seed, 128, { flat: true });
  const a = spawnBattalion(w, 0, aType, 64 - gap / 2, 64, 0);
  const b = spawnBattalion(w, 1, bType, 64 + gap / 2, 64, Math.PI);
  issue(w, { type: 'attack', owner: 0, battalions: [a.id], target: b.id });
  if (bAttacks) issue(w, { type: 'attack', owner: 1, battalions: [b.id], target: a.id });
  let t = 0;
  const max = TICK_RATE * 180;
  const routedA = () => isRouting(a), routedB = () => isRouting(b);
  let ra = false, rb = false;
  while (t < max && !out(a) && !out(b)) {
    step(w);
    t++;
    ra ||= routedA();
    rb ||= routedB();
  }
  const winner = out(b) && !out(a) ? 'a' : out(a) && !out(b) ? 'b' : 'draw';
  const info = (x: Battalion, r: boolean) => ({ alive: aliveCount(x), hp: +hpFraction(x).toFixed(2), routed: r });
  return { winner, seconds: t / TICK_RATE, a: info(a, ra), b: info(b, rb) };
}

export const ALL_TYPES = Object.keys(UNIT_TYPES) as UnitTypeId[];
