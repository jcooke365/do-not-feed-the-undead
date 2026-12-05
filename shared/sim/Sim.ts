// Authoritative game simulation. Runs on the server for online rooms and in the browser for Play Solo.
import {
  DOWN_BLEED, GRAVITY, PLAYER_HP, PLAYER_RADIUS, PLAYER_SPEED, REVIVE_RANGE, REVIVE_TIME, SHOP_RANGE,
  scaleBossHp, scaleHp, type ModeId,
} from '../constants';
import {
  FRUIT_CART, hasLOS, inZoo, pointBlocked, resolveCircle, spawnPoint, type GateId,
} from '../map';
import {
  ENEMY_TYPES, ES, HAZ_KINDS, PROJ_KINDS, type EnemyType, type GameEvent, type GameResult, type HazKind,
  type ModeData, type Phase, type PlayerSnap, type PState, type ProjKind, type Snapshot,
} from '../protocol';
import { HEAL_ITEM, lvl, WEAPON_IDS, WEAPONS, WeaponState, type WeaponId } from '../weapons';
import { NavGrid } from './nav';
import { createMode, type Mode } from './modes';

export interface Records {
  get(kind: 'rush' | 'frenzy', players: number): number | null;
  /** returns true if it is a new best */
  submit(kind: 'rush' | 'frenzy', players: number, value: number): boolean;
}

export const ENEMY_DEF: Record<EnemyType, { hp: number; r: number; speed: number; height: number; boss: boolean; melee: number }> = {
  penguin: { hp: 40, r: 0.5, speed: 3.5, height: 1.05, boss: false, melee: 8 },
  flamingo: { hp: 50, r: 0.55, speed: 3.0, height: 2.1, boss: false, melee: 8 },
  rhino: { hp: 170, r: 1.1, speed: 2.7, height: 1.9, boss: false, melee: 15 },
  elephant: { hp: 2000, r: 2.4, speed: 2.0, height: 4.4, boss: true, melee: 20 },
  king: { hp: 1300, r: 1.3, speed: 2.9, height: 2.6, boss: true, melee: 15 },
  armorRhino: { hp: 1500, r: 1.5, speed: 2.9, height: 2.3, boss: true, melee: 20 },
};

export interface Player {
  id: string;
  name: string;
  bandana: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pit: number;
  hp: number;
  st: PState;
  downT: number;
  reviveP: number;
  bucks: number;
  levels: Record<WeaponId, number>;
  cur: WeaponId;
  ws: Record<WeaponId, WeaponState>;
  connected: boolean;
  carrying: number;
  aboard: boolean;
  kills: number;
  downs: number;
  revives: number;
  selfRevives: number;
  protect: number;
  lastInput: number;
  tpGrace: number;
  tpX: number;
  tpZ: number;
  god: boolean;
}

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  z: number;
  y: number;
  vy: number;
  yaw: number;
  hp: number;
  maxHp: number;
  st: number;
  t: number;
  dx: number;
  dz: number;
  slideT: number;
  atkCd: number;
  meleeCd: number;
  summonT: number;
  flopT: number;
  flash: number;
  slow: number;
  armor: number;
  r: number;
  hitSet: Set<string>;
  strafe: number;
  charges: number;
}

export interface Proj {
  id: number;
  kind: ProjKind;
  owner: string; // player id ('' for enemies)
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  dmg: number;
  pierce: number;
  radius: number;
  level: number;
  phase: number; // rang: 0 out, 1 back
  hit: Set<number>;
  sid: number;
}

export interface Hazard {
  id: number;
  kind: HazKind;
  x: number;
  z: number;
  r: number;
  maxR: number;
  speed: number;
  life: number;
  level: number;
  slow: number;
  dmg: number;
  hitSet: Set<string>;
}

export interface SimOptions {
  mode: ModeId;
  debug?: boolean;
  records?: Records;
  seed?: number;
}

export class Sim {
  time = 0;
  players = new Map<string, Player>();
  enemies: Enemy[] = [];
  projs: Proj[] = [];
  hazards: Hazard[] = [];
  events: GameEvent[] = [];
  open = new Set<GateId>(['g0', 'g1', 'g2']);
  nav = new NavGrid();
  navT = 0;
  phase: Phase = 'countdown';
  phaseT = 3;
  wave = 0;
  priceMul = 1;
  bucksMul = 1;
  shopOpen = false;
  ready = new Set<string>();
  result: GameResult | null = null;
  mode: Mode;
  modeId: ModeId;
  records?: Records;
  debug: boolean;
  bossId = -1;
  hostId = '';
  private nextId = 1;
  private rngState: number;
  startCount = 1;

  constructor(opts: SimOptions) {
    this.modeId = opts.mode;
    this.records = opts.records;
    this.debug = !!opts.debug;
    this.rngState = opts.seed ?? (Math.random() * 2 ** 31) | 0;
    this.mode = createMode(opts.mode, this);
  }

