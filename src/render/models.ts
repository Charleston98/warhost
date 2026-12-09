import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { UnitTypeId } from '../sim/units';
import { colored } from './props';

/**
 * Low-poly soldier models built from primitives, facing +x. "fixed" parts keep
 * their own colours; "team" parts are tinted with the owner's colour.
 */
export interface Model {
  fixed: THREE.BufferGeometry;
  team: THREE.BufferGeometry;
}

const SKIN = '#e0b48a';
const ORC_SKIN = '#6f8f3a';
const STEEL = '#9aa0a8';
const WOOD = '#7a5a35';
const LEATHER = '#5a3b26';

const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;
const plain = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);

// --- Parts ------------------------------------------------------------------

const legs = (color: string, y = 0) => colored(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 5).translate(0, 0.3 + y, 0), color);
const humanHead = (y = 0) => colored(new THREE.SphereGeometry(0.17, 6, 4).translate(0, 1.27 + y, 0), SKIN);
const helmet = (y = 0) => colored(new THREE.ConeGeometry(0.2, 0.22, 6).translate(0, 1.46 + y, 0), STEEL);
const hood = (y = 0) => colored(new THREE.ConeGeometry(0.21, 0.34, 6).translate(-0.02, 1.4 + y, 0), '#4d5a2f');
const orcHead = (y = 0) => [
  colored(new THREE.DodecahedronGeometry(0.22, 0).translate(0.04, 1.32 + y, 0), ORC_SKIN),
  colored(new THREE.BoxGeometry(0.08, 0.08, 0.08).translate(0.22, 1.38 + y, 0.1), '#e8e0c0'),
  colored(new THREE.BoxGeometry(0.08, 0.08, 0.08).translate(0.22, 1.38 + y, -0.1), '#e8e0c0'),
];
/** A long spear held forward and up. */
const spear = (y = 0, len = 2.4) => {
  const tilt = -1.2;
  const dir = new THREE.Vector2(-Math.sin(tilt), Math.cos(tilt));
  return [
    colored(new THREE.CylinderGeometry(0.025, 0.025, len, 4).rotateZ(tilt).translate(0.25, 1.1 + y, 0.22), WOOD),
    colored(
      new THREE.ConeGeometry(0.06, 0.22, 4).rotateZ(tilt).translate(0.25 + dir.x * (len / 2 + 0.1), 1.1 + y + dir.y * (len / 2 + 0.1), 0.22),
      '#c9ccd2',
    ),
  ];
};
const sword = (y = 0) => [
  colored(new THREE.BoxGeometry(0.06, 0.75, 0.04).rotateZ(-0.7).translate(0.42, 1.05 + y, 0.26), '#c9ccd2'),
  colored(new THREE.BoxGeometry(0.06, 0.06, 0.2).translate(0.2, 0.8 + y, 0.26), '#6b5a3a'),
];
const bow = (y = 0) => [
  colored(new THREE.TorusGeometry(0.42, 0.03, 3, 8, Math.PI).rotateZ(-Math.PI / 2).translate(0.3, 1.0 + y, 0.18), WOOD),
  colored(new THREE.CylinderGeometry(0.01, 0.01, 0.84, 3).translate(0.3, 1.0 + y, 0.18), '#ddd8c8'),
];
const quiver = (y = 0) => colored(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 5).rotateZ(0.3).translate(-0.2, 1.0 + y, -0.05), LEATHER);
const axe = (y = 0) => [
  colored(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 4).rotateZ(0.5).translate(0.3, 1.0 + y, 0.32), '#5b4027'),
  colored(new THREE.BoxGeometry(0.08, 0.32, 0.26).translate(0.55, 1.4 + y, 0.32), '#7d7d80'),
];

const tabard = (y = 0) => plain(new THREE.BoxGeometry(0.34, 0.55, 0.44).translate(0, 0.85 + y, 0));
const shield = (y = 0) => plain(new THREE.BoxGeometry(0.06, 0.5, 0.4).translate(0.2, 0.85 + y, -0.25));
const orcTorso = (y = 0) => colored(new THREE.BoxGeometry(0.42, 0.55, 0.55).translate(0, 0.85 + y, 0), LEATHER);
const orcBand = (y = 0) => plain(new THREE.BoxGeometry(0.46, 0.18, 0.62).translate(0, 1.1 + y, 0));

