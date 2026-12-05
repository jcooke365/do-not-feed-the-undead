// First-person view: expressive furry chimp hands holding one of the 13 fruit weapons.
// Each weapon has its own reload (peel-and-load, pump, belt swap, pod insert, blender shake, bolt load,
// moon recharge, twin toss), and the hands react: trigger finger pulls, fingers drum while idle,
// a thumbs-up after a purchase.
import * as THREE from 'three';
import type { WeaponId } from '../../../shared/weapons';
import { bananaGeo, batteryModel, G, mesh } from './models';
import { fur } from './textures';
import { RELOAD_STYLE, weaponModel, type ReloadStyle, type WeaponModel } from './weapons3d';

const furMat = new THREE.MeshLambertMaterial({ color: '#4a3324', map: fur() });
const skinMat = new THREE.MeshLambertMaterial({ color: '#5b4030' });
const nailMat = new THREE.MeshLambertMaterial({ color: '#2a1c14' });
const peelIn = new THREE.MeshLambertMaterial({ color: '#fff3c4', side: THREE.DoubleSide });
const peelOut = new THREE.MeshLambertMaterial({ color: '#ffd93b', side: THREE.DoubleSide });
const brown = new THREE.MeshLambertMaterial({ color: '#6b4a1e' });
const toffeeM = new THREE.MeshLambertMaterial({ color: '#9a5a1e' });

const unitLimb = new THREE.CylinderGeometry(0.045, 0.06, 1, 10);
unitLimb.translate(0, 0.5, 0);
const UP = new THREE.Vector3(0, 1, 0);
function setLimb(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  m.position.copy(a);
  m.scale.set(1, d.length(), 1);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
}

/** Articulated chimp hand: palm, 4 fingers × 3 segments, opposable thumb, knuckle fur. */
class Hand {
  g = new THREE.Group();
  fingers: THREE.Group[][] = [];
  thumb: THREE.Group[] = [];
  constructor() {
    this.g.add(mesh(G.box, skinMat, 0, 0, 0, 0.08, 0.042, 0.095));
    this.g.add(mesh(G.sphereLo, furMat, 0, 0.022, 0.03, 0.05, 0.02, 0.06)); // furry back of the hand
    for (let i = 0; i < 4; i++) {
      const segs: THREE.Group[] = [];
      let parent: THREE.Object3D = this.g;
      for (let k = 0; k < 3; k++) {
        const s = new THREE.Group();
        if (k === 0) s.position.set(-0.03 + i * 0.02, 0, -0.047);
        else s.position.set(0, 0, -0.026 + k * 0.002);
        const len = 0.028 - k * 0.004;
        const seg = mesh(G.cylLo, skinMat, 0, 0, -len / 2, 0.0095 - k * 0.0012, len, 0.0095 - k * 0.0012);
        seg.rotation.x = Math.PI / 2;
        s.add(seg);
        if (k === 2) s.add(mesh(G.box, nailMat, 0, 0.006, -len + 0.004, 0.012, 0.003, 0.008));
        parent.add(s);
        parent = s;
        segs.push(s);
      }
      this.fingers.push(segs);
    }
    let parent: THREE.Object3D = this.g;
    for (let k = 0; k < 2; k++) {
      const s = new THREE.Group();
      if (k === 0) {
        s.position.set(0.042, -0.005, -0.012);
        s.rotation.set(0, 0.6, -0.9);
      } else s.position.set(0, 0, -0.028);
      const seg = mesh(G.cylLo, skinMat, 0, 0, -0.014, 0.011, 0.03, 0.011);
      seg.rotation.x = Math.PI / 2;
      s.add(seg);
      parent.add(s);
      parent = s;
      this.thumb.push(s);
    }
  }
  /** curl: 0 open … 1 fist; trigger: index finger extra pull */
  pose(curl: number, trigger = 0, thumbUp = 0) {
    this.fingers.forEach((segs, i) => {
      const c = i === 0 ? Math.min(1, curl * (1 - thumbUp) + trigger * 0.5) : curl;
      segs[0].rotation.x = -c * 1.2;
      segs[1].rotation.x = -c * 1.3;
      segs[2].rotation.x = -c * 0.9;
    });
    this.thumb[0].rotation.x = -curl * 0.6 * (1 - thumbUp) + thumbUp * 1.3;
    this.thumb[1].rotation.x = -curl * 0.6 * (1 - thumbUp);
  }
}

