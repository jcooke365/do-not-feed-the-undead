// The 13 fruit weapons as procedural models. Shared by the first-person view (large) and the
// third-person chimps / kiosk previews (small). Every model points down −Z with the grip at the origin.
// Silhouettes are deliberately different so one screenshot tells you which weapon it is.
import * as THREE from 'three';
import type { WeaponId } from '../../../shared/weapons';
import { bananaGeo, G, mesh } from './models';

const L = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const glowM = (color: string) => new THREE.MeshBasicMaterial({ color });
const C = {
  yellow: L('#ffd93b'),
  yellowD: L('#e6b422'),
  green: L('#2ecc71'),
  brown: L('#6b4a1e'),
  wood: L('#8a5a33'),
  dark: L('#2b2b2f'),
  steel: L('#9aa5b1'),
  teal: L('#17a398'),
  ice: L('#bfeaff', { emissive: new THREE.Color('#1a4a66') }),
  copper: L('#c9773b'),
  toffee: L('#9a5a1e'),
  honey: L('#ffb300', { emissive: new THREE.Color('#4a2a00') }),
  pink: L('#ff7eb3', { transparent: true, opacity: 0.85 }),
  glass: L('#d6f6ff', { transparent: true, opacity: 0.35, depthWrite: false }),
  purple: L('#5e35b1'),
  silver: L('#dfe6ee'),
  plantain: L('#7c8c2a'),
  red: L('#d32f2f'),
  gold: L('#ffcc33', { emissive: new THREE.Color('#6a4a00') }),
};

export interface WeaponModel {
  g: THREE.Group;
  /** muzzle position in model space */
  muzzle: THREE.Vector3;
  /** mini bananas showing the magazine, if any */
  ammo: THREE.Object3D[];
  /** rotating barrel cluster (belt) */
  spin?: THREE.Object3D;
  /** part that slides back while charging (pike) */
  charge?: THREE.Object3D;
  /** glow material that heats/charges */
  glow?: THREE.MeshBasicMaterial;
  /** second gun for the Twin Nanners (held in the left hand) */
  twin?: THREE.Group;
  /** liquid in the Smoothie jug */
  liquid?: THREE.Object3D;
  /** orbiting moons (Lunar) */
  orbit?: THREE.Object3D;
}

function tube(len: number, r: number, m: THREE.Material, z: number, y = 0, x = 0) {
  const t = mesh(G.cyl, m, x, y, z, r, len, r);
  t.rotation.x = Math.PI / 2;
  return t;
}
function banana(scale: number, m: THREE.Material = C.yellow) {
  const b = new THREE.Mesh(bananaGeo, m);
  b.scale.setScalar(scale);
  return b;
}
function grip(g: THREE.Group, m: THREE.Material = C.brown) {
  const gr = mesh(G.box, m, 0, -0.09, 0.08, 0.045, 0.14, 0.06);
  gr.rotation.x = 0.25;
  g.add(gr);
}
/** Ripened trim: a glowing gold band + a sparkle. */
function ripeTrim(g: THREE.Group, z: number, r: number) {
  for (const zz of [z, z + 0.08]) g.add(tube(0.025, r + 0.012, C.gold, zz));
}

function blaster(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  g.add(tube(0.5, 0.055, C.yellow, -0.05));
  g.add(tube(0.05, 0.068, ripe ? glowM('#9dff3b') : C.green, -0.31));
  grip(g);
  g.add(mesh(G.box, C.glass, 0, 0.085, 0, 0.085, 0.07, 0.26));
  const ammo: THREE.Object3D[] = [];
  for (let i = 0; i < 6; i++) {
    const b = banana(0.32);
    b.rotation.y = Math.PI / 2;
    b.position.set(0, 0.085, -0.1 + i * 0.04);
    g.add(b);
    ammo.push(b);
  }
  if (ripe) {
    ripeTrim(g, -0.2, 0.055);
    // split peel: a forked double muzzle
    for (const s of [-1, 1]) {
      const f = tube(0.12, 0.022, C.gold, -0.36, 0, s * 0.04);
      f.rotation.y = s * 0.25;
      g.add(f);
    }
  }
  return { g, muzzle: new THREE.Vector3(0, 0, -0.36), ammo };
}

