// The in-match client: local chimp movement (instant feel) on the shared collision World, two weapon
// slots with every fire mode, interpolation of the authoritative server state, the USE action,
// combat feedback and rendering of the selected map.
import * as THREE from 'three';
import {
  GRAVITY, JUMP_VEL, PLAYER_EYE, PLAYER_RADIUS, PLAYER_SPEED, REVIVE_RANGE, SHOP_RANGE, TICK_HZ, type ModeId,
} from '../../shared/constants';
import { GENERATORS } from '../../shared/maps/promenade';
import { MAPS } from '../../shared/maps';
import { landmarkName } from '../../shared/maps/build';
import { EF, ENEMY_NAMES, ENEMY_TYPES, ES, HAZ_KINDS, PROJ_KINDS, type EnemyType, type GameEvent, type PlayerSnap, type Snapshot } from '../../shared/protocol';
import { ammoPrice, GATE_CHUNK, USE_RANGE } from '../../shared/sim/economy';
import { ENEMY_DEF } from '../../shared/sim/types';
import { PERKS, PRICES, stats, WEAPON_IDS, WEAPONS, weaponName, WeaponState, type PerkId, type WeaponId } from '../../shared/weapons';
import type { MapId, Only } from '../../shared/world/types';
import { World } from '../../shared/world/World';
import { sfx } from './audio/sfx';
import type { Input } from './input/input';
import type { Transport } from './net/transport';
import { FloatTexts, Particles } from './render/effects';
import { ViewModel } from './render/fp';
import { loadMap, type MapView, type Quality, type Theme, type ViewState } from './render/mapview';
import { bananaGeo, bananaModel, batteryModel, ChimpModel, EnemyModel, G, mesh, peelModel, rangModel, spitModel } from './render/models';
import { glowTex } from './render/surfaces';
import { settings } from './settings';
import type { Hud } from './ui/hud';

export type { Quality };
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
  flags: number;
  seen: number;
  line?: THREE.Mesh;
}

interface LocalShot {
  obj: THREE.Object3D;
  kind: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  delay: number;
  pierce: number;
}

export interface Prompt {
  id: string;
  kind: 'gate' | 'kiosk' | 'cart' | 'crate' | 'press' | 'perk' | 'power' | 'secret' | 'route';
  title: string;
  action: string;
  price: number;
  effect: string;
  can: boolean;
  hold?: boolean;
}

