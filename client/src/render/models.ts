// Procedural low-poly models: chimps, zombie zoo animals, banana projectiles and pickups.
// Every model faces +Z at rotation.y = 0.
import * as THREE from 'three';
import { BANDANAS } from '../../../shared/constants';
import { EF, ES, type EnemyType } from '../../../shared/protocol';
import type { WeaponId } from '../../../shared/weapons';
import { markingTex } from './surfaces';
import { bandanaTex, fur, nameTagTex, signTex } from './textures';
import { weaponModel } from './weapons3d';

export const G = {
  sphere: new THREE.SphereGeometry(1, 14, 10),
  sphereLo: new THREE.SphereGeometry(1, 8, 6),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
  cylLo: new THREE.CylinderGeometry(1, 1, 1, 6),
  cone: new THREE.ConeGeometry(1, 1, 10),
  box: new THREE.BoxGeometry(1, 1, 1),
  torus: new THREE.TorusGeometry(1, 0.22, 6, 18),
  octa: new THREE.OctahedronGeometry(1, 0),
};

const lam = (color: string, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
const basic = (color: string, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...extra });

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}
function pivot(x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  return g;
}

const alertTexture = (() => {
  let t: THREE.Texture | null = null;
  return () => (t ??= signTex('!', { bg: '#ff2d55', fg: '#ffffff', w: 96, h: 96 }));
})();

function makeAlert(y: number, s = 0.7) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: alertTexture(), depthTest: false, transparent: true }));
  sp.position.y = y;
  sp.scale.set(s, s, s);
  sp.renderOrder = 10;
  sp.visible = false;
  return sp;
}

function makeStars(y: number, r: number) {
  const g = new THREE.Group();
  g.position.y = y;
  const m = basic('#ffe14d');
  for (let i = 0; i < 4; i++) {
    const s = mesh(G.octa, m, Math.cos((i / 4) * Math.PI * 2) * r, 0, Math.sin((i / 4) * Math.PI * 2) * r, 0.12);
    g.add(s);
  }
  g.visible = false;
  return g;
}

function makeHpBar(y: number, w: number) {
  const g = new THREE.Group();
  g.position.y = y;
  const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x220000, depthTest: false, transparent: true, opacity: 0.7 }));
  bg.scale.set(w, 0.12, 1);
  bg.renderOrder = 9;
  const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x55ff55, depthTest: false }));
  fill.center.set(0, 0.5);
  fill.position.x = -w / 2;
  fill.scale.set(w, 0.09, 1);
  fill.renderOrder = 10;
  g.add(bg, fill);
  g.visible = false;
  return { g, fill, w };
}

// ------------------------------------------------------------------------------------------ chimps

const chimpMats = {
  fur: lam('#3d2a1e', { map: fur() }),
  skin: lam('#c99a73'),
  dark: lam('#20140d'),
  eye: basic('#ffffff'),
  pupil: basic('#1a1a1a'),
  blaster: lam('#ffd23f'),
  blasterTip: lam('#36b37e'),
};

export class ChimpModel {
  root = new THREE.Group();
  body = pivot(0, 0, 0);
  head = pivot(0, 1.32, 0.04);
  armL = pivot(0.4, 1.12, 0);
  armR = pivot(-0.4, 1.12, 0);
  legL = pivot(0.17, 0.52, 0);
  legR = pivot(-0.17, 0.52, 0);
  bandanaMat: THREE.MeshLambertMaterial;
  tag: THREE.Sprite;
  battery: THREE.Group;
  gunHolder = new THREE.Group();
  weapon = '';
  private phase = 0;

  setWeapon(id: WeaponId, ripe: boolean) {
    const key = `${id}${ripe}`;
    if (key === this.weapon) return;
    this.weapon = key;
    this.gunHolder.clear();
    const w = weaponModel(id, ripe);
    this.gunHolder.add(w.g);
    if (w.twin) {
      w.twin.position.set(0, 0, 0);
      this.armL.add(w.twin);
      w.twin.position.set(0, -0.82, 0.05);
      w.twin.rotation.x = -Math.PI / 2;
      w.twin.scale.setScalar(1.5);
      w.twin.name = 'twin';
    }
    const old = this.armL.getObjectByName('twin');
    if (old && (!w.twin || old !== w.twin)) this.armL.remove(old);
  }