function rang(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  const r = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 6, 16, Math.PI * 0.95), ripe ? L('#fff27a', { emissive: new THREE.Color('#ffb800') }) : C.yellow);
  r.rotation.set(Math.PI / 2, 0, 0.4);
  r.position.set(0, 0.02, -0.12);
  g.add(r);
  g.add(mesh(G.sphereLo, C.brown, 0.2, 0.02, -0.06, 0.04));
  g.add(mesh(G.sphereLo, C.brown, -0.17, 0.02, -0.22, 0.04));
  if (ripe) for (let i = 0; i < 3; i++) g.add(mesh(G.sphereLo, C.gold, Math.cos(i * 2) * 0.12, 0.05, -0.12 + Math.sin(i * 2) * 0.12, 0.025));
  return { g, muzzle: new THREE.Vector3(0, 0, -0.2), ammo: [r] };
}

function popper(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  const r = 0.095;
  g.add(tube(0.42, r, C.teal, -0.04));
  g.add(tube(0.06, r + 0.025, ripe ? C.gold : C.yellow, -0.27));
  grip(g);
  for (let i = 0; i < 3; i++) g.add(mesh(G.box, C.yellow, Math.cos(i * 2.1) * (r + 0.003), Math.sin(i * 2.1) * (r + 0.003), -0.02, 0.03, 0.03, 0.18));
  // pump handle under the tube
  g.add(tube(0.14, 0.035, C.dark, -0.12, -0.11));
  if (ripe) for (let i = 0; i < 4; i++) g.add(mesh(G.sphereLo, glowM('#b6ff3b'), -0.04 + i * 0.027, -r + 0.01, -0.26, 0.016));
  return { g, muzzle: new THREE.Vector3(0, 0, -0.3), ammo: [] };
}

function nanner(ripe: boolean) {
  const g = new THREE.Group();
  g.add(tube(0.3, 0.04, C.yellow, -0.05));
  g.add(tube(0.04, 0.05, ripe ? C.gold : C.green, -0.21));
  g.add(mesh(G.box, C.dark, 0, -0.05, 0.03, 0.035, 0.07, 0.12));
  grip(g, C.dark);
  if (ripe) g.add(mesh(G.box, C.gold, 0, 0.045, -0.05, 0.02, 0.012, 0.22));
  return g;
}
function twin(ripe: boolean): WeaponModel {
  const g = nanner(ripe);
  const t = nanner(ripe);
  return { g, muzzle: new THREE.Vector3(0, 0, -0.23), ammo: [], twin: t };
}

function breaker(ripe: boolean): WeaponModel {
  // a bunch of five stubby bananas as barrels on a wooden stock
  const g = new THREE.Group();
  g.add(mesh(G.box, C.wood, 0, -0.02, 0.1, 0.1, 0.09, 0.32));
  grip(g, C.wood);
  g.add(mesh(G.box, C.steel, 0, 0, -0.08, 0.14, 0.1, 0.1));
  const offs: [number, number][] = [[0, 0.03], [-0.05, 0.01], [0.05, 0.01], [-0.03, -0.035], [0.03, -0.035]];
  for (const [x, y] of offs) {
    const b = banana(0.65);
    b.rotation.y = Math.PI / 2;
    b.rotation.z = Math.PI / 2;
    b.position.set(x, y, -0.22);
    g.add(b);
  }
  g.add(mesh(G.torus, C.brown, 0, 0, -0.14, 0.085, 0.085, 0.2));
  g.add(tube(0.12, 0.04, C.wood, -0.18, -0.08)); // pump
  if (ripe) {
    g.add(mesh(G.torus, C.gold, 0, 0, -0.3, 0.09, 0.09, 0.2));
    g.add(mesh(G.box, C.gold, 0, 0.06, 0.1, 0.11, 0.012, 0.3));
  }
  return { g, muzzle: new THREE.Vector3(0, 0, -0.36), ammo: [] };
}

function cavendish(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  g.add(mesh(G.box, C.wood, 0, -0.02, 0.15, 0.06, 0.08, 0.3)); // stock
  g.add(tube(0.42, 0.04, C.yellowD, -0.12)); // receiver
  g.add(tube(0.36, 0.018, C.dark, -0.5)); // long barrel
  g.add(tube(0.04, 0.028, C.green, -0.68));
  grip(g, C.dark);
  // scope
  g.add(tube(0.2, 0.03, C.dark, -0.08, 0.07));
  g.add(tube(0.02, 0.036, ripe ? glowM('#ff3b3b') : C.steel, 0.02, 0.07));
  g.add(mesh(G.box, C.dark, 0, -0.08, -0.12, 0.03, 0.1, 0.05)); // magazine
  if (ripe) {
    ripeTrim(g, -0.3, 0.04);
    g.add(mesh(G.box, glowM('#ff3b3b'), 0, 0.105, -0.08, 0.006, 0.006, 0.16)); // spotter laser
  }
  return { g, muzzle: new THREE.Vector3(0, 0, -0.7), ammo: [] };
}