/** Projectile kinds drawn instantly on the shooter's screen (server copies of them are skipped). */
const LOCAL_KINDS = new Set(['banana', 'pellet', 'slug', 'belt', 'bolt', 'frost', 'pike']);
const SHOT_COL: Record<string, string> = { banana: '#ffe14d', pellet: '#ffd23f', slug: '#fff08a', belt: '#ffcc33', bolt: '#64d8ff', frost: '#bfeaff', pike: '#a5c94a' };

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, 1, 0.08, 450);
  view: MapView | null = null;
  world: World;
  vm = new ViewModel();
  particles: Particles;
  floats: FloatTexts;
  hemi = new THREE.HemisphereLight('#ffe1c4', '#4b3a6b', 1.25);
  sun = new THREE.DirectionalLight('#ffd0a0', 1.4);
  flashlight = new THREE.SpotLight('#fff7d6', 0, 38, 0.55, 0.5, 1.2);
  genLights: THREE.PointLight[] = [];
  private sky: THREE.Object3D | null = null;
  private theme: Theme | null = null;
  private loadSeq = 0;

  active = false;
  me = '';
  mode: ModeId = 'frenzy';
  map: MapId = 'promenade';
  rules: Only = 'survival';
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
  armor = 0;
  bucks = 0;
  carrying = -1;
  perks: PerkId[] = [];
  tokens = 0;
  slots: (WeaponState | null)[] = [new WeaponState('blaster'), null];
  slot = 0;
  held: number = 0; // enemy id holding us (python)
  charge = 0;
  spin = 0;
  private alt = 0;
  private seq = 0;
  private shotSeq = 1;
  private sendT = 0;
  private speedNow = 0;
  private shake = 0;
  private time = 0;
  private lastFireT = -10;
  private swapT = -10;
  private useRepeat = 0;
  private chargeTickT = 0;
  private enemies = new Map<number, EnemyView>();
  private chimps = new Map<string, ChimpModel>();
  private projViews = new Map<number, THREE.Object3D>();
  private hazViews = new Map<number, THREE.Object3D>();
  private batViews = new Map<number, THREE.Object3D>();
  private shots: LocalShot[] = [];
  private bolts: { line: THREE.Line; t: number }[] = [];
  private aimTarget: EnemyView | null = null;
  private fpsAcc = 0;
  private fpsN = 0;
  fps = 60;
  private resScale = 1;
  private basePR = 1;
  private lastFrame = performance.now();
  private attractT = 0;
  private gensLit = [false, false, false];
  private viewState: ViewState = { open: new Set(), paid: {}, power: false, crateSpot: '', crateSt: 'idle', zones: new Set(), survival: true, dark: 0 };
  promptNow: Prompt | null = null;
  cartOpen = false;

  constructor(
    public canvas: HTMLCanvasElement,
    public quality: Quality,
    public input: Input,
    public hud: Hud,
    public getTransport: () => Transport | null,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance', stencil: false });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.basePR = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(this.basePR);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.particles = new Particles(quality === 'low' ? 300 : quality === 'medium' ? 600 : 1000);
    this.scene.fog = new THREE.Fog('#5a2c5e', 30, 150);
    this.scene.add(this.hemi, this.sun);
    this.scene.add(this.particles.points);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.camera.add(this.flashlight);
    this.flashlight.target.position.set(0, 0, -1);
    this.camera.add(this.flashlight.target);
    for (const g of GENERATORS) {
      const l = new THREE.PointLight('#fff2b0', 0, 34, 1.4);
      l.position.set(g.light.x, 7, g.light.z);
      this.scene.add(l);
      this.genLights.push(l);
    }
    this.world = new World(MAPS.promenade, 'survival');
    this.floats = new FloatTexts(document.getElementById('floats')!);
    this.vm.onReloadStage = (s) => (s === 'peel' ? sfx.peel() : s === 'pump' ? sfx.click() : sfx.load());
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.hud.toast('Graphics were reset by the phone. Tap to reload.', 8000);
    });
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    void this.loadView('promenade', 'survival');
    this.renderer.setAnimationLoop(() => this.frame());
  }

  resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 95 : 75;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- map loading (only the chosen map)

  get mapLoading() {
    return !this.view || this.view.def.id !== this.map || this.viewRules !== this.rules;
  }
  private viewRules: Only = 'survival';

  private async loadView(map: MapId, rules: Only) {
    const seq = ++this.loadSeq;
    const v = await loadMap(MAPS[map], rules, this.quality);
    if (seq !== this.loadSeq) return;
    if (this.view) {
      this.scene.remove(this.view.group);
      this.view.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    }
    this.view = v;
    this.viewRules = rules;
    this.scene.add(v.group);
    this.applyTheme(v.theme);
  }

  private applyTheme(t: Theme) {
    this.theme = t;
    if (this.sky) this.scene.remove(this.sky);
    this.sky = buildSky(t.sky);
    this.scene.add(this.sky);
    this.hemi.color.set(t.hemi.sky);
    this.hemi.groundColor.set(t.hemi.ground);
    this.sun.color.set(t.sun.color);
    this.sun.position.set(t.sun.x, t.sun.y, t.sun.z);
    this.applyLighting();
  }

  // ---------------------------------------------------------------- match lifecycle

  startMatch(mode: ModeId, map: MapId = 'promenade') {
    this.clearEntities();
    this.mode = mode;
    this.map = mode === 'frenzy' ? map : 'promenade';
    this.rules = mode === 'frenzy' ? 'survival' : 'classic';
    this.world = new World(MAPS[this.map], this.rules);
    if (this.mapLoading) void this.loadView(this.map, this.rules);
    this.active = true;
    this.needSpawn = true;
    this.snaps = [];
    this.latest = null;
    this.haveOffset = false;
    this.slots = [new WeaponState('blaster'), null];
    this.slot = 0;
    this.perks = [];
    this.vm.setWeapon('blaster', false);
    this.st = 'alive';
    this.kbx = this.kbz = 0;
    this.gensLit = [false, false, false];
    this.charge = this.spin = 0;
    this.cartOpen = false;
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
    for (const m of [this.projViews, this.hazViews, this.batViews]) {
      for (const o of m.values()) this.scene.remove(o);
      m.clear();
    }
    for (const s of this.shots) this.scene.remove(s.obj);
    this.shots = [];
    for (const b of this.bolts) this.scene.remove(b.line);
    this.bolts = [];
  }

  applyLighting() {
    const t = this.theme;
    if (!t) return;
    const dark = this.mode === 'blackout';
    const fog = this.scene.fog as THREE.Fog;
    const ev = this.latest?.md.surv?.event ?? '';
    const round = this.latest?.md.surv?.round ?? 0;
    const thick = (ev === 'mist' || ev === 'blizzard') && round % 3 === 2 && this.latest?.ph === 'wave';
    if (dark) {
      this.hemi.intensity = 0.16;
      this.sun.intensity = 0.05;
      fog.color.set('#070a18');
      fog.near = 6;
      fog.far = 55;
      this.flashlight.intensity = 60;
    } else {
      this.hemi.intensity = t.hemi.i * (this.latest?.md.surv && !this.latest.md.surv.power ? 0.85 : 1);
      this.sun.intensity = t.sun.i;
      fog.color.set(thick ? (ev === 'blizzard' ? '#c8dde8' : '#9fc9b0') : t.fog.color);
      fog.near = thick ? 4 : t.fog.near;
      fog.far = thick ? 38 : this.quality === 'low' ? Math.min(110, t.fog.far) : t.fog.far;
      this.flashlight.intensity = 0;
    }
    if (this.view) for (const l of this.view.lights) l.visible = !dark;
    const gens = this.latest?.md.blackout?.gens ?? [false, false, false];
    this.genLights.forEach((l, i) => (l.intensity = dark && gens[i] ? 160 : 0));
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
    const prev = this.latest;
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
      this.armor = me.ar;
      this.bucks = me.bk;
      this.carrying = me.cr;
      this.perks = me.pk;
      this.tokens = me.tk;
      this.held = me.hd;
      this.syncSlots(me);
    }
    // gates: keep our own collision in step with the server
    const open = new Set(snap.md.open);
    for (const g of this.world.open) if (!open.has(g)) this.world.setOpen(g, false);
    for (const g of open) this.world.setOpen(g, true);
    const gens = snap.md.blackout?.gens;
    if (gens && gens.some((g, i) => g !== this.gensLit[i])) {
      this.gensLit = [...gens];
      this.applyLighting();
    }
    const sv = snap.md.surv;
    if (sv && (!prev?.md.surv || prev.md.surv.power !== sv.power || prev.md.surv.round !== sv.round || prev.ph !== snap.ph)) this.applyLighting();
    const vs = this.viewState;
    vs.open = open;
    vs.paid = sv?.paid ?? {};
    vs.power = sv ? sv.power : true;
    vs.crateSpot = sv?.crate.spot ?? '';
    vs.crateSt = sv?.crate.st ?? 'idle';
    vs.zones = new Set(snap.ph === 'wave' ? (sv?.zones ?? []) : []);
    vs.survival = !!sv;
    vs.dark = this.mode === 'blackout' ? 1 : 0;
    vs.secret = sv?.secret ?? [];
  }

  /** Mirror the server's two slots; keep local ammo prediction unless the server clearly changed it. */
  private syncSlots(me: PlayerSnap) {
    for (let i = 0; i < 2; i++) {
      const ws = me.w[i];
      if (!ws) {
        this.slots[i] = null;
        continue;
      }
      const id = WEAPON_IDS[ws[0]];
      const ripe = ws[1] === 1;
      let cur = this.slots[i];
      if (!cur || cur.id !== id || cur.ripe !== ripe) {
        const fresh = !cur || cur.id !== id;
        cur = this.slots[i] = new WeaponState(id, ripe);
        cur.ammo = ws[2];
        cur.reserve = ws[3] < 0 ? cur.stats.reserve : ws[3];
        if (ws[3] < 0) cur.bottomless = this.mode !== 'frenzy';
        if (i === me.s && !fresh) this.vm.thumbsUp();
      }
      cur.reloadMul = this.perks.includes('quick') ? 0.6 : 1;
      // reconcile when we're idle (purchases, refills, drops)
      const quiet = this.time - this.lastFireT > 0.5 && !cur.reloading && ws[4] === 0;
      if (quiet && (cur.ammo !== ws[2] || (ws[3] >= 0 && cur.reserve !== ws[3]))) {
        cur.ammo = ws[2];
        if (ws[3] >= 0) cur.reserve = ws[3];
      }
      if (ws[3] < 0) cur.bottomless = true;
    }
    if (me.s !== this.slot && this.time - this.swapT > 0.6 && this.slots[me.s]) this.slot = me.s;
    if (!this.slots[this.slot]) this.slot = this.slots[0] ? 0 : 1;
  }

  onEvents(evs: GameEvent[]) {
    for (const e of evs) this.handleEvent(e);
  }

  private pan(x: number, z: number) {
    const dx = x - this.x,
      dz = z - this.z;
    return { dist: Math.hypot(dx, dz), pan: Math.sin(Math.atan2(dx, dz) - this.yaw + Math.PI) * -1 };
  }

  private handleEvent(e: GameEvent) {
    const me = this.me;
    switch (e.e) {
      case 'hit': {
        const v = this.enemies.get(e.id);
        v?.model.hitReact(e.d >= 40);
        this.particles.burst(e.x, e.y, e.z, e.weak ? '#ffb000' : '#ffe14d', 6, 3, 2);
        if (e.by === me) {
          this.hud.hitmarker(!!e.weak);
          sfx.hit(!!e.weak);
          this.floats.spawn(String(e.d), e.x, e.y + 0.6, e.z, e.weak ? 'weak' : '');
        }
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
          this.hud.feed(`🍌 You splatted a ${ENEMY_NAMES[e.type]}`);
        } else {
          const p = this.latest?.pl.find((q) => q.id === e.by);
          if (p) this.hud.feed(`${p.n} splatted a ${ENEMY_NAMES[e.type]}`);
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
      case 'down':
        sfx.down();
        if (e.id === me) this.hud.banner("YOU'RE DOWN!", 'Crawl toward a teammate. They can revive you. (Perks are lost.)');
        else this.hud.feed(`🆘 ${this.nameFor(e.id)} is down! Revive them!`, 'alert');
        break;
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
        this.hud.round(e.n, e.text, e.kind ?? 'normal', this.mode === 'frenzy');
        if (this.mode === 'frenzy') sfx.roundStart(e.kind ?? 'normal');
        else sfx.wave();
        break;
      case 'banner':
        this.hud.banner(e.text, e.sub);
        if (/SURVIVED/.test(e.text)) sfx.roundEnd();
        else sfx.wave();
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
            this.yaw = e.yaw;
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
        if (v) this.particles.burst(v.x, v.y + 2.2, v.z, '#cfd8dc', 30, 6, 5);
        this.hud.feed('🛡️ Armor plate knocked off!', 'bucks');
        sfx.boom(10);
        break;
      }
      case 'buy':
        if (e.id === me) {
          sfx.buy();
          this.vm.thumbsUp();
          this.hud.onBought(e.item);
        } else if (WEAPON_IDS.includes(e.item as WeaponId)) this.hud.feed(`🛒 ${this.nameFor(e.id)} bought the ${WEAPONS[e.item as WeaponId].name}`);
        break;
      case 'shock': {
        const d = Math.hypot(e.x - this.x, e.z - this.z);
        sfx.boom(d);
        this.shake = Math.min(1, this.shake + Math.max(0, 0.6 - d / 40));
        this.particles.burst(e.x, this.y + 0.3, e.z, '#c8a27a', 30, 7, 2);
        break;
      }
      case 'trip': {
        const v = this.enemies.get(e.id);
        if (v) this.floats.spawn(v.type === 'tortoise' ? 'FLIPPED!' : 'TRIPPED!', v.x, v.y + v.model.height + 0.4, v.z, 'trip', 1);
        break;
      }
      case 'block': {
        this.particles.burst(e.x, e.y, e.z, '#cfd8dc', 6, 3, 1);
        if (Math.hypot(e.x - this.x, e.z - this.z) < 40) {
          sfx.click();
          this.floats.spawn('🛡️ SHELL', e.x, e.y + 0.4, e.z, 'trip', 0.7);
        }
        break;
      }
      case 'chain': {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i + 2 < e.pts.length; i += 3) pts.push(new THREE.Vector3(e.pts[i], e.pts[i + 1], e.pts[i + 2]));
        const jag: THREE.Vector3[] = [];
        for (let i = 0; i < pts.length - 1; i++) {
          for (let k = 0; k < 4; k++) {
            const p = pts[i].clone().lerp(pts[i + 1], k / 4);
            if (k) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5));
            jag.push(p);
          }
        }
        if (pts.length) jag.push(pts[pts.length - 1]);
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(jag), new THREE.LineBasicMaterial({ color: '#9ef0ff', transparent: true }));
        this.scene.add(line);
        this.bolts.push({ line, t: 0.18 });
        if (pts[0]) sfx.zap(Math.hypot(pts[0].x - this.x, pts[0].z - this.z));
        break;
      }
      case 'boom': {
        const col = e.k === 'pod' ? '#c07a2a' : e.k === 'fire' ? '#ff7a1a' : e.k === 'lunar' ? '#b9a8ff' : e.k === 'quake' ? '#c8a27a' : e.k === 'frost' ? '#bfeaff' : '#ffe14d';
        this.particles.burst(e.x, e.y, e.z, col, Math.min(60, 10 + e.r * 8), e.r * 2.5, 3);
        const d = Math.hypot(e.x - this.x, e.z - this.z);
        if (e.k === 'pod' || e.k === 'quake' || e.k === 'lunar') sfx.boom(d);
        this.shake = Math.min(1, this.shake + Math.max(0, 0.35 - d / 50));
        this.ring(e.x, e.y + 0.1, e.z, e.r, col);
        break;
      }
      case 'shatter':
        this.particles.burst(e.x, e.y, e.z, '#dff6ff', 40, 6, 4);
        sfx.shatter();
        this.floats.spawn('SHATTER!', e.x, e.y + 1.2, e.z, 'weak', 1);
        break;
      case 'spray':
        if (e.id !== me) {
          const p = this.latest?.pl.find((q) => q.id === e.id);
          if (p) this.sprayFx(p.x, p.y + 1.2, p.z, p.yaw, p.pit, e.ripe);
        }
        break;
      case 'heal':
        if (e.id === me) {
          this.floats.spawn(`+${e.amt}`, this.x, this.y + 1.6, this.z, 'heal', 0.8);
        }
        {
          const p = this.latest?.pl.find((q) => q.id === e.id);
          if (p) this.particles.burst(p.x, p.y + 1, p.z, '#7dff9b', 5, 1.5, 2);
        }
        break;
      case 'call': {
        const v = this.enemies.get(e.id);
        if (v && !e.done) {
          this.floats.spawn('INTERRUPTED!', v.x, v.y + v.model.height + 0.5, v.z, 'weak', 1);
          this.hud.feed('🙊 Howl interrupted!', 'bucks');
        }
        break;
      }
      case 'gate':
        if (e.open) {
          sfx.gateOpen();
          const g = this.world.def.gates.find((q) => q.id === e.gate);
          this.hud.feed(`🔓 ${g?.name ?? 'Gate'} opened${e.by ? ` by ${this.nameFor(e.by)}` : ''}!`, 'bucks');
          if (g) this.particles.burst(g.x, g.y + 1.2, g.z, '#c8a27a', 30, 5, 3);
        } else {
          sfx.chip();
          const g = this.world.def.gates.find((q) => q.id === e.gate);
          if (g) this.hud.feed(`🍌 ${this.nameFor(e.by)} chipped in: ${g.name} ${e.paid}/${g.price}`);
        }
        break;
      case 'power':
        sfx.gen();
        break;
      case 'crate':
        if (e.st === 'roll') sfx.crateRoll();
        else if (e.st === 'offer') {
          sfx.crateReveal();
          if (e.who === me && e.w) this.hud.toast(`🎁 ${WEAPONS[e.w].name}! Press USE at the crate to take it.`, 3500);
        } else if (e.st === 'taken' && e.who === me) sfx.buy();
        else if (e.st === 'moved') this.hud.feed('📦 The Mystery Produce Crate moved!', 'alert');
        break;
      case 'press':
        sfx.press();
        if (e.id === me) {
          this.vm.thumbsUp();
          this.hud.toast(`✨ ${WEAPONS[e.w].ripe.name}: ${WEAPONS[e.w].ripe.effect}`, 4500);
        } else this.hud.feed(`✨ ${this.nameFor(e.id)} ripened the ${WEAPONS[e.w].name}`);
        break;
      case 'perk':
        if (e.id === me) {
          if (e.lost) this.hud.toast(`💔 Lost ${PERKS[e.perk].name}`);
          else {
            sfx.perk();
            this.vm.thumbsUp();
            this.hud.toast(`${PERKS[e.perk].icon} ${PERKS[e.perk].name}: ${PERKS[e.perk].effect}`, 3500);
          }
        }
        break;
      case 'drop':
        sfx.crateReveal();
        break;
      case 'secret':
        if (e.i < 0) this.hud.toast('🔔 Wrong order… the bells fall silent. Start again.');
        else this.hud.feed(e.done ? '🌟 Secret solved!' : `🔍 ${this.nameFor(e.by)} found a clue (${(this.latest?.md.surv?.secret.length ?? 0) + 1}/3)`, 'bucks');
        sfx.pickup();
        break;
      case 'cue': {
        const v = this.enemies.get(e.id);
        if (v) {
          const { dist, pan } = this.pan(v.x, v.z);
          sfx.cue(e.k, dist, pan);
        } else sfx.cue(e.k, 0, 0);
        break;
      }
      case 'held':
        if (e.id === me && e.on) this.hud.banner('CONSTRICTED!', 'Teammates: shoot the python to free you!');
        else if (e.on) this.hud.feed(`🐍 ${this.nameFor(e.id)} is being squeezed! Shoot the python!`, 'alert');
        break;
      case 'fired': {
        const c = this.chimps.get(e.id);
        if (c) {
          const p = c.root.position;
          this.particles.burst(p.x - Math.sin(c.root.rotation.y + Math.PI) * 0.6, p.y + 1.1, p.z - Math.cos(c.root.rotation.y + Math.PI) * 0.6, '#ffe14d', 2, 1, 0.5);
          const { dist } = this.pan(p.x, p.z);
          if (dist < 25) sfx.fire(e.w, e.ripe);
        }
        break;
      }
      case 'emerge': {
        const ent = this.world.def.entrances.find((q) => q.id === e.ent);
        if (ent) {
          this.particles.burst(ent.x, ent.y + 0.6, ent.z, '#6b5a40', 10, 2.5, 2.5);
          const { dist, pan } = this.pan(ent.x, ent.z);
          sfx.emerge(dist, pan);
        }
        break;
      }
    }
  }

  private ring(x: number, y: number, z: number, r: number, col: string) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    this.scene.add(m);
    let t = 0;
    const tick = () => {
      t += 1 / 60;
      m.scale.setScalar(0.3 + (t / 0.35) * r);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - t / 0.35);
      if (t < 0.35) requestAnimationFrame(tick);
      else {
        this.scene.remove(m);
        m.geometry.dispose();
      }
    };
    requestAnimationFrame(tick);
  }

  private sprayFx(x: number, y: number, z: number, yaw: number, pit: number, ripe: boolean) {
    const dx = -Math.sin(yaw) * Math.cos(pit),
      dz = -Math.cos(yaw) * Math.cos(pit),
      dy = Math.sin(pit);
    for (let i = 0; i < 4; i++) {
      const k = 1 + Math.random() * 4;
      this.particles.burst(x + dx * k + (Math.random() - 0.5) * k * 0.5, y + dy * k, z + dz * k + (Math.random() - 0.5) * k * 0.5, ripe ? '#c9a8ff' : '#ff8ac8', 1, 0.6, 0.4);
    }
  }

  nameFor(id: string) {
    return this.latest?.pl.find((p) => p.id === id)?.n ?? 'A chimp';
  }

  // ---------------------------------------------------------------- frame

  private frame() {
    this.renderer.info.reset();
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
    this.viewState.cam = { x: this.camera.position.x, z: this.camera.position.z };
    this.view?.update(dt, this.time, this.viewState);
    this.particles.update(dt);
    if (this.sky) this.sky.position.copy(this.camera.position);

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
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t -= dt;
      (b.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, b.t / 0.18);
      if (b.t <= 0) {
        this.scene.remove(b.line);
        b.line.geometry.dispose();
        this.bolts.splice(i, 1);
      }
    }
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
    const def = this.view?.def;
    const c = def ? def.starts[0] : { x: 0, y: 0, z: 0 };
    const r = def?.id === 'glasshouse' ? 22 : 30;
    this.camera.position.set(c.x * 0.3 + Math.sin(a) * r, 9, c.z * 0.3 + Math.cos(a) * r);
    this.camera.lookAt(c.x * 0.3, 3, c.z * 0.3);
  }

  private adaptResolution() {
    if (!this.active || settings.quality !== 'auto') return;
    // target 30 fps on phones: drop the render scale under 28, recover slowly above 50
    if (this.fps < 28 && this.resScale > 0.55) this.resScale -= 0.15;
    else if (this.fps > 50 && this.resScale < 1) this.resScale = Math.min(1, this.resScale + 0.05);
    else return;
    this.renderer.setPixelRatio(this.basePR * this.resScale);
    this.resize();
  }

  // ---------------------------------------------------------------- local chimp

  get weapon(): WeaponState {
    return (this.slots[this.slot] ?? this.slots[0] ?? this.slots[1])!;
  }

  private updateLocal(dt: number) {
    const inp = this.input;
    const look = inp.consumeLook();
    const friction = inp.touchMode && settings.aimAssist && this.aimTarget ? 0.6 : 1;
    this.yaw -= look.dx * friction;
    this.pit = Math.max(-1.45, Math.min(1.45, this.pit - look.dy * friction));
    const edges = inp.consumeEdges();
    const t = this.getTransport();
    for (const w of this.slots) w?.tick(dt);

    // ---- movement on the shared collision world (floors, ramps, bridges)
    const alive = this.st === 'alive';
    const down = this.st === 'down';
    let mx = inp.moveX,
      my = inp.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) {
      mx /= ml;
      my /= ml;
    }
    const legs = this.perks.includes('legs') ? 1.15 : 1;
    const speed = this.st === 'dead' || this.held ? 0 : PLAYER_SPEED * legs * (down ? 0.22 : 1) * (this.carrying >= 0 ? 0.85 : 1);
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
      const r = this.world.resolveCircle(this.x + vx * dt, this.z + vz * dt, PLAYER_RADIUS, this.y + 0.05, 1.5);
      this.x = r.x;
      this.z = r.z;
    }
    this.speedNow = Math.hypot(this.x - ox, this.z - oz) / Math.max(dt, 1e-4);
    if (edges.jump && alive && this.onGround) {
      this.vy = JUMP_VEL;
      this.onGround = false;
      sfx.jump();
    }
    const g = this.world.groundAt(this.x, this.z, this.y + 0.05);
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= g) {
      this.y = g;
      this.vy = 0;
      this.onGround = true;
    } else if (this.onGround && this.vy <= 0 && this.y - g < 0.45) {
      this.y = g; // stick to ramps and stairs going down
      this.vy = 0;
    } else this.onGround = false;
    if (this.y < -30) {
      this.y = Math.max(0, this.world.groundAt(this.x, this.z, 50));
      this.vy = 0;
    }

    // ---- weapons
    if (edges.select >= 0 && this.slots[edges.select]) this.switchTo(edges.select);
    if (edges.swap) {
      if (!this.slots[1 - this.slot]) this.hud.toast('Your second hand is free: buy a weapon at a kiosk or the Mystery Crate 🍌');
      else this.switchTo(1 - this.slot);
    }
    const w = this.weapon;
    if (edges.reload && w.startReload()) t?.send('reload', {});
    if (edges.shop) this.hud.toggleShop(this);

    // ---- USE (gates, kiosks, cart, crate, press, perks, power, secrets)
    this.promptNow = alive ? this.findPrompt() : null;
    this.useRepeat -= dt;
    if (this.promptNow && (edges.use || (inp.useHeld && this.promptNow.hold && this.useRepeat <= 0))) {
      this.useRepeat = 0.35;
      this.doUse(this.promptNow);
    } else if (edges.use && !this.promptNow && this.canShop) this.hud.toggleShop(this);

    this.aimTarget = this.findAimTarget();
    const def = w.def;
    const wantFire = inp.fireHeld || (settings.autoFire && !!this.aimTarget && def.fire !== 'charge');
    const canAct = alive && !this.hud.shopOpen && !this.held;
    if (def.fire === 'charge') {
      if (canAct && inp.fireHeld && w.canFire()) {
        this.charge = Math.min(1, this.charge + dt / 1.0);
        this.chargeTickT -= dt;
        if (this.chargeTickT <= 0) {
          sfx.chargeTick(this.charge);
          this.chargeTickT = 0.15;
        }
      } else if (this.charge > 0 && canAct && w.canFire()) {
        this.fire(this.charge);
        this.charge = 0;
      } else if (!inp.fireHeld) this.charge = 0;
    } else if (def.fire === 'spin') {
      if (canAct && wantFire && w.ammo > 0 && !w.reloading && w.lockT <= 0) {
        if (this.spin < 0.05) sfx.spinUp();
        this.spin = Math.min(1, this.spin + dt * 2);
      } else this.spin = Math.max(0, this.spin - dt * 1.2);
      if (canAct && wantFire && this.spin >= 1 && w.canFire()) this.fire();
    } else if (canAct && wantFire && w.canFire()) this.fire();
    if (canAct && inp.fireHeld && w.ammo <= 0 && !w.reloading && w.startReload()) t?.send('reload', {});
    if (canAct && inp.fireHeld && w.empty && this.time - this.lastFireT > 0.6) {
      this.lastFireT = this.time;
      sfx.click();
      this.hud.toast(`Out of ammo: refill at a ${WEAPONS[w.id].name} kiosk or the Fruit Cart`);
    }

    this.vm.setWeapon(w.id, w.ripe);
    this.vm.setAmmo(w.reloading ? 0 : w.ammo);
    this.vm.setCarrying(this.carrying >= 0);
    this.vm.charge = this.charge;
    this.vm.spin = this.spin;
    this.vm.heat = w.heat;
    this.vm.visible = alive;
    this.vm.update(dt, this.speedNow, w.reloading ? 1 - w.reloadT / (w.stats.reload * w.reloadMul) : -1, this.camera.aspect, look.dx * 400, look.dy * 400);

    this.sendT -= dt;
    if (this.sendT <= 0 && t) {
      this.sendT = 1 / TICK_HZ;
      t.send('input', { x: r3(this.x), y: r3(this.y), z: r3(this.z), yaw: r3(this.yaw), pit: r3(this.pit), seq: ++this.seq });
    }
  }

  private switchTo(s: number) {
    if (s === this.slot || !this.slots[s]) return;
    if (this.carrying >= 0 && this.slots[s]!.id !== 'blaster') {
      this.hud.toast('🔋 Battery carriers can only use the Banana Blaster');
      return;
    }
    this.slot = s;
    this.swapT = this.time;
    this.charge = this.spin = 0;
    sfx.swap();
    this.getTransport()?.send('swap', { s });
  }

  private aimDir() {
    const cp = Math.cos(this.pit);
    return new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pit), -Math.cos(this.yaw) * cp);
  }

  private fire(ch?: number) {
    const w = this.weapon;
    const def = w.def;
    const st = w.stats;
    const burst = def.fire === 'burst' ? Math.max(1, Math.min(st.count, w.ammo)) : 1;
    if (burst > 1) w.ammo -= burst - 1;
    const r = w.fire();
    if (r === 'overheat') {
      sfx.overheat();
      this.spin = 0;
    }
    this.lastFireT = this.time;
    this.vm.fire();
    sfx.fire(w.id, w.ripe);
    const d = this.aimDir();
    const ox = this.x,
      oy = this.y + PLAYER_EYE - 0.1,
      oz = this.z;
    const sid = this.shotSeq++;
    this.alt ^= 1;
    this.getTransport()?.send('fire', { s: this.slot, ox: r3(ox), oy: r3(oy), oz: r3(oz), dx: r3(d.x), dy: r3(d.y), dz: r3(d.z), sid, ch: ch !== undefined ? r3(ch) : undefined, alt: this.alt });
    if (def.proj === 'spray') {
      this.sprayFx(ox, oy - 0.1, oz, this.yaw, this.pit, w.ripe);
      return;
    }
    const kind = def.proj;
    if (!LOCAL_KINDS.has(kind)) return;
    const n = def.fire === 'burst' ? burst : st.count;
    const side = def.fire === 'alt' ? (this.alt ? -1 : 1) : 1;
    for (let i = 0; i < n; i++) {
      let a = 0;
      let ey = 0;
      if (def.fire !== 'burst' && n > 1) a = (((i - (n - 1) / 2) * st.spread) / Math.max(1, n - 1)) * (Math.PI / 180);
      else if (st.spread > 0 && n === 1) {
        a = (Math.random() - 0.5) * st.spread * (Math.PI / 180);
        ey = (Math.random() - 0.5) * st.spread * (Math.PI / 180) * 0.6;
      }
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const rx = d.x * ca - d.z * sa,
        rz = d.x * sa + d.z * ca;
      const obj = this.shotModel(kind, w.ripe);
      const sx = ox + Math.cos(this.yaw) * 0.18 * side,
        sz = oz - Math.sin(this.yaw) * 0.18 * side;
      const sp = st.speed;
      this.shots.push({
        obj, kind, x: sx + rx * 0.5, y: oy - 0.12 + d.y * 0.5, z: sz + rz * 0.5, vx: rx * sp, vy: (d.y + ey) * sp, vz: rz * sp,
        life: st.life, delay: def.fire === 'burst' ? i * 0.07 : 0, pierce: kind === 'pike' ? 10 : st.pierce,
      });
      obj.visible = def.fire !== 'burst' || i === 0;
    }
  }

  private shotModel(kind: string, ripe: boolean): THREE.Object3D {
    if (kind === 'banana' || kind === 'belt') {
      const b = bananaModel(ripe ? 2 : 1);
      if (kind === 'belt') b.scale.setScalar(0.7);
      this.scene.add(b);
      return b;
    }
    const m = projMesh(kind, ripe);
    this.scene.add(m);
    return m;
  }

  private updateShots(dt: number) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      if (s.delay > 0) {
        s.delay -= dt;
        if (s.delay <= 0) s.obj.visible = true;
        continue;
      }
      s.life -= dt;
      const nx = s.x + s.vx * dt,
        ny = s.y + s.vy * dt,
        nz = s.z + s.vz * dt;
      let dead = s.life <= 0 || this.world.pointBlocked(nx, ny, nz);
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
            v.model.setFlash(true, false);
            if (--s.pierce <= 0) dead = true;
            break;
          }
        }
      }
      if (dead) {
        this.particles.burst(s.x, s.y, s.z, SHOT_COL[s.kind] ?? '#ffe14d', 4, 2, 1.5);
        this.scene.remove(s.obj);
        this.shots.splice(i, 1);
        continue;
      }
      s.x = nx;
      s.y = ny;
      s.z = nz;
      s.obj.position.set(nx, ny, nz);
      s.obj.lookAt(nx + s.vx, ny + s.vy, nz + s.vz);
      if (s.kind === 'banana' || s.kind === 'belt') s.obj.rotateZ(this.time * 25);
    }
  }

  private findAimTarget(): EnemyView | null {
    const o = new THREE.Vector3(this.x, this.y + PLAYER_EYE, this.z);
    const d = this.aimDir();
    let best: EnemyView | null = null;
    let bt = 55;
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
        let blocked = false;
        for (let k = 1.5; k < t - rad; k += 1.5) {
          if (this.world.pointBlocked(o.x + d.x * k, o.y + d.y * k, o.z + d.z * k)) {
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

  // ---------------------------------------------------------------- USE prompts

  private findPrompt(): Prompt | null {
    const s = this.latest;
    if (!s || s.ph === 'ended') return null;
    const sv = s.md.surv;
    const def = this.world.def;
    let best: Prompt | null = null;
    let bd = Infinity;
    const consider = (d: number, p: Prompt) => {
      if (d < bd) {
        bd = d;
        best = p;
      }
    };
    if (!sv) {
      // classic modes: just the Fruit Cart
      const cart = def.interact.find((i) => i.kind === 'cart');
      if (cart && Math.hypot(this.x - cart.x, this.z - cart.z) < SHOP_RANGE)
        return { id: 'cart', kind: 'cart', title: 'Fruit Cart', action: 'Shop', price: 0, effect: 'Weapons, Ripening, armor and snacks.', can: true };
      return null;
    }
    for (const g of def.gates) {
      if (this.world.isOpen(g.id) || g.price <= 0) continue;
      const d = Math.hypot(this.x - g.x, this.z - g.z);
      if (d > 3.6 || Math.abs(this.y - g.y) > 2) continue;
      const left = g.price - (sv.paid[g.id] ?? 0);
      const chunk = Math.min(GATE_CHUNK, left);
      consider(d, { id: g.id, kind: g.kind === 'route' ? 'route' : 'gate', title: g.name, action: `Chip in ${chunk}`, price: chunk, effect: `${g.effect} (${sv.paid[g.id] ?? 0}/${g.price} pooled)`, can: this.bucks >= chunk, hold: true });
    }
    for (const it of def.interact) {
      const d = Math.hypot(this.x - it.x, this.z - it.z);
      if (d > USE_RANGE || Math.abs(this.y - it.y) > 2) continue;
      const w = this.weapon;
      switch (it.kind) {
        case 'kiosk': {
          const id = it.item as WeaponId;
          const wd = WEAPONS[id];
          const own = this.slots.find((q) => q?.id === id);
          if (own) {
            const pr = ammoPrice(id, own.ripe);
            consider(d, { id: it.id, kind: 'kiosk', title: `${wd.icon} ${wd.name} ammo`, action: 'Refill', price: pr, effect: 'Fill the magazine and reserve.', can: this.bucks >= pr });
          } else {
            const full = !!(this.slots[0] && this.slots[1]);
            consider(d, { id: it.id, kind: 'kiosk', title: `${wd.icon} ${wd.name}`, action: 'Buy', price: wd.price, effect: `${wd.role}: ${wd.desc}${full ? ` Replaces your ${this.weapon.def.name}.` : ''}`, can: this.bucks >= wd.price });
          }
          break;
        }
        case 'cart':
          consider(d, { id: it.id, kind: 'cart', title: 'Fruit Cart', action: 'Shop', price: 0, effect: 'Ammo for what you hold, coconut armor, fruit salad.', can: true });
          break;
        case 'crate': {
          if (sv.crate.spot !== it.id) break;
          const c = sv.crate;
          if (c.st === 'offer' && c.who === this.me && c.w)
            consider(d, { id: it.id, kind: 'crate', title: `🎁 ${WEAPONS[c.w].name}`, action: 'Take', price: 0, effect: WEAPONS[c.w].desc, can: true });
          else if (c.st === 'idle')
            consider(d, { id: it.id, kind: 'crate', title: '❓ Mystery Produce Crate', action: 'Roll', price: PRICES.crate, effect: 'A random weapon from the whole arsenal (even the Lunar Bunch). Rotten bananas are refunded.', can: this.bucks >= PRICES.crate });
          else consider(d, { id: it.id, kind: 'crate', title: '❓ Mystery Produce Crate', action: 'Busy', price: 0, effect: c.st === 'roll' ? 'Rolling…' : 'Someone else’s prize.', can: false });
          break;
        }
        case 'press': {
          const ripe = stats(w.id, true);
          const base = w.stats;
          const free = this.tokens > 0;
          const pr = free ? 0 : PRICES.press;
          const busy = sv.press.busy;
          consider(d, {
            id: it.id, kind: 'press', title: `🍌 Ripening Press → ${weaponName(w.id, true)}`,
            action: !sv.power ? 'Needs power' : w.ripe ? 'Already ripe' : busy ? 'Busy' : free ? 'Ripen (free)' : 'Ripen',
            price: pr,
            effect: `${w.def.ripe.effect}  Dmg ${base.dmg}→${ripe.dmg} · Mag ${base.mag}→${ripe.mag}`,
            can: sv.power && !w.ripe && !busy && this.bucks >= pr,
          });
          break;
        }
        case 'perk': {
          const k = it.item as PerkId;
          const p = PERKS[k];
          const have = this.perks.includes(k);
          consider(d, { id: it.id, kind: 'perk', title: `${p.icon} ${p.name}`, action: !sv.power ? 'Needs power' : have ? 'Owned' : 'Drink', price: p.price, effect: p.effect, can: sv.power && !have && this.perks.length < 4 && this.bucks >= p.price });
          break;
        }
        case 'power':
          if (!sv.power) consider(d, { id: it.id, kind: 'power', title: `⚡ ${it.name}`, action: 'Throw the switch', price: 0, effect: 'Powers the Ripening Press and perk stands, lights the map and opens its route.', can: true });
          break;
        case 'secret':
          if (!sv.secret.includes(Number(it.item))) consider(d, { id: it.id, kind: 'secret', title: `🔍 ${it.name}`, action: 'Inspect', price: 0, effect: 'Hmm…', can: true });
          break;
      }
    }
    return best;
  }

  private doUse(p: Prompt) {
    if (p.kind === 'cart') {
      this.hud.openShop();
      return;
    }
    if (!p.can && p.price > this.bucks) {
      sfx.denied();
      this.hud.toast(`Need ${p.price} 🍌 (you have ${this.bucks})`);
      return;
    }
    this.getTransport()?.send('use', { id: p.id });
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
        v = { model, type, x: eb[2] / 10, z: eb[3] / 10, y: eb[4] / 10, prevX: eb[2] / 10, prevZ: eb[3] / 10, st: eb[7], lastSt: -1, hp: 1, flags: 0, seen: 0 };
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
      const flags = eb[10] & 255;
      const armor = eb[10] >> 8;
      const moving = Math.hypot(v.x - v.prevX, v.z - v.prevZ) / Math.max(dt, 1e-3);
      v.model.root.position.set(v.x, v.y, v.z);
      v.model.root.rotation.y = yaw;
      v.model.flipped = !!(flags & EF.Flipped);
      v.model.update(dt, v.st, src[8] / 10, moving);
      v.model.setFlash(eb[9] === 1, !!(flags & EF.Slow));
      if (flags !== v.flags) {
        v.model.setStatus(flags);
        v.flags = flags;
      }
      v.model.setHp(v.hp, ENEMY_DEF[type].boss);
      if (type === 'armorRhino') v.model.setArmor(armor);
      v.seen = this.time;
      if (v.st !== v.lastSt) {
        if (v.st === ES.Windup || v.st === ES.Summon) {
          const { dist, pan } = this.pan(v.x, v.z);
          const kind = type === 'armorRhino' ? 'rhino' : type;
          if (['penguin', 'flamingo', 'rhino', 'king', 'elephant'].includes(kind)) sfx.cue(kind, dist, pan);
        }
        if (v.st === ES.Frozen) sfx.freeze();
        v.lastSt = v.st;
      }
      if ((type === 'rhino' || type === 'armorRhino' || type === 'walrus') && v.st === ES.Windup) {
        const wide = type === 'rhino' ? 2.2 : 3;
        const len = type === 'rhino' ? 28 : 40;
        if (!v.line) {
          v.line = new THREE.Mesh(new THREE.PlaneGeometry(wide, len), new THREE.MeshBasicMaterial({ color: '#ff2d55', transparent: true, opacity: 0.35, depthWrite: false }));
          v.line.rotation.x = -Math.PI / 2;
          this.scene.add(v.line);
        }
        v.line.visible = true;
        v.line.position.set(v.x + Math.sin(yaw) * len * 0.5, v.y + 0.07, v.z + Math.cos(yaw) * len * 0.5);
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
      const ws = pb.w[pb.s] ?? pb.w[0];
      if (ws) c.setWeapon(WEAPON_IDS[ws[0]], ws[1] === 1);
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
      if (LOCAL_KINDS.has(kind) && p[8] === myIdx) continue; // drawn locally, instantly
      const id = p[0];
      live.add(id);
      let o = this.projViews.get(id);
      if (!o) {
        o = kind === 'banana' ? bananaModel(p[9] ? 2 : 1) : kind === 'rang' ? rangModel(p[9] ? 3 : 1) : kind === 'peel' ? peelModel(p[9] ? 2 : 1) : kind === 'spit' ? spitModel() : projMesh(kind, !!p[9]);
        this.projViews.set(id, o);
        this.scene.add(o);
      }
      const g = kind === 'spit' || kind === 'venom' ? 18 : kind === 'peel' ? GRAVITY * 0.7 : kind === 'pod' ? GRAVITY * 0.55 : 0;
      const x = p[2] / 10 + (p[5] / 10) * age;
      const y = p[3] / 10 + (p[6] / 10) * age - 0.5 * g * age * age;
      const z = p[4] / 10 + (p[7] / 10) * age;
      o.position.set(x, y, z);
      if (kind === 'rang') o.rotation.y += dt * 22;
      else if (kind === 'lunar') {
        o.rotation.y += dt * 4;
        if (Math.random() < 0.5) this.particles.burst(x, y, z, '#b9a8ff', 1, 0.5, 0.2);
      } else if (LOCAL_KINDS.has(kind)) {
        o.lookAt(x + p[5], y + p[6], z + p[7]);
        if (kind === 'banana' || kind === 'belt') o.rotateZ(this.time * 25);
      } else o.rotation.x += dt * 8;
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
        o = hazardMesh(kind, h[5]);
        this.hazViews.set(id, o);
        this.scene.add(o);
      }
      const x = h[2] / 10,
        z = h[3] / 10,
        y = h[8] / 10;
      const r = h[4] / 10;
      if (kind === 'shock') {
        const rr = r + (h[5] >= 1 ? 10 : 9) * age;
        o.position.set(x, y + 0.12, z);
        o.scale.set(rr, rr, 1);
        if (Math.random() < 0.6) {
          const a = Math.random() * Math.PI * 2;
          this.particles.burst(x + Math.cos(a) * rr, y + 0.2, z + Math.sin(a) * rr, '#c8a27a', 1, 1, 1.5);
        }
      } else if (kind === 'puddle' || kind === 'fire' || kind === 'aura' || kind === 'mark' || kind === 'well') {
        o.position.set(x, y + 0.05, z);
        o.scale.set(r, r, kind === 'well' ? r : 1);
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (kind === 'puddle') m.opacity = Math.min(0.55, (h[6] / 10) * 0.3);
        if (kind === 'mark') m.opacity = 0.4 + Math.sin(this.time * 10) * 0.3;
        if (kind === 'fire') {
          m.opacity = 0.5 + Math.sin(this.time * 18) * 0.15;
          if (Math.random() < 0.6) {
            const a = Math.random() * 6.28;
            this.particles.burst(x + Math.cos(a) * r * 0.9, y + 0.2, z + Math.sin(a) * r * 0.9, '#ff7a1a', 1, 0.5, 2);
          }
        }
        if (kind === 'well') {
          o.rotation.y += dt * 6;
          if (Math.random() < 0.7) {
            const a = Math.random() * 6.28;
            this.particles.burst(x + Math.cos(a) * r, y + 1, z + Math.sin(a) * r, '#b9a8ff', 1, 0.3, 0.3);
          }
        }
      } else if (kind === 'skewer') {
        o.position.set(x, y + 0.02, z);
        o.rotation.y = h[7] / 100;
        o.scale.set(1, 1, r);
      } else if (kind === 'drop') {
        o.position.set(x, y + 0.6 + Math.sin(this.time * 3) * 0.15, z);
        o.rotation.y += dt * 1.5;
      } else if (kind === 'spike') {
        o.position.set(x, y, z);
        o.scale.setScalar(Math.max(0.6, r / 2));
      } else if (kind === 'pod') {
        o.position.set(x, y + 0.15, z);
        o.scale.setScalar(1 + Math.sin(this.time * 12) * 0.12);
      } else o.position.set(x, y + 0.04, z);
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
    // tram horn when the doors open (classic)
    const tram = s.md.tram;
    const open = tram?.st === 'open';
    if (open && !this.tramWasOpen) sfx.horn();
    this.tramWasOpen = open;
    // event flicker (Promenade/Glasshouse/Polar "flicker" runs)
    if (s.md.surv?.event === 'flicker' && s.ph === 'wave' && s.md.surv.round % 5 === 3) {
      this.hemi.intensity = (this.theme?.hemi.i ?? 1) * (Math.random() < 0.08 ? 0.15 : 0.85);
    }
  }
  private tramWasOpen = false;

  private updateCamera(dt: number) {
    const cam = this.camera;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sh = this.shake * this.shake * 0.25;
    if (this.st === 'dead') {
      const mate = this.latest?.pl.find((p) => p.id !== this.me && p.st === 'alive');
      if (mate) {
        const c = this.chimps.get(mate.id);
        const p = c ? c.root.position : new THREE.Vector3(mate.x, mate.y, mate.z);
        const ty = mate.yaw;
        cam.position.lerp(new THREE.Vector3(p.x + Math.sin(ty) * 5, p.y + 4, p.z + Math.cos(ty) * 5), Math.min(1, dt * 4));
        cam.lookAt(p.x, p.y + 1.2, p.z);
        return;
      }
    }
    const eye = this.st === 'alive' ? PLAYER_EYE : 0.45;
    cam.position.set(this.x + (Math.random() - 0.5) * sh, this.y + eye + (Math.random() - 0.5) * sh, this.z + (Math.random() - 0.5) * sh);
    cam.rotation.set(this.pit, this.yaw, this.st === 'down' ? 0.25 : this.held ? Math.sin(this.time * 8) * 0.08 : 0);
  }

  // ---------------------------------------------------------------- helpers for HUD

  get aim() {
    return this.aimTarget;
  }
  get canShop() {
    const md = this.latest?.md;
    if (!md || this.latest?.ph === 'ended') return false;
    const cart = this.world.def.interact.find((i) => i.kind === 'cart');
    const near = !!cart && Math.hypot(this.x - cart.x, this.z - cart.z) < (md.surv ? USE_RANGE + 0.5 : SHOP_RANGE) && Math.abs(this.y - cart.y) < 2;
    return md.shop || near;
  }
  get place() {
    return landmarkName(this.world.def, this.x, this.z, this.y);
  }
  nearDowned() {
    return this.latest?.pl.find((p) => p.id !== this.me && p.st === 'down' && Math.hypot(p.x - this.x, p.z - this.z) < REVIVE_RANGE + 1.5) ?? null;
  }
  weaponInfo() {
    const w = this.weapon;
    return { id: w.id, ripe: w.ripe, name: weaponName(w.id, w.ripe), ammo: w.ammo, mag: w.stats.mag, reserve: w.infinite ? -1 : w.reserve, reloading: w.reloading, heat: w.heat, lock: w.lockT > 0 };
  }
  debugState() {
    return {
      me: this.me,
      x: this.x,
      y: this.y,
      z: this.z,
      st: this.st,
      hp: this.hp,
      armor: this.armor,
      bucks: this.bucks,
      slot: this.slot,
      slots: this.slots.map((w) => (w ? { id: w.id, ripe: w.ripe, ammo: w.ammo } : null)),
      cur: this.weapon.id,
      perks: [...this.perks],
      map: this.map,
      mapLoaded: !this.mapLoading,
      prompt: this.promptNow ? { id: this.promptNow.id, kind: this.promptNow.kind, price: this.promptNow.price, can: this.promptNow.can } : null,
      fps: Math.round(this.fps),
      enemies: [...this.enemies.entries()].filter(([, v]) => v.model.dying < 0).map(([id, v]) => ({ id, type: v.type, x: v.x, y: v.y, z: v.z, hp: v.hp })),
      chimps: [...this.chimps.keys()],
      chimpBandanas: [...this.chimps.values()].map((c) => (c as any)._b),
      chimpWeapons: [...this.chimps.values()].map((c) => c.weapon),
      phase: this.latest?.ph,
      md: this.latest?.md,
      open: [...this.world.open],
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

// ------------------------------------------------------------------ visuals for projectiles + hazards

const projGeo = {
  pellet: new THREE.SphereGeometry(0.09, 6, 4),
  slug: new THREE.CapsuleGeometry(0.05, 0.3, 2, 6).rotateX(Math.PI / 2),
  pike: new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6).rotateX(Math.PI / 2),
  frost: new THREE.OctahedronGeometry(0.18, 0),
  pod: new THREE.SphereGeometry(0.2, 8, 6),
  lunar: new THREE.SphereGeometry(0.32, 12, 8),
  venom: new THREE.SphereGeometry(0.25, 8, 6),
};
const projMat = {
  pellet: new THREE.MeshLambertMaterial({ color: '#ffd23f', emissive: new THREE.Color('#5a4000') }),
  slug: new THREE.MeshBasicMaterial({ color: '#fff08a' }),
  pike: new THREE.MeshLambertMaterial({ color: '#8aa63a', emissive: new THREE.Color('#2a3a00') }),
  frost: new THREE.MeshBasicMaterial({ color: '#bfeaff' }),
  bolt: new THREE.MeshBasicMaterial({ color: '#7fe7ff' }),
  pod: new THREE.MeshLambertMaterial({ color: '#b5651d', emissive: new THREE.Color('#4a2000') }),
  lunar: new THREE.MeshBasicMaterial({ color: '#d9ceff' }),
  venom: new THREE.MeshBasicMaterial({ color: '#c04dff' }),
};

function projMesh(kind: string, ripe: boolean): THREE.Object3D {
  const g = new THREE.Group();
  switch (kind) {
    case 'pellet':
      g.add(new THREE.Mesh(projGeo.pellet, projMat.pellet));
      break;
    case 'slug':
      g.add(new THREE.Mesh(projGeo.slug, projMat.slug));
      if (ripe) g.add(mesh(G.sphereLo, new THREE.MeshBasicMaterial({ color: '#ff3b3b' }), 0, 0, 0, 0.07));
      break;
    case 'pike':
      g.add(new THREE.Mesh(projGeo.pike, projMat.pike));
      break;
    case 'frost':
      g.add(new THREE.Mesh(projGeo.frost, projMat.frost));
      g.add(glowSprite('rgba(160,230,255,0.9)', 0.8));
      break;
    case 'bolt': {
      const b = new THREE.Mesh(bananaGeo, projMat.bolt);
      g.add(b);
      g.add(glowSprite('rgba(100,220,255,0.9)', 0.9));
      break;
    }
    case 'pod':
      g.add(new THREE.Mesh(projGeo.pod, projMat.pod));
      break;
    case 'lunar':
      g.add(new THREE.Mesh(projGeo.lunar, projMat.lunar));
      g.add(glowSprite(ripe ? 'rgba(255,230,160,0.9)' : 'rgba(180,160,255,0.9)', 2.2));
      break;
    case 'venom':
      g.add(new THREE.Mesh(projGeo.venom, projMat.venom));
      break;
    default:
      g.add(bananaModel(1));
  }
  return g;
}

function glowSprite(col: string, s: number) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(col), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sp.scale.setScalar(s);
  return sp;
}

function disc(col: string, op: number, ring = false) {
  const m = new THREE.Mesh(ring ? new THREE.RingGeometry(0.82, 1, 40) : new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide }));
  m.geometry.rotateX(-Math.PI / 2);
  return m;
}

function hazardMesh(kind: string, level: number): THREE.Object3D {
  switch (kind) {
    case 'peel': {
      const o = peelModel(level);
      o.scale.setScalar(1.4);
      return o;
    }
    case 'puddle':
      return disc('#c6ff4d', 0.55);
    case 'shock': {
      const o = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48, 1), new THREE.MeshBasicMaterial({ color: '#ff6b2d', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      o.rotation.x = -Math.PI / 2;
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.5, 48, 1, true), new THREE.MeshBasicMaterial({ color: '#ffb36b', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
      wall.rotation.x = Math.PI / 2;
      wall.position.z = -0.25;
      o.add(wall);
      return o;
    }
    case 'fire':
      return disc('#ff6a00', 0.55);
    case 'aura':
      return disc('#7dff9b', 0.25, true);
    case 'mark':
      return disc('#ff2d2d', 0.6, true);
    case 'well': {
      const o = disc('#6a4cff', 0.45);
      o.add(glowSprite('rgba(170,140,255,0.9)', 2));
      return o;
    }
    case 'pod': {
      const o = new THREE.Mesh(projGeo.pod, projMat.pod);
      o.add(glowSprite('rgba(255,150,40,0.6)', 0.9));
      return o;
    }
    case 'skewer': {
      // a line of plantain spikes along +Z (scaled by length)
      const g = new THREE.Group();
      const inner = new THREE.Group();
      for (let i = 0; i < 10; i++) {
        const c = new THREE.Mesh(G.cone, projMat.pike);
        c.scale.set(0.08, 0.5, 0.08);
        c.position.set(Math.sin(i * 2.3) * 0.15, 0.25, (i + 0.5) / 10);
        inner.add(c);
      }
      g.add(inner);
      return g;
    }
    case 'spike': {
      const g = new THREE.Group();
      const ice = new THREE.MeshLambertMaterial({ color: '#d6f2ff', emissive: new THREE.Color('#1a4a66') });
      for (let i = 0; i < 7; i++) {
        const c = new THREE.Mesh(G.cone, ice);
        const a = (i / 7) * Math.PI * 2;
        c.scale.set(0.25, 1.2 + (i % 3) * 0.4, 0.25);
        c.position.set(Math.cos(a) * 1.2, 0.6, Math.sin(a) * 1.2);
        c.rotation.z = Math.cos(a) * 0.3;
        c.rotation.x = -Math.sin(a) * 0.3;
        g.add(c);
      }
      return g;
    }
    case 'drop': {
      const g = new THREE.Group();
      if (level === 1) {
        // Fruit Basket
        g.add(mesh(G.cyl, new THREE.MeshLambertMaterial({ color: '#a1774f' }), 0, 0, 0, 0.45, 0.35, 0.45));
        ['#ffd23f', '#ff7043', '#ab47bc', '#66bb6a'].forEach((c, i) => g.add(mesh(G.sphereLo, new THREE.MeshLambertMaterial({ color: c }), Math.cos(i * 1.6) * 0.2, 0.25, Math.sin(i * 1.6) * 0.2, 0.17)));
      } else {
        // Banana Split
        g.add(mesh(G.sphere, new THREE.MeshLambertMaterial({ color: '#fff3e0' }), 0, 0.1, 0, 0.5, 0.12, 0.3));
        for (const s of [-1, 1]) {
          const b = new THREE.Mesh(bananaGeo, new THREE.MeshLambertMaterial({ color: '#ffd93b' }));
          b.scale.setScalar(1.6);
          b.rotation.y = Math.PI / 2;
          b.position.set(0, 0.22, s * 0.18);
          g.add(b);
        }
        ['#ff80ab', '#8d6e63', '#fff59d'].forEach((c, i) => g.add(mesh(G.sphereLo, new THREE.MeshLambertMaterial({ color: c }), -0.25 + i * 0.25, 0.3, 0, 0.13)));
      }
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 20, 8, 1, true), new THREE.MeshBasicMaterial({ color: level === 1 ? '#66ff99' : '#ffd23f', transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
      beam.position.y = 10;
      g.add(beam);
      return g;
    }
    case 'battery':
      return batteryModel();
  }
  return disc('#ffffff', 0.3);
}

/** Sky dome with a vertical gradient, moon, stars (and auroras from the theme). */
function buildSky(sk: Theme['sky']) {
  const geo = new THREE.SphereGeometry(360, 24, 12);
  const colors: number[] = [];
  const top = new THREE.Color(sk.top),
    mid = new THREE.Color(sk.mid),
    low = new THREE.Color(sk.low);
  const pos = geo.getAttribute('position');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 360;
    if (y > 0.25) c.copy(mid).lerp(top, Math.min(1, (y - 0.25) / 0.6));
    else c.copy(low).lerp(mid, Math.max(0, (y + 0.05) / 0.3));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  if (sk.moon) {
    const moon = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), new THREE.MeshBasicMaterial({ color: sk.moon, fog: false }));
    moon.position.set(-120, 160, -230);
    moon.scale.setScalar(0.6);
    sky.add(moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,250,230,0.6)'), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(moon.position);
    halo.scale.setScalar(60);
    sky.add(halo);
  }
  if (sk.stars) {
    const n = 400;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        e = 0.15 + Math.random() * 1.3;
      p[i * 3] = Math.cos(a) * Math.cos(e) * 340;
      p[i * 3 + 1] = Math.sin(e) * 340;
      p[i * 3 + 2] = Math.sin(a) * Math.cos(e) * 340;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    sky.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
  }
  sky.renderOrder = -2;
  return sky;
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