/** A horse, 1.6 long, back at y = 1.15. */
const horse = () => [
  colored(new THREE.BoxGeometry(1.5, 0.55, 0.5).translate(0, 1.0, 0), '#6b4a30'),
  colored(new THREE.BoxGeometry(0.5, 0.35, 0.3).rotateZ(-0.7).translate(0.85, 1.35, 0), '#6b4a30'),
  colored(new THREE.BoxGeometry(0.4, 0.22, 0.24).translate(1.1, 1.55, 0), '#5a3d27'),
  ...[[0.55, 0.18], [0.55, -0.18], [-0.55, 0.18], [-0.55, -0.18]].map(([x, z]) =>
    colored(new THREE.BoxGeometry(0.12, 0.75, 0.12).translate(x, 0.38, z), '#4f3522'),
  ),
  colored(new THREE.BoxGeometry(0.1, 0.5, 0.1).rotateZ(0.6).translate(-0.85, 1.0, 0), '#3a2a1c'),
];
/** A warg: low, broad wolf. */
const warg = () => [
  colored(new THREE.BoxGeometry(1.4, 0.6, 0.6).translate(0, 0.85, 0), '#4b4741'),
  colored(new THREE.BoxGeometry(0.5, 0.45, 0.45).translate(0.85, 1.0, 0), '#4b4741'),
  colored(new THREE.BoxGeometry(0.35, 0.2, 0.25).translate(1.2, 0.92, 0), '#3b3833'),
  colored(new THREE.ConeGeometry(0.08, 0.2, 4).translate(0.8, 1.3, 0.14), '#3b3833'),
  colored(new THREE.ConeGeometry(0.08, 0.2, 4).translate(0.8, 1.3, -0.14), '#3b3833'),
  ...[[0.5, 0.2], [0.5, -0.2], [-0.5, 0.2], [-0.5, -0.2]].map(([x, z]) =>
    colored(new THREE.BoxGeometry(0.14, 0.6, 0.14).translate(x, 0.3, z), '#3b3833'),
  ),
  colored(new THREE.ConeGeometry(0.1, 0.6, 4).rotateZ(Math.PI / 2 + 0.4).translate(-0.85, 1.0, 0), '#4b4741'),
];

/** Scale a model about its feet. */
const big = (m: Model, k: number): Model => ({ fixed: m.fixed.scale(k, k, k), team: m.team.scale(k, k, k) });
const cape = (y = 0) => plain(new THREE.BoxGeometry(0.08, 0.9, 0.6).rotateZ(0.12).translate(-0.24, 0.85 + y, 0));