  constructor(bandana: number, name: string) {
    const m = chimpMats;
    this.root.add(this.body);
    this.body.add(mesh(G.sphere, m.fur, 0, 0.85, 0, 0.4, 0.48, 0.34));
    this.body.add(mesh(G.sphere, m.skin, 0, 0.82, 0.2, 0.26, 0.32, 0.16));
    this.body.add(this.head);
    const h = this.head;
    h.add(mesh(G.sphere, m.fur, 0, 0, 0, 0.27, 0.26, 0.26));
    h.add(mesh(G.sphere, m.skin, 0, -0.04, 0.17, 0.19, 0.16, 0.13)); // face
    h.add(mesh(G.sphere, m.skin, 0, -0.1, 0.25, 0.13, 0.08, 0.08)); // muzzle
    h.add(mesh(G.sphere, m.dark, 0, 0.08, 0.21, 0.17, 0.04, 0.06)); // brow
    for (const s of [-1, 1]) {
      h.add(mesh(G.sphere, m.eye, s * 0.07, 0.02, 0.27, 0.045));
      h.add(mesh(G.sphere, m.pupil, s * 0.07, 0.02, 0.31, 0.022));
      h.add(mesh(G.sphere, m.skin, s * 0.27, 0.0, 0, 0.08, 0.1, 0.05)); // ears
    }
    this.bandanaMat = lam('#ffffff', { map: bandanaTex(bandana) });
    const band = mesh(G.cyl, this.bandanaMat, 0, 0.1, 0, 0.275, 0.09, 0.275);
    h.add(band);
    const knot = mesh(G.box, this.bandanaMat, 0, 0.08, -0.3, 0.12, 0.08, 0.1);
    h.add(knot);
    const tail1 = mesh(G.box, this.bandanaMat, 0.05, 0.0, -0.38, 0.06, 0.18, 0.03);
    tail1.rotation.z = 0.4;
    const tail2 = mesh(G.box, this.bandanaMat, -0.05, 0.0, -0.38, 0.06, 0.18, 0.03);
    tail2.rotation.z = -0.4;
    h.add(tail1, tail2);
    for (const [arm, s] of [[this.armL, 1], [this.armR, -1]] as const) {
      arm.add(mesh(G.cyl, m.fur, 0, -0.38, 0, 0.09, 0.76, 0.09));
      arm.add(mesh(G.sphere, m.dark, 0, -0.8, 0.02, 0.1, 0.09, 0.12));
      arm.rotation.z = s * 0.15;
      this.body.add(arm);
    }
    // the weapon this chimp is actually holding (third-person scale)
    this.gunHolder.position.set(0, -0.82, 0.05);
    this.gunHolder.rotation.x = -Math.PI / 2;
    this.gunHolder.scale.setScalar(1.5);
    this.armR.add(this.gunHolder);
    this.setWeapon('blaster', false);
    for (const leg of [this.legL, this.legR]) {
      leg.add(mesh(G.cyl, m.fur, 0, -0.24, 0, 0.1, 0.48, 0.1));
      leg.add(mesh(G.sphere, m.dark, 0, -0.5, 0.08, 0.1, 0.06, 0.16));
      this.body.add(leg);
    }
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTagTex(name, BANDANAS[bandana]?.color ?? '#fff'), depthTest: false, transparent: true }));
    this.tag.position.y = 2.0;
    this.tag.scale.set(1.3, 0.33, 1);
    this.tag.renderOrder = 11;
    this.root.add(this.tag);
    this.battery = batteryModel();
    this.battery.scale.setScalar(0.6);
    this.battery.position.set(0, 1.0, -0.45);
    this.battery.visible = false;
    this.root.add(this.battery);
  }

  setIdentity(bandana: number, name: string) {
    this.bandanaMat.map = bandanaTex(bandana);
    this.bandanaMat.needsUpdate = true;
    (this.tag.material as THREE.SpriteMaterial).map?.dispose();
    (this.tag.material as THREE.SpriteMaterial).map = nameTagTex(name, BANDANAS[bandana]?.color ?? '#fff');
  }

  animate(dt: number, speed: number, state: string, pitch: number, firing: number) {
    const b = this.body;
    if (state === 'down' || state === 'dead') {
      b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, -Math.PI / 2 + 0.2, Math.min(1, dt * 8));
      b.position.y = 0.3;
      this.phase += dt * (state === 'down' ? 3 * Math.min(1, speed) : 0);
      this.armL.rotation.x = -2.6 + Math.sin(this.phase) * 0.5;
      this.armR.rotation.x = -2.6 - Math.sin(this.phase) * 0.5;
      this.legL.rotation.x = Math.sin(this.phase) * 0.3;
      this.legR.rotation.x = -Math.sin(this.phase) * 0.3;
      this.tag.position.y = 1.2;
      return;
    }
    this.tag.position.y = 2.0;
    b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, Math.min(0.35, speed * 0.05), Math.min(1, dt * 10));
    b.position.y = 0;
    this.phase += dt * (3 + speed * 1.6);
    const sw = Math.min(1, speed / 5);
    this.legL.rotation.x = Math.sin(this.phase) * 0.7 * sw;
    this.legR.rotation.x = -Math.sin(this.phase) * 0.7 * sw;
    this.armL.rotation.x = -Math.sin(this.phase) * 0.6 * sw - 0.1;
    // right arm aims the blaster where the chimp looks
    this.armR.rotation.x = -1.45 - pitch * 0.8 + firing * 0.25;
    if (this.armL.getObjectByName('twin')) this.armL.rotation.x = -1.45 - pitch * 0.8;
    this.head.rotation.x = -pitch * 0.5;
    b.position.y = Math.abs(Math.sin(this.phase)) * 0.05 * sw;
  }
}

// ------------------------------------------------------------------------------------------ enemies

const ENEMY_COL: Record<string, string> = {
  penguinBody: '#22302c',
  penguinBelly: '#cfd8c4',
  orange: '#ff9a1f',
  flamingo: '#ff7eb3',
  flamingoRot: '#9a6b7e',
  rhino: '#93a096',
  rhinoDark: '#6b776e',
  horn: '#e6dcc0',
  elephant: '#95a096',
  elephantDark: '#5c665d',
  tusk: '#fff6dc',
  rot: '#7fae4c',
  metal: '#b8c4d4',
  gold: '#ffcc33',
  cape: '#c3162b',
};

const ENEMY_RADIUS: Partial<Record<EnemyType, number>> = {
  penguin: 0.5, flamingo: 0.55, hyena: 0.5, tortoise: 1.0, howler: 0.55, rhino: 1.1, king: 1.3, armorRhino: 1.5, alpha: 0.95,
  elephant: 2.4, python: 1.2, walrus: 2.0,
};
const iceMat = new THREE.MeshLambertMaterial({ color: '#bfeaff', emissive: new THREE.Color('#2a6a8a'), transparent: true, opacity: 0.55, depthWrite: false });
const gooMatE = new THREE.MeshLambertMaterial({ color: '#b5651d', emissive: new THREE.Color('#4a2000') });
const shadowGeo = new THREE.CircleGeometry(1, 16);
const shadowMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.32, depthWrite: false });
let markT: THREE.Texture | null = null;
function markTex() {
  if (markT) return markT;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ff2d2d';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(32, 32, 22, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.moveTo(32, 2); g.lineTo(32, 18); g.moveTo(32, 46); g.lineTo(32, 62);
  g.moveTo(2, 32); g.lineTo(18, 32); g.moveTo(46, 32); g.lineTo(62, 32);
  g.stroke();
  markT = new THREE.CanvasTexture(c);
  return markT;
}

export class EnemyModel {
  root = new THREE.Group();
  inner = new THREE.Group();
  parts: Record<string, THREE.Object3D> = {};
  mats: THREE.MeshLambertMaterial[] = [];
  alert: THREE.Sprite;
  stars: THREE.Group;
  hp: ReturnType<typeof makeHpBar>;
  plates: THREE.Mesh[] = [];
  height: number;
  private t = Math.random() * 10;
  dying = -1;
  flipped = false;
  alertSize = 0.7;