function pike(ripe: boolean): WeaponModel {
  // a crossbow-like launcher with a long plantain bolt that slides back while charging
  const g = new THREE.Group();
  g.add(mesh(G.box, C.wood, 0, -0.02, 0.0, 0.06, 0.06, 0.55));
  grip(g, C.wood);
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.016, 5, 16, Math.PI * 0.7), C.wood);
  bow.rotation.set(Math.PI / 2, 0, Math.PI * 0.15 + Math.PI);
  bow.position.set(0, 0.02, -0.12);
  g.add(bow);
  const bolt = new THREE.Group();
  const pl = tube(0.62, 0.028, C.plantain, -0.2, 0.05);
  bolt.add(pl);
  const tip = mesh(G.cone, ripe ? C.gold : C.steel, 0, 0.05, -0.54, 0.035, 0.1, 0.035);
  tip.rotation.x = -Math.PI / 2;
  bolt.add(tip);
  g.add(bolt);
  const glow = glowM('#552200');
  g.add(mesh(G.sphereLo, glow, 0, 0.05, -0.54, 0.05));
  if (ripe) ripeTrim(g, 0.1, 0.035);
  return { g, muzzle: new THREE.Vector3(0, 0.05, -0.6), ammo: [], charge: bolt, glow };
}

function belt(ripe: boolean): WeaponModel {
  // banana gatling: a spinning cluster of six bananas, a drum and a belt
  const g = new THREE.Group();
  g.add(mesh(G.box, C.dark, 0, 0, 0.05, 0.14, 0.14, 0.24));
  grip(g, C.dark);
  const spin = new THREE.Group();
  spin.position.z = -0.12;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    spin.add(tube(0.36, 0.022, C.yellow, -0.18, Math.sin(a) * 0.055, Math.cos(a) * 0.055));
  }
  spin.add(tube(0.03, 0.08, C.steel, -0.05));
  spin.add(tube(0.03, 0.08, C.steel, -0.3));
  g.add(spin);
  g.add(mesh(G.cyl, C.steel, -0.13, -0.02, 0.05, 0.09, 0.1, 0.09));
  for (let i = 0; i < 5; i++) {
    const b = banana(0.26);
    b.position.set(-0.13 - i * 0.012, -0.11 - i * 0.03, 0.05);
    b.rotation.z = 0.5;
    g.add(b);
  }
  const glow = glowM('#331100');
  g.add(tube(0.05, 0.07, glow, -0.42));
  if (ripe) ripeTrim(g, 0.12, 0.07);
  return { g, muzzle: new THREE.Vector3(0, 0, -0.45), ammo: [], spin, glow };
}

function frost(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  g.add(tube(0.4, 0.05, C.steel, -0.05));
  g.add(tube(0.05, 0.065, C.ice, -0.27));
  grip(g, C.dark);
  // coolant tank on top with ice crystals
  g.add(tube(0.18, 0.045, C.ice, 0.02, 0.09));
  for (let i = 0; i < 5; i++) {
    const c = mesh(G.octa, C.ice, Math.cos(i * 1.3) * 0.05, 0.03 + Math.sin(i * 1.3) * 0.05, -0.2 - i * 0.02, 0.03, 0.06, 0.03);
    g.add(c);
  }
  if (ripe) {
    ripeTrim(g, -0.15, 0.05);
    for (let i = 0; i < 6; i++) g.add(mesh(G.octa, glowM('#9fe8ff'), Math.cos(i) * 0.08, Math.sin(i) * 0.08, -0.3, 0.02, 0.04, 0.02));
  }
  return { g, muzzle: new THREE.Vector3(0, 0, -0.3), ammo: [], glow: glowM('#bdf2ff') };
}

function stat(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  const b = banana(1.1);
  b.rotation.set(0, Math.PI / 2, Math.PI / 2);
  b.position.set(0, 0.01, -0.1);
  g.add(b);
  for (let i = 0; i < 4; i++) g.add(tube(0.02, 0.06, C.copper, -0.02 - i * 0.07));
  grip(g, C.dark);
  const glow = glowM(ripe ? '#e1f5ff' : '#64d8ff');
  g.add(mesh(G.sphereLo, glow, 0, 0.01, -0.33, 0.045));
  // tesla prongs
  for (const s of [-1, 1]) {
    const p = mesh(G.cylLo, C.copper, s * 0.04, 0.03, -0.3, 0.008, 0.1, 0.008);
    p.rotation.x = Math.PI / 2;
    p.rotation.z = s * 0.4;
    g.add(p);
  }
  if (ripe) ripeTrim(g, 0.02, 0.05);
  return { g, muzzle: new THREE.Vector3(0, 0, -0.34), ammo: [], glow };
}

