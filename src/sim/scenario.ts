import { BUILDING_TYPES, placementProblem, type BuildingTypeId } from './buildings';
import type { UnitTypeId } from './units';
import { addBuilding, spawnBattalion, type World } from './world';

export const FACTIONS: Record<number, {
  fortress: BuildingTypeId;
  resource: BuildingTypeId;
  barracks: BuildingTypeId;
  army: { pike: UnitTypeId; sword: UnitTypeId; archer: UnitTypeId; cav: UnitTypeId; hero: UnitTypeId };
}> = {
  0: {
    fortress: 'human_fortress', resource: 'human_farm', barracks: 'human_barracks',
    army: { pike: 'human_spearmen', sword: 'human_swordsmen', archer: 'human_archers', cav: 'human_knights', hero: 'human_captain' },
  },
  1: {
    fortress: 'orc_fortress', resource: 'orc_slaughterhouse', barracks: 'orc_pit',
    army: { pike: 'orc_pikes', sword: 'orc_warriors', archer: 'orc_archers', cav: 'orc_wargs', hero: 'orc_warchief' },
  },
};

/** Fortress position for each side: behind its spawn, away from the middle. */
export function fortressSpot(w: World, owner: number) {
  const s = w.map.spawns[owner];
  const away = s.x < w.map.size / 2 ? -1 : 1;
  return { x: s.x + away * 8, z: s.z };
}

/** Deploy an army: pikes and swords in front, archers behind, cavalry on the wings. */
export function deployArmy(w: World, owner: number, at: { x: number; z: number }, facing: number, reps = 1) {
  const a = FACTIONS[owner].army;
  const fwdX = Math.cos(facing), fwdZ = Math.sin(facing);
  const latX = -fwdZ, latZ = fwdX;
  const place = (type: UnitTypeId, fwd: number, lat: number) =>
    spawnBattalion(w, owner, type, at.x + fwdX * fwd + latX * lat, at.z + fwdZ * fwd + latZ * lat, facing);
  // Extra armies (stress tests) go in a second row and a second column.
  for (let r = 0; r < reps; r++) {
    const fwd = (r % 2) * 18;
    const side = r < 2 ? 0 : 48 * (r % 2 ? 1 : -1);
    place(a.pike, fwd, side - 4);
    place(a.sword, fwd, side + 4);
    place(a.sword, fwd, side - 12);
    place(a.pike, fwd, side + 12);
    place(a.archer, fwd - 8, side - 5);
    place(a.archer, fwd - 8, side + 5);
    place(a.cav, fwd - 4, side - 21);
    place(a.cav, fwd - 4, side + 21);
  }
  // The hero stands behind the front line.
  place(a.hero, -3, 0);
}

/**
 * The skirmish start: each side gets a fortress and an army in front of it.
 * The orcs (who don't build yet) also start with a farm and a barracks to raid.
 */
export function setupSkirmish(w: World, opts: { reps?: number; orcBase?: boolean } = {}) {
  for (const owner of [0, 1]) {
    const f = fortressSpot(w, owner);
    addBuilding(w, owner, FACTIONS[owner].fortress, f.x, f.z);
  }
  if (opts.orcBase ?? true) {
    const f = fortressSpot(w, 1);
    for (const [type, dx, dz] of [[FACTIONS[1].resource, 2, -12], [FACTIONS[1].barracks, 2, 13]] as const) {
      if (!placementProblem(w, 1, type, f.x + dx, f.z + dz, true)) addBuilding(w, 1, type, f.x + dx, f.z + dz);
    }
  }
  const [west, east] = w.map.spawns;
  deployArmy(w, 0, { x: west.x + 10, z: west.z }, 0, opts.reps ?? 1);
  deployArmy(w, 1, { x: east.x - 10, z: east.z }, Math.PI, opts.reps ?? 1);
}

export const fortressOf = (w: World, owner: number) =>
  w.buildings.find((b) => b.owner === owner && BUILDING_TYPES[b.type].kind === 'fortress');