/** Squash or stretch a model: dwarves are short and broad, elves tall and slim. */
const shape = (m: Model, w: number, h: number): Model => ({ fixed: m.fixed.scale(w, h, w), team: m.team.scale(w, h, w) });
const BEARD = '#b0743a';
const DWARF_SKIN = '#d9a27a';
const ELF_SKIN = '#f0d2b4';
const dwarfHead = (y = 0) => [
  colored(new THREE.SphereGeometry(0.19, 6, 4).translate(0, 1.27 + y, 0), DWARF_SKIN),
  colored(new THREE.ConeGeometry(0.17, 0.42, 5).rotateZ(Math.PI).translate(0.1, 1.06 + y, 0), BEARD), // beard
  colored(new THREE.CylinderGeometry(0.21, 0.23, 0.16, 7).translate(0, 1.43 + y, 0), '#8f949b'), // iron cap
];
const elfHead = (y = 0) => [
  colored(new THREE.SphereGeometry(0.15, 6, 4).translate(0, 1.3 + y, 0), ELF_SKIN),
  colored(new THREE.ConeGeometry(0.04, 0.18, 3).rotateX(1.3).translate(0, 1.33 + y, 0.17), ELF_SKIN), // ears
  colored(new THREE.ConeGeometry(0.04, 0.18, 3).rotateX(-1.3).translate(0, 1.33 + y, -0.17), ELF_SKIN),
  colored(new THREE.BoxGeometry(0.22, 0.35, 0.26).translate(-0.08, 1.25 + y, 0), '#e8d9a0'), // long hair
];
const dwarfBody = (y = 0) => colored(new THREE.BoxGeometry(0.46, 0.55, 0.56).translate(0, 0.82 + y, 0), '#6f6a62');
const elfBody = (y = 0) => colored(new THREE.BoxGeometry(0.28, 0.6, 0.36).translate(0, 0.88 + y, 0), '#5a7a4a');
const halberd = (y = 0) => [
  colored(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 4).rotateZ(-1.0).translate(0.3, 1.05 + y, 0.26), WOOD),
  colored(new THREE.BoxGeometry(0.08, 0.36, 0.3).rotateZ(-1.0).translate(1.15, 1.6 + y, 0.26), '#b8bcc2'),
];
const crossbow = (y = 0) => [
  colored(new THREE.BoxGeometry(0.6, 0.08, 0.08).translate(0.35, 1.0 + y, 0.18), WOOD),
  colored(new THREE.BoxGeometry(0.06, 0.06, 0.6).translate(0.6, 1.0 + y, 0.18), '#6d6d72'),
];
const glaive = (y = 0) => [
  colored(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 4).rotateZ(-1.15).translate(0.28, 1.12 + y, 0.2), '#d8c38a'),
  colored(new THREE.ConeGeometry(0.06, 0.4, 4).rotateZ(-1.15).translate(1.43, 1.62 + y, 0.2), '#e4f0ff'),
];
const twinBlades = (y = 0) => [
  colored(new THREE.BoxGeometry(0.05, 0.7, 0.03).rotateZ(-0.9).translate(0.4, 1.0 + y, 0.25), '#e4f0ff'),
  colored(new THREE.BoxGeometry(0.05, 0.7, 0.03).rotateZ(-0.9).translate(0.4, 1.0 + y, -0.25), '#e4f0ff'),
];
const longbow = (y = 0) => [
  colored(new THREE.TorusGeometry(0.62, 0.025, 3, 10, Math.PI).rotateZ(-Math.PI / 2).translate(0.28, 1.05 + y, 0.16), '#d8c38a'),
  colored(new THREE.CylinderGeometry(0.008, 0.008, 1.24, 3).translate(0.28, 1.05 + y, 0.16), '#f2efe6'),
];
/** A war boar: low and heavy, with tusks. */
const boar = () => [
  colored(new THREE.BoxGeometry(1.4, 0.7, 0.75).translate(0, 0.75, 0), '#5a4030'),
  colored(new THREE.BoxGeometry(0.5, 0.5, 0.55).translate(0.85, 0.7, 0), '#4d362a'),
  colored(new THREE.ConeGeometry(0.06, 0.32, 4).rotateZ(-1.2).translate(1.15, 0.6, 0.2), '#efe6d0'),
  colored(new THREE.ConeGeometry(0.06, 0.32, 4).rotateZ(-1.2).translate(1.15, 0.6, -0.2), '#efe6d0'),
  ...[[0.45, 0.24], [0.45, -0.24], [-0.45, 0.24], [-0.45, -0.24]].map(([x, z]) => colored(new THREE.BoxGeometry(0.16, 0.45, 0.16).translate(x, 0.22, z), '#3d2b20')),
  colored(new THREE.BoxGeometry(0.9, 0.08, 0.2).translate(-0.1, 1.12, 0), '#3d2b20'), // bristles
];
/** A stag: slender, pale, with antlers. */
const stag = () => [
  colored(new THREE.BoxGeometry(1.4, 0.5, 0.42).translate(0, 1.1, 0), '#c9a77a'),
  colored(new THREE.BoxGeometry(0.4, 0.35, 0.26).rotateZ(-0.8).translate(0.8, 1.5, 0), '#c9a77a'),
  colored(new THREE.BoxGeometry(0.34, 0.2, 0.2).translate(1.05, 1.72, 0), '#b8946a'),
  ...[[0.55, 0.15], [0.55, -0.15], [-0.55, 0.15], [-0.55, -0.15]].map(([x, z]) => colored(new THREE.BoxGeometry(0.09, 0.85, 0.09).translate(x, 0.43, z), '#8f6e4c')),
  colored(new THREE.ConeGeometry(0.04, 0.6, 3).rotateZ(0.5).translate(0.9, 2.1, 0.14), '#efe6d0'),
  colored(new THREE.ConeGeometry(0.04, 0.6, 3).rotateZ(0.5).translate(0.9, 2.1, -0.14), '#efe6d0'),
];