  constructor(public type: EnemyType) {
    this.root.add(this.inner);
    const M = (c: string) => {
      const m = lam(c);
      this.mats.push(m);
      return m;
    };
    const eye = basic(type === 'flamingo' ? '#a6ff3b' : '#ff3030');
    const P = this.parts;
    switch (type) {
      case 'penguin':
      case 'king': {
        const s = type === 'king' ? 2.3 : 1;
        const g = pivot();
        g.scale.setScalar(s);
        this.inner.add(g);
        const body = M(ENEMY_COL.penguinBody);
        g.add(mesh(G.sphere, body, 0, 0.55, 0, 0.42, 0.55, 0.38));
        g.add(mesh(G.sphere, M(ENEMY_COL.penguinBelly), 0, 0.5, 0.2, 0.32, 0.44, 0.22));
        g.add(mesh(G.sphere, body, 0, 1.0, 0.02, 0.26));
        const beak = mesh(G.cone, M(ENEMY_COL.orange), 0, 0.96, 0.3, 0.07, 0.22, 0.07);
        beak.rotation.x = Math.PI / 2;
        g.add(beak);
        for (const sx of [-1, 1]) {
          g.add(mesh(G.sphereLo, eye, sx * 0.1, 1.06, 0.21, 0.05));
          const fl = pivot(sx * 0.4, 0.78, 0);
          fl.add(mesh(G.box, body, 0, -0.2, 0, 0.06, 0.42, 0.2));
          fl.rotation.z = sx * 0.3;
          g.add(fl);
          P[sx < 0 ? 'flR' : 'flL'] = fl;
          g.add(mesh(G.box, M(ENEMY_COL.orange), sx * 0.14, 0.03, 0.12, 0.14, 0.05, 0.24));
        }
        g.add(mesh(G.sphereLo, M(ENEMY_COL.rot), 0.2, 0.7, 0.28, 0.08)); // zombie rot
        g.add(mesh(G.sphereLo, M(ENEMY_COL.rot), -0.15, 1.12, 0.12, 0.06));
        if (type === 'king') {
          const gold = M(ENEMY_COL.gold);
          const crown = pivot(0, 1.25, 0);
          crown.add(mesh(G.cyl, gold, 0, 0, 0, 0.2, 0.12, 0.2));
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            crown.add(mesh(G.cone, gold, Math.cos(a) * 0.17, 0.12, Math.sin(a) * 0.17, 0.05, 0.14, 0.05));
          }
          crown.add(mesh(G.sphereLo, basic('#3af2ff'), 0, 0.05, 0.2, 0.04));
          g.add(crown);
          const cape = mesh(G.box, M(ENEMY_COL.cape), 0, 0.6, -0.36, 0.7, 0.85, 0.04);
          cape.rotation.x = 0.15;
          g.add(cape);
          const armor = mesh(G.sphere, M(ENEMY_COL.metal), 0, 0.6, 0.27, 0.3, 0.32, 0.12);
          g.add(armor);
          P.armor = armor;
        }
        this.height = 1.1 * s;
        break;
      }
      case 'flamingo': {
        const pink = M(ENEMY_COL.flamingo);
        for (const sx of [-1, 1]) {
          const leg = pivot(sx * 0.09, 1.0, 0);
          leg.add(mesh(G.cylLo, pink, 0, -0.5, 0, 0.035, 1.0, 0.035));
          leg.add(mesh(G.box, pink, 0, -0.98, 0.06, 0.08, 0.03, 0.16));
          this.inner.add(leg);
          P[sx < 0 ? 'legR' : 'legL'] = leg;
        }
        const body = pivot(0, 1.15, 0);
        body.add(mesh(G.sphere, pink, 0, 0, 0, 0.32, 0.28, 0.48));
        body.add(mesh(G.sphereLo, M(ENEMY_COL.flamingoRot), 0.18, 0.1, -0.1, 0.16, 0.12, 0.2));
        const tail = mesh(G.cone, pink, 0, 0.05, -0.5, 0.15, 0.3, 0.1);
        tail.rotation.x = -Math.PI / 2 - 0.3;
        body.add(tail);
        this.inner.add(body);
        P.body = body;
        const neck = pivot(0, 1.25, 0.35);
        const n1 = mesh(G.cylLo, pink, 0, 0.25, 0.05, 0.05, 0.55, 0.05);
        n1.rotation.x = 0.25;
        neck.add(n1);
        const upper = pivot(0, 0.5, 0.12);
        const n2 = mesh(G.cylLo, pink, 0, 0.2, -0.04, 0.045, 0.45, 0.045);
        n2.rotation.x = -0.25;
        upper.add(n2);
        const head = pivot(0, 0.45, 0);
        head.add(mesh(G.sphereLo, pink, 0, 0, 0.03, 0.12));
        const beak = mesh(G.cone, M('#f2e3d0'), 0, -0.06, 0.18, 0.05, 0.22, 0.05);
        beak.rotation.x = Math.PI / 2 + 0.6;
        head.add(beak);
        head.add(mesh(G.cone, M('#111111'), 0, -0.13, 0.27, 0.03, 0.08, 0.03));
        for (const sx of [-1, 1]) head.add(mesh(G.sphereLo, eye, sx * 0.08, 0.04, 0.08, 0.035));
        upper.add(head);
        neck.add(upper);
        this.inner.add(neck);
        P.neck = neck;
        P.upper = upper;
        P.head = head;
        this.height = 2.1;
        break;
      }
      case 'rhino':
      case 'armorRhino': {
        const s = type === 'armorRhino' ? 1.35 : 1;
        const g = pivot();
        g.scale.setScalar(s);
        this.inner.add(g);
        const skin = M(ENEMY_COL.rhino);
        const dark = M(ENEMY_COL.rhinoDark);
        g.add(mesh(G.sphere, skin, 0, 1.1, 0, 0.85, 0.75, 1.35));
        g.add(mesh(G.sphereLo, M(ENEMY_COL.rot), 0.5, 1.3, -0.4, 0.3, 0.25, 0.35));
        const head = pivot(0, 1.15, 1.15);
        head.add(mesh(G.sphere, skin, 0, -0.05, 0.35, 0.45, 0.42, 0.6));
        const horn = mesh(G.cone, M(ENEMY_COL.horn), 0, 0.25, 0.85, 0.13, 0.55, 0.13);
        horn.rotation.x = 0.5;
        head.add(horn);
        const horn2 = mesh(G.cone, M(ENEMY_COL.horn), 0, 0.28, 0.5, 0.08, 0.28, 0.08);
        horn2.rotation.x = 0.3;
        head.add(horn2);
        for (const sx of [-1, 1]) {
          head.add(mesh(G.sphereLo, eye, sx * 0.3, 0.1, 0.55, 0.06));
          head.add(mesh(G.cone, dark, sx * 0.25, 0.42, 0.05, 0.08, 0.2, 0.05));
        }
        g.add(head);
        P.head = head;
        const legs: THREE.Group[] = [];
        for (const [lx, lz] of [[0.5, 0.75], [-0.5, 0.75], [0.5, -0.75], [-0.5, -0.75]]) {
          const leg = pivot(lx, 0.75, lz);
          leg.add(mesh(G.cyl, dark, 0, -0.37, 0, 0.2, 0.75, 0.2));
          g.add(leg);
          legs.push(leg);
        }
        P.legFL = legs[0];
        P.legFR = legs[1];
        P.legBL = legs[2];
        P.legBR = legs[3];
        if (type === 'armorRhino') {
          const metal = M(ENEMY_COL.metal);
          const back = mesh(G.box, metal, 0, 1.82, 0, 1.1, 0.14, 1.7);
          const l = mesh(G.box, metal, 0.88, 1.15, 0, 0.12, 0.7, 1.5);
          const r = mesh(G.box, metal, -0.88, 1.15, 0, 0.12, 0.7, 1.5);
          for (const p of [back, l, r]) {
            for (let i = -1; i <= 1; i++) p.add(mesh(G.sphereLo, M('#7d8794'), 0, 0.6, i * 0.3, 0.05 / p.scale.x, 0.05 / p.scale.y, 0.05 / p.scale.z));
          }
          g.add(back, l, r);
          this.plates = [r, l, back];
        }
        this.height = 1.9 * s;
        break;
      }
      case 'hyena': {
        const fur2 = new THREE.MeshLambertMaterial({ color: '#ffffff', map: markingTex('#a3845a', '#3b2a17', 'spots') });
        this.mats.push(fur2);
        const dark = M('#3b2a17');
        // sloped back: tall shoulders, low hips
        const body = pivot(0, 0.75, 0);
        const torso = mesh(G.sphere, fur2, 0, 0, 0, 0.32, 0.34, 0.62);
        torso.rotation.x = -0.25;
        body.add(torso);
        // bristly mane ridge
        for (let i = 0; i < 6; i++) body.add(mesh(G.cone, dark, 0, 0.3 - i * 0.03, 0.35 - i * 0.12, 0.05, 0.16, 0.05));
        this.inner.add(body);
        P.body = body;
        const head = pivot(0, 0.95, 0.62);
        head.add(mesh(G.sphere, fur2, 0, 0, 0.05, 0.24, 0.22, 0.26));
        head.add(mesh(G.sphere, dark, 0, -0.06, 0.28, 0.12, 0.1, 0.16));
        const jaw = pivot(0, -0.1, 0.12);
        jaw.add(mesh(G.box, M('#5a1e1e'), 0, -0.03, 0.14, 0.15, 0.05, 0.22));
        head.add(jaw);
        P.jaw = jaw;
        for (const sx of [-1, 1]) {
          head.add(mesh(G.sphereLo, dark, sx * 0.15, 0.2, -0.02, 0.09, 0.1, 0.04)); // round ears
          head.add(mesh(G.sphereLo, eye, sx * 0.1, 0.06, 0.25, 0.04));
        }
        this.inner.add(head);
        P.head = head;
        const legs: THREE.Group[] = [];
        for (const [lx, lz, h] of [[0.18, 0.4, 0.8], [-0.18, 0.4, 0.8], [0.16, -0.42, 0.62], [-0.16, -0.42, 0.62]] as const) {
          const leg = pivot(lx, h, lz);
          leg.add(mesh(G.cylLo, fur2, 0, -h / 2, 0, 0.07, h, 0.07));
          leg.add(mesh(G.sphereLo, dark, 0, -h + 0.02, 0.04, 0.07, 0.04, 0.09));
          this.inner.add(leg);
          legs.push(leg);
        }
        [P.legFL, P.legFR, P.legBL, P.legBR] = legs;
        const tail = pivot(0, 0.65, -0.6);
        tail.add(mesh(G.cylLo, dark, 0, -0.15, -0.05, 0.04, 0.3, 0.04));
        this.inner.add(tail);
        P.tail = tail;
        this.height = 1.1;
        break;
      }
      case 'tortoise': {
        const shellM = new THREE.MeshLambertMaterial({ color: '#ffffff', map: markingTex('#5d6b3a', '#2c3318', 'plates') });
        this.mats.push(shellM);
        const skin = M('#7e8a68');
        const shell = pivot(0, 0.45, 0);
        shell.add(mesh(G.sphere, shellM, 0, 0.1, 0, 1.0, 0.75, 1.15));
        shell.add(mesh(G.cyl, M('#3d4524'), 0, -0.05, 0, 1.02, 0.18, 1.17));
        // moss and a little zombie mushroom on the shell
        shell.add(mesh(G.sphereLo, M(ENEMY_COL.rot), 0.3, 0.7, -0.2, 0.25, 0.1, 0.25));
        shell.add(mesh(G.cyl, M('#d8c7a8'), -0.35, 0.78, 0.1, 0.04, 0.2, 0.04));
        shell.add(mesh(G.sphereLo, M('#b33a3a'), -0.35, 0.9, 0.1, 0.12, 0.06, 0.12));
        this.inner.add(shell);
        P.shell = shell;
        const head = pivot(0, 0.5, 1.05);
        head.add(mesh(G.cylLo, skin, 0, 0.05, 0.12, 0.17, 0.4, 0.17).rotateX(1.2));
        head.add(mesh(G.sphere, skin, 0, 0.18, 0.35, 0.22, 0.2, 0.26));
        for (const sx of [-1, 1]) head.add(mesh(G.sphereLo, eye, sx * 0.13, 0.24, 0.5, 0.045));
        this.inner.add(head);
        P.head = head;
        const legs: THREE.Group[] = [];
        for (const [lx, lz] of [[0.7, 0.6], [-0.7, 0.6], [0.7, -0.6], [-0.7, -0.6]]) {
          const leg = pivot(lx, 0.4, lz);
          leg.add(mesh(G.cyl, skin, 0, -0.2, 0, 0.17, 0.42, 0.17));
          this.inner.add(leg);
          legs.push(leg);
        }
        [P.legFL, P.legFR, P.legBL, P.legBR] = legs;
        this.height = 1.25;
        break;
      }
      case 'howler':
      case 'alpha': {
        const big = type === 'alpha';
        const g = pivot();
        g.scale.setScalar(big ? 1.6 : 1);
        this.inner.add(g);
        const furM = new THREE.MeshLambertMaterial({ color: '#ffffff', map: markingTex(big ? '#3a2a24' : '#6b3a1e', big ? '#b0b0b0' : '#2a160c', big ? 'patches' : 'stripes') });
        this.mats.push(furM);
        const face = M('#2a1a14');
        const body = pivot(0, 0.75, 0);
        const torso = mesh(G.sphere, furM, 0, 0, 0, 0.3, 0.38, 0.34);
        torso.rotation.x = 0.5;
        body.add(torso);
        g.add(body);
        P.body = body;
        const head = pivot(0, 1.12, 0.22);
        head.add(mesh(G.sphere, furM, 0, 0, 0, 0.2));
        head.add(mesh(G.sphere, face, 0, -0.04, 0.13, 0.13, 0.12, 0.1));
        head.add(mesh(G.sphere, furM, 0, -0.16, 0.08, 0.16, 0.12, 0.13)); // beard / throat sac
        const mouth = mesh(G.sphereLo, M('#3a0d0d'), 0, -0.08, 0.21, 0.05, 0.03, 0.03);
        head.add(mouth);
        P.mouth = mouth;
        for (const sx of [-1, 1]) head.add(mesh(G.sphereLo, eye, sx * 0.06, 0.02, 0.22, 0.03));
        if (big) {
          for (let i = 0; i < 5; i++) head.add(mesh(G.cone, M('#ff7a1a'), 0, 0.2, -0.1 + i * 0.05, 0.05, 0.2, 0.05)); // crest
        }
        g.add(head);
        P.head = head;
        // long arms (knuckle walk)
        for (const sx of [-1, 1]) {
          const arm = pivot(sx * 0.28, 0.95, 0.12);
          arm.add(mesh(G.cylLo, furM, 0, -0.42, 0, 0.07, 0.85, 0.07));
          arm.add(mesh(G.sphereLo, face, 0, -0.86, 0.03, 0.08));
          g.add(arm);
          P[sx < 0 ? 'armR' : 'armL'] = arm;
          const leg = pivot(sx * 0.15, 0.5, -0.12);
          leg.add(mesh(G.cylLo, furM, 0, -0.25, 0, 0.08, 0.5, 0.08));
          g.add(leg);
          P[sx < 0 ? 'legR' : 'legL'] = leg;
        }
        const tail = pivot(0, 0.7, -0.25);
        const t1 = mesh(G.cylLo, furM, 0, 0.35, -0.2, 0.035, 0.8, 0.035);
        t1.rotation.x = -0.6;
        tail.add(t1);
        g.add(tail);
        P.tail = tail;
        // the call's sound ring (telegraph)
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 32), new THREE.MeshBasicMaterial({ color: big ? '#ff7a1a' : '#ffe14d', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
        ring.position.set(0, 1.25 * (big ? 1.6 : 1), 0.3);
        ring.visible = false;
        this.root.add(ring);
        P.ring = ring;
        this.height = 1.45 * (big ? 1.6 : 1);
        break;
      }
      case 'python': {
        const skin = new THREE.MeshLambertMaterial({ color: '#ffffff', map: markingTex('#6b7a2e', '#2d3511', 'scales') });
        this.mats.push(skin);
        const belly = M('#c9c27a');
        const segs: THREE.Object3D[] = [];
        for (let i = 0; i < 14; i++) {
          const r = 0.42 - Math.abs(i - 4) * 0.022;
          const sg = new THREE.Group();
          sg.add(mesh(G.sphere, skin, 0, 0, 0, r, r * 0.85, r * 1.2));
          sg.add(mesh(G.sphereLo, belly, 0, -r * 0.45, 0, r * 0.7, r * 0.3, r));
          this.inner.add(sg);
          segs.push(sg);
        }
        P.segs = new THREE.Group();
        (P.segs as any).list = segs;
        const head = pivot(0, 0.5, 0.6);
        head.add(mesh(G.sphere, skin, 0, 0, 0.15, 0.36, 0.26, 0.5));
        for (const sx of [-1, 1]) {
          head.add(mesh(G.sphereLo, eye, sx * 0.2, 0.12, 0.35, 0.06));
          const fang = mesh(G.cone, M('#fffbe6'), sx * 0.09, -0.16, 0.5, 0.03, 0.14, 0.03);
          fang.rotation.x = Math.PI;
          head.add(fang);
        }
        const tongue = mesh(G.box, M('#d81b60'), 0, -0.08, 0.72, 0.03, 0.01, 0.25);
        head.add(tongue);
        P.tongue = tongue;
        this.inner.add(head);
        P.head = head;
        this.height = 1.5;
        break;
      }
      case 'walrus': {
        const skin = new THREE.MeshLambertMaterial({ color: '#ffffff', map: markingTex('#8a6352', '#5a3c30', 'patches') });
        this.mats.push(skin);
        const body = pivot(0, 0, 0);
        body.add(mesh(G.sphere, skin, 0, 1.1, -0.2, 1.6, 1.15, 2.0));
        body.add(mesh(G.sphere, skin, 0, 1.6, 1.1, 1.05, 0.95, 0.9));
        const head = pivot(0, 2.0, 1.7);
        head.add(mesh(G.sphere, skin, 0, 0, 0, 0.75, 0.6, 0.6));
        head.add(mesh(G.sphere, M('#c7a08a'), 0, -0.25, 0.45, 0.5, 0.3, 0.3)); // muzzle
        for (const sx of [-1, 1]) {
          head.add(mesh(G.sphereLo, eye, sx * 0.3, 0.2, 0.5, 0.07));
          const tusk = mesh(G.cone, M(ENEMY_COL.tusk), sx * 0.2, -0.9, 0.6, 0.09, 1.0, 0.09);
          tusk.rotation.x = Math.PI + 0.15;
          head.add(tusk);
          for (let k = 0; k < 3; k++) head.add(mesh(G.cylLo, M('#e8e0d0'), sx * (0.25 + k * 0.05), -0.25, 0.7, 0.008, 0.35, 0.008).rotateZ(sx * 1.3));
        }
        // warlord's helmet: an old diving helmet
        head.add(mesh(G.sphere, M('#b8862b'), 0, 0.35, -0.05, 0.55, 0.3, 0.5));
        body.add(head);
        P.head = head;
        for (const sx of [-1, 1]) {
          const fl = pivot(sx * 1.2, 0.8, 1.0);
          fl.add(mesh(G.box, skin, sx * 0.3, -0.4, 0, 0.5, 0.15, 0.9));
          body.add(fl);
          P[sx < 0 ? 'flR' : 'flL'] = fl;
        }
        this.inner.add(body);
        P.body = body;
        this.height = 2.4;
        break;
      }
      case 'elephant': {
        // pivot at the hind legs so the elephant can rear up on both front feet
        const back = pivot(0, 0, -1.4);
        this.inner.add(back);
        const g = pivot(0, 0, 1.4);
        back.add(g);
        P.back = back;
        const skin = M(ENEMY_COL.elephant);
        const dark = M(ENEMY_COL.elephantDark);
        g.add(mesh(G.sphere, skin, 0, 2.6, 0, 1.9, 1.65, 2.5));
        g.add(mesh(G.sphereLo, M(ENEMY_COL.rot), 1.2, 3.1, -0.6, 0.6, 0.5, 0.7));
        g.add(mesh(G.sphereLo, M(ENEMY_COL.rot), -1.0, 2.2, 1.0, 0.45));
        const legs: THREE.Group[] = [];
        for (const [lx, lz] of [[1.0, 1.4], [-1.0, 1.4], [1.0, -1.4], [-1.0, -1.4]]) {
          const leg = pivot(lx, 1.8, lz);
          leg.add(mesh(G.cyl, dark, 0, -0.9, 0, 0.45, 1.8, 0.45));
          leg.add(mesh(G.cyl, M('#d9d2bd'), 0, -1.75, 0.05, 0.47, 0.12, 0.47));
          g.add(leg);
          legs.push(leg);
        }
        P.legFL = legs[0];
        P.legFR = legs[1];
        P.legBL = legs[2];
        P.legBR = legs[3];
        const head = pivot(0, 3.2, 2.3);
        head.add(mesh(G.sphere, skin, 0, 0, 0.3, 1.0, 0.95, 0.9));
        for (const sx of [-1, 1]) {
          const ear = mesh(G.sphere, dark, sx * 1.05, 0.1, -0.1, 0.12, 1.0, 0.85);
          ear.rotation.y = sx * 0.4;
          head.add(ear);
          P[sx < 0 ? 'earR' : 'earL'] = ear;
          head.add(mesh(G.sphereLo, eye, sx * 0.45, 0.25, 1.05, 0.11));
          const tusk = mesh(G.cone, M(ENEMY_COL.tusk), sx * 0.45, -0.55, 1.15, 0.1, 0.9, 0.1);
          tusk.rotation.x = Math.PI / 2 + 0.6;
          head.add(tusk);
        }
        // trunk: chain of segments
        let parent: THREE.Object3D = head;
        const segs: THREE.Group[] = [];
        for (let i = 0; i < 4; i++) {
          const seg = pivot(0, i === 0 ? -0.2 : -0.6, i === 0 ? 1.05 : 0);
          const r = 0.3 - i * 0.05;
          seg.add(mesh(G.cylLo, skin, 0, -0.3, 0, r, 0.65, r));
          seg.rotation.x = 0.15;
          parent.add(seg);
          parent = seg;
          segs.push(seg);
        }
        P.trunk0 = segs[0];
        P.trunk1 = segs[1];
        P.trunk2 = segs[2];
        P.trunk3 = segs[3];
        g.add(head);
        P.head = head;
        this.height = 4.4;
        break;
      }
    }
    const bigOne = type === 'elephant' || type === 'walrus' || type === 'python';
    this.alert = makeAlert(this.height + 0.6, bigOne ? 1.4 : type === 'king' || type === 'alpha' || type === 'armorRhino' ? 1.1 : 0.7);
    this.alertSize = this.alert.scale.x;
    this.root.add(this.alert);
    this.stars = makeStars(this.height + 0.25, type === 'elephant' ? 1.2 : 0.5);
    this.root.add(this.stars);
    this.hp = makeHpBar(this.height + 0.35, type === 'rhino' ? 1.4 : 0.9);
    this.root.add(this.hp.g);
    // status overlays
    const r = Math.max(0.6, ENEMY_RADIUS[type] ?? 0.6);
    this.ice = mesh(G.sphereLo, iceMat, 0, this.height * 0.5, 0, r * 1.15, this.height * 0.6, r * 1.15);
    this.ice.visible = false;
    this.root.add(this.ice);
    this.goo = mesh(G.sphereLo, gooMatE, 0, this.height * 0.55, r * 0.6, 0.22);
    this.goo.visible = false;
    this.root.add(this.goo);
    this.mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex(), transparent: true, depthTest: false }));
    this.mark.position.y = this.height * 0.6;
    this.mark.scale.setScalar(r * 1.6);
    this.mark.renderOrder = 8;
    this.mark.visible = false;
    this.root.add(this.mark);
    this.aura = new THREE.Mesh(new THREE.RingGeometry(r * 1.2, r * 1.55, 32), new THREE.MeshBasicMaterial({ color: '#ffcc33', transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
    this.aura.rotation.x = -Math.PI / 2;
    this.aura.position.y = 0.06;
    this.aura.visible = false;
    this.root.add(this.aura);
    this.shadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.03;
    this.shadow.scale.setScalar(r * 1.3);
    this.root.add(this.shadow);
  }

  ice: THREE.Mesh;
  goo: THREE.Mesh;
  mark: THREE.Sprite;
  aura: THREE.Mesh;
  shadow: THREE.Mesh;
  private jolt = 0;
  private joltDir = 1;

  /** quick flinch when hit (limb jolt + body recoil) */
  hitReact(heavy: boolean) {
    this.jolt = heavy ? 1 : 0.55;
    this.joltDir = Math.random() < 0.5 ? -1 : 1;
  }

  setStatus(flags: number) {
    this.ice.visible = !!(flags & EF.Frozen);
    this.goo.visible = !!(flags & EF.Pod);
    this.mark.visible = !!(flags & EF.Marked);
    this.aura.visible = !!(flags & (EF.Elite | EF.Rallied));
    (this.aura.material as THREE.MeshBasicMaterial).color.set(flags & EF.Rallied ? '#ff5a1a' : '#ffcc33');
    for (const m of this.mats) if (flags & EF.Slow && !(flags & EF.Frozen)) m.emissive.setHex(0x2a3a00);
  }

  setFlash(on: boolean, slowed: boolean) {
    for (const m of this.mats) {
      m.emissive.setHex(on ? 0xffffff : slowed ? 0x3a3a00 : 0x000000);
      m.emissiveIntensity = on ? 0.9 : 1;
    }
  }

  setHp(frac: number, isBoss: boolean) {
    this.hp.g.visible = !isBoss && frac < 0.999 && frac > 0;
    this.hp.fill.scale.x = this.hp.w * Math.max(0, frac);
    (this.hp.fill.material as THREE.SpriteMaterial).color.setHex(frac > 0.5 ? 0x55ff55 : frac > 0.25 ? 0xffcc00 : 0xff3333);
  }

  setArmor(n: number) {
    this.plates.forEach((p, i) => (p.visible = i < n));
  }

  /** Pose the model for its AI state: this is what makes the attacks readable. */
  update(dt: number, st: number, stT: number, moving: number) {
    this.t += dt;
    const t = this.t;
    const P = this.parts;
    const inner = this.inner;
    this.alert.visible = st === ES.Windup || st === ES.Sweep || st === ES.Summon || st === ES.Call;
    if (this.alert.visible) this.alert.scale.setScalar(this.alertSize * (1 + Math.sin(t * 20) * 0.12));
    this.stars.visible = st === ES.Stunned || st === ES.Tripped;
    if (this.stars.visible) this.stars.rotation.y += dt * 6;
    if (this.dying >= 0) {
      this.dying += dt;
      inner.rotation.z = Math.min(Math.PI / 2, this.dying * 6);
      inner.position.y = -this.dying * 0.6;
      this.root.scale.setScalar(Math.max(0.01, 1 - this.dying * 1.2));
      return;
    }
    inner.rotation.set(0, 0, 0);
    inner.position.y = 0;
    inner.scale.set(1, 1, 1);
    this.shadow.visible = true;
    if (st === ES.Frozen) {
      this.alert.visible = false;
      return; // frozen solid: hold the last pose
    }
    if (st === ES.Emerge) {
      // climbing out of an entrance
      inner.position.y = -this.height * Math.max(0, 1 - stT / 0.9);
      inner.rotation.x = -0.4 * Math.max(0, 1 - stT / 0.9);
      return;
    }
    if (this.jolt > 0) {
      this.jolt = Math.max(0, this.jolt - dt * 7);
    }
    const walk = Math.sin(t * (6 + moving * 2)) * Math.min(1, moving);
    switch (this.type) {
      case 'penguin':
      case 'king': {
        const fl = P.flL, fr = P.flR;
        fl.rotation.z = 0.3 + walk * 0.2;
        fr.rotation.z = -0.3 - walk * 0.2;
        if (st === ES.Walk) inner.rotation.z = walk * 0.15;
        else if (st === ES.Windup) {
          // crouch + wobble = about to slide
          inner.scale.y = 0.78;
          inner.rotation.z = Math.sin(t * 32) * 0.18;
          fl.rotation.z = 1.3;
          fr.rotation.z = -1.3;
        } else if (st === ES.Attack) {
          inner.rotation.x = Math.PI / 2; // belly-first slide
          inner.position.y = this.type === 'king' ? 0.8 : 0.36;
          fl.rotation.z = 2.6;
          fr.rotation.z = -2.6;
        } else if (st === ES.Recover) {
          inner.rotation.x = (Math.PI / 2) * Math.min(1, stT / 0.9);
          inner.position.y = 0.3 * Math.min(1, stT);
        } else if (st === ES.Tripped || st === ES.Stunned) {
          inner.rotation.x = -Math.PI / 2;
          inner.position.y = this.type === 'king' ? 0.9 : 0.4;
          inner.rotation.z = Math.sin(t * 10) * 0.3;
        } else if (st === ES.Summon) {
          fl.rotation.z = 1.5 + Math.sin(t * 20) * 0.6;
          fr.rotation.z = -1.5 - Math.sin(t * 20) * 0.6;
        }
        if (P.armor) P.armor.visible = !(st === ES.Stunned || st === ES.Tripped);
        break;
      }
      case 'flamingo': {
        const neck = P.neck;
        P.legL.rotation.x = walk * 0.5;
        P.legR.rotation.x = -walk * 0.5;
        neck.rotation.x = Math.sin(t * 2) * 0.08;
        P.upper.rotation.x = 0;
        if (st === ES.Windup) {
          // head pulls way back before the spit
          const k = Math.min(1, (0.8 - stT) / 0.5);
          neck.rotation.x = -0.9 * k;
          P.upper.rotation.x = -0.6 * k;
          inner.rotation.z = Math.sin(t * 40) * 0.03;
        } else if (st === ES.Recover) {
          neck.rotation.x = 0.7 * Math.min(1, stT / 0.5);
          P.upper.rotation.x = 0.4 * Math.min(1, stT / 0.5);
        } else if (st === ES.Tripped) {
          inner.rotation.z = 1.2;
          inner.position.y = 0.2;
        }
        P.body.position.y = 1.15 + Math.abs(walk) * 0.04;
        break;
      }
      case 'rhino':
      case 'armorRhino': {
        const legs = [P.legFL, P.legBR, P.legFR, P.legBL];
        legs.forEach((l, i) => (l.rotation.x = (i % 2 ? -1 : 1) * walk * 0.5));
        P.head.rotation.x = 0;
        P.head.rotation.y = 0;
        if (st === ES.Windup) {
          // hoof scrape: front right leg paws the ground
          P.legFR.rotation.x = Math.sin(t * 22) * 0.7 - 0.2;
          P.head.rotation.x = 0.35;
          inner.rotation.z = Math.sin(t * 30) * 0.02;
        } else if (st === ES.Attack) {
          const g = Math.sin(t * 22);
          legs.forEach((l, i) => (l.rotation.x = (i % 2 ? -1 : 1) * g * 0.9));
          P.head.rotation.x = 0.45;
          inner.rotation.x = 0.06;
        } else if (st === ES.Stunned) {
          P.head.rotation.y = Math.sin(t * 6) * 0.3;
          P.head.rotation.x = 0.2;
          inner.rotation.z = Math.sin(t * 3) * 0.06;
        } else if (st === ES.Tripped) {
          inner.rotation.z = 1.3;
          inner.position.y = 0.3;
        }
        break;
      }
      case 'hyena': {
        const legs = [P.legFL, P.legBR, P.legFR, P.legBL];
        legs.forEach((l, i) => (l.rotation.x = (i % 2 ? -1 : 1) * walk * 0.8));
        P.jaw.rotation.x = 0;
        P.tail.rotation.x = Math.sin(t * 5) * 0.3;
        if (st === ES.Windup) {
          // the laugh: head bobs, jaw cackles
          P.jaw.rotation.x = 0.4 + Math.sin(t * 30) * 0.3;
          P.head.rotation.x = Math.sin(t * 15) * 0.2;
          inner.rotation.z = Math.sin(t * 12) * 0.05;
        } else if (st === ES.Attack) {
          inner.rotation.x = -0.3;
          inner.position.y = 0.3;
          P.jaw.rotation.x = 0.6;
          legs.forEach((l) => (l.rotation.x = -0.8));
        } else if (st === ES.Tripped || st === ES.Stunned) {
          inner.rotation.z = 1.4;
          inner.position.y = 0.2;
        }
        P.body.position.y = 0.75 + Math.abs(walk) * 0.06;
        break;
      }
      case 'tortoise': {
        const legs = [P.legFL, P.legBR, P.legFR, P.legBL];
        legs.forEach((l, i) => (l.rotation.x = (i % 2 ? -1 : 1) * walk * 0.35));
        P.head.position.z = 1.05;
        P.head.rotation.x = 0;
        if (st === ES.Windup) {
          P.head.position.z = 0.8; // pulls the head in before the headbutt
        } else if (st === ES.Attack) {
          P.head.position.z = 1.35;
          P.head.rotation.x = 0.3;
        }
        if (this.flipped) {
          inner.rotation.z = Math.PI;
          inner.position.y = 1.35;
          legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 14 + i) * 0.8)); // legs flailing
        }
        break;
      }
      case 'howler':
      case 'alpha': {
        P.armL.rotation.x = walk * 0.6 - 0.1;
        P.armR.rotation.x = -walk * 0.6 - 0.1;
        P.legL.rotation.x = -walk * 0.5;
        P.legR.rotation.x = walk * 0.5;
        P.tail.rotation.x = Math.sin(t * 3) * 0.3;
        P.mouth.scale.set(0.05, 0.03, 0.03);
        const ring = P.ring as THREE.Mesh;
        ring.visible = false;
        if (st === ES.Call || st === ES.Summon) {
          // sits up, arms raised, mouth wide: HOWL (interrupt it!)
          inner.rotation.x = -0.5;
          P.armL.rotation.x = -2.6 + Math.sin(t * 8) * 0.2;
          P.armR.rotation.x = -2.6 - Math.sin(t * 8) * 0.2;
          P.mouth.scale.set(0.09, 0.1, 0.05);
          P.head.rotation.x = -0.5;
          ring.visible = true;
          const k = (t * 1.6) % 1;
          ring.scale.setScalar(0.6 + k * 2.6);
          (ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
          ring.lookAt(ring.position.x, ring.position.y, ring.position.z + 1);
        } else if (st === ES.Attack) {
          inner.rotation.x = 0.4;
          P.armL.rotation.x = -1.6;
          P.armR.rotation.x = -1.6;
        } else if (st === ES.Windup) {
          P.armL.rotation.x = -2.2;
          P.armR.rotation.x = -2.2;
          inner.position.y = -0.1;
        } else if (st === ES.Tripped || st === ES.Stunned) {
          inner.rotation.z = 1.3;
          inner.position.y = 0.2;
        }
        break;
      }
      case 'python': {
        const list = (P.segs as any).list as THREE.Object3D[];
        const lunge = st === ES.Attack ? 1 : 0;
        const raise = st === ES.Windup ? 1 : 0;
        const sweep = st === ES.Sweep ? 1 : 0;
        for (let i = 0; i < list.length; i++) {
          const z = 0.3 - i * 0.55 + lunge * Math.max(0, 4 - i) * 0.35;
          const wave = Math.sin(t * 5 - i * 0.7) * (0.35 + i * 0.02) * (0.4 + Math.min(1, moving) * 0.6);
          const sw = sweep ? Math.sin((i / list.length) * Math.PI) * Math.sin(t * 6) * 2.2 : 0;
          list[i].position.set(wave + sw, 0.35 + (raise && i < 4 ? (4 - i) * 0.3 : 0), z);
        }
        P.head.position.set(list[0].position.x, 0.5 + raise * 1.6, 0.75 + lunge * 1.6);
        P.head.rotation.x = raise ? -0.4 : lunge ? 0.2 : 0;
        P.tongue.visible = raise > 0 || Math.sin(t * 4) > 0.7;
        if (st === ES.Stunned) {
          P.head.position.y = 0.25;
          P.head.rotation.z = Math.sin(t * 6) * 0.4;
        }
        break;
      }
      case 'walrus': {
        P.body.position.y = Math.abs(walk) * 0.1;
        P.flL.rotation.x = walk * 0.4;
        P.flR.rotation.x = -walk * 0.4;
        P.head.rotation.x = 0;
        if (st === ES.Windup) {
          // bark: rears its head back
          P.head.rotation.x = -0.6 + Math.sin(t * 20) * 0.1;
        } else if (st === ES.Attack) {
          inner.rotation.x = 0.25; // belly slide
          inner.position.y = -0.3;
        } else if (st === ES.Sweep) {
          P.head.rotation.x = 0.7 * Math.min(1, stT * 3); // tusk slam
        } else if (st === ES.Dive) {
          inner.position.y = -3.2 * Math.min(1, stT * 2);
        } else if (st === ES.Stunned) {
          inner.rotation.z = Math.sin(t * 3) * 0.15;
          P.head.rotation.x = 0.5;
        }
        break;
      }
      case 'elephant': {
        const back = P.back;
        back.rotation.x = 0;
        const legs = [P.legFL, P.legBR, P.legFR, P.legBL];
        legs.forEach((l, i) => (l.rotation.x = (i % 2 ? -1 : 1) * walk * 0.3));
        const trunkSway = Math.sin(t * 1.6) * 0.15;
        P.trunk0.rotation.x = 0.15 + trunkSway;
        P.trunk1.rotation.x = 0.15;
        P.trunk2.rotation.x = 0.2;
        P.trunk3.rotation.x = 0.2;
        P.head.rotation.y = 0;
        P.earL.rotation.y = 0.4 + Math.sin(t * 2) * 0.1;
        P.earR.rotation.y = -0.4 - Math.sin(t * 2) * 0.1;
        if (st === ES.Windup) {
          // REARS UP on both front feet -> shockwave incoming
          const k = Math.min(1, (1.2 - stT) / 0.6);
          back.rotation.x = -0.55 * k;
          P.legFL.rotation.x = -0.7 * k;
          P.legFR.rotation.x = -0.7 * k;
          P.trunk0.rotation.x = -1.2 * k;
          P.trunk1.rotation.x = -0.5 * k;
          P.earL.rotation.y = 0.9;
          P.earR.rotation.y = -0.9;
        } else if (st === ES.Recover && stT > 0.7) {
          back.rotation.x = 0.06; // slam
        } else if (st === ES.Sweep) {
          const k = Math.min(1, (0.75 - stT) / 0.5);
          P.head.rotation.y = -0.6 * k;
          P.trunk0.rotation.x = -0.6 * k;
          P.trunk1.rotation.x = -0.4 * k;
        } else if (st === ES.Summon) {
          P.trunk0.rotation.x = -1.4;
          P.trunk1.rotation.x = -0.6 + Math.sin(t * 15) * 0.2;
          back.rotation.x = -0.15;
        }
        break;
      }
    }
    if (this.jolt > 0) {
      inner.rotation.x -= this.jolt * 0.25;
      inner.rotation.z += this.jolt * 0.12 * this.joltDir;
      inner.position.y += this.jolt * 0.05;
    }
  }
}

