// The in-match client: local chimp movement (instant feel), interpolation of the authoritative
// server state, combat feedback, and rendering.
import * as THREE from 'three';
import {
  GRAVITY, JUMP_VEL, PLAYER_EYE, PLAYER_RADIUS, PLAYER_SPEED, REVIVE_RANGE, SHOP_RANGE, TICK_HZ, type ModeId,
} from '../../shared/constants';
import { ENEMY_TYPES, ES, HAZ_KINDS, PROJ_KINDS, type EnemyType, type GameEvent, type PlayerSnap, type RoomInfo, type Snapshot } from '../../shared/protocol';
import { FRUIT_CART, GENERATORS, ENCLOSURES, pointBlocked, resolveCircle, type GateId } from '../../shared/map';
import { lvl, WEAPON_IDS, WEAPONS, WeaponState, type WeaponId } from '../../shared/weapons';
import { ENEMY_DEF } from '../../shared/sim/Sim';
import { sfx } from './audio/sfx';
import type { Input } from './input/input';
import { FloatTexts, Particles } from './render/effects';
import { ViewModel } from './render/fp';
import { bananaModel, batteryModel, ChimpModel, EnemyModel, G, peelModel, rangModel, spitModel } from './render/models';
import { buildSky, buildWorld, type World } from './render/world';
import { settings } from './settings';
import type { Transport } from './net/transport';
import type { Hud } from './ui/hud';

type Snap = Snapshot & { _en?: Map<number, number[]>; _pl?: Map<string, PlayerSnap>; _recv: number };

interface EnemyView {
  model: EnemyModel;
  type: EnemyType;
  x: number;
  z: number;
  y: number;
  prevX: number;
  prevZ: number;
  st: number;
  lastSt: number;
  hp: number;
  seen: number;
  line?: THREE.Mesh;
}