function forearm() {
  const g = new THREE.Group();
  const limb = new THREE.Mesh(unitLimb, furMat);
  g.add(limb);
  // fur tufts
  const tufts: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const t = mesh(G.cone, furMat, 0, 0, 0, 0.018, 0.05, 0.018);
    t.rotation.z = i % 2 ? -1.2 : 1.2;
    g.add(t);
    tufts.push(t);
  }
  return { g, limb, tufts };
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
    hinge.add(mesh(G.box, peelOut, 0, 0.12, 0, 0.045, 0.25, 0.008));
    p.add(hinge);
    g.add(p);
    peels.push(hinge);
  }
  g.add(mesh(G.sphereLo, brown, 0, -0.14, 0.02, 0.018));
  return { g, peels, fruit };
}

const SHOULDER_L = new THREE.Vector3(-0.34, -0.5, 0.42);
const SHOULDER_R = new THREE.Vector3(0.22, -0.52, 0.45);

export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  private root = new THREE.Group();
  private kick = new THREE.Group();
  private holder = new THREE.Group();
  private rHand = new Hand();
  private lHand = new Hand();
  private rArm = forearm();
  private lArm = forearm();
  private peelBanana = bananaInHand();
  private pod = mesh(G.sphereLo, toffeeM, 0, 0, 0, 0.035);
  private battery = batteryModel();
  private w: WeaponModel | null = null;
  private twinHolder = new THREE.Group();
  private flash: THREE.Sprite;
  private cur: WeaponId = 'blaster';
  private ripe = false;
  private style: ReloadStyle = 'peel';
  private recoil = 0;
  private recoilL = 0;
  private swapT = 0;
  private bob = 0;
  private flashT = 0;
  private throwT = 0;
  private thumbT = 0;
  private idleT = 0;
  private spinA = 0;
  private altSide = 0;
  private lastStage = -1;
  onReloadStage: ((stage: string) => void) | null = null;
  visible = true;
  charge = 0;
  spin = 0;
  heat = 0;

  constructor() {
    this.scene.add(new THREE.HemisphereLight('#fff3e0', '#5d4a6b', 1.5));
    const d = new THREE.DirectionalLight('#ffffff', 1.5);
    d.position.set(1, 2, 1);
    this.scene.add(d);
    this.scene.add(this.camera);
    this.camera.add(this.root);
    this.root.add(this.kick);
    this.kick.position.set(0.17, -0.16, -0.5);
    this.kick.scale.setScalar(0.52);
    this.kick.add(this.holder, this.twinHolder);
    this.kick.add(this.rHand.g, this.lHand.g, this.rArm.g, this.lArm.g);
    this.lHand.g.add(this.peelBanana.g);
    this.peelBanana.g.position.set(0, 0.11, -0.02);
    this.peelBanana.g.visible = false;
    this.lHand.g.add(this.pod);
    this.pod.position.set(0, 0.04, -0.06);
    this.pod.visible = false;
    this.battery.scale.setScalar(0.18);
    this.battery.position.set(0, 0.03, -0.03);
    this.battery.visible = false;
    this.lHand.g.add(this.battery);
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
    this.flash.scale.setScalar(0.2);
    this.flash.visible = false;
    this.kick.add(this.flash);
    this.setWeapon('blaster', false);
  }

  setWeapon(id: WeaponId, ripe: boolean) {
    if (this.w && this.cur === id && this.ripe === ripe) return;
    const changed = this.cur !== id || !this.w;
    this.cur = id;
    this.ripe = ripe;
    if (this.w) {
      this.holder.remove(this.w.g);
      if (this.w.twin) this.twinHolder.remove(this.w.twin);
    }
    this.w = weaponModel(id, ripe);
    this.style = RELOAD_STYLE[id];
    this.holder.add(this.w.g);
    if (this.w.twin) this.twinHolder.add(this.w.twin);
    this.twinHolder.position.set(-0.52, 0.0, 0.02);
    if (changed) this.swapT = 0.3;
    else this.thumbT = 1.2; // Ripened: thumbs up
  }

  thumbsUp() {
    this.thumbT = 1.2;
  }

  setAmmo(n: number) {
    if (!this.w) return;
    this.w.ammo.forEach((b, i) => (b.visible = i < n && this.throwT <= 0.05));
  }
  setCarrying(c: boolean) {
    this.battery.visible = c;
  }

  fire() {
    this.idleT = 0;
    if (this.cur === 'twin') {
      this.altSide ^= 1;
      if (this.altSide || this.ripe) this.recoil = 1;
      if (!this.altSide || this.ripe) this.recoilL = 1;
    } else this.recoil = this.cur === 'breaker' || this.cur === 'lunar' || this.cur === 'pike' ? 1.6 : this.cur === 'belt' || this.cur === 'smoothie' ? 0.35 : 1;
    if (this.cur === 'rang') this.throwT = 0.35;
    else if (this.cur !== 'smoothie') {
      this.flashT = 0.06;
      this.flash.material.rotation = Math.random() * Math.PI;
      const col = this.cur === 'frost' ? '#9fe8ff' : this.cur === 'static' ? '#64d8ff' : this.cur === 'lunar' ? '#b9a8ff' : '#ffe14d';
      this.flash.material.color.set(col);
    }
  }

  update(dt: number, moveSpeed: number, reloadFrac: number, aspect: number, lookDX: number, lookDY: number) {
    const fov = aspect < 1 ? 58 + (1 - aspect) * 60 : 58;
    if (this.camera.aspect !== aspect || this.camera.fov !== fov) {
      this.camera.aspect = aspect;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const narrow = aspect < 1 ? 0.75 : 1;
    this.kick.position.x = 0.17 * narrow;
    this.recoil = Math.max(0, this.recoil - dt * 8);
    this.recoilL = Math.max(0, this.recoilL - dt * 8);
    this.swapT = Math.max(0, this.swapT - dt);
    this.flashT -= dt;
    this.throwT = Math.max(0, this.throwT - dt);
    this.thumbT = Math.max(0, this.thumbT - dt);
    this.idleT += dt;
    this.flash.visible = this.flashT > 0;
    const sp = Math.min(1, moveSpeed / 6);
    if (sp > 0.1) this.idleT = 0;
    this.bob += dt * (4 + sp * 6);
    this.root.rotation.y = THREE.MathUtils.lerp(this.root.rotation.y, -lookDX * 0.0015, Math.min(1, dt * 10));
    this.root.rotation.x = THREE.MathUtils.lerp(this.root.rotation.x, -lookDY * 0.0015, Math.min(1, dt * 10));
    const swapDip = Math.sin((this.swapT / 0.3) * Math.PI) * 0.28;
    this.root.position.set(Math.sin(this.bob) * 0.012 * sp, -Math.abs(Math.cos(this.bob)) * 0.012 * sp - swapDip, 0);
    const w = this.w!;
    const r = this.recoil;
    this.holder.position.set(0, 0, r * 0.05 - (this.cur === 'pike' ? this.charge * 0.06 : 0));
    this.holder.rotation.set(r * 0.14, 0, 0);
    this.twinHolder.position.z = 0.02 + this.recoilL * 0.05;
    this.twinHolder.rotation.x = this.recoilL * 0.14;
    this.flash.position.copy(w.muzzle).multiply(this.holder.scale).add(this.holder.position);

    // weapon-specific live parts
    if (w.spin) {
      this.spinA += dt * (2 + this.spin * 40);
      w.spin.rotation.z = this.spinA;
    }
    if (w.charge) w.charge.position.z = this.charge * 0.12;
    if (w.glow) {
      if (this.cur === 'belt') w.glow.color.setRGB(0.2 + this.heat * 0.8, 0.07 + this.heat * 0.25, 0.02);
      else if (this.cur === 'pike') w.glow.color.setRGB(0.3 + this.charge * 0.7, 0.15 + this.charge * 0.7, this.charge * 0.3);
    }
    if (w.orbit) w.orbit.rotation.y += dt * 3;
    if (w.liquid) w.liquid.rotation.y += dt * 8;
    if (this.cur === 'rang') {
      const k = Math.sin(Math.min(1, this.throwT / 0.35) * Math.PI);
      this.holder.rotation.set(-k * 0.6, -k * 0.4, 0);
    }

    // ---- reload choreography
    const rest = new THREE.Vector3(-0.05, -0.08, -0.17); // left hand under the barrel
    let lPos = rest.clone();
    let lRot = new THREE.Euler(0.4, 0.3, 0.9);
    let tilt = 0;
    let dip = 0;
    let lCurl = 0.7;
    const pb = this.peelBanana;
    pb.g.visible = false;
    this.pod.visible = false;
    const p = reloadFrac;
    const reloading = p >= 0;
    if (this.cur === 'twin') {
      // the left hand holds the second nanner
      lPos = new THREE.Vector3(-0.52, -0.095, 0.1);
      lRot = new THREE.Euler(0.3, 0, 0.4);
      lCurl = 1.1;
    }
    if (reloading) {
      this.idleT = 0;
      const e = ease;
      switch (this.style) {
        case 'peel': {
          const present = new THREE.Vector3(-0.21, 0.02, -0.2);
          const hopper = new THREE.Vector3(-0.01, 0.06, -0.02);
          pb.g.visible = p < 0.82;
          let open = 0;
          let s = 1;
          if (p < 0.2) lPos = new THREE.Vector3(-0.3, -0.35, 0.05).lerp(present, e(p / 0.2));
          else if (p < 0.5) {
            lPos = present;
            open = e((p - 0.2) / 0.3);
            this.stage(0, 'peel');
          } else if (p < 0.82) {
            open = 1;
            const k = e((p - 0.5) / 0.32);
            lPos = present.clone().lerp(hopper, k);
            s = 1 - k * 0.7;
            if (k > 0.8) this.stage(1, 'load');
          } else lPos = hopper.clone().lerp(rest, e((p - 0.82) / 0.18));
          pb.peels.forEach((h) => (h.rotation.x = -open * 2.2));
          pb.fruit.scale.setScalar(0.65 * s);
          lRot = new THREE.Euler(-0.2, 0.3, 0.3);
          tilt = Math.sin(p * Math.PI) * 0.35;
          break;
        }
        case 'pump': {
          // two pumps of the slide
          const k = Math.sin(p * Math.PI * 4);
          lPos = new THREE.Vector3(-0.02, -0.1, -0.12 + Math.max(0, k) * 0.12);
          if (p > 0.2) this.stage(0, 'pump');
          if (p > 0.7) this.stage(1, 'pump');
          tilt = 0.15;
          dip = Math.sin(p * Math.PI) * 0.05;
          lCurl = 1;
          break;
        }
        case 'belt': {
          // tip up, yank the old belt, feed a new one, crank
          tilt = -0.25 * Math.sin(p * Math.PI);
          dip = Math.sin(p * Math.PI) * 0.08;
          lPos = new THREE.Vector3(-0.18 + Math.sin(p * Math.PI * 2) * 0.1, -0.15 - Math.sin(p * Math.PI) * 0.12, 0.02);
          if (p > 0.3) this.stage(0, 'belt');
          if (p > 0.8) this.stage(1, 'load');
          lCurl = 1;
          break;
        }
        case 'pod': {
          this.pod.visible = p > 0.15 && p < 0.75;
          lPos = p < 0.4 ? new THREE.Vector3(-0.3, -0.3, 0.05).lerp(new THREE.Vector3(-0.08, -0.05, 0.03), e(p / 0.4)) : new THREE.Vector3(-0.08, -0.05, 0.03).lerp(rest, e((p - 0.6) / 0.4));
          tilt = 0.5 * Math.sin(p * Math.PI);
          if (p > 0.5) this.stage(0, 'pod');
          lCurl = 0.9;
          break;
        }
        case 'shake': {
          tilt = Math.sin(p * Math.PI * 10) * 0.25 * Math.sin(p * Math.PI);
          dip = Math.sin(p * Math.PI) * 0.06;
          lPos = new THREE.Vector3(-0.04, 0.12, -0.0);
          lRot = new THREE.Euler(-1.2, 0, 0);
          if (p > 0.1) this.stage(0, 'shake');
          if (p > 0.8) this.stage(1, 'load');
          break;
        }
        case 'bolt': {
          lPos = p < 0.5 ? new THREE.Vector3(-0.3, -0.3, 0.1).lerp(new THREE.Vector3(-0.02, 0.05, -0.1), e(p / 0.5)) : new THREE.Vector3(-0.02, 0.05, -0.1).lerp(rest, e((p - 0.5) / 0.5));
          dip = Math.sin(p * Math.PI) * 0.05;
          if (p > 0.45) this.stage(0, 'load');
          break;
        }
        case 'moon': {
          dip = Math.sin(p * Math.PI) * 0.12;
          tilt = p * Math.PI * 2;
          if (p > 0.5) this.stage(0, 'moon');
          break;
        }
        case 'twin': {
          // both nanners flick open, peels fly, fresh ones slapped in
          dip = Math.sin(p * Math.PI) * 0.18;
          tilt = Math.sin(p * Math.PI) * 0.9;
          this.twinHolder.rotation.z = -tilt;
          if (p > 0.3) this.stage(0, 'peel');
          if (p > 0.75) this.stage(1, 'load');
          break;
        }
      }
    } else this.lastStage = -1;
    if (!reloading) this.twinHolder.rotation.z = 0;
    // gestures: thumbs up after a purchase, finger drumming while idle
    const thumb = this.thumbT > 0 ? Math.sin(Math.min(1, this.thumbT / 1.2) * Math.PI) : 0;
    if (thumb > 0 && this.cur !== 'twin' && !reloading) {
      lPos = new THREE.Vector3(-0.22, 0.06, -0.25);
      lRot = new THREE.Euler(0, 0, 1.4);
      lCurl = 1;
    }
    this.holder.rotation.z = tilt;
    this.holder.position.y = -dip;
    this.lHand.g.position.copy(lPos);
    this.lHand.g.rotation.copy(lRot);
    this.lHand.pose(lCurl, 0, thumb);
    // right hand on the grip; index finger pulls the trigger with the recoil
    this.rHand.g.position.set(0, -0.095 - dip, 0.1 + r * 0.05);
    this.rHand.g.rotation.set(0.3 + r * 0.14, 0, -0.4);
    const drum = this.idleT > 4 ? Math.max(0, Math.sin(this.idleT * 9)) * 0.4 : 0;
    this.rHand.pose(1.15 - drum, r, 0);
    this.rHand.fingers.forEach((f, i) => (f[0].rotation.x -= i > 0 ? Math.max(0, Math.sin(this.idleT * 9 - i)) * (this.idleT > 4 ? 0.3 : 0) : 0));
    // arms follow the hands
    setLimb(this.rArm.limb, SHOULDER_R, this.rHand.g.position.clone().add(new THREE.Vector3(0.01, -0.01, 0.05)));
    setLimb(this.lArm.limb, SHOULDER_L, lPos.clone().add(new THREE.Vector3(0, -0.01, 0.05)));
    for (const a of [this.rArm, this.lArm]) {
      const s = a.limb.position, e2 = s.clone().add(new THREE.Vector3(0, 1, 0).applyQuaternion(a.limb.quaternion).multiplyScalar(a.limb.scale.y));
      a.tufts.forEach((t, i) => {
        t.position.copy(s).lerp(e2, 0.15 + i * 0.11);
        t.position.x += i % 2 ? 0.04 : -0.04;
      });
    }
    this.root.visible = this.visible;
  }

  private stage(n: number, name: string) {
    if (this.lastStage >= n) return;
    this.lastStage = n;
    this.onReloadStage?.(name);
  }

  render(renderer: THREE.WebGLRenderer) {
    if (!this.visible) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}

function ease(t: number) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