  rand() {
    // mulberry32
    let t = (this.rngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  id() {
    return this.nextId++;
  }

  get playerCount() {
    let n = 0;
    for (const p of this.players.values()) if (p.connected) n++;
    return Math.max(1, n);
  }

  /** Called once after the initial players were added. */
  begin() {
    this.startCount = this.players.size;
    this.mode.start();
    this.nav.rebuild(this.open);
  }

  // ------------------------------------------------------------------ players

  addPlayer(id: string, name: string, bandana: number) {
    const i = this.players.size;
    const sp = spawnPoint(i);
    const ws = {} as Record<WeaponId, WeaponState>;
    const levels: Record<WeaponId, number> = { blaster: 1, rang: 0, popper: 0 };
    for (const w of WEAPON_IDS) ws[w] = new WeaponState(w, levels[w]);
    const p: Player = {
      id, name, bandana, x: sp.x, y: 0, z: sp.z, yaw: 0, pit: 0, hp: PLAYER_HP, st: 'alive', downT: 0, reviveP: 0,
      bucks: 0, levels, cur: 'blaster', ws, connected: true, carrying: -1, aboard: false, kills: 0, downs: 0, revives: 0,
      selfRevives: 1, protect: 2, lastInput: this.time, tpGrace: 0, tpX: sp.x, tpZ: sp.z, god: false,
    };
    this.players.set(id, p);
    // late joiner: drop them next to a teammate
    if (this.phase !== 'countdown') {
      const mate = [...this.players.values()].find((q) => q.id !== id && q.st === 'alive');
      if (mate) this.teleport(p, mate.x + 1.5, mate.z + 1.5, mate.yaw);
      else this.mode.placePlayer?.(p, i);
    } else this.mode.placePlayer?.(p, i);
    return p;
  }

  removePlayer(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.dropBattery(p);
    this.players.delete(id);
  }

  setConnected(id: string, c: boolean) {
    const p = this.players.get(id);
    if (p) {
      p.connected = c;
      if (!c) this.dropBattery(p);
    }
  }

  teleport(p: Player, x: number, z: number, yaw = p.yaw) {
    p.x = x;
    p.z = z;
    p.y = 0;
    p.yaw = yaw;
    p.tpGrace = 0.6;
    p.tpX = x;
    p.tpZ = z;
    this.events.push({ e: 'tp', id: p.id, x, y: 0, z, yaw });
  }

  input(id: string, m: { x: number; y: number; z: number; yaw: number; pit: number }) {
    const p = this.players.get(id);
    if (!p || !isFinite(m.x) || !isFinite(m.z) || !isFinite(m.y)) return;
    p.yaw = m.yaw;
    p.pit = Math.max(-1.5, Math.min(1.5, m.pit));
    if (p.tpGrace > 0 && Math.hypot(m.x - p.tpX, m.z - p.tpZ) > 3) return; // stale input from before a teleport
    if (p.st === 'dead') return;
    const dt = Math.max(0.05, this.time - p.lastInput);
    p.lastInput = this.time;
    const maxD = (p.st === 'down' ? 2 : PLAYER_SPEED * 1.6) * dt + 1.5;
    let nx = m.x,
      nz = m.z;
    const d = Math.hypot(nx - p.x, nz - p.z);
    let corrected = false;
    if (d > maxD) {
      nx = p.x + ((nx - p.x) / d) * maxD;
      nz = p.z + ((nz - p.z) / d) * maxD;
      corrected = true;
    }
    const r = resolveCircle(nx, nz, PLAYER_RADIUS, this.open);
    if (Math.hypot(r.x - nx, r.z - nz) > 0.6) corrected = true;
    p.x = r.x;
    p.z = r.z;
    p.y = Math.max(0, Math.min(2.2, m.y));
    if (corrected) this.teleport(p, p.x, p.z);
  }

  fire(id: string, m: { w: WeaponId; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; sid: number }) {
    const p = this.players.get(id);
    if (!p || p.st !== 'alive' || !this.isPlaying()) return;
    const w = p.ws[m.w];
    if (!w || w.level <= 0) return;
    if (p.carrying >= 0 && m.w !== 'blaster') return; // battery carriers can only use the blaster
    p.cur = m.w;
    if (!w.canFire(0.65)) return;
    w.fire();
    const dl = Math.hypot(m.dx, m.dy, m.dz) || 1;
    const dx = m.dx / dl,
      dy = m.dy / dl,
      dz = m.dz / dl;
    // never trust a far-away origin
    let ox = m.ox,
      oy = m.oy,
      oz = m.oz;
    if (Math.hypot(ox - p.x, oz - p.z) > 2 || !isFinite(ox + oy + oz)) {
      ox = p.x;
      oy = p.y + 1.25;
      oz = p.z;
    }
    const s = w.stats;
    for (let i = 0; i < s.count; i++) {
      const a = s.count > 1 ? ((i - (s.count - 1) / 2) * s.spreadDeg * Math.PI) / 180 : 0;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const rx = dx * ca - dz * sa;
      const rz = dx * sa + dz * ca;
      const kind: ProjKind = m.w === 'blaster' ? 'banana' : m.w === 'rang' ? 'rang' : 'peel';
      const speed = s.speed;
      const pr: Proj = {
        id: this.id(), kind, owner: p.id, x: ox + rx * 0.4, y: oy + dy * 0.4, z: oz + rz * 0.4,
        vx: rx * speed, vy: dy * speed + (kind === 'peel' ? 4 : 0), vz: rz * speed,
        life: kind === 'banana' ? 1.1 : kind === 'rang' ? 4 : 3, dmg: s.dmg, pierce: s.pierce, radius: s.radius,
        level: w.level, phase: 0, hit: new Set(), sid: i === 0 ? m.sid : m.sid * 10 + i,
      };
      this.projs.push(pr);
    }
  }

  reload(id: string) {
    const p = this.players.get(id);
    if (p) p.ws[p.cur].startReload();
  }

  swap(id: string, w: WeaponId) {
    const p = this.players.get(id);
    if (!p || !WEAPON_IDS.includes(w) || p.levels[w] <= 0) return;
    p.cur = w;
  }

  canShop(p: Player) {
    if (this.shopOpen) return true;
    return Math.hypot(p.x - FRUIT_CART.x, p.z - FRUIT_CART.z) < SHOP_RANGE;
  }

  buy(id: string, item: string): string | null {
    const p = this.players.get(id);
    if (!p) return 'no player';
    if (!this.canShop(p)) return 'The fruit cart is closed. Visit it at the fountain or wait for the break.';
    if (item === 'heal') {
      const price = Math.round(HEAL_ITEM.price * this.priceMul);
      if (p.st !== 'alive') return 'You are down!';
      if (p.hp >= PLAYER_HP) return 'Already at full health.';
      if (p.bucks < price) return 'Not enough Banana Bucks.';
      p.bucks -= price;
      p.hp = PLAYER_HP;
      this.events.push({ e: 'buy', id, item });
      return null;
    }
    const [w, l] = item.split(':') as [WeaponId, string];
    const level = Number(l);
    if (!WEAPON_IDS.includes(w)) return 'Unknown item';
    if (level !== p.levels[w] + 1 || level > WEAPONS[w].levels.length) return 'Already owned';
    const price = Math.round(lvl(w, level).price * this.priceMul);
    if (p.bucks < price) return 'Not enough Banana Bucks.';
    p.bucks -= price;
    p.levels[w] = level;
    p.ws[w].setLevel(level);
    if (level === 1) p.cur = w;
    this.events.push({ e: 'buy', id, item });
    return null;
  }

  vote(id: string, enc: number) {
    (this.mode as { vote?: (id: string, enc: number) => void }).vote?.(id, enc);
  }

  setReady(id: string) {
    if (this.phase === 'intermission') this.ready.add(id);
  }

  isPlaying() {
    return this.phase !== 'ended';
  }

  award(amt: number, why: string, to?: string) {
    const a = Math.round(amt * this.bucksMul);
    if (to) {
      const p = this.players.get(to);
      if (p) p.bucks += a;
    } else for (const p of this.players.values()) p.bucks += a;
    this.events.push({ e: 'bucks', amt: a, why, to });
  }

  // ------------------------------------------------------------------ enemies

  spawnEnemy(type: EnemyType, x: number, z: number, opts: { hpMul?: number } = {}) {
    const def = ENEMY_DEF[type];
    const n = this.playerCount;
    const hp = Math.round(def.hp * (opts.hpMul ?? 1) * (def.boss ? scaleBossHp(n) : scaleHp(n)));
    const r = resolveCircle(x, z, def.r, this.open);
    const e: Enemy = {
      id: this.id(), type, x: r.x, z: r.z, y: 0, vy: 0, yaw: 0, hp, maxHp: hp, st: ES.Walk, t: 0, dx: 0, dz: 1,
      slideT: 0, atkCd: 1 + this.rand() * 1.5, meleeCd: 0, summonT: 10, flopT: 8, flash: 0, slow: 0,
      armor: type === 'armorRhino' ? 3 : 0, r: def.r, hitSet: new Set(), strafe: this.rand() < 0.5 ? 1 : -1, charges: 0,
    };
    this.enemies.push(e);
    if (def.boss) this.bossId = e.id;
    return e;
  }

  dmgMul(e: Enemy) {
    if (e.st === ES.Stunned) return 2;
    if (e.type === 'king') return e.st === ES.Tripped ? 1.5 : 0.5;
    if (e.type === 'armorRhino') return e.armor > 0 ? 0.35 : 1;
    return 1;
  }

  damageEnemy(e: Enemy, dmg: number, by: string) {
    if (e.hp <= 0) return;
    const mul = this.dmgMul(e);
    const d = Math.max(1, Math.round(dmg * mul));
    e.hp -= d;
    e.flash = 0.12;
    this.events.push({ e: 'hit', id: e.id, d, x: e.x, y: ENEMY_DEF[e.type].height * 0.6, z: e.z, by, weak: mul > 1 });
    if (e.hp <= 0) this.killEnemy(e, by);
  }

  killEnemy(e: Enemy, by: string) {
    e.hp = 0;
    const idx = this.enemies.indexOf(e);
    if (idx >= 0) this.enemies.splice(idx, 1);
    const def = ENEMY_DEF[e.type];
    this.events.push({ e: 'kill', id: e.id, by, type: e.type, x: e.x, y: def.height * 0.5, z: e.z });
    const killer = this.players.get(by);
    if (killer) killer.kills++;
    this.award(def.boss ? 120 : 10, def.boss ? 'Boss defeated!' : 'Elimination');
    if (killer) this.award(5, 'Your elimination', by);
    if (e.id === this.bossId) this.bossId = -1;
    this.mode.onKill?.(e, by);
  }

  nearestPlayer(x: number, z: number): Player | null {
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of this.players.values()) {
      if (p.st !== 'alive' || !p.connected) continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  damagePlayer(p: Player, d: number, sx: number, sz: number) {
    if (p.st !== 'alive' || p.protect > 0 || p.god || !p.connected) return;
    p.hp -= d;
    this.events.push({ e: 'pdmg', id: p.id, d, sx, sz });
    if (p.hp <= 0) this.downPlayer(p);
  }

  knock(p: Player, fromX: number, fromZ: number, power: number) {
    const dx = p.x - fromX,
      dz = p.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    this.events.push({ e: 'kb', id: p.id, vx: (dx / l) * power, vz: (dz / l) * power, vy: power * 0.35 });
  }

  downPlayer(p: Player) {
    p.hp = 0;
    p.st = 'down';
    p.downT = DOWN_BLEED;
    p.reviveP = 0;
    p.downs++;
    p.aboard = false;
    this.dropBattery(p);
    this.events.push({ e: 'down', id: p.id });
  }

  revivePlayer(p: Player, by: string, hp = 50) {
    p.st = 'alive';
    p.hp = hp;
    p.reviveP = 0;
    p.protect = 2;
    this.events.push({ e: 'rev', id: p.id, by });
    const r = this.players.get(by);
    if (r && r !== p) r.revives++;
  }

  respawnPlayer(p: Player) {
    const mate = [...this.players.values()].find((q) => q !== p && q.st === 'alive');
    p.st = 'alive';
    p.hp = PLAYER_HP;
    p.protect = 2;
    p.reviveP = 0;
    if (mate) this.teleport(p, mate.x + 1.2, mate.z + 1.2, mate.yaw);
    this.events.push({ e: 'rev', id: p.id, by: p.id });
  }

  /** Revive downed chimps and respawn eliminated ones (start of breaks / new fights). */
  restoreTeam() {
    for (const p of this.players.values()) {
      if (p.st === 'down') this.revivePlayer(p, p.id, 60);
      else if (p.st === 'dead') this.respawnPlayer(p);
      p.selfRevives = 1;
    }
  }

  dropBattery(p: Player) {
    if (p.carrying >= 0) {
      this.mode.dropBattery?.(p);
      p.carrying = -1;
    }
  }

  addHazard(kind: HazKind, x: number, z: number, o: Partial<Hazard>) {
    const h: Hazard = {
      id: this.id(), kind, x, z, r: o.r ?? 1, maxR: o.maxR ?? o.r ?? 1, speed: o.speed ?? 0, life: o.life ?? 10,
      level: o.level ?? 1, slow: o.slow ?? 0, dmg: o.dmg ?? 0, hitSet: new Set(),
    };
    this.hazards.push(h);
    return h;
  }

  end(win: boolean, title: string, lines: string[], record?: GameResult['record'], escaped?: Set<string>) {
    if (this.result) return;
    this.phase = 'ended';
    this.shopOpen = false;
    this.result = {
      win, title, lines, mode: this.modeId, record,
      stats: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, bandana: p.bandana, kills: p.kills, downs: p.downs, revives: p.revives,
        escaped: escaped ? escaped.has(p.id) : undefined,
      })),
    };
  }