interface LocalShot {
  obj: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

export type Quality = 'low' | 'medium' | 'high';

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, 1, 0.08, 400);
  world: World;
  vm = new ViewModel();
  particles = new Particles(600);
  floats: FloatTexts;
  hemi = new THREE.HemisphereLight('#ffe1c4', '#4b3a6b', 1.25);
  sun = new THREE.DirectionalLight('#ffd0a0', 1.4);
  flashlight = new THREE.SpotLight('#fff7d6', 0, 38, 0.55, 0.5, 1.2);
  zoneLights: THREE.PointLight[] = [];

  active = false;
  me = '';
  mode: ModeId = 'tram';
  room: RoomInfo | null = null;
  snaps: Snap[] = [];
  latest: Snap | null = null;
  offset = 0;
  haveOffset = false;
  needSpawn = true;

  // local chimp
  x = 0;
  y = 0;
  z = 12;
  vy = 0;
  yaw = 0;
  pit = 0;
  kbx = 0;
  kbz = 0;
  onGround = true;
  st: 'alive' | 'down' | 'dead' = 'alive';
  hp = 100;
  bucks = 0;
  carrying = -1;
  levels: Record<WeaponId, number> = { blaster: 1, rang: 0, popper: 0 };
  weapons: Record<WeaponId, WeaponState> = {
    blaster: new WeaponState('blaster', 1),
    rang: new WeaponState('rang', 0),
    popper: new WeaponState('popper', 0),
  };
  cur: WeaponId = 'blaster';
  private seq = 0;
  private shotSeq = 1;
  private sendT = 0;
  private speedNow = 0;
  private shake = 0;
  private time = 0;
  private open = new Set<GateId>(['g0', 'g1', 'g2']);

  private enemies = new Map<number, EnemyView>();
  private chimps = new Map<string, ChimpModel>();
  private projViews = new Map<number, THREE.Object3D>();
  private hazViews = new Map<number, THREE.Object3D>();
  private batViews = new Map<number, THREE.Object3D>();
  private shots: LocalShot[] = [];
  private shotPool: THREE.Object3D[][] = [[], [], []];
  private aimTarget: EnemyView | null = null;
  private fpsAcc = 0;
  private fpsN = 0;
  fps = 60;
  private resScale = 1;
  private basePR = 1;
  private lastFrame = performance.now();
  private attractT = 0;
  private gensLit = [false, false, false];
  private tramWasOpen = false;
  private lastPhase = '';

  constructor(
    public canvas: HTMLCanvasElement,
    public quality: Quality,
    public input: Input,
    public hud: Hud,
    public getTransport: () => Transport | null,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality === 'high',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.autoClear = false;
    this.basePR = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(this.basePR);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.fog = new THREE.Fog('#c9627f', 40, quality === 'low' ? 110 : 170);
    this.scene.add(buildSky());
    this.scene.add(this.hemi, this.sun);
    this.sun.position.set(-60, 80, -40);
    this.world = buildWorld(quality);
    this.scene.add(this.world.group);
    this.scene.add(this.particles.points);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.camera.add(this.flashlight);
    this.flashlight.position.set(0, 0, 0);
    this.flashlight.target.position.set(0, 0, -1);
    this.camera.add(this.flashlight.target);
    for (const g of GENERATORS) {
      const l = new THREE.PointLight('#fff2b0', 0, 34, 1.4);
      l.position.set(g.light.x, 7, g.light.z);
      this.scene.add(l);
      this.zoneLights.push(l);
    }
    this.floats = new FloatTexts(document.getElementById('floats')!);
    this.vm.onReloadStage = (s) => (s === 'peel' ? sfx.peel() : sfx.load());
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.hud.toast('Graphics were reset by the phone. Tap to reload.', 8000);
    });
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep a usable horizontal FOV in portrait
    this.camera.fov = w < h ? 95 : 75;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- match lifecycle

  startMatch(mode: ModeId) {
    this.clearEntities();
    this.mode = mode;
    this.active = true;
    this.needSpawn = true;
    this.snaps = [];
    this.latest = null;
    this.haveOffset = false;
    this.levels = { blaster: 1, rang: 0, popper: 0 };
    for (const w of WEAPON_IDS) this.weapons[w] = new WeaponState(w, this.levels[w]);
    this.cur = 'blaster';
    this.vm.setWeapon('blaster', 1);
    this.st = 'alive';
    this.kbx = this.kbz = 0;
    this.gensLit = [false, false, false];
    this.tramWasOpen = false;
    this.lastPhase = '';
    this.applyLighting();
    this.input.reset();
    this.input.enabled = true;
  }

  stopMatch() {
    this.active = false;
    this.input.enabled = false;
    this.input.releaseLock();
    this.input.reset();
  }

  clearEntities() {
    for (const v of this.enemies.values()) {
      this.scene.remove(v.model.root);
      if (v.line) this.scene.remove(v.line);
    }
    this.enemies.clear();
    for (const c of this.chimps.values()) this.scene.remove(c.root);
    this.chimps.clear();
    for (const p of this.projViews.values()) this.scene.remove(p);
    this.projViews.clear();
    for (const h of this.hazViews.values()) this.scene.remove(h);
    this.hazViews.clear();
    for (const b of this.batViews.values()) this.scene.remove(b);
    this.batViews.clear();
    for (const s of this.shots) this.scene.remove(s.obj);
    this.shots = [];
  }

  applyLighting() {
    const dark = this.mode === 'blackout';
    const fog = this.scene.fog as THREE.Fog;
    if (dark) {
      this.hemi.intensity = 0.16;
      this.sun.intensity = 0.05;
      fog.color.set('#070a18');
      fog.near = 6;
      fog.far = 55;
      this.flashlight.intensity = 60;
    } else {
      this.hemi.intensity = 1.25;
      this.sun.intensity = 1.4;
      fog.color.set('#c9627f');
      fog.near = 40;
      fog.far = this.quality === 'low' ? 110 : 170;
      this.flashlight.intensity = 0;
    }
    const gens = this.latest?.md.blackout?.gens ?? [false, false, false];
    GENERATORS.forEach((_, i) => {
      const lit = !dark || gens[i];
      this.zoneLights[i].intensity = dark && gens[i] ? 160 : 0;
      this.world.zoneLamps[i].color.set(lit ? '#fff3b0' : '#333333');
      (this.world.genLights[i].material as THREE.MeshBasicMaterial).color.set(gens[i] || !dark ? '#39ff14' : '#ff3b30');
    });
  }

  // ---------------------------------------------------------------- network

  onSnap(s: Snapshot) {
    const snap = s as Snap;
    snap._recv = performance.now();
    const sample = snap.t - snap._recv;
    if (!this.haveOffset) {
      this.offset = sample;
      this.haveOffset = true;
    } else if (sample > this.offset) this.offset = sample;
    else this.offset += (sample - this.offset) * 0.02;
    this.snaps.push(snap);
    if (this.snaps.length > 30) this.snaps.shift();
    this.latest = snap;

    const me = snap.pl.find((p) => p.id === this.me);
    if (me) {
      if (this.needSpawn) {
        this.x = me.x;
        this.y = me.y;
        this.z = me.z;
        this.yaw = me.yaw;
        this.pit = 0;
        this.needSpawn = false;
      }
      if (me.st !== this.st) {
        if (me.st === 'alive' && this.st !== 'alive') this.vy = 0;
        this.st = me.st;
      }
      this.hp = me.hp;
      this.bucks = me.bk;
      this.carrying = me.cr;
      const lv = me.lv;
      WEAPON_IDS.forEach((w, i) => {
        if (lv[i] !== this.levels[w]) {
          this.levels[w] = lv[i];
          this.weapons[w].setLevel(lv[i]);
          if (w === this.cur || (lv[i] === 1 && w !== 'blaster')) {
            this.cur = w;
          }
        }
      });
      if (this.carrying >= 0 && this.cur !== 'blaster') this.cur = 'blaster';
    }
    // gates
    this.open = new Set(snap.md.open as GateId[]);
    const gens = snap.md.blackout?.gens;
    if (gens && gens.some((g, i) => g !== this.gensLit[i])) {
      this.gensLit = [...gens];
      this.applyLighting();
    }
    if (snap.ph !== this.lastPhase) {
      this.lastPhase = snap.ph;
    }
  }

  onEvents(evs: GameEvent[]) {
    for (const e of evs) this.handleEvent(e);
  }

  private handleEvent(e: GameEvent) {
    const me = this.me;
    switch (e.e) {
      case 'hit': {
        const v = this.enemies.get(e.id);
        this.particles.burst(e.x, e.y, e.z, e.weak ? '#ffb000' : '#ffe14d', 6, 3, 2);
        if (e.by === me) {
          this.hud.hitmarker(!!e.weak);
          sfx.hit(!!e.weak);
          this.floats.spawn(String(e.d), e.x, e.y + 0.6, e.z, e.weak ? 'weak' : '');
        }
        void v;
        break;
      }
      case 'kill': {
        const v = this.enemies.get(e.id);
        if (v) {
          v.model.dying = 0;
          v.seen = this.time + 0.8;
        }
        const big = ENEMY_DEF[e.type].boss;
        this.particles.burst(e.x, e.y, e.z, '#9dff3b', big ? 60 : 18, big ? 8 : 4, 4);
        this.particles.burst(e.x, e.y, e.z, '#ffe14d', big ? 40 : 10, 5, 3);
        if (e.by === me) {
          this.hud.hitmarker(false, true);
          sfx.kill();
          this.hud.feed(`🍌 You splatted a ${nameOf(e.type)}`);
        } else {
          const p = this.latest?.pl.find((q) => q.id === e.by);
          if (p) this.hud.feed(`${p.n} splatted a ${nameOf(e.type)}`);
        }
        break;
      }
      case 'pdmg':
        if (e.id === me) {
          const ang = Math.atan2(e.sx - this.x, e.sz - this.z);
          this.hud.damageFrom(ang, this.yaw, e.d);
          this.shake = Math.min(1, this.shake + e.d / 30);
          sfx.hurt(Math.sin(ang - this.yaw + Math.PI) * -0.8);
        }
        break;
      case 'kb':
        if (e.id === me) {
          this.kbx += e.vx;
          this.kbz += e.vz;
          if (this.onGround) {
            this.vy = Math.min(5, e.vy);
            this.onGround = false;
          }
        }
        break;
      case 'down': {
        const p = this.nameFor(e.id);
        if (e.id === me) {
          sfx.down();
          this.hud.banner("YOU'RE DOWN!", 'Crawl toward a teammate. They can revive you.');
        } else {
          this.hud.feed(`🆘 ${p} is down! Revive them!`, 'alert');
          sfx.down();
        }
        break;
      }
      case 'rev':
        if (e.id === me) sfx.revive();
        else if (e.by === me) {
          this.hud.feed(`💪 You revived ${this.nameFor(e.id)}`);
          sfx.revive();
        } else if (e.by !== e.id) this.hud.feed(`💪 ${this.nameFor(e.by)} revived ${this.nameFor(e.id)}`);
        break;
      case 'dead':
        this.hud.feed(e.id === me ? '💀 You were eliminated. Hang on…' : `💀 ${this.nameFor(e.id)} was eliminated`, 'alert');
        break;
      case 'bucks':
        if (!e.to || e.to === me) {
          if (e.amt >= 25) this.hud.feed(`+${e.amt} 🍌 ${e.why}`, 'bucks');
          sfx.coin();
          this.hud.bucksPop(e.amt);
        }
        break;
      case 'wave':
        this.hud.banner(e.text, 'Here they come!');
        sfx.wave();
        break;
      case 'banner':
        this.hud.banner(e.text, e.sub);
        sfx.wave();
        break;
      case 'msg':
        this.hud.toast(e.text);
        break;
      case 'tp':
        if (e.id === me) {
          const far = Math.hypot(e.x - this.x, e.z - this.z) > 20;
          this.x = e.x;
          this.y = e.y;
          this.z = e.z;
          this.vy = 0;
          this.kbx = this.kbz = 0;
          if (far) {
            this.yaw = e.yaw; // teleported to a new arena: face the action
            this.pit = 0;
          }
        }
        break;
      case 'splat':
        this.particles.burst(e.x, e.y, e.z, e.k === 3 ? '#9dff3b' : '#ffe14d', 8, 2.5, 2);
        break;
      case 'gen':
        sfx.gen();
        this.hud.feed(`⚡ ${this.nameFor(e.by)} restored the ${GENERATORS[e.i].area} generator`, 'bucks');
        break;
      case 'pick':
        sfx.pickup();
        if (e.id === me) this.hud.toast('🔋 Battery! Carry it to a ⚡ generator. You can still fire your Blaster.');
        break;
      case 'plate': {
        const v = this.enemies.get(e.id);
        if (v) this.particles.burst(v.x, 2.2, v.z, '#cfd8dc', 30, 6, 5);
        this.hud.feed('🛡️ Armor plate knocked off!', 'bucks');
        sfx.boom(10);
        break;
      }
      case 'buy':
        if (e.id === me) {
          sfx.buy();
          this.hud.onBought(e.item);
        }
        break;
      case 'shock': {
        const d = Math.hypot(e.x - this.x, e.z - this.z);
        sfx.boom(d);
        this.shake = Math.min(1, this.shake + Math.max(0, 0.6 - d / 40));
        this.particles.burst(e.x, 0.3, e.z, '#c8a27a', 30, 7, 2);
        break;
      }
      case 'trip': {
        const v = this.enemies.get(e.id);
        if (v) this.floats.spawn('TRIPPED!', v.x, v.model.height + 0.4, v.z, 'trip', 1);
        break;
      }
    }
  }

  nameFor(id: string) {
    return this.latest?.pl.find((p) => p.id === id)?.n ?? 'A chimp';
  }

  // ---------------------------------------------------------------- frame

  private frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.time += dt;
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc >= 2) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
      this.adaptResolution();
    }
    this.world.update(dt, this.time);
    this.particles.update(dt);

    if (!this.active) {
      this.attract(dt);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.input.poll();
    this.updateLocal(dt);
    const serverNow = now + this.offset;
    const renderT = serverNow - 1000 / TICK_HZ - 60;
    this.updateEnemies(dt, renderT);
    this.updateChimps(dt, renderT);
    this.updateProjectiles(dt, serverNow);
    this.updateHazards(dt, serverNow);
    this.updateShots(dt);
    this.updateCamera(dt);
    this.floats.update(dt, this.camera, window.innerWidth, window.innerHeight);
    this.hud.update(this, dt);

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.vm.render(this.renderer);
  }

  private attract(dt: number) {
    this.attractT += dt * 0.06;
    const a = this.attractT;
    this.camera.position.set(Math.sin(a) * 30, 9, Math.cos(a) * 30);
    this.camera.lookAt(0, 4, 0);
  }

  private adaptResolution() {
    if (!this.active || settings.quality !== 'auto') return;
    if (this.fps < 40 && this.resScale > 0.55) this.resScale -= 0.15;
    else if (this.fps > 57 && this.resScale < 1) this.resScale = Math.min(1, this.resScale + 0.05);
    else return;
    this.renderer.setPixelRatio(this.basePR * this.resScale);
    this.resize();
  }

  // ---------------------------------------------------------------- local chimp

  private updateLocal(dt: number) {
    const inp = this.input;
    const look = inp.consumeLook();
    // aim assist: slow the look a little while the crosshair is on an enemy (touch only)
    const friction = inp.touchMode && settings.aimAssist && this.aimTarget ? 0.6 : 1;
    this.yaw -= look.dx * friction;
    this.pit = Math.max(-1.45, Math.min(1.45, this.pit - look.dy * friction));
    const edges = inp.consumeEdges();
    const t = this.getTransport();

    for (const w of WEAPON_IDS) this.weapons[w].tick(dt);

    // movement
    const alive = this.st === 'alive';
    const down = this.st === 'down';
    let mx = inp.moveX,
      my = inp.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) {
      mx /= ml;
      my /= ml;
    }
    const speed = this.st === 'dead' ? 0 : PLAYER_SPEED * (down ? 0.22 : 1) * (this.carrying >= 0 ? 0.85 : 1);
    const fx = -Math.sin(this.yaw),
      fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw),
      rz = -Math.sin(this.yaw);
    const vx = (fx * my + rx * mx) * speed + this.kbx;
    const vz = (fz * my + rz * mx) * speed + this.kbz;
    const decay = Math.exp(-6 * dt);
    this.kbx *= decay;
    this.kbz *= decay;
    const ox = this.x,
      oz = this.z;
    if (this.st !== 'dead') {
      const r = resolveCircle(this.x + vx * dt, this.z + vz * dt, PLAYER_RADIUS, this.open);
      this.x = r.x;
      this.z = r.z;
    }
    this.speedNow = Math.hypot(this.x - ox, this.z - oz) / Math.max(dt, 1e-4);
    if (edges.jump && alive && this.onGround) {
      this.vy = JUMP_VEL;
      this.onGround = false;
      sfx.jump();
    }
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= 0) {
      this.y = 0;
      this.vy = 0;
      this.onGround = true;
    }
    if (!alive) this.y = 0;

    // weapons
    if (edges.select >= 0) {
      const w = WEAPON_IDS[edges.select];
      if (this.levels[w] > 0) this.switchTo(w);
      else this.hud.toast(`Buy the ${WEAPONS[w].name} at the fruit cart first!`);
    }
    if (edges.swap) {
      const owned = WEAPON_IDS.filter((w) => this.levels[w] > 0);
      if (owned.length < 2) this.hud.toast('Buy a Bananarang or Peel Popper at the fruit cart 🍌');
      else this.switchTo(owned[(owned.indexOf(this.cur) + 1) % owned.length]);
    }
    if (edges.reload && this.weapons[this.cur].startReload()) t?.send('reload', {});
    if (edges.shop) this.hud.toggleShop(this);

    this.aimTarget = this.findAimTarget();
    const w = this.weapons[this.cur];
    const wantFire = inp.fireHeld || (settings.autoFire && !!this.aimTarget);
    if (alive && wantFire && w.canFire() && !this.hud.shopOpen) this.fire();
    else if (alive && inp.fireHeld && w.ammo <= 0 && !w.reloading && w.startReload()) t?.send('reload', {});

    this.vm.setWeapon(this.cur, this.levels[this.cur]);
    this.vm.setAmmo(w.reloading ? 0 : w.ammo);
    this.vm.setCarrying(this.carrying >= 0);
    this.vm.visible = alive;
    this.vm.update(dt, this.speedNow, w.reloading ? 1 - w.reloadT / w.stats.reload : -1, this.camera.aspect, look.dx * 400, look.dy * 400);

    // network input at 20 Hz
    this.sendT -= dt;
    if (this.sendT <= 0 && t) {
      this.sendT = 1 / TICK_HZ;
      t.send('input', { x: r3(this.x), y: r3(this.y), z: r3(this.z), yaw: r3(this.yaw), pit: r3(this.pit), seq: ++this.seq });
    }
  }

  private switchTo(w: WeaponId) {
    if (w === this.cur) return;
    if (this.carrying >= 0 && w !== 'blaster') {
      this.hud.toast('🔋 Battery carriers can only use the Banana Blaster');
      return;
    }
    this.cur = w;
    sfx.swap();
    this.getTransport()?.send('swap', { w });
  }

  private aimDir() {
    const cp = Math.cos(this.pit);
    return new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pit), -Math.cos(this.yaw) * cp);
  }

  private fire() {
    const w = this.weapons[this.cur];
    w.fire();
    this.vm.fire();
    sfx.fire(this.cur, w.level);
    const d = this.aimDir();
    const ox = this.x,
      oy = this.y + PLAYER_EYE - 0.1,
      oz = this.z;
    const sid = this.shotSeq++;
    this.getTransport()?.send('fire', { w: this.cur, ox: r3(ox), oy: r3(oy), oz: r3(oz), dx: r3(d.x), dy: r3(d.y), dz: r3(d.z), sid });
    if (this.cur === 'blaster') {
      const s = w.stats;
      for (let i = 0; i < s.count; i++) {
        const a = s.count > 1 ? ((i - (s.count - 1) / 2) * s.spreadDeg * Math.PI) / 180 : 0;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        const rx = d.x * ca - d.z * sa,
          rz = d.x * sa + d.z * ca;
        const obj = this.takeShot(0, w.level);
        // start slightly right/below the eye, like it came out of the blaster
        const sx = ox + Math.cos(this.yaw) * 0.18,
          sz = oz - Math.sin(this.yaw) * 0.18;
        this.shots.push({ obj, x: sx + rx * 0.5, y: oy - 0.12 + d.y * 0.5, z: sz + rz * 0.5, vx: rx * s.speed, vy: d.y * s.speed, vz: rz * s.speed, life: 1.1 });
      }
    }
  }

  private takeShot(kind: number, level: number) {
    const pool = this.shotPool[kind];
    const o = pool.pop() ?? bananaModel(level);
    o.visible = true;
    this.scene.add(o);
    return o;
  }

  private updateShots(dt: number) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.life -= dt;
      const nx = s.x + s.vx * dt,
        ny = s.y + s.vy * dt,
        nz = s.z + s.vz * dt;
      let dead = s.life <= 0 || ny < 0 || pointBlocked(nx, nz, ny, this.open);
      if (!dead) {
        for (const v of this.enemies.values()) {
          if (v.model.dying >= 0) continue;
          const def = ENEMY_DEF[v.type];
          const t = closestT(s.x, s.z, nx, nz, v.x, v.z);
          const cx = s.x + (nx - s.x) * t,
            cz = s.z + (nz - s.z) * t,
            cy = s.y + (ny - s.y) * t;
          const rr = def.r + 0.35;
          if ((cx - v.x) ** 2 + (cz - v.z) ** 2 < rr * rr && cy > v.y - 0.3 && cy < v.y + def.height + 0.3) {
            dead = true;
            v.model.setFlash(true, false);
            break;
          }
        }
      }
      if (dead) {
        this.particles.burst(s.x, Math.max(0.1, s.y), s.z, '#ffe14d', 4, 2, 1.5);
        this.scene.remove(s.obj);
        this.shotPool[0].push(s.obj);
        this.shots.splice(i, 1);
        continue;
      }
      s.x = nx;
      s.y = ny;
      s.z = nz;
      s.obj.position.set(nx, ny, nz);
      s.obj.lookAt(nx + s.vx, ny + s.vy, nz + s.vz);
      s.obj.rotateZ(this.time * 25);
    }
  }

  private findAimTarget(): EnemyView | null {
    const o = new THREE.Vector3(this.x, this.y + PLAYER_EYE, this.z);
    const d = this.aimDir();
    let best: EnemyView | null = null;
    let bt = 45;
    for (const v of this.enemies.values()) {
      if (v.model.dying >= 0) continue;
      const def = ENEMY_DEF[v.type];
      const c = new THREE.Vector3(v.x, v.y + def.height * 0.5, v.z);
      const rad = Math.max(def.r, def.height * 0.5) * 0.95;
      const oc = c.clone().sub(o);
      const t = oc.dot(d);
      if (t < 0 || t > bt) continue;
      const dist2 = oc.lengthSq() - t * t;
      if (dist2 < rad * rad) {
        // quick wall check
        let blocked = false;
        for (let k = 2; k < t; k += 1.5) {
          if (pointBlocked(o.x + d.x * k, o.z + d.z * k, o.y + d.y * k, this.open)) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          bt = t;
          best = v;
        }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- remote state

  private bracket(renderT: number): [Snap, Snap, number] | null {
    const s = this.snaps;
    if (!s.length) return null;
    if (renderT <= s[0].t) return [s[0], s[0], 0];
    for (let i = s.length - 1; i > 0; i--) {
      if (s[i - 1].t <= renderT) {
        const a = s[i - 1],
          b = s[i];
        const k = b.t > a.t ? Math.min(1, (renderT - a.t) / (b.t - a.t)) : 1;
        return [a, b, k];
      }
    }
    return [s[s.length - 1], s[s.length - 1], 0];
  }

  private enMap(s: Snap) {
    if (!s._en) {
      s._en = new Map();
      for (const e of s.en) s._en.set(e[0], e);
    }
    return s._en;
  }

  private updateEnemies(dt: number, renderT: number) {
    const br = this.bracket(renderT);
    if (!br) return;
    const [a, b, k] = br;
    const am = this.enMap(a),
      bm = this.enMap(b);
    const seenNow = new Set<number>();
    for (const [id, eb] of bm) {
      const ea = am.get(id) ?? eb;
      seenNow.add(id);
      let v = this.enemies.get(id);
      const type = ENEMY_TYPES[eb[1]];
      if (!v) {
        const model = new EnemyModel(type);
        this.scene.add(model.root);
        v = { model, type, x: eb[2] / 10, z: eb[3] / 10, y: 0, prevX: eb[2] / 10, prevZ: eb[3] / 10, st: eb[7], lastSt: -1, hp: 1, seen: 0 };
        this.enemies.set(id, v);
      }
      if (v.model.dying >= 0) continue;
      v.prevX = v.x;
      v.prevZ = v.z;
      v.x = lerp(ea[2], eb[2], k) / 10;
      v.z = lerp(ea[3], eb[3], k) / 10;
      v.y = lerp(ea[4], eb[4], k) / 10;
      const yaw = lerpAngle(ea[5] / 100, eb[5] / 100, k);
      const src = k < 0.5 ? ea : eb;
      v.st = src[7];
      v.hp = eb[6] / 1000;
      const moving = Math.hypot(v.x - v.prevX, v.z - v.prevZ) / Math.max(dt, 1e-3);
      v.model.root.position.set(v.x, v.y, v.z);
      v.model.root.rotation.y = yaw;
      v.model.update(dt, v.st, src[8] / 10, moving);
      v.model.setFlash(eb[9] === 1, eb[10] === 9);
      v.model.setHp(v.hp, ENEMY_DEF[type].boss);
      if (type === 'armorRhino') v.model.setArmor(eb[10]);
      v.seen = this.time;
      // telegraph cues: sound + charge lane for rhinos
      if (v.st !== v.lastSt) {
        if (v.st === ES.Windup || v.st === ES.Summon) {
          const dx = v.x - this.x,
            dz = v.z - this.z;
          const dist = Math.hypot(dx, dz);
          const pan = Math.sin(Math.atan2(dx, dz) - this.yaw + Math.PI) * -1;
          const kind = type === 'armorRhino' ? 'rhino' : type;
          sfx.cue(kind as any, dist, pan);
        }
        v.lastSt = v.st;
      }
      if ((type === 'rhino' || type === 'armorRhino') && v.st === ES.Windup) {
        if (!v.line) {
          v.line = new THREE.Mesh(
            new THREE.PlaneGeometry(type === 'armorRhino' ? 3 : 2.2, type === 'armorRhino' ? 40 : 28),
            new THREE.MeshBasicMaterial({ color: '#ff2d55', transparent: true, opacity: 0.35, depthWrite: false }),
          );
          v.line.rotation.x = -Math.PI / 2;
          this.scene.add(v.line);
        }
        const len = type === 'armorRhino' ? 40 : 28;
        v.line.visible = true;
        v.line.position.set(v.x + Math.sin(yaw) * len * 0.5, 0.07, v.z + Math.cos(yaw) * len * 0.5);
        v.line.rotation.z = yaw;
        (v.line.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(this.time * 20) * 0.12;
      } else if (v.line) v.line.visible = false;
    }
    for (const [id, v] of this.enemies) {
      if (seenNow.has(id)) continue;
      if (v.model.dying < 0) v.model.dying = 0;
      v.model.update(dt, v.st, 0, 0);
      if (v.line) v.line.visible = false;
      if (v.model.dying > 0.8) {
        this.scene.remove(v.model.root);
        if (v.line) this.scene.remove(v.line);
        this.enemies.delete(id);
      }
    }
  }

  private plMap(s: Snap) {
    if (!s._pl) {
      s._pl = new Map();
      for (const p of s.pl) s._pl.set(p.id, p);
    }
    return s._pl;
  }

  private updateChimps(dt: number, renderT: number) {
    const br = this.bracket(renderT);
    if (!br) return;
    const [a, b, k] = br;
    const am = this.plMap(a),
      bm = this.plMap(b);
    for (const [id, pb] of bm) {
      if (id === this.me) continue;
      const pa = am.get(id) ?? pb;
      let c = this.chimps.get(id);
      if (!c) {
        c = new ChimpModel(pb.b, pb.n);
        (c as any)._b = pb.b;
        (c as any)._n = pb.n;
        this.chimps.set(id, c);
        this.scene.add(c.root);
      }
      if ((c as any)._b !== pb.b || (c as any)._n !== pb.n) {
        c.setIdentity(pb.b, pb.n);
        (c as any)._b = pb.b;
        (c as any)._n = pb.n;
      }
      const x = lerp(pa.x, pb.x, k),
        y = lerp(pa.y, pb.y, k),
        z = lerp(pa.z, pb.z, k);
      const sp = Math.hypot(pb.x - pa.x, pb.z - pa.z) / Math.max(0.001, (b.t - a.t) / 1000);
      c.root.position.set(x, y, z);
      c.root.rotation.y = lerpAngle(pa.yaw, pb.yaw, k) + Math.PI;
      c.root.visible = pb.c || pb.st !== 'alive';
      c.battery.visible = pb.cr >= 0;
      c.animate(dt, pb.st === 'alive' ? sp : sp > 0.2 ? 1 : 0, pb.st, pb.pit, 0);
    }
    for (const [id, c] of this.chimps) {
      if (!bm.has(id)) {
        this.scene.remove(c.root);
        this.chimps.delete(id);
      }
    }
  }

  private updateProjectiles(dt: number, serverNow: number) {
    const s = this.latest;
    if (!s) return;
    const myIdx = s.pl.findIndex((p) => p.id === this.me);
    const age = Math.min(0.25, Math.max(0, (serverNow - s.t) / 1000));
    const live = new Set<number>();
    for (const p of s.pr) {
      const kind = PROJ_KINDS[p[1]];
      if (kind === 'banana' && p[8] === myIdx) continue; // drawn locally, instantly
      const id = p[0];
      live.add(id);
      let o = this.projViews.get(id);
      if (!o) {
        o = kind === 'banana' ? bananaModel(p[9]) : kind === 'rang' ? rangModel(p[9]) : kind === 'peel' ? peelModel(p[9]) : spitModel();
        this.projViews.set(id, o);
        this.scene.add(o);
      }
      const g = kind === 'spit' ? 18 : kind === 'peel' ? GRAVITY * 0.7 : 0;
      const x = p[2] / 10 + (p[5] / 10) * age;
      const y = p[3] / 10 + (p[6] / 10) * age - 0.5 * g * age * age;
      const z = p[4] / 10 + (p[7] / 10) * age;
      o.position.set(x, y, z);
      if (kind === 'rang') o.rotation.y += dt * 22;
      else if (kind === 'banana') {
        o.lookAt(x + p[5], y + p[6], z + p[7]);
        o.rotateZ(this.time * 25);
      } else o.rotation.x += dt * 8;
      if (kind === 'rang' && p[9] >= 2 && Math.random() < 0.5) this.particles.burst(x, y, z, p[9] >= 3 ? '#fff27a' : '#ffcc33', 1, 0.5, 0.2);
    }
    for (const [id, o] of this.projViews) {
      if (!live.has(id)) {
        this.scene.remove(o);
        this.projViews.delete(id);
      }
    }
  }

  private updateHazards(dt: number, serverNow: number) {
    const s = this.latest;
    if (!s) return;
    const age = Math.min(0.25, Math.max(0, (serverNow - s.t) / 1000));
    const live = new Set<number>();
    for (const h of s.hz) {
      const id = h[0];
      const kind = HAZ_KINDS[h[1]];
      live.add(id);
      let o = this.hazViews.get(id);
      if (!o) {
        if (kind === 'peel') {
          o = peelModel(h[5]);
          o.scale.setScalar(1.4);
        } else if (kind === 'puddle') {
          o = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: '#c6ff4d', transparent: true, opacity: 0.55, depthWrite: false }));
          o.rotation.x = -Math.PI / 2;
        } else {
          o = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48, 1), new THREE.MeshBasicMaterial({ color: '#ff6b2d', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
          o.rotation.x = -Math.PI / 2;
          const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.5, 48, 1, true), new THREE.MeshBasicMaterial({ color: '#ffb36b', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
          wall.rotation.x = Math.PI / 2;
          wall.position.z = -0.25;
          o.add(wall);
        }
        this.hazViews.set(id, o);
        this.scene.add(o);
      }
      const x = h[2] / 10,
        z = h[3] / 10;
      if (kind === 'shock') {
        const r = h[4] / 10 + (h[5] >= 1 ? 10 : 9) * age;
        o.position.set(x, 0.12, z);
        o.scale.set(r, r, 1);
        if (Math.random() < 0.6) {
          const a = Math.random() * Math.PI * 2;
          this.particles.burst(x + Math.cos(a) * r, 0.2, z + Math.sin(a) * r, '#c8a27a', 1, 1, 1.5);
        }
      } else if (kind === 'puddle') {
        const r = h[4] / 10;
        o.position.set(x, 0.05, z);
        o.scale.set(r, r, 1);
        ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.min(0.55, (h[6] / 10) * 0.3);
      } else {
        o.position.set(x, 0.04, z);
      }
    }
    for (const [id, o] of this.hazViews) {
      if (!live.has(id)) {
        this.scene.remove(o);
        this.hazViews.delete(id);
      }
    }
    // batteries (Zoo Blackout)
    const bats = s.md.blackout?.batteries ?? [];
    const liveB = new Set<number>();
    for (const b of bats) {
      if (b.carrier) continue;
      liveB.add(b.id);
      let o = this.batViews.get(b.id);
      if (!o) {
        o = batteryModel();
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 30, 8, 1, true), new THREE.MeshBasicMaterial({ color: '#39ff14', transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
        beam.position.y = 15;
        o.add(beam);
        this.batViews.set(b.id, o);
        this.scene.add(o);
      }
      o.position.set(b.x, 0.2 + Math.sin(this.time * 3) * 0.15, b.z);
      o.rotation.y += dt * 1.5;
    }
    for (const [id, o] of this.batViews) {
      if (!liveB.has(id)) {
        this.scene.remove(o);
        this.batViews.delete(id);
      }
    }
    // tram doors + enclosure ring
    const tram = s.md.tram;
    const open = tram?.st === 'open' || this.open.has('door');
    this.world.tramDoors.forEach((d) => (d.visible = !open));
    if (open && !this.tramWasOpen) sfx.horn();
    this.tramWasOpen = open;
    for (const [g, objs] of this.world.gates) objs.forEach((o) => (o.visible = !this.open.has(g)));
    const fr = s.md.frenzy;
    this.world.encRing.visible = !!fr;
    if (fr) {
      const e = ENCLOSURES[fr.enc];
      this.world.encRing.position.set(e.x, 0.06, e.z);
      const fog = this.scene.fog as THREE.Fog;
      const pink = fr.twist === 'Flamingo Fog' && s.ph === 'wave';
      fog.color.set(pink ? '#ff9ccf' : '#c9627f');
      fog.near = pink ? 6 : 40;
      fog.far = pink ? 45 : this.quality === 'low' ? 110 : 170;
    }
  }

  private updateCamera(dt: number) {
    const cam = this.camera;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sh = this.shake * this.shake * 0.25;
    if (this.st === 'dead') {
      // spectate a living teammate from behind
      const mate = this.latest?.pl.find((p) => p.id !== this.me && p.st === 'alive');
      if (mate) {
        const c = this.chimps.get(mate.id);
        const p = c ? c.root.position : new THREE.Vector3(mate.x, 0, mate.z);
        const ty = mate.yaw;
        cam.position.lerp(new THREE.Vector3(p.x + Math.sin(ty) * 5, 4, p.z + Math.cos(ty) * 5), Math.min(1, dt * 4));
        cam.lookAt(p.x, 1.2, p.z);
        return;
      }
    }
    const eye = this.st === 'alive' ? PLAYER_EYE : 0.45;
    cam.position.set(this.x + (Math.random() - 0.5) * sh, this.y + eye + (Math.random() - 0.5) * sh, this.z + (Math.random() - 0.5) * sh);
    cam.rotation.set(this.pit, this.yaw, this.st === 'down' ? 0.25 : 0);
  }

  // ---------------------------------------------------------------- helpers for HUD

  get aim() {
    return this.aimTarget;
  }
  get canShop() {
    const md = this.latest?.md;
    if (!md || this.latest?.ph === 'ended') return false;
    return md.shop || Math.hypot(this.x - FRUIT_CART.x, this.z - FRUIT_CART.z) < SHOP_RANGE;
  }
  nearDowned() {
    return this.latest?.pl.find((p) => p.id !== this.me && p.st === 'down' && Math.hypot(p.x - this.x, p.z - this.z) < REVIVE_RANGE + 1.5) ?? null;
  }
  weaponInfo() {
    const w = this.weapons[this.cur];
    return { id: this.cur, level: this.levels[this.cur], ammo: w.ammo, mag: w.level > 0 ? lvl(this.cur, w.level).mag : 0, reloading: w.reloading, title: lvl(this.cur, Math.max(1, w.level)).title };
  }
  debugState() {
    return {
      me: this.me,
      x: this.x,
      z: this.z,
      st: this.st,
      hp: this.hp,
      bucks: this.bucks,
      cur: this.cur,
      levels: { ...this.levels },
      fps: Math.round(this.fps),
      enemies: [...this.enemies.entries()].filter(([, v]) => v.model.dying < 0).map(([id, v]) => ({ id, type: v.type, x: v.x, z: v.z, hp: v.hp })),
      chimps: [...this.chimps.keys()],
      chimpBandanas: [...this.chimps.values()].map((c) => (c as any)._b),
      phase: this.latest?.ph,
      md: this.latest?.md,
      draws: this.renderer.info.render.calls,
      tris: this.renderer.info.render.triangles,
    };
  }
  /** test helper: aim at a world point */
  aimAt(x: number, y: number, z: number) {
    const dx = x - this.x,
      dz = z - this.z,
      dy = y - (this.y + PLAYER_EYE);
    this.yaw = Math.atan2(-dx, -dz);
    this.pit = Math.atan2(dy, Math.hypot(dx, dz));
  }
}

function nameOf(t: EnemyType) {
  return { penguin: 'zombie penguin', flamingo: 'zombie flamingo', rhino: 'zombie rhino', elephant: 'ZOMBIE ELEPHANT', king: 'PENGUIN KING', armorRhino: 'ARMORED RHINO' }[t];
}
function lerp(a: number, b: number, k: number) {
  return a + (b - a) * k;
}
function lerpAngle(a: number, b: number, k: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
function closestT(x0: number, z0: number, x1: number, z1: number, px: number, pz: number) {
  const dx = x1 - x0,
    dz = z1 - z0;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-9) return 1;
  return Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / l2));
}
const r3 = (v: number) => Math.round(v * 1000) / 1000;
void G;
