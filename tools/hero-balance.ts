/** Balance check for heroes: a level 1 and a level 5 hero against each battalion type. Run: npx tsx tools/hero-balance.ts */
import { grantXp } from '../src/sim/heroes';
import { UNIT_TYPES, type UnitTypeId } from '../src/sim/units';
import { aliveCount, createWorld, hpFraction, isDead, isRouting, issue, spawnBattalion, step, TICK_RATE } from '../src/sim/world';

const types = (Object.keys(UNIT_TYPES) as UnitTypeId[]).filter((t) => UNIT_TYPES[t].class !== 'hero');
for (const hero of ['human_captain', 'orc_warchief'] as UnitTypeId[]) {
  for (const level of [1, 5]) {
    const row: string[] = [];
    for (const t of types) {
      const w = createWorld(1, 128, { flat: true });
      const h = spawnBattalion(w, 0, hero, 50, 64, 0);
      if (level === 5) grantXp(h, 99999);
      const b = spawnBattalion(w, 1, t, 75, 64, Math.PI);
      issue(w, { type: 'attack', owner: 0, battalions: [h.id], target: b.id });
      issue(w, { type: 'attack', owner: 1, battalions: [b.id], target: h.id });
      let k = 0;
      while (k++ < TICK_RATE * 120 && !isDead(h) && !isDead(b) && !isRouting(b)) step(w);
      const res = isDead(h) ? 'LOSE' : isDead(b) || isRouting(b) ? 'win' : 'draw';
      row.push(`${t.replace(/^(human|orc)_/, '')}:${res}(${Math.round(hpFraction(h) * 100)}%hp,${aliveCount(b)}left,${Math.round(k / TICK_RATE)}s)`);
    }
    console.log(`${hero} L${level}: ${row.join('  ')}`);
  }
}
