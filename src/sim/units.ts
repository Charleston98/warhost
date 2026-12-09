import data from '../data/units.json';

export type UnitClass = 'infantry' | 'pike' | 'archer' | 'cavalry' | 'hero';

export interface UnitType {
  faction: string;
  name: string;
  class: UnitClass;
  /** Soldiers in a full battalion. */
  soldiers: number;
  /** Soldiers per formation row. */
  cols: number;
  /** Distance between soldiers in formation. */
  spacing: number;
  /** World units per second. */
  speed: number;
  /** Body radius for crowding and reach. */
  radius: number;
  hp: number;
  /** Melee damage per hit. */
  damage: number;
  /** Seconds between melee hits. */
  attackInterval: number;
  /** Melee reach beyond touching distance. */
  reach: number;
  /** Ranged units only. */
  range?: number;
  rangedDamage?: number;
  rangedInterval?: number;
  /** Cavalry only: damage dealt when charging into a soldier. */
  trample?: number;
  /** Resources to train a battalion. */
  cost: number;
  /** Seconds to train a battalion. */
  trainTime: number;
  /** How far this battalion sees, in world units. */
  sight: number;
  /** Heroes only: ability ids, unlocked at increasing levels. */
  abilities?: string[];
}

export type UnitTypeId = keyof typeof data;
export const UNIT_TYPES = data as Record<UnitTypeId, UnitType>;

/**
 * Damage multiplier for attacker class vs target class: the rock-paper-scissors
 * of the battlefield. Pikes beat cavalry, cavalry beats archers, archers beat
 * foot soldiers, swords beat pikes.
 */
export const COUNTERS: Record<UnitClass, Record<UnitClass, number>> = {
  pike: { infantry: 0.8, pike: 1, archer: 1, cavalry: 3.5, hero: 0.8 },
  infantry: { infantry: 1, pike: 2, archer: 1.5, cavalry: 0.6, hero: 0.8 },
  archer: { infantry: 1.9, pike: 1.9, archer: 1, cavalry: 0.4, hero: 0.5 },
  cavalry: { infantry: 1.2, pike: 0.4, archer: 2.5, cavalry: 1, hero: 0.8 },
  hero: { infantry: 1.2, pike: 1.2, archer: 1.5, cavalry: 1, hero: 1 },
};

/** Damage multiplier for an attacker class (or magic) against a target class. */
export function counter(attacker: UnitClass | 'magic', target: UnitClass): number {
  return attacker === 'magic' ? 1 : COUNTERS[attacker][target];
}

/** Damage multiplier against buildings. Foot soldiers tear buildings down; arrows barely scratch them. */
export const VS_BUILDING: Record<UnitClass | 'magic', number> = { infantry: 0.6, pike: 0.35, archer: 0.08, cavalry: 0.3, hero: 1, magic: 0.15 };