const MODELS: Record<UnitTypeId, () => Model> = {
  dwarf_axes: () => shape({ fixed: merge([legs('#4a3c30'), dwarfBody(), ...dwarfHead(), ...axe()]), team: merge([orcBand(-0.1), plain(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 8).rotateZ(Math.PI / 2).translate(0.26, 0.85, -0.26))]) }, 1.25, 0.82),
  dwarf_halberds: () => shape({ fixed: merge([legs('#4a3c30'), dwarfBody(), ...dwarfHead(), ...halberd()]), team: merge([orcBand(-0.1)]) }, 1.25, 0.82),
  dwarf_crossbows: () => shape({ fixed: merge([legs('#4a3c30'), dwarfBody(), ...dwarfHead(), ...crossbow(), quiver()]), team: merge([orcBand(-0.1)]) }, 1.25, 0.82),
  dwarf_boars: () => {
    // A squat dwarf riding high on a boar.
    const rider = merge([dwarfBody(), ...dwarfHead(), ...axe()]).scale(1.2, 0.82, 1.2).translate(0, 0.55, 0);
    return {
      fixed: merge([...boar(), rider]),
      team: merge([plain(new THREE.BoxGeometry(0.95, 0.1, 0.8).translate(0, 1.13, 0)), orcBand(0.35)]),
    };
  },
  dwarf_thane: () =>
    big(shape({
      fixed: merge([legs('#3a3028'), colored(new THREE.BoxGeometry(0.5, 0.6, 0.6).translate(0, 0.84, 0), '#c9ccd2'), ...dwarfHead(), colored(new THREE.ConeGeometry(0.06, 0.3, 4).rotateZ(0.5).translate(0, 1.6, 0.18), '#e8c877'), colored(new THREE.ConeGeometry(0.06, 0.3, 4).rotateZ(0.5).translate(0, 1.6, -0.18), '#e8c877'), colored(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 4).rotateZ(-0.4).translate(0.35, 1.05, 0.3), WOOD), colored(new THREE.BoxGeometry(0.34, 0.26, 0.26).translate(0.6, 1.58, 0.3), '#7d7d80')]),
      team: merge([cape(), orcBand(-0.1)]),
    }, 1.25, 0.85), 1.3),
  elf_blades: () => shape({ fixed: merge([legs('#3e4a36'), elfBody(), ...elfHead(), ...twinBlades()]), team: merge([plain(new THREE.BoxGeometry(0.3, 0.4, 0.38).translate(0, 0.95, 0))]) }, 0.92, 1.12),
  elf_spears: () => shape({ fixed: merge([legs('#3e4a36'), elfBody(), ...elfHead(), ...glaive()]), team: merge([plain(new THREE.BoxGeometry(0.3, 0.4, 0.38).translate(0, 0.95, 0)), plain(new THREE.BoxGeometry(0.05, 0.55, 0.3).translate(0.18, 0.9, -0.24))]) }, 0.92, 1.12),
  elf_archers: () => shape({ fixed: merge([legs('#3e4a36'), elfBody(), ...elfHead(), ...longbow(), quiver()]), team: merge([cape(0.05)]) }, 0.92, 1.12),
  elf_stags: () => {
    const y = 0.9;
    return { fixed: merge([...stag(), elfBody(y), ...elfHead(y), ...glaive(y)]), team: merge([plain(new THREE.BoxGeometry(0.3, 0.4, 0.38).translate(0, 0.95 + y, 0)), plain(new THREE.BoxGeometry(0.9, 0.06, 0.5).translate(0, 1.38, 0))]) };
  },
  elf_warden: () =>
    big(shape({
      fixed: merge([legs('#2e3a28'), colored(new THREE.BoxGeometry(0.3, 0.62, 0.38).translate(0, 0.9, 0), '#cfd6c0'), ...elfHead(), colored(new THREE.TorusGeometry(0.17, 0.025, 3, 8).rotateX(Math.PI / 2).translate(0, 1.45, 0), '#e8c877'), ...longbow()]),
      team: merge([cape(0.05)]),
    }, 0.92, 1.12), 1.3),

  human_captain: () =>
    big(
      {
        fixed: merge([
          legs('#3a3530'),
          colored(new THREE.BoxGeometry(0.4, 0.6, 0.5).translate(0, 0.88, 0), '#b9bec6'), // plate armour
          humanHead(),
          colored(new THREE.CylinderGeometry(0.2, 0.21, 0.24, 7).translate(0, 1.4, 0), '#d8dde3'), // great helm
          colored(new THREE.BoxGeometry(0.05, 0.28, 0.05).translate(0, 1.62, 0), '#e8c877'), // crest
          colored(new THREE.BoxGeometry(0.07, 1.05, 0.05).rotateZ(-0.5).translate(0.48, 1.15, 0.28), '#e4e7ea'), // longsword
          colored(new THREE.BoxGeometry(0.08, 0.08, 0.32).translate(0.24, 0.72, 0.28), '#e8c877'),
        ]),
        team: merge([cape(), plain(new THREE.BoxGeometry(0.08, 0.62, 0.5).translate(0.24, 0.9, -0.28))]),
      },
      1.35,
    ),
  orc_warchief: () =>
    big(
      {
        fixed: merge([
          legs('#2e2118'),
          colored(new THREE.BoxGeometry(0.5, 0.62, 0.62).translate(0, 0.88, 0), '#3d2b1d'),
          ...orcHead(),
          colored(new THREE.ConeGeometry(0.06, 0.32, 4).rotateZ(0.6).translate(0.02, 1.58, 0.2), '#e8e0c0'), // horns
          colored(new THREE.ConeGeometry(0.06, 0.32, 4).rotateZ(0.6).translate(0.02, 1.58, -0.2), '#e8e0c0'),
          colored(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 4).rotateZ(0.35).translate(0.35, 1.05, 0.34), '#4a3524'),
          colored(new THREE.BoxGeometry(0.1, 0.5, 0.42).translate(0.62, 1.66, 0.34), '#6d6d72'), // great axe
          colored(new THREE.BoxGeometry(0.62, 0.14, 0.7).translate(0, 1.2, 0), '#6b665d'), // pauldrons
        ]),
        team: merge([cape(0.05), orcBand(-0.25)]),
      },
      1.4,
    ),

  human_spearmen: () => ({
    fixed: merge([legs('#4a4038'), humanHead(), helmet(), ...spear()]),
    team: merge([tabard(), shield()]),
  }),
  human_swordsmen: () => ({
    fixed: merge([legs('#4a4038'), humanHead(), helmet(), ...sword()]),
    team: merge([tabard(), plain(new THREE.BoxGeometry(0.07, 0.6, 0.5).translate(0.22, 0.9, -0.22))]),
  }),
  human_archers: () => ({
    fixed: merge([legs('#4a4038'), humanHead(), hood(), ...bow(), quiver()]),
    team: merge([tabard()]),
  }),
  human_knights: () => {
    const y = 0.75; // rider sits on the horse
    return {
      fixed: merge([...horse(), humanHead(y), helmet(y), ...spear(y, 2.8)]),
      team: merge([
        plain(new THREE.BoxGeometry(0.34, 0.5, 0.44).translate(0, 0.95 + y, 0)),
        plain(new THREE.BoxGeometry(1.2, 0.3, 0.56).translate(-0.05, 0.72 + 0.3, 0)), // caparison
      ]),
    };
  },
  orc_warriors: () => ({
    fixed: merge([legs('#3b2a1e'), orcTorso(), ...orcHead(), ...axe()]),
    team: merge([orcBand()]),
  }),
  orc_pikes: () => ({
    fixed: merge([legs('#3b2a1e'), orcTorso(), ...orcHead(), ...spear(0, 2.6)]),
    team: merge([orcBand(), plain(new THREE.BoxGeometry(0.06, 0.45, 0.4).translate(0.24, 0.85, -0.25))]),
  }),
  orc_archers: () => ({
    fixed: merge([legs('#3b2a1e'), orcTorso(), ...orcHead(), ...bow(), quiver()]),
    team: merge([orcBand()]),
  }),
  orc_wargs: () => {
    const y = 0.55;
    return {
      fixed: merge([...warg(), orcTorso(y), ...orcHead(y), ...axe(y)]),
      team: merge([orcBand(y), plain(new THREE.BoxGeometry(0.8, 0.12, 0.66).translate(0, 1.18, 0))]),
    };
  },
};

export function buildModel(type: UnitTypeId): Model {
  return MODELS[type]();
}

/** An arrow along +x, 0.9 long, centred on the origin. */
export function arrowGeometry(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 3).rotateZ(Math.PI / 2), '#6b5236'),
    colored(new THREE.ConeGeometry(0.05, 0.14, 3).rotateZ(-Math.PI / 2).translate(0.45, 0, 0), '#bfc3c8'),
    colored(new THREE.BoxGeometry(0.14, 0.01, 0.1).translate(-0.36, 0, 0), '#e8e2d0'),
  ]);
}
