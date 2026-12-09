import { BUILDING_TYPES, placementProblem, type BuildingTypeId, type Faction } from './buildings';
import type { UnitTypeId } from './units';
import { addBuilding, spawnBattalion, type World } from './world';

export interface FactionKit {
  name: string;
  /** One line for the menu. */
  blurb: string;
  /** Orcs: share of a slain enemy soldier's cost paid to the killer. */
  killBounty?: number;
  /** Elves: share of a battalion's cost refunded when it is wiped out. */
  refund?: number;
  fortress: BuildingTypeId;
  resource: BuildingTypeId;
  barracks: BuildingTypeId;
  range: BuildingTypeId;
  stables: BuildingTypeId;
  army: { pike: UnitTypeId; sword: UnitTypeId; archer: UnitTypeId; cav: UnitTypeId; hero: UnitTypeId };
}

export const FACTIONS: Record<Faction, FactionKit> = {
  humans: {
    name: 'Humans',
    blurb: 'Balanced all-rounders. Farms earn more.',
    fortress: 'human_fortress', resource: 'human_farm', barracks: 'human_barracks', range: 'human_range', stables: 'human_stables',
    army: { pike: 'human_spearmen', sword: 'human_swordsmen', archer: 'human_archers', cav: 'human_knights', hero: 'human_captain' },
  },
  orcs: {
    name: 'Orcs',
    blurb: 'Cheap and aggressive. Every kill pays.',
    killBounty: 0.3,
    fortress: 'orc_fortress', resource: 'orc_slaughterhouse', barracks: 'orc_pit', range: 'orc_range', stables: 'orc_den',
    army: { pike: 'orc_pikes', sword: 'orc_warriors', archer: 'orc_archers', cav: 'orc_wargs', hero: 'orc_warchief' },
  },
  dwarves: {
    name: 'Dwarves',
    blurb: 'Few, slow and very tough. Mines earn from rock.',
    fortress: 'dwarf_fortress', resource: 'dwarf_mine', barracks: 'dwarf_barracks', range: 'dwarf_range', stables: 'dwarf_pens',
    army: { pike: 'dwarf_halberds', sword: 'dwarf_axes', archer: 'dwarf_crossbows', cav: 'dwarf_boars', hero: 'dwarf_thane' },
  },
  elves: {
    name: 'Elves',
    blurb: 'Fast, fragile, deadly bows. Groves earn from woods; a lost battalion refunds 30%.',
    refund: 0.3,
    fortress: 'elf_fortress', resource: 'elf_grove', barracks: 'elf_barracks', range: 'elf_range', stables: 'elf_run',
    army: { pike: 'elf_spears', sword: 'elf_blades', archer: 'elf_archers', cav: 'elf_stags', hero: 'elf_warden' },
  },
};

export const kitOf = (w: World, owner: number) => FACTIONS[w.players[owner].faction];

/** Fortress position for each side: behind its spawn, away from the middle. */
export function fortressSpot(w: World, owner: number) {
  const s = w.map.spawns[owner];
  const away = s.x < w.map.size / 2 ? -1 : 1;
  return { x: s.x + away * 8, z: s.z };
}

/** Which way each side faces at the start: towards the middle. */
export const homeFacing = (w: World, owner: number) => (w.map.spawns[owner].x < w.map.size / 2 ? 0 : Math.PI);

/** Deploy an army: pikes and swords in front, archers behind, cavalry on the wings. */
export function deployArmy(w: World, owner: number, at: { x: number; z: number }, facing: number, reps = 1) {
  const a = kitOf(w, owner).army;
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

function placeFortresses(w: World, factions: [Faction, Faction]) {
  for (const owner of [0, 1]) {
    w.players[owner].faction = factions[owner];
    const f = fortressSpot(w, owner);
    addBuilding(w, owner, FACTIONS[factions[owner]].fortress, f.x, f.z);
  }
}

/**
 * The battle sandbox: a fortress and a full army each. The second side also
 * starts with a farm and a barracks to raid.
 */
export function setupSandbox(w: World, opts: { reps?: number; orcBase?: boolean; factions?: [Faction, Faction]; fog?: boolean } = {}) {
  w.fogEnabled = opts.fog ?? false;
  placeFortresses(w, opts.factions ?? ['humans', 'orcs']);
  if (opts.orcBase ?? true) {
    const f = fortressSpot(w, 1);
    const kit = kitOf(w, 1);
    for (const [type, dx, dz] of [[kit.resource, 2, -12], [kit.barracks, 2, 13]] as const) {
      if (!placementProblem(w, 1, type, f.x + dx, f.z + dz, true)) addBuilding(w, 1, type, f.x + dx, f.z + dz);
    }
  }
  const [west, east] = w.map.spawns;
  deployArmy(w, 0, { x: west.x + 10, z: west.z }, 0, opts.reps ?? 1);
  deployArmy(w, 1, { x: east.x - 10, z: east.z }, Math.PI, opts.reps ?? 1);
}

/** A skirmish: a fortress, the hero and a small guard each. Destroy the enemy fortress to win. */
export function setupSkirmish(w: World, factions: [Faction, Faction] = ['humans', 'orcs'], opts: { fog?: boolean } = {}) {
  w.fogEnabled = opts.fog ?? true;
  placeFortresses(w, factions);
  for (const owner of [0, 1]) {
    const s = w.map.spawns[owner];
    const facing = homeFacing(w, owner);
    const a = kitOf(w, owner).army;
    const fwd = Math.cos(facing);
    spawnBattalion(w, owner, a.sword, s.x + fwd * 8, s.z - 5, facing);
    spawnBattalion(w, owner, a.archer, s.x + fwd * 3, s.z + 5, facing);
    spawnBattalion(w, owner, a.hero, s.x + fwd * 5, s.z + 0.5, facing);
  }
}

export const fortressOf = (w: World, owner: number) =>
  w.buildings.find((b) => b.owner === owner && BUILDING_TYPES[b.type].kind === 'fortress' && b.destroyedTick < 0);
