import { COUNTERS, UNIT_TYPES } from './units';
import { isDead, isMoving, isRouting, issue, type World } from './world';

/**
 * A very simple battle AI for testing combat: every couple of seconds, each
 * idle battalion attacks the enemy it is best placed to beat, weighing
 * distance against the counter table. Not the M4 skirmish AI.
 */
export function runBattleAi(w: World, owner: number) {
  if (w.tick % 40 !== owner * 7) return;
  const enemies = w.battalions.filter((b) => b.owner !== owner && !isDead(b));
  if (!enemies.length) return;
  for (const b of w.battalions) {
    if (b.owner !== owner || isDead(b) || isRouting(b) || b.target !== null || isMoving(b)) continue;
    const cls = UNIT_TYPES[b.type].class;
    let best = enemies[0], bestScore = Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.x - b.x, e.z - b.z);
      const score = d / COUNTERS[cls][UNIT_TYPES[e.type].class];
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    issue(w, { type: 'attack', owner, battalions: [b.id], target: best.id });
  }
}