// ------------------------------------------------------------------------------------------ props

const yellow = lam('#ffd93b');
const brown = lam('#6b4a1e');
const green = lam('#4cd964', { emissive: new THREE.Color('#1d8a2e') });

function bananaCurve() {
  return new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, -0.2), new THREE.Vector3(0.09, 0, 0), new THREE.Vector3(0, 0, 0.2));
}
export const bananaGeo = new THREE.TubeGeometry(bananaCurve(), 8, 0.065, 6, false);

export function bananaModel(level = 1) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(bananaGeo, yellow));
  g.add(mesh(G.sphereLo, brown, 0, 0, -0.2, 0.04));
  g.add(mesh(G.sphereLo, level >= 2 ? green : brown, 0, 0, 0.2, level >= 2 ? 0.06 : 0.035));
  return g;
}

const rangGeo = new THREE.TorusGeometry(0.32, 0.075, 6, 14, Math.PI * 0.95);
const rangMats = [
  lam('#ffd93b'),
  lam('#ffcc33', { emissive: new THREE.Color('#a86f00') }),
  lam('#fff27a', { emissive: new THREE.Color('#ffb800'), emissiveIntensity: 1.2 }),
];
export function rangModel(level = 1) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(rangGeo, rangMats[Math.min(2, level - 1)]);
  m.rotation.x = Math.PI / 2;
  g.add(m);
  g.add(mesh(G.sphereLo, brown, 0.32, 0, 0, 0.06));
  g.add(mesh(G.sphereLo, brown, -0.32, 0, 0.02, 0.06));
  g.scale.setScalar(level >= 3 ? 1.7 : level === 2 ? 1.2 : 1);
  return g;
}

