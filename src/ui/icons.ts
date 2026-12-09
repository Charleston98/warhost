import { BUILDING_TYPES, type BuildingTypeId, type Faction } from '../sim/buildings';
import { UNIT_TYPES, type UnitTypeId } from '../sim/units';

const base = import.meta.env.BASE_URL;

/** Art lives in public/kit (the Small Realms kit plus the War of the Realms icons). */
export const kit = (file: string) => `${base}kit/${file}`;
export const icon = (name: string) => kit(`icons/${name}.svg`);

export const unitIcon = (t: UnitTypeId) => icon(`class-${UNIT_TYPES[t].class}`);

/** A building's icon follows what it does: fortress, farm/mine/grove, or what it trains. */
export function buildingIcon(t: BuildingTypeId) {
  const b = BUILDING_TYPES[t];
  if (b.kind === 'fortress') return icon('b-fortress');
  if (b.kind === 'resource') return icon(b.incomeFrom === 'rock' ? 'b-mine' : b.incomeFrom === 'trees' ? 'b-grove' : 'b-farm');
  const cls = UNIT_TYPES[b.trains[0]].class;
  return icon(cls === 'archer' ? 'b-range' : cls === 'cavalry' ? 'b-stables' : 'b-barracks');
}

const ABILITY_ICON: Record<string, string> = { quake: 'a-hammer', thorn_burst: 'a-thorn', hawk_eye: 'a-eye', sweep: 'a-cleave' };
const KIND_ICON: Record<string, string> = { rally: 'a-rally', cleave: 'a-cleave', guard: 'a-guard', warcry: 'a-warcry', frenzy: 'a-frenzy' };
export const abilityIcon = (id: string, kind: string) => icon(ABILITY_ICON[id] ?? KIND_ICON[kind] ?? 'a-rally');
export const spellIcon = (kind: string) => icon(`s-${kind}`);

/** Heroes use their people's portrait from the Small Realms kit. */
export const portrait = (f: Faction, female = false) => kit(`portrait-${f}${female ? '-f' : ''}.svg`);
export const heroPortrait = (t: UnitTypeId) => {
  const f = UNIT_TYPES[t].faction as Faction;
  return portrait(f, f === 'elves');
};

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