function toffee(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  g.add(tube(0.3, 0.06, C.toffee, -0.1));
  g.add(tube(0.05, 0.075, C.dark, -0.27));
  grip(g, C.toffee);
  // honey-pot drum
  const drum = mesh(G.cyl, C.honey, 0, -0.02, 0.05, 0.11, 0.12, 0.11);
  drum.rotation.z = Math.PI / 2;
  g.add(drum);
  const ammo: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const p = mesh(G.sphereLo, C.toffee, 0.065, -0.02 + Math.sin(a) * 0.06, 0.05 + Math.cos(a) * 0.06, 0.03);
    g.add(p);
    ammo.push(p);
  }
  // drips
  for (let i = 0; i < 3; i++) g.add(mesh(G.sphereLo, C.honey, -0.02 + i * 0.02, -0.07, -0.25 + i * 0.03, 0.012, 0.03, 0.012));
  if (ripe) ripeTrim(g, -0.2, 0.06);
  return { g, muzzle: new THREE.Vector3(0, 0, -0.3), ammo };
}

function smoothie(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  // blender jug on top of a motor base, with a spray nozzle
  g.add(mesh(G.cyl, C.dark, 0, 0, 0.02, 0.08, 0.1, 0.08));
  const jug = mesh(G.cyl, C.glass, 0, 0.12, 0.02, 0.07, 0.18, 0.06);
  g.add(jug);
  const liquid = mesh(G.cyl, ripe ? L('#b388ff', { emissive: new THREE.Color('#3a1a6a') }) : C.pink, 0, 0.1, 0.02, 0.06, 0.14, 0.05);
  g.add(liquid);
  g.add(tube(0.26, 0.022, C.steel, -0.13, 0.02));
  g.add(mesh(G.cone, C.red, 0, 0.02, -0.28, 0.04, 0.06, 0.04).rotateX(-Math.PI / 2));
  grip(g, C.dark);
  g.add(mesh(G.cyl, C.red, 0, 0.22, 0.02, 0.075, 0.02, 0.075)); // lid
  if (ripe) ripeTrim(g, 0.0, 0.08);
  return { g, muzzle: new THREE.Vector3(0, 0.02, -0.3), ammo: [], liquid };
}

function lunar(ripe: boolean): WeaponModel {
  const g = new THREE.Group();
  // a crescent-moon banana in a silver cradle, with little moons in orbit
  const moon = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.05, 8, 20, Math.PI * 1.25), L('#e9e4ff', { emissive: new THREE.Color('#4a3a8a') }));
  moon.rotation.set(0, Math.PI / 2, 0);
  moon.position.set(0, 0.05, -0.15);
  g.add(moon);
  g.add(mesh(G.box, C.silver, 0, -0.02, 0.0, 0.05, 0.05, 0.3));
  grip(g, C.purple);
  const orbit = new THREE.Group();
  orbit.position.set(0, 0.05, -0.15);
  for (let i = 0; i < (ripe ? 2 : 1) + 2; i++) {
    const a = (i / 3) * Math.PI * 2;
    orbit.add(mesh(G.sphereLo, glowM(ripe ? '#ffe9a8' : '#b9a8ff'), Math.cos(a) * 0.22, Math.sin(a) * 0.06, Math.sin(a) * 0.22, 0.025));
  }
  g.add(orbit);
  const glow = glowM('#9d7bff');
  g.add(mesh(G.sphereLo, glow, 0, 0.05, -0.3, 0.04));
  if (ripe) ripeTrim(g, 0.05, 0.04);
  return { g, muzzle: new THREE.Vector3(0, 0.05, -0.32), ammo: [], orbit, glow };
}

const BUILD: Record<WeaponId, (ripe: boolean) => WeaponModel> = {
  blaster, rang, popper, twin, breaker, cavendish, pike, belt, frost, static: stat, toffee, smoothie, lunar,
};

export function weaponModel(id: WeaponId, ripe: boolean): WeaponModel {
  return BUILD[id](ripe);
}

/** How each weapon reloads in first person. */
export type ReloadStyle = 'peel' | 'pump' | 'belt' | 'pod' | 'shake' | 'bolt' | 'moon' | 'twin' | 'none';
export const RELOAD_STYLE: Record<WeaponId, ReloadStyle> = {
  blaster: 'peel', rang: 'none', popper: 'pump', twin: 'twin', breaker: 'pump', cavendish: 'peel', pike: 'bolt',
  belt: 'belt', frost: 'peel', static: 'peel', toffee: 'pod', smoothie: 'shake', lunar: 'moon',
};