  // ------------------------------------------------------------------ main step

  step(dt: number) {
    if (this.phase === 'ended') return;
    this.time += dt;

    for (const p of this.players.values()) {
      for (const w of WEAPON_IDS) p.ws[w].tick(dt);
      if (p.protect > 0) p.protect -= dt;
      if (p.tpGrace > 0) p.tpGrace -= dt;
    }

    this.navT -= dt;
    if (this.navT <= 0) {
      this.navT = 0.35;
      this.nav.rebuild(this.open);
      const src = [...this.players.values()].filter((p) => p.st === 'alive' && p.connected && inZoo(p.x, p.z));
      this.nav.compute(src);
    }

    this.stepHazards(dt);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e) this.stepEnemy(e, dt);
    }
    this.separate();
    this.stepProjectiles(dt);
    this.stepRevives(dt);
    this.mode.tick(dt);
    this.checkWipe();
  }

  private checkWipe() {
    if (this.phase === 'ended' || this.phase === 'countdown') return;
    const ps = [...this.players.values()].filter((p) => p.connected);
    if (!ps.length) return;
    const solo = this.players.size === 1;
    const anyAlive = ps.some((p) => p.st === 'alive');
    const pendingSelf = solo && ps[0].st === 'down' && ps[0].selfRevives > 0;
    if (!anyAlive && !pendingSelf) this.mode.onWipe();
  }

  private stepRevives(dt: number) {
    const solo = this.players.size === 1;
    for (const d of this.players.values()) {
      if (d.st !== 'down') continue;
      if (d.connected) d.downT -= dt;
      let reviver: Player | null = null;
      for (const p of this.players.values()) {
        if (p === d || p.st !== 'alive' || !p.connected) continue;
        if (Math.hypot(p.x - d.x, p.z - d.z) < REVIVE_RANGE) {
          reviver = p;
          break;
        }
      }
      if (reviver) d.reviveP += dt / REVIVE_TIME;
      else if (solo && d.selfRevives > 0) d.reviveP += dt / 4;
      else d.reviveP = Math.max(0, d.reviveP - dt / REVIVE_TIME);
      if (d.reviveP >= 1) {
        if (!reviver) {
          d.selfRevives--;
          // shove nearby animals away
          for (const e of this.enemies) {
            if (Math.hypot(e.x - d.x, e.z - d.z) < 6 && !ENEMY_DEF[e.type].boss) {
              e.st = ES.Tripped;
              e.t = 1.5;
            }
          }
          this.events.push({ e: 'banner', text: 'SECOND BANANA!', sub: 'You got back up. Once per wave.' });
        }
        this.revivePlayer(d, reviver ? reviver.id : d.id);
      } else if (d.downT <= 0) {
        d.st = 'dead';
        d.reviveP = 0;
        this.events.push({ e: 'dead', id: d.id });
      }
    }
  }

  private stepHazards(dt: number) {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.life -= dt;
      if (h.kind === 'shock') {
        h.r += h.speed * dt;
        for (const p of this.players.values()) {
          if (p.st !== 'alive' || h.hitSet.has(p.id)) continue;
          const d = Math.hypot(p.x - h.x, p.z - h.z);
          if (Math.abs(d - h.r) < 0.95 && p.y < 0.5) {
            h.hitSet.add(p.id);
            this.damagePlayer(p, h.dmg, h.x, h.z);
            this.knock(p, h.x, h.z, 7);
          }
        }
        if (h.r >= h.maxR) h.life = 0;
      } else if (h.kind === 'peel') {
        for (const e of this.enemies) {
          if (Math.hypot(e.x - h.x, e.z - h.z) > e.r + 0.8) continue;
          if (this.tripEnemy(e)) {
            h.life = 0;
            if (h.level >= 2) {
              const s = lvl('popper', h.level);
              this.addHazard('puddle', h.x, h.z, { r: s.puddleR, life: s.puddleT, slow: s.puddleSlow, level: h.level });
            }
            break;
          }
        }
      }
      if (h.life <= 0) this.hazards.splice(i, 1);
    }
  }

  /** Returns true if the peel was used. */
  tripEnemy(e: Enemy): boolean {
    if (e.type === 'elephant') return false;
    const charging = e.st === ES.Attack && (e.type === 'penguin' || e.type === 'king' || e.type === 'rhino' || e.type === 'armorRhino');
    if (charging) {
      if (e.type === 'rhino' || e.type === 'armorRhino') this.stunEnemy(e, 2.6);
      else {
        e.st = e.type === 'king' ? ES.Stunned : ES.Tripped;
        e.t = e.type === 'king' ? 3 : 2.2;
      }
      this.events.push({ e: 'trip', id: e.id });
      return true;
    }
    if (e.st === ES.Walk && !ENEMY_DEF[e.type].boss) {
      e.st = ES.Tripped;
      e.t = 0.9;
      this.events.push({ e: 'trip', id: e.id });
      return true;
    }
    return false;
  }

  stunEnemy(e: Enemy, t: number) {
    e.st = ES.Stunned;
    e.t = t;
    if (e.type === 'armorRhino' && e.armor > 0) {
      e.armor--;
      this.events.push({ e: 'plate', id: e.id });
    }
  }

  private separate() {
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        const dx = b.x - a.x,
          dz = b.z - a.z;
        const rr = a.r + b.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (rr - d) * 0.5;
        const ax = (dx / d) * push,
          az = (dz / d) * push;
        const wa = ENEMY_DEF[a.type].boss ? 0.1 : 1;
        const wb = ENEMY_DEF[b.type].boss ? 0.1 : 1;
        a.x -= ax * wa;
        a.z -= az * wa;
        b.x += ax * wb;
        b.z += az * wb;
      }
    }
  }

  // ------------------------------------------------------------------ enemy AI

  private moveToward(e: Enemy, tx: number, tz: number, speed: number, dt: number, away = false) {
    let dx = tx - e.x,
      dz = tz - e.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    if (!away && inZoo(e.x, e.z) && d > 4) {
      const f = this.nav.dir(e.x, e.z);
      if (f) {
        dx = f.x;
        dz = f.z;
      }
    }
    if (away) {
      dx = -dx;
      dz = -dz;
    }
    e.yaw = Math.atan2(away ? -dx : dx, away ? -dz : dz);
    this.moveBy(e, dx * speed * dt, dz * speed * dt);
  }

  private moveBy(e: Enemy, mx: number, mz: number) {
    const r = resolveCircle(e.x + mx, e.z + mz, e.r, this.open);
    e.x = r.x;
    e.z = r.z;
    return r.hit;
  }

  private faceDir(e: Enemy, tx: number, tz: number) {
    const dx = tx - e.x,
      dz = tz - e.z;
    const d = Math.hypot(dx, dz) || 1;
    e.dx = dx / d;
    e.dz = dz / d;
    e.yaw = Math.atan2(e.dx, e.dz);
    return d;
  }

  private melee(e: Enemy, p: Player, d: number) {
    if (e.meleeCd <= 0 && d < e.r + 1.0 && p.y < 1.6) {
      e.meleeCd = 1.1;
      this.damagePlayer(p, ENEMY_DEF[e.type].melee, e.x, e.z);
    }
  }

  private slideContact(e: Enemy, dmg: number, kb: number) {
    for (const p of this.players.values()) {
      if (p.st !== 'alive' || e.hitSet.has(p.id)) continue;
      if (Math.hypot(p.x - e.x, p.z - e.z) < e.r + PLAYER_RADIUS + 0.15 && p.y < (e.type === 'penguin' ? 0.8 : 1.4)) {
        e.hitSet.add(p.id);
        this.damagePlayer(p, dmg, e.x, e.z);
        this.knock(p, e.x, e.z, kb);
      }
    }
  }

  private stepEnemy(e: Enemy, dt: number) {
    const def = ENEMY_DEF[e.type];
    if (e.flash > 0) e.flash -= dt;
    if (e.atkCd > 0) e.atkCd -= dt;
    if (e.meleeCd > 0) e.meleeCd -= dt;
    e.t -= dt;
    // puddle slow
    let slow = 0;
    for (const h of this.hazards) {
      if (h.kind === 'puddle' && Math.hypot(e.x - h.x, e.z - h.z) < h.r + e.r * 0.5) slow = Math.max(slow, h.slow);
    }
    e.slow = slow;
    const sm = 1 - slow;
    const p = this.nearestPlayer(e.x, e.z);
    const speed = def.speed * sm;

    if (e.st === ES.Tripped || e.st === ES.Stunned) {
      if (e.t <= 0) {
        e.st = ES.Walk;
        e.atkCd = Math.max(e.atkCd, 0.6);
      }
      return;
    }
    if (!p) {
      if (e.st !== ES.Attack) e.st = ES.Walk;
      if (e.st === ES.Walk) return;
    }
    const tx = p ? p.x : e.x,
      tz = p ? p.z : e.z;
    const dist = Math.hypot(tx - e.x, tz - e.z);

    switch (e.type) {
      case 'penguin':
      case 'king':
        this.aiPenguin(e, p, dist, speed, dt, sm);
        break;
      case 'flamingo':
        this.aiFlamingo(e, p, dist, speed, dt);
        break;
      case 'rhino':
      case 'armorRhino':
        this.aiRhino(e, p, dist, speed, dt, sm);
        break;
      case 'elephant':
        this.aiElephant(e, p, dist, speed, dt);
        break;
    }
  }

  private aiPenguin(e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
    const king = e.type === 'king';
    const slideSpeed = king ? 15 : 13;
    switch (e.st) {
      case ES.Walk: {
        if (!p) return;
        if (king) {
          e.summonT -= dt;
          e.flopT -= dt;
          if (e.summonT <= 0) {
            e.st = ES.Summon;
            e.t = 0.9;
            return;
          }
          if (e.flopT <= 0 && dist < 9) {
            e.st = ES.Sweep; // belly-flop windup (jump)
            e.t = 0.9;
            return;
          }
        }
        this.moveToward(e, p.x, p.z, speed, dt);
        this.melee(e, p, dist);
        const range = king ? 16 : 9;
        if (dist < range && dist > 2 && e.atkCd <= 0 && hasLOS(e.x, e.z, p.x, p.z, this.open)) {
          e.st = ES.Windup;
          e.t = king ? 1.0 : 0.65;
          this.faceDir(e, p.x, p.z);
          e.slideT = (dist + (king ? 9 : 6)) / slideSpeed; // overshoots by 6 m: sidestep it!
        }
        break;
      }
      case ES.Windup:
        if (e.t <= 0) {
          e.st = ES.Attack;
          e.t = e.slideT;
          e.hitSet.clear();
        }
        break;
      case ES.Attack: {
        const hit = this.moveBy(e, e.dx * slideSpeed * sm * dt, e.dz * slideSpeed * sm * dt);
        this.slideContact(e, king ? 25 : 18, king ? 9 : 6);
        if (hit && king && e.t < e.slideT - 0.2) {
          this.stunEnemy(e, 2);
          this.events.push({ e: 'trip', id: e.id });
        } else if (hit || e.t <= 0) {
          e.st = ES.Recover;
          e.t = king ? 0.8 : 0.9;
          e.atkCd = king ? 1.8 : 2.2 + this.rand();
        }
        break;
      }
      case ES.Recover:
        if (e.t <= 0) e.st = ES.Walk;
        break;
      case ES.Summon:
        if (e.t <= 0) {
          const n = 3 + Math.min(3, this.playerCount - 1);
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            this.spawnEnemy('penguin', e.x + Math.cos(a) * 4, e.z + Math.sin(a) * 4);
          }
          e.summonT = 13;
          e.st = ES.Walk;
        }
        break;
      case ES.Sweep:
        // King belly flop: lands and sends a small jumpable shockwave
        e.y = Math.sin(Math.max(0, Math.min(1, 1 - e.t / 0.9)) * Math.PI) * 2.5;
        if (e.t <= 0) {
          e.y = 0;
          this.addHazard('shock', e.x, e.z, { r: e.r, maxR: 11, speed: 9, dmg: 18, life: 3 });
          this.events.push({ e: 'shock', x: e.x, z: e.z });
          e.flopT = 9;
          e.st = ES.Recover;
          e.t = 0.7;
        }
        break;
    }
  }

  private aiFlamingo(e: Enemy, p: Player | null, dist: number, speed: number, dt: number) {
    switch (e.st) {
      case ES.Walk: {
        if (!p) return;
        if (dist > 12 || !inZoo(e.x, e.z)) this.moveToward(e, p.x, p.z, speed, dt);
        else if (dist < 6.5) this.moveToward(e, p.x, p.z, speed * 0.8, dt, true);
        else {
          // strafe around the target
          const dx = (p.x - e.x) / dist,
            dz = (p.z - e.z) / dist;
          this.moveBy(e, -dz * e.strafe * speed * 0.45 * dt, dx * e.strafe * speed * 0.45 * dt);
          if (this.rand() < dt * 0.3) e.strafe *= -1;
          e.yaw = Math.atan2(dx, dz);
        }
        this.melee(e, p, dist);
        if (e.atkCd <= 0 && dist < 17 && hasLOS(e.x, e.z, p.x, p.z, this.open)) {
          e.st = ES.Windup; // head pulls back
          e.t = 0.8;
          this.faceDir(e, p.x, p.z);
        }
        break;
      }
      case ES.Windup:
        if (p) this.faceDir(e, p.x, p.z);
        if (e.t <= 0) {
          if (p) {
            const y0 = 1.8;
            const d = Math.hypot(p.x - e.x, p.z - e.z);
            const T = Math.max(0.35, Math.min(1.2, d / 16));
            const g = 18;
            const ty = p.y + 0.9;
            this.projs.push({
              id: this.id(), kind: 'spit', owner: '', x: e.x + e.dx * 0.6, y: y0, z: e.z + e.dz * 0.6,
              vx: (p.x - e.x) / T, vy: (ty - y0 + 0.5 * g * T * T) / T, vz: (p.z - e.z) / T,
              life: 2.5, dmg: 14, pierce: 1, radius: 0.45, level: 1, phase: 0, hit: new Set(), sid: 0,
            });
          }
          e.st = ES.Recover;
          e.t = 0.5;
          e.atkCd = 2.4 + this.rand() * 0.8;
        }
        break;
      case ES.Recover:
        if (e.t <= 0) e.st = ES.Walk;
        break;
      default:
        e.st = ES.Walk;
    }
  }

  private aiRhino(e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
    const armored = e.type === 'armorRhino';
    const chargeSpeed = armored ? 20 : 16;
    switch (e.st) {
      case ES.Walk:
        if (!p) return;
        this.moveToward(e, p.x, p.z, speed, dt);
        this.melee(e, p, dist);
        if (dist < (armored ? 30 : 20) && dist > 3 && e.atkCd <= 0 && hasLOS(e.x, e.z, p.x, p.z, this.open)) {
          e.st = ES.Windup; // hoof scrape: direction locks now
          e.t = armored ? 0.9 : 1.0;
          this.faceDir(e, p.x, p.z);
        }
        break;
      case ES.Windup:
        if (e.t <= 0) {
          e.st = ES.Attack;
          e.t = (armored ? 40 : 28) / chargeSpeed;
          e.hitSet.clear();
        }
        break;
      case ES.Attack: {
        const hit = this.moveBy(e, e.dx * chargeSpeed * sm * dt, e.dz * chargeSpeed * sm * dt);
        this.slideContact(e, armored ? 35 : 28, 11);
        if (hit) {
          this.stunEnemy(e, armored ? 3 : 2.5); // slammed into a wall!
          this.events.push({ e: 'shock', x: e.x, z: e.z });
        } else if (e.t <= 0) {
          e.st = ES.Recover;
          e.t = 1.0;
          e.atkCd = armored ? 1.6 : 3 + this.rand();
          if (armored && ++e.charges % 2 === 1) e.atkCd = 0.2; // armored rhino double-charges
        }
        break;
      }
      case ES.Recover:
        if (e.t <= 0) e.st = ES.Walk;
        break;
      default:
        e.st = ES.Walk;
    }
  }

  private aiElephant(e: Enemy, p: Player | null, dist: number, speed: number, dt: number) {
    const enraged = e.hp < e.maxHp * 0.5;
    switch (e.st) {
      case ES.Walk:
        if (!p) return;
        e.summonT -= dt;
        if (enraged && e.summonT <= 0) {
          e.st = ES.Summon;
          e.t = 1.2;
          return;
        }
        this.moveToward(e, p.x, p.z, speed * (enraged ? 1.2 : 1), dt);
        this.melee(e, p, dist);
        if (e.atkCd <= 0) {
          if (dist < 6) {
            e.st = ES.Sweep;
            e.t = 0.75;
            this.faceDir(e, p.x, p.z);
          } else if (dist < 24) {
            e.st = ES.Windup; // rears up on both front feet
            e.t = 1.2;
            this.faceDir(e, p.x, p.z);
          }
        }
        break;
      case ES.Windup:
        if (e.t <= 0) {
          this.addHazard('shock', e.x, e.z, { r: e.r, maxR: 26, speed: 10, dmg: 25, life: 4 });
          this.events.push({ e: 'shock', x: e.x, z: e.z });
          for (const q of this.players.values()) {
            if (Math.hypot(q.x - e.x, q.z - e.z) < e.r + 1.2) this.damagePlayer(q, 30, e.x, e.z);
          }
          e.st = ES.Recover;
          e.t = 1.0;
          e.atkCd = enraged ? 1.8 : 2.8;
        }
        break;
      case ES.Sweep:
        if (e.t <= 0) {
          for (const q of this.players.values()) {
            const dx = q.x - e.x,
              dz = q.z - e.z;
            const d = Math.hypot(dx, dz);
            if (d < 7 && (dx * e.dx + dz * e.dz) / (d || 1) > 0.3) {
              this.damagePlayer(q, 22, e.x, e.z);
              this.knock(q, e.x, e.z, 12);
            }
          }
          e.st = ES.Recover;
          e.t = 0.7;
          e.atkCd = 1.6;
        }
        break;
      case ES.Summon:
        if (e.t <= 0) {
          for (let i = 0; i < 3; i++) this.spawnEnemy('penguin', e.x + (i - 1) * 3, e.z + 4);
          this.spawnEnemy('flamingo', e.x, e.z - 5);
          e.summonT = 14;
          e.st = ES.Walk;
        }
        break;
      case ES.Recover:
        if (e.t <= 0) e.st = ES.Walk;
        break;
      default:
        e.st = ES.Walk;
    }
  }

  // ------------------------------------------------------------------ projectiles

  private stepProjectiles(dt: number) {
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const pr = this.projs[i];
      pr.life -= dt;
      const ox = pr.x,
        oy = pr.y,
        oz = pr.z;
      let dead = pr.life <= 0;

      if (pr.kind === 'rang') {
        const owner = this.players.get(pr.owner);
        if (pr.phase === 0 && (pr.life < 4 - 0.6 || pointBlocked(pr.x, pr.z, pr.y, this.open))) {
          pr.phase = 1;
          pr.hit.clear(); // can hit the same enemies again on the way back
          pr.pierce = lvl('rang', pr.level).pierce;
        }
        if (pr.phase === 1) {
          if (!owner) dead = true;
          else {
            // homes on the thrower's CURRENT position, so strafing steers the return arc
            const tx = owner.x,
              ty = owner.y + 1.1,
              tz = owner.z;
            const dx = tx - pr.x,
              dy = ty - pr.y,
              dz = tz - pr.z;
            const d = Math.hypot(dx, dy, dz) || 1;
            const sp = lvl('rang', pr.level).speed;
            const k = Math.min(1, dt * 6);
            pr.vx += ((dx / d) * sp - pr.vx) * k;
            pr.vy += ((dy / d) * sp - pr.vy) * k;
            pr.vz += ((dz / d) * sp - pr.vz) * k;
            if (d < 1.3) dead = true;
          }
        }
      } else if (pr.kind === 'peel' || pr.kind === 'spit') {
        pr.vy -= (pr.kind === 'spit' ? 18 : GRAVITY * 0.7) * dt;
      }
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.z += pr.vz * dt;

      if (pr.kind === 'spit') {
        for (const p of this.players.values()) {
          if (p.st !== 'alive') continue;
          const dx = p.x - pr.x,
            dz = p.z - pr.z,
            dy = p.y + 0.9 - pr.y;
          if (dx * dx + dz * dz < 0.8 * 0.8 && Math.abs(dy) < 1.1) {
            this.damagePlayer(p, pr.dmg, pr.x - pr.vx * 0.2, pr.z - pr.vz * 0.2);
            dead = true;
            break;
          }
        }
        if (pr.y <= 0 || pointBlocked(pr.x, pr.z, pr.y, this.open)) {
          dead = true;
          this.events.push({ e: 'splat', x: pr.x, y: Math.max(0, pr.y), z: pr.z, k: 3 });
        }
      } else {
        // player projectiles vs enemies: swept test against vertical cylinders
        for (const e of this.enemies) {
          if (pr.kind === 'rang' && pr.pierce <= 0) break;
          if (pr.hit.has(e.id)) continue;
          const def = ENEMY_DEF[e.type];
          const t = closestT(ox, oz, pr.x, pr.z, e.x, e.z);
          const cx = ox + (pr.x - ox) * t,
            cz = oz + (pr.z - oz) * t,
            cy = oy + (pr.y - oy) * t;
          const rr = e.r + pr.radius;
          if ((cx - e.x) ** 2 + (cz - e.z) ** 2 > rr * rr) continue;
          if (cy < e.y - 0.3 || cy > e.y + def.height + 0.3) continue;
          pr.hit.add(e.id);
          this.damageEnemy(e, pr.dmg, pr.owner);
          if (pr.kind === 'peel') {
            this.tripEnemy(e);
            if (pr.level >= 2) {
              const s = lvl('popper', pr.level);
              this.addHazard('puddle', e.x, e.z, { r: s.puddleR, life: s.puddleT, slow: s.puddleSlow, level: pr.level });
            }
            dead = true;
            break;
          }
          if (pr.kind === 'banana') {
            dead = true;
            break;
          }
          if (pr.kind === 'rang' && --pr.pierce <= 0 && pr.phase === 0) {
            // out of pierce on the way out: turn around early (fresh budget for the return trip)
            pr.phase = 1;
            pr.vx = -pr.vx * 0.5;
            pr.vy = -pr.vy * 0.5;
            pr.vz = -pr.vz * 0.5;
            pr.hit.clear();
            pr.hit.add(e.id);
            pr.pierce = lvl('rang', pr.level).pierce;
          }
        }
        if (!dead && pr.kind === 'banana' && (pr.y < 0 || pointBlocked(pr.x, pr.z, pr.y, this.open))) {
          dead = true;
          this.events.push({ e: 'splat', x: pr.x, y: Math.max(0.05, pr.y), z: pr.z, k: 1 });
        }
        if (!dead && pr.kind === 'peel') {
          if (pr.y <= 0.05) {
            dead = true;
            this.addHazard('peel', pr.x, pr.z, { r: 0.8, life: 14, level: pr.level });
            if (pr.level >= 2) {
              const s = lvl('popper', pr.level);
              this.addHazard('puddle', pr.x, pr.z, { r: s.puddleR, life: s.puddleT, slow: s.puddleSlow, level: pr.level });
            }
          } else if (pointBlocked(pr.x, pr.z, pr.y, this.open)) {
            pr.vx *= -0.3;
            pr.vz *= -0.3;
            pr.x = ox;
            pr.z = oz;
          }
        }
      }
      if (dead) this.projs.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------ debug

  debugCmd(id: string, cmd: string, arg: any) {
    if (!this.debug) return;
    const p = this.players.get(id);
    switch (cmd) {
      case 'skip':
        this.mode.debugSkip?.();
        break;
      case 'clear':
        for (const e of [...this.enemies]) this.killEnemy(e, id);
        break;
      case 'down': {
        const t = this.players.get(arg?.id ?? id);
        if (t && t.st === 'alive') {
          t.selfRevives = 0;
          this.downPlayer(t);
        }
        break;
      }
      case 'bucks':
        if (p) p.bucks += Number(arg) || 500;
        break;
      case 'god':
        if (p) p.god = !p.god;
        break;
      case 'hurtBoss': {
        const b = this.enemies.find((e) => e.id === this.bossId);
        if (b) this.damageEnemy(b, b.hp - 1 > 0 ? b.hp - 1 : 1, id);
        break;
      }
      case 'spawn':
        if (p && ENEMY_TYPES.includes(arg?.type)) this.spawnEnemy(arg.type, arg.x ?? p.x + 8, arg.z ?? p.z);
        break;
      case 'tp':
        if (p) this.teleport(p, Number(arg?.x) || 0, Number(arg?.z) || 0);
        break;
      default:
        this.mode.debug?.(cmd, arg, id);
    }
  }

  // ------------------------------------------------------------------ snapshot

  snapshot(now: number): Snapshot {
    const pl: PlayerSnap[] = [];
    const idx = new Map<string, number>();
    for (const p of this.players.values()) {
      idx.set(p.id, pl.length);
      const w = p.ws[p.cur];
      pl.push({
        id: p.id, n: p.name, b: p.bandana, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(p.yaw), pit: r2(p.pit),
        hp: Math.max(0, Math.round(p.hp)), st: p.st, w: p.cur, lv: [p.levels.blaster, p.levels.rang, p.levels.popper],
        bk: p.bucks, am: w.ammo, rl: r2(w.reloadT), rv: r2(p.reviveP), dt: Math.ceil(p.downT), cr: p.carrying,
        ab: p.aboard, k: p.kills, c: p.connected, sr: p.selfRevives,
      });
    }
    const en = this.enemies.map((e) => [
      e.id, ENEMY_TYPES.indexOf(e.type), q(e.x), q(e.z), q(e.y), Math.round(e.yaw * 100),
      Math.max(0, Math.round((e.hp / e.maxHp) * 1000)), e.st, q(Math.max(0, e.t)), e.flash > 0 ? 1 : 0,
      e.type === 'armorRhino' ? e.armor : e.slow > 0 ? 9 : 0,
    ]);
    const pr = this.projs.map((p) => [
      p.id, PROJ_KINDS.indexOf(p.kind), q(p.x), q(p.y), q(p.z), q(p.vx), q(p.vy), q(p.vz),
      p.owner ? idx.get(p.owner) ?? -1 : -1, p.level, p.sid,
    ]);
    const hz = this.hazards.map((h) => [h.id, HAZ_KINDS.indexOf(h.kind), q(h.x), q(h.z), q(h.r), h.level, q(h.life)]);
    const md: ModeData = {
      mode: this.modeId, obj: '', wave: this.wave, timer: Math.max(0, Math.ceil(this.phaseT)), shop: this.shopOpen,
      priceMul: this.priceMul, ready: [...this.ready], open: [...this.open], boss: null,
    };
    const boss = this.enemies.find((e) => e.id === this.bossId);
    if (boss) {
      md.boss = { name: bossName(boss.type), hp: Math.max(0, boss.hp), max: boss.maxHp, armor: boss.armor };
    }
    this.mode.fill(md);
    return { t: now, ph: this.phase, md, pl, en, pr, hz };
  }
}

function bossName(t: EnemyType) {
  return t === 'king' ? 'PENGUIN KING' : t === 'armorRhino' ? 'ARMORED RHINO' : 'ZOMBIE ELEPHANT';
}

function closestT(x0: number, z0: number, x1: number, z1: number, px: number, pz: number) {
  const dx = x1 - x0,
    dz = z1 - z0;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-9) return 1;
  return Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / l2));
}
const q = (v: number) => Math.round(v * 10);
const r2 = (v: number) => Math.round(v * 100) / 100;
