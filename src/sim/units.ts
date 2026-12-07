import data from '../data/units.json';

export interface UnitType {
  faction: string;
  name: string;
  /** Soldiers in a full battalion. */
  soldiers: number;
  /** Soldiers per formation row. */
  cols: number;
  /** Distance between soldiers in formation. */
  spacing: number;
  /** World units per second. */
  speed: number;
  /** Body radius for crowding. */
  radius: number;
}

export type UnitTypeId = keyof typeof data;
export const UNIT_TYPES: Record<UnitTypeId, UnitType> = data;
