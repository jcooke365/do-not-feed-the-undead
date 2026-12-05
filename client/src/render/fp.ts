// First-person view: furry chimp hands, banana weapons that change with upgrades,
// and the signature reload: peel a banana, then load it into the hopper.
import * as THREE from 'three';
import type { WeaponId } from '../../../shared/weapons';
import { bananaGeo, batteryModel, G, mesh, rangModel } from './models';
import { fur } from './textures';

const furMat = new THREE.MeshLambertMaterial({ color: '#4a3324', map: fur() });
const skinMat = new THREE.MeshLambertMaterial({ color: '#4b3528' });
const yellow = new THREE.MeshLambertMaterial({ color: '#ffd93b' });
const peelIn = new THREE.MeshLambertMaterial({ color: '#fff3c4', side: THREE.DoubleSide });
const peelOut = new THREE.MeshLambertMaterial({ color: '#ffd93b', side: THREE.DoubleSide });
const brown = new THREE.MeshLambertMaterial({ color: '#6b4a1e' });
const green = new THREE.MeshLambertMaterial({ color: '#2ecc71' });
const greenGlow = new THREE.MeshLambertMaterial({ color: '#7dff6b', emissive: new THREE.Color('#2e8a1e') });
const gold = new THREE.MeshLambertMaterial({ color: '#ffcc33', emissive: new THREE.Color('#5a3d00') });
const teal = new THREE.MeshLambertMaterial({ color: '#17a398' });
const glass = new THREE.MeshLambertMaterial({ color: '#c8f7ff', transparent: true, opacity: 0.35, depthWrite: false });
const dark = new THREE.MeshLambertMaterial({ color: '#2b2b2b' });