const peelMat = lam('#ffe066', { side: THREE.DoubleSide });
const gooMat = lam('#b6ff3b', { emissive: new THREE.Color('#4d7a00') });
export function peelModel(level = 1) {
  const g = new THREE.Group();
  g.add(mesh(G.sphereLo, brown, 0, 0.05, 0, 0.06));
  for (let i = 0; i < 3; i++) {
    const strip = pivot();
    strip.rotation.y = (i / 3) * Math.PI * 2;
    const s = mesh(G.box, peelMat, 0, 0.02, 0.18, 0.1, 0.02, 0.32);
    s.rotation.x = -0.25;
    strip.add(s);
    g.add(strip);
  }
  if (level >= 2) g.add(mesh(G.sphereLo, gooMat, 0, 0.08, 0, 0.09));
  return g;
}

export function spitModel() {
  return mesh(G.sphereLo, basic('#9dff3b'), 0, 0, 0, 0.22);
}

export function batteryModel() {
  const g = new THREE.Group();
  g.add(mesh(G.cyl, lam('#2ecc71', { emissive: new THREE.Color('#0f6b35') }), 0, 0.45, 0, 0.28, 0.8, 0.28));
  g.add(mesh(G.cyl, lam('#dddddd'), 0, 0.9, 0, 0.12, 0.12, 0.12));
  g.add(mesh(G.box, basic('#ffe14d'), 0, 0.45, 0.285, 0.12, 0.35, 0.02));
  return g;
}