/** Place a cylinder between two points. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, m: THREE.Material) {
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(r1, r0, len, 10);
  geo.translate(0, len / 2, 0);
  const me = new THREE.Mesh(geo, m);
  me.position.copy(a);
  me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return me;
}

const unitLimb = new THREE.CylinderGeometry(0.045, 0.055, 1, 10);
unitLimb.translate(0, 0.5, 0);
const UP = new THREE.Vector3(0, 1, 0);
function setLimb(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  m.position.copy(a);
  m.scale.set(1, d.length(), 1);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
}

function hand(curl = 0.9) {
  const g = new THREE.Group();
  g.add(mesh(G.box, skinMat, 0, 0, 0, 0.075, 0.04, 0.09));
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Group();
    f.position.set(-0.027 + i * 0.018, 0, -0.045);
    const seg = mesh(G.cylLo, skinMat, 0, 0, -0.025, 0.009, 0.05, 0.009);
    seg.rotation.x = Math.PI / 2;
    f.add(seg);
    f.rotation.x = -curl;
    g.add(f);
  }
  const th = mesh(G.cylLo, skinMat, 0.045, 0, -0.01, 0.01, 0.05, 0.01);
  th.rotation.z = 1.1;
  g.add(th);
  return g;
}

function arm(from: THREE.Vector3, to: THREE.Vector3) {
  const g = new THREE.Group();
  g.add(limb(from, to, 0.055, 0.045, furMat));
  // fur tufts along the forearm
  for (let i = 0; i < 6; i++) {
    const p = from.clone().lerp(to, 0.15 + i * 0.13);
    const tuft = mesh(G.cone, furMat, p.x + (i % 2 ? 0.045 : -0.045), p.y + 0.01, p.z, 0.018, 0.05, 0.018);
    tuft.rotation.z = i % 2 ? -1.2 : 1.2;
    g.add(tuft);
  }
  return g;
}

function blasterModel(level: number) {
  const g = new THREE.Group();
  const body = mesh(G.cyl, yellow, 0, 0, -0.05, 0.055, 0.5, 0.055);
  body.rotation.x = Math.PI / 2;
  g.add(body);
  const muzzle = mesh(G.cyl, level >= 2 ? greenGlow : green, 0, 0, -0.31, 0.068, 0.05, 0.068);
  muzzle.rotation.x = Math.PI / 2;
  g.add(muzzle);
  g.add(mesh(G.box, brown, 0, -0.085, 0.1, 0.045, 0.12, 0.055));
  const hopper = mesh(G.box, glass, 0, 0.085, 0.0, 0.085, 0.07, level >= 2 ? 0.3 : 0.24);
  g.add(hopper);
  if (level >= 2) {
    for (const z of [-0.18, 0.1]) {
      const ring = mesh(G.cyl, greenGlow, 0, 0, z, 0.06, 0.02, 0.06);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    }
  }
  if (level >= 3) {
    // Bunch Spreader: two extra angled barrels
    for (const s of [-1, 1]) {
      const b = mesh(G.cyl, gold, s * 0.075, 0.0, -0.12, 0.03, 0.36, 0.03);
      b.rotation.x = Math.PI / 2;
      b.rotation.y = s * 0.1;
      g.add(b);
      const tip = mesh(G.cyl, greenGlow, s * 0.092, 0.0, -0.3, 0.038, 0.04, 0.038);
      tip.rotation.x = Math.PI / 2;
      g.add(tip);
    }
  }
  // mini bananas inside the hopper show the remaining ammo
  const ammo: THREE.Mesh[] = [];
  const n = level >= 2 ? 8 : 6;
  for (let i = 0; i < n; i++) {
    const b = new THREE.Mesh(bananaGeo, yellow);
    b.scale.setScalar(0.32);
    b.rotation.y = Math.PI / 2;
    b.position.set(0, 0.085, -0.1 + (i / (n - 1)) * (level >= 2 ? 0.26 : 0.2) - (level >= 2 ? 0.03 : 0));
    g.add(b);
    ammo.push(b);
  }
  return { g, ammo, muzzleZ: -0.34 };
}

function popperModel(level: number) {
  const g = new THREE.Group();
  const r = level >= 3 ? 0.11 : 0.09;
  const tube = mesh(G.cyl, teal, 0, 0.01, -0.04, r, 0.42, r);
  tube.rotation.x = Math.PI / 2;
  g.add(tube);
  const mouth = mesh(G.cyl, level >= 3 ? gold : yellow, 0, 0.01, -0.26, r + 0.02, 0.05, r + 0.02);
  mouth.rotation.x = Math.PI / 2;
  g.add(mouth);
  g.add(mesh(G.box, brown, 0, -0.09, 0.1, 0.045, 0.12, 0.055));
  // peel decals
  for (let i = 0; i < 3; i++) {
    const d = mesh(G.box, peelOut, Math.cos(i * 2.1) * (r + 0.002), Math.sin(i * 2.1) * (r + 0.002) + 0.01, -0.02, 0.03, 0.03, 0.18);
    g.add(d);
  }
  if (level >= 2) {
    for (let i = 0; i < (level >= 3 ? 4 : 2); i++) g.add(mesh(G.sphereLo, greenGlow, -0.04 + i * 0.03, -r + 0.01, -0.25, 0.018, 0.03, 0.018));
  }
  return { g, ammo: [] as THREE.Mesh[], muzzleZ: -0.3 };
}

function bananaInHand() {
  const g = new THREE.Group();
  const fruit = new THREE.Mesh(bananaGeo, peelIn);
  fruit.rotation.x = Math.PI / 2;
  fruit.scale.setScalar(0.65);
  g.add(fruit);
  const peels: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Group();
    p.rotation.y = (i / 3) * Math.PI * 2;
    const hinge = new THREE.Group();
    hinge.position.set(0, -0.12, 0.03);
    const strip = mesh(G.box, peelOut, 0, 0.12, 0, 0.045, 0.25, 0.008);
    hinge.add(strip);
    p.add(hinge);
    g.add(p);
    peels.push(hinge);
  }
  g.add(mesh(G.sphereLo, brown, 0, -0.14, 0.02, 0.018));
  return { g, peels, fruit };
}

export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  private root = new THREE.Group(); // sway / bob
  private kick = new THREE.Group(); // recoil
  private weaponHolder = new THREE.Group();
  private leftArm = new THREE.Group();
  private leftLimb = new THREE.Mesh(unitLimb, furMat);
  private leftHand: THREE.Group;
  private rightArm = new THREE.Group();
  private reloadBanana = bananaInHand();
  private battery = batteryModel();
  private weapon: { g: THREE.Group; ammo: THREE.Mesh[]; muzzleZ: number } | null = null;
  private heldRang: THREE.Group | null = null;
  private flash: THREE.Sprite;
  private cur: WeaponId = 'blaster';
  private level = 1;
  private recoil = 0;
  private swapT = 0;
  private bob = 0;
  private flashT = 0;
  private throwT = 0;
  reloadP = -1; // 0..1 while reloading
  private lastReloadStage = -1;
  onReloadStage: ((stage: 'peel' | 'load') => void) | null = null;
  visible = true;

  constructor() {
    this.scene.add(new THREE.HemisphereLight('#fff3e0', '#5d4a6b', 1.6));
    const d = new THREE.DirectionalLight('#ffffff', 1.4);
    d.position.set(1, 2, 1);
    this.scene.add(d);
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.add(this.kick);
    this.kick.position.set(0.17, -0.16, -0.5);
    this.kick.scale.setScalar(0.52);
    this.kick.add(this.weaponHolder);

    // right arm reaches up from the bottom-right corner to the grip
    this.rightArm.add(arm(new THREE.Vector3(0.12, -0.42, 0.45), new THREE.Vector3(0.01, -0.1, 0.13)));
    const rh = hand(1.2);
    rh.position.set(0.0, -0.095, 0.1);
    rh.rotation.set(0.3, 0, -0.4);
    this.rightArm.add(rh);
    this.kick.add(this.rightArm);

    // left arm supports the barrel and does the peeling
    this.leftHand = hand(0.7);
    this.leftArm.add(this.leftHand, this.leftLimb);
    this.kick.add(this.leftArm);
    this.leftHand.add(this.reloadBanana.g);
    this.reloadBanana.g.position.set(0, 0.11, -0.02);
    this.reloadBanana.g.visible = false;
    this.battery.scale.setScalar(0.18);
    this.battery.position.set(0, 0.03, -0.03);
    this.battery.visible = false;
    this.leftHand.add(this.battery);

    const fc = document.createElement('canvas');
    fc.width = fc.height = 64;
    const g = fc.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,255,220,1)');
    gr.addColorStop(0.35, 'rgba(255,220,60,0.9)');
    gr.addColorStop(1, 'rgba(255,160,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flash.scale.setScalar(0.18);
    this.flash.visible = false;
    this.weaponHolder.add(this.flash);
    this.setWeapon('blaster', 1);
  }

  setWeapon(w: WeaponId, level: number) {
    if (this.weapon && this.cur === w && this.level === level) return;
    const changed = this.cur !== w;
    this.cur = w;
    this.level = level;
    if (this.weapon) this.weaponHolder.remove(this.weapon.g);
    if (this.heldRang) this.weaponHolder.remove(this.heldRang);
    this.heldRang = null;
    if (w === 'blaster') this.weapon = blasterModel(level);
    else if (w === 'popper') this.weapon = popperModel(level);
    else {
      const g = new THREE.Group();
      const r = rangModel(level);
      r.rotation.set(0.2, 0.5, 0.2);
      r.scale.multiplyScalar(0.45);
      r.position.set(0, 0.02, -0.12);
      g.add(r);
      this.heldRang = r;
      this.weapon = { g, ammo: [], muzzleZ: -0.2 };
    }
    this.weaponHolder.add(this.weapon.g);
    this.flash.position.set(0, 0, this.weapon.muzzleZ);
    if (changed) this.swapT = 0.28;
  }

  setAmmo(n: number) {
    if (!this.weapon) return;
    this.weapon.ammo.forEach((b, i) => (b.visible = i < n));
    if (this.heldRang) this.heldRang.visible = n > 0 && this.throwT <= 0.05;
  }

  setCarrying(c: boolean) {
    this.battery.visible = c;
  }

  fire() {
    this.recoil = 1;
    if (this.cur === 'rang') this.throwT = 0.35;
    else {
      this.flashT = 0.06;
      this.flash.material.rotation = Math.random() * Math.PI;
    }
  }

  update(dt: number, moveSpeed: number, reloadFrac: number, aspect: number, lookDX: number, lookDY: number) {
    // portrait phones: widen the viewmodel FOV (keeps roughly the same horizontal
    // coverage as landscape) and tuck the weapon in so it never fills the screen
    const fov = aspect < 1 ? 58 + (1 - aspect) * 60 : 58;
    if (this.camera.aspect !== aspect || this.camera.fov !== fov) {
      this.camera.aspect = aspect;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const narrow = aspect < 1 ? 0.75 : 1;
    this.kick.position.x = 0.17 * narrow;
    this.recoil = Math.max(0, this.recoil - dt * 8);
    this.swapT = Math.max(0, this.swapT - dt);
    this.flashT -= dt;
    this.throwT = Math.max(0, this.throwT - dt);
    this.flash.visible = this.flashT > 0;
    const sp = Math.min(1, moveSpeed / 6);
    this.bob += dt * (4 + sp * 6);
    // look sway
    this.root.rotation.y = THREE.MathUtils.lerp(this.root.rotation.y, -lookDX * 0.0015, Math.min(1, dt * 10));
    this.root.rotation.x = THREE.MathUtils.lerp(this.root.rotation.x, -lookDY * 0.0015, Math.min(1, dt * 10));
    const swapDip = Math.sin((this.swapT / 0.28) * Math.PI) * 0.25;
    this.root.position.set(Math.sin(this.bob) * 0.012 * sp, -Math.abs(Math.cos(this.bob)) * 0.012 * sp - swapDip, 0);
    const r = this.recoil;
    this.kick.rotation.set(r * 0.12, 0, 0);
    this.kick.position.z = -0.5 + r * 0.04;
    // rang throw swing
    if (this.cur === 'rang') {
      const k = Math.sin(Math.min(1, this.throwT / 0.35) * Math.PI);
      this.weaponHolder.rotation.set(-k * 0.6, -k * 0.4, 0);
      this.rightArm.rotation.set(-k * 0.5, -k * 0.3, 0);
    } else {
      this.weaponHolder.rotation.set(0, 0, 0);
      this.rightArm.rotation.set(0, 0, 0);
    }

    // ---- reload: peel + load
    const rest = new THREE.Vector3(-0.05, -0.08, -0.17);
    const present = new THREE.Vector3(-0.21, 0.02, -0.2);
    const hopper = new THREE.Vector3(-0.01, 0.06, -0.02);
    const lh = this.leftHand;
    this.reloadP = reloadFrac;
    let handPos = rest.clone();
    let tilt = 0;
    const rb = this.reloadBanana;
    if (reloadFrac >= 0 && this.cur !== 'rang') {
      const p = reloadFrac;
      rb.g.visible = true;
      let open = 0;
      let bananaScale = 1;
      if (p < 0.2) {
        handPos = new THREE.Vector3(-0.3, -0.35, 0.05).lerp(present, ease(p / 0.2));
      } else if (p < 0.5) {
        handPos = present;
        open = ease((p - 0.2) / 0.3);
        this.stage(0);
      } else if (p < 0.82) {
        open = 1;
        const k = ease((p - 0.5) / 0.32);
        handPos = present.clone().lerp(hopper, k);
        bananaScale = 1 - k * 0.7;
        if (k > 0.8) this.stage(1);
      } else {
        open = 1;
        bananaScale = 0.001;
        handPos = hopper.clone().lerp(rest, ease((p - 0.82) / 0.18));
      }
      rb.peels.forEach((h) => (h.rotation.x = -open * 2.2));
      rb.fruit.scale.setScalar(0.65 * bananaScale);
      rb.g.scale.setScalar(Math.max(0.001, p > 0.82 ? 0.001 : 1));
      tilt = Math.sin(Math.min(1, p) * Math.PI) * 0.35;
    } else {
      rb.g.visible = false;
      this.lastReloadStage = -1;
    }
    lh.position.copy(handPos);
    lh.rotation.set(reloadFrac >= 0 ? -0.2 : 0.4, 0.3, reloadFrac >= 0 ? 0.3 : 0.9);
    this.weaponHolder.rotation.z = tilt;
    // left arm follows the hand
    setLimb(this.leftLimb, LEFT_SHOULDER, handPos.clone().add(new THREE.Vector3(0, -0.01, 0.04)));
    this.root.visible = this.visible;
  }

  private stage(n: number) {
    if (this.lastReloadStage >= n) return;
    this.lastReloadStage = n;
    this.onReloadStage?.(n === 0 ? 'peel' : 'load');
  }

  render(renderer: THREE.WebGLRenderer) {
    if (!this.visible) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}

const LEFT_SHOULDER = new THREE.Vector3(-0.32, -0.45, 0.4);

function ease(t: number) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
