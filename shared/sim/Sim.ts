// Authoritative game simulation. Runs on the server for online rooms and in the browser for Play Solo.
// Core: players, damage, revives, economy hooks, snapshots. Weapons → fire.ts, enemy AI → ai.ts,
// survival interactions → economy.ts, game modes → modes.ts / survival.ts.
import {
  DOWN_BLEED, PLAYER_HP, PLAYER_RADIUS, PLAYER_SPEED, REVIVE_RANGE, REVIVE_TIME, scaleBossHp, scaleHp, type ModeId,
} from '../constants';
import { spawnPoint } from '../map';
import { MAPS } from '../maps';
import {
  EF, ENEMY_TYPES, ES, HAZ_KINDS, PROJ_KINDS, type EnemyType, type GameEvent, type GameResult, type HazKind, type ModeData,
  type Phase, type PlayerSnap, type Snapshot,
} from '../protocol';
import { packWeapon, PERKS, WeaponState, type WeaponId } from '../weapons';
import type { MapId } from '../world/types';
import { World } from '../world/World';
import { stepEnemy, separate } from './ai';
import { Economy } from './economy';
import { fireWeapon, onReloadStart, stepProjectiles, stepWeaponHazards } from './fire';
import type { Mode } from './modebase';
import { createMode } from './modes';
import { NavGrid } from './nav';
import { ENEMY_DEF, type Enemy, type Hazard, type Player, type Proj } from './types';

export { ENEMY_DEF } from './types';
export type { Enemy, Hazard, Player, Proj } from './types';

export interface Records {
  get(kind: string, players: number): number | null;
  /** returns true if it is a new best */
  submit(kind: string, players: number, value: number): boolean;
}

export interface SimOptions {
  mode: ModeId;
  map?: MapId;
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
  world: World;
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
  mapId: MapId;
  records?: Records;
  debug: boolean;
  bossId = -1;
  hostId = '';
  startCount = 1;
  /** survival (personal Bucks, gates, kiosks) or classic (team Bucks, between-wave cart) */
  survival: boolean;
  econ: Economy;
  private nextId = 1;
  private rngState: number;

  constructor(opts: SimOptions) {
    this.modeId = opts.mode;
    this.survival = opts.mode === 'frenzy';
    this.mapId = this.survival ? opts.map ?? 'promenade' : 'promenade';
    this.records = opts.records;
    this.debug = !!opts.debug;
    this.rngState = opts.seed ?? (Math.random() * 2 ** 31) | 0;
    this.world = new World(MAPS[this.mapId], this.survival ? 'survival' : 'classic');
    if (!this.survival) for (const g of ['g0', 'g1', 'g2']) this.world.setOpen(g, true);
    this.econ = new Economy(this);
    this.mode = createMode(opts.mode, this);
  }

  /** compatibility: the set of open gates */
  get open() {
    return this.world.open;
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
    this.nav.rebuild(this.world);
  }

  // ------------------------------------------------------------------ players

  addPlayer(id: string, name: string, bandana: number) {
    const i = this.players.size;
    const blaster = new WeaponState('blaster');
    blaster.bottomless = !this.survival;
    const p: Player = {
      id, name, bandana, x: 0, y: 0, z: 0, yaw: 0, pit: 0, hp: PLAYER_HP, armor: 0, st: 'alive', downT: 0, reviveP: 0,
      bucks: 0, slots: [blaster, null], slot: 0, perks: new Set(), connected: true, carrying: -1, aboard: false,
      kills: 0, assists: 0, downs: 0, revives: 0, earned: 0, healed: 0, shots: new Map(), selfRevives: 1, protect: 2,
      lastInput: this.time, tpGrace: 0, tpX: 0, tpZ: 0, god: false, useT: 0, heldBy: 0, tokens: 0, chargeT: 0,
    };
    this.players.set(id, p);
    // late joiner: drop them next to a teammate
    const mate = this.phase !== 'countdown' ? [...this.players.values()].find((q) => q.id !== id && q.st === 'alive') : undefined;
    if (mate) this.teleport(p, mate.x + 1.5, mate.z + 1.5, mate.yaw, mate.y);
    else {
      const sp = this.survival ? this.world.def.starts[i % this.world.def.starts.length] : { ...spawnPoint(i), y: 0, yaw: 0 };
      p.x = sp.x;
      p.y = sp.y;
      p.z = sp.z;
      p.yaw = sp.yaw;
      this.mode.placePlayer?.(p, i);
    }
    p.tpX = p.x;
    p.tpZ = p.z;
    return p;
  }

  removePlayer(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.dropBattery(p);
    this.release(p);
    this.players.delete(id);
  }

  setConnected(id: string, c: boolean) {
    const p = this.players.get(id);
    if (p) {
      p.connected = c;
      if (!c) {
        this.dropBattery(p);
        this.release(p);
      }
    }
  }

  held(p: Player): WeaponState | null {
    return p.slots[p.slot] ?? p.slots.find((w) => w) ?? null;
  }

  teleport(p: Player, x: number, z: number, yaw = p.yaw, y?: number) {
    p.x = x;
    p.z = z;
    p.y = y ?? Math.max(0, this.world.groundAt(x, z, 50));
    if (y === undefined) {
      // prefer the lowest walkable floor unless an explicit height was given
      const g = this.world.groundAt(x, z, 0.1);
      if (g > -50) p.y = g;
    }
    p.yaw = yaw;
    p.tpGrace = 0.6;
    p.tpX = x;
    p.tpZ = z;
    this.events.push({ e: 'tp', id: p.id, x, y: p.y, z, yaw });
  }

  speedOf(p: Player) {
    return PLAYER_SPEED * (p.perks.has('legs') ? 1.15 : 1);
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
    if (p.heldBy) return; // constricted: the python holds you in place
    const maxD = (p.st === 'down' ? 2 : this.speedOf(p) * 1.6) * dt + 1.5;
    let nx = m.x,
      nz = m.z;
    const d = Math.hypot(nx - p.x, nz - p.z);
    let corrected = false;
    if (d > maxD) {
      nx = p.x + ((nx - p.x) / d) * maxD;
      nz = p.z + ((nz - p.z) / d) * maxD;
      corrected = true;
    }
    const y = Math.max(-20, Math.min(30, m.y));
    const r = this.world.resolveCircle(nx, nz, PLAYER_RADIUS, y + 0.05, 1.5);
    if (Math.hypot(r.x - nx, r.z - nz) > 0.6) corrected = true;
    p.x = r.x;
    p.z = r.z;
    const g = this.world.groundAt(p.x, p.z, y + 0.3);
    p.y = y < g - 0.4 ? g : y;
    if (g < -50) {
      // walked off the world: put them back on the nearest floor
      corrected = true;
      p.y = Math.max(0, this.world.groundAt(p.x, p.z, 50));
    }
    if (corrected) this.teleport(p, p.x, p.z, p.yaw, p.y);
  }

  fire(id: string, m: { s: number; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; sid: number; ch?: number; alt?: number }) {
    const p = this.players.get(id);
    if (!p || p.st !== 'alive' || !this.isPlaying() || p.heldBy) return;
    fireWeapon(this, p, m);
  }

  reload(id: string) {
    const p = this.players.get(id);
    const w = p && this.held(p);
    if (p && w && w.startReload()) onReloadStart(this, p, w);
  }

  swap(id: string, s: number) {
    const p = this.players.get(id);
    if (!p || (s !== 0 && s !== 1) || !p.slots[s]) return;
    if (p.carrying >= 0 && p.slots[s]!.id !== 'blaster') return;
    p.slot = s;
  }

  buy(id: string, item: string): string | null {
    return this.econ.buy(id, item);
  }

  use(id: string, what: string): string | null {
    return this.econ.use(id, what);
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

  /** Give Bucks. `to` = one player, otherwise everyone. `quiet` skips the feed event (hit Bucks). */
  award(amt: number, why: string, to?: string, quiet = false) {
    const a = Math.round(amt * this.bucksMul * this.econ.doubleMul());
    if (a <= 0) return;
    const give = (p: Player) => {
      p.bucks += a;
      p.earned += a;
    };
    if (to) {
      const p = this.players.get(to);
      if (p) give(p);
    } else for (const p of this.players.values()) give(p);
    if (!quiet) this.events.push({ e: 'bucks', amt: a, why, to });
  }

  // ------------------------------------------------------------------ enemies

  spawnEnemy(type: EnemyType, x: number, z: number, opts: { hpMul?: number; y?: number; elite?: boolean; ent?: string } = {}) {
    const def = ENEMY_DEF[type];
    const n = this.playerCount;
    const hp = Math.round(def.hp * (opts.hpMul ?? 1) * (def.boss ? scaleBossHp(n) : scaleHp(n)));
    const y0 = opts.y ?? 0;
    const r = this.world.resolveCircle(x, z, def.r, y0 + 0.1, Math.min(2, def.height));
    const g = this.world.groundAt(r.x, r.z, y0 + 0.3);
    const e: Enemy = {
      id: this.id(), type, x: r.x, z: r.z, y: g > -50 ? g : y0, vy: 0, yaw: 0, hp, maxHp: hp, st: ES.Walk, t: 0, dx: 0, dz: 1,
      slideT: 0, atkCd: 1 + this.rand() * 1.5, meleeCd: 0, summonT: 10, flopT: 8, flash: 0, slow: 0,
      armor: type === 'armorRhino' ? 3 : 0, r: def.r, hitSet: new Set(), strafe: this.rand() < 0.5 ? 1 : -1, charges: 0,
      dmgBy: new Map(), frozenT: 0, frozenBy: '', markT: 0, markBy: '', rallyT: 0, callDmg: 0, callCd: 6 + this.rand() * 6,
      heldPlayer: '', heldDmg: 0, elite: !!opts.elite || def.elite, hitBucks: Math.round(hp / 5), pullX: 0, pullZ: 0, pullT: 0,
      ent: opts.ent ?? '',
    };
    if (opts.ent) {
      e.st = ES.Emerge;
      e.t = 0.9;
    }
    this.enemies.push(e);
    if (def.boss) this.bossId = e.id;
    return e;
  }

  dmgMul(e: Enemy) {
    let m = 1;
    if (e.st === ES.Stunned) m = 2;
    else if (e.type === 'king') m = e.st === ES.Tripped ? 1.5 : 0.5;
    else if (e.type === 'armorRhino') m = e.armor > 0 ? 0.35 : 1;
    else if (e.type === 'tortoise' && e.st === ES.Tripped) m = 1.5; // flipped: soft belly
    else if (e.type === 'walrus' && e.st === ES.Dive) m = 0;
    if (e.markT > 0) m *= 1.25;
    return m;
  }

  /**
   * Damage an enemy. `splash` hits never shatter ice; `head` = weak-spot hit.
   * Returns the damage dealt.
   */
  damageEnemy(e: Enemy, dmg: number, by: string, o: { splash?: boolean; head?: boolean; kind?: string } = {}): number {
    if (e.hp <= 0) return 0;
    let mul = this.dmgMul(e);
    if (o.head && e.type !== 'penguin') mul *= 1.6;
    let d = Math.max(1, Math.round(dmg * mul));
    // frozen + heavy hit = shatter
    if (e.frozenT > 0 && !o.splash && dmg >= 30 && o.kind !== 'frost') {
      const solo = this.players.size === 1;
      if (by !== e.frozenBy || solo) {
        d = Math.round(d * (by !== e.frozenBy ? 2.5 : 1.6));
        e.frozenT = 0;
        if (e.st === ES.Frozen) e.st = ES.Walk;
        this.events.push({ e: 'shatter', id: e.id, x: e.x, y: e.y + ENEMY_DEF[e.type].height * 0.5, z: e.z });
        for (const o2 of [...this.enemies]) {
          if (o2 === e || Math.hypot(o2.x - e.x, o2.z - e.z) > 2.8) continue;
          this.damageEnemy(o2, 45, by, { splash: true });
        }
        if (this.survival) {
          this.award(40, 'Shatter!', by);
          if (e.frozenBy && e.frozenBy !== by) this.award(40, 'Your ice was shattered', e.frozenBy);
        }
      }
    }
    if (e.type === 'howler' || e.type === 'alpha') if (e.st === ES.Call) e.callDmg += d;
    if (e.heldPlayer) e.heldDmg += d;
    e.hp -= d;
    e.flash = 0.12;
    if (by) {
      e.dmgBy.set(by, (e.dmgBy.get(by) ?? 0) + d);
      if (this.survival && e.hitBucks > 0) {
        const b = Math.min(e.hitBucks, Math.max(1, Math.round(d / 5)));
        e.hitBucks -= b;
        this.award(b, 'hit', by, true);
      }
    }
    this.events.push({
      e: 'hit', id: e.id, d, x: e.x, y: e.y + ENEMY_DEF[e.type].height * 0.6, z: e.z, by, weak: mul > 1.01, k: o.kind,
    });
    if (e.hp <= 0) this.killEnemy(e, by);
    return d;
  }

  killEnemy(e: Enemy, by: string) {
    e.hp = 0;
    const idx = this.enemies.indexOf(e);
    if (idx >= 0) this.enemies.splice(idx, 1);
    const def = ENEMY_DEF[e.type];
    if (e.heldPlayer) {
      const hp = this.players.get(e.heldPlayer);
      if (hp) this.release(hp);
    }
    this.events.push({ e: 'kill', id: e.id, by, type: e.type, x: e.x, y: e.y + def.height * 0.5, z: e.z });
    const killer = this.players.get(by);
    if (killer) killer.kills++;
    if (this.survival) {
      if (def.boss && !def.elite) this.award(500, `${bossName(e.type)} defeated!`);
      else if (e.elite) this.award(200, `Elite ${bossName(e.type)} down!`);
      if (killer) this.award(e.elite || def.boss ? 150 : 50, 'Elimination', by, true);
      // assists: real damage share, or set up the kill with frost / a mark
      for (const [pid, dmg] of e.dmgBy) {
        if (pid === by) continue;
        const helped = dmg >= e.maxHp * 0.2 || pid === e.frozenBy || pid === e.markBy;
        if (!helped) continue;
        const ap = this.players.get(pid);
        if (ap) {
          ap.assists++;
          this.award(30, 'Assist', pid, true);
        }
      }
    } else {
      this.award(def.boss ? 120 : 10, def.boss ? 'Boss defeated!' : 'Elimination');
      if (killer) this.award(5, 'Your elimination', by);
    }
    // pods stuck to it fall to the floor
    for (const h of this.hazards) if (h.kind === 'pod' && h.stuck === e.id) h.stuck = 0;
    if (e.id === this.bossId) this.bossId = -1;
    if (this.survival && !def.boss) this.econ.maybeDrop(e.x, e.y, e.z);
    this.mode.onKill?.(e, by);
  }

  /** A howler's call was answered: reinforcements arrive (nearest open entrance in survival). */
  reinforce(e: Enemy, n: number) {
    if (this.mode.reinforce) return this.mode.reinforce(e, n);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * Math.PI * 2;
      this.spawnEnemy(i % 2 ? 'hyena' : 'penguin', e.x + Math.cos(a) * 6, e.z + Math.sin(a) * 6, { y: e.y });
    }
  }

  nearestPlayer(x: number, z: number, y = 0): Player | null {
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of this.players.values()) {
      if (p.st !== 'alive' || !p.connected) continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2 + ((p.y - y) * 2) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  damagePlayer(p: Player, d: number, sx: number, sz: number) {
    if (p.st !== 'alive' || p.protect > 0 || p.god || !p.connected) return;
    d = Math.round(d);
    const a = Math.min(p.armor, d);
    p.armor -= a;
    p.hp -= d - a;
    this.events.push({ e: 'pdmg', id: p.id, d, sx, sz });
    if (p.hp <= 0) this.downPlayer(p);
  }

  healPlayer(p: Player, amt: number, by: string) {
    if (p.st !== 'alive' || p.hp >= PLAYER_HP) return 0;
    const h = Math.min(amt, PLAYER_HP - p.hp);
    p.hp += h;
    const healer = this.players.get(by);
    if (healer) healer.healed += h;
    this.events.push({ e: 'heal', id: p.id, amt: h, by });
    if (this.survival && by !== p.id) this.award(h / 2, 'Healing', by, true);
    return h;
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
    this.release(p);
    this.dropBattery(p);
    this.events.push({ e: 'down', id: p.id });
    if (p.perks.size) {
      for (const k of p.perks) this.events.push({ e: 'perk', id: p.id, perk: k, lost: true });
      p.perks.clear();
      for (const w of p.slots) if (w) w.reloadMul = 1;
    }
  }

  release(p: Player) {
    if (!p.heldBy) return;
    const e = this.enemies.find((q) => q.id === p.heldBy);
    if (e) {
      e.heldPlayer = '';
      e.heldDmg = 0;
    }
    this.events.push({ e: 'held', id: p.id, by: p.heldBy, on: false });
    p.heldBy = 0;
  }

  revivePlayer(p: Player, by: string, hp = 50) {
    p.st = 'alive';
    p.hp = hp;
    p.reviveP = 0;
    p.protect = 2;
    this.events.push({ e: 'rev', id: p.id, by });
    const r = this.players.get(by);
    if (r && r !== p) {
      r.revives++;
      if (this.survival) this.award(100, 'Revive', by);
    }
  }

  respawnPlayer(p: Player) {
    const mate = [...this.players.values()].find((q) => q !== p && q.st === 'alive');
    p.st = 'alive';
    p.hp = PLAYER_HP;
    p.protect = 2;
    p.reviveP = 0;
    if (mate) this.teleport(p, mate.x + 1.2, mate.z + 1.2, mate.yaw, mate.y);
    this.events.push({ e: 'rev', id: p.id, by: p.id });
  }

  /** Revive downed chimps and respawn eliminated ones (start of breaks / new fights). */
  restoreTeam() {
    for (const p of this.players.values()) {
      if (p.st === 'down') this.revivePlayer(p, p.id, 60);
      else if (p.st === 'dead') this.respawnPlayer(p);
      p.selfRevives = 1;
      if (p.perks.has('thick')) p.armor = Math.min(200, p.armor + 50);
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
      id: this.id(), kind, x, y: o.y ?? 0, z, r: o.r ?? 1, maxR: o.maxR ?? o.r ?? 1, speed: o.speed ?? 0, life: o.life ?? 10,
      level: o.level ?? 1, slow: o.slow ?? 0, dmg: o.dmg ?? 0, hitSet: new Set(), owner: o.owner ?? '', angle: o.angle ?? 0,
      stuck: o.stuck ?? 0, t: o.t ?? 0, armed: o.armed ?? false,
    };
    this.hazards.push(h);
    return h;
  }

  end(win: boolean, title: string, lines: string[], record?: GameResult['record'], escaped?: Set<string>) {
    if (this.result) return;
    this.phase = 'ended';
    this.shopOpen = false;
    this.result = {
      win, title, lines, mode: this.modeId, record, map: this.mapId, round: this.survival ? this.wave : undefined,
      stats: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, bandana: p.bandana, kills: p.kills, downs: p.downs, revives: p.revives,
        escaped: escaped ? escaped.has(p.id) : undefined, assists: p.assists, earned: p.earned, healed: Math.round(p.healed),
        fav: favWeapon(p),
      })),
    };
  }

  // ------------------------------------------------------------------ main step

  step(dt: number) {
    if (this.phase === 'ended') return;
    this.time += dt;

    for (const p of this.players.values()) {
      for (const w of p.slots) {
        if (!w) continue;
        w.reloadMul = p.perks.has('quick') ? 0.6 : 1;
        w.tick(dt);
      }
      if (p.protect > 0) p.protect -= dt;
      if (p.tpGrace > 0) p.tpGrace -= dt;
      if (p.useT > 0) p.useT -= dt;
    }

    this.navT -= dt;
    if (this.navT <= 0) {
      this.navT = 0.35;
      this.nav.rebuild(this.world);
      const src = [...this.players.values()].filter((p) => p.st === 'alive' && p.connected && this.world.inBounds(p.x, p.z));
      this.nav.compute(src);
    }

    stepWeaponHazards(this, dt);
    this.stepHazards(dt);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e) stepEnemy(this, e, dt);
    }
    separate(this);
    stepProjectiles(this, dt);
    this.stepRevives(dt);
    this.econ.tick(dt);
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

  reviveRate(d: Player, reviver: Player) {
    let t = reviver.perks.has('paw') ? REVIVE_TIME / 2 : REVIVE_TIME;
    // a Super Smoothie anywhere near speeds revives up
    for (const p of this.players.values()) {
      if (p.st !== 'alive') continue;
      const w = this.held(p);
      if (w && w.id === 'smoothie' && w.ripe && Math.hypot(p.x - d.x, p.z - d.z) < 8) {
        t /= 1.5;
        break;
      }
    }
    return 1 / t;
  }

  private stepRevives(dt: number) {
    const solo = this.players.size === 1;
    for (const d of this.players.values()) {
      if (d.st !== 'down') continue;
      if (d.connected) d.downT -= dt;
      let reviver: Player | null = null;
      for (const p of this.players.values()) {
        if (p === d || p.st !== 'alive' || !p.connected || p.heldBy) continue;
        if (Math.hypot(p.x - d.x, p.z - d.z) < REVIVE_RANGE && Math.abs(p.y - d.y) < 1.5) {
          reviver = p;
          break;
        }
      }
      if (reviver) d.reviveP += dt * this.reviveRate(d, reviver);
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
          this.events.push({ e: 'banner', text: 'SECOND BANANA!', sub: this.survival ? 'You got back up. Once per round.' : 'You got back up. Once per wave.' });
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
      if (h.kind === 'shock') {
        h.life -= dt;
        h.r += h.speed * dt;
        for (const p of this.players.values()) {
          if (p.st !== 'alive' || h.hitSet.has(p.id)) continue;
          if (Math.abs(p.y - h.y) > 3) continue;
          const d = Math.hypot(p.x - h.x, p.z - h.z);
          if (Math.abs(d - h.r) < 0.95 && p.y - h.y < 0.5) {
            h.hitSet.add(p.id);
            this.damagePlayer(p, h.dmg, h.x, h.z);
            this.knock(p, h.x, h.z, 7);
          }
        }
        if (h.r >= h.maxR) h.life = 0;
      } else if (h.kind === 'spike') {
        // ice spikes rise after a short delay (telegraph), then hurt anyone standing on them
        h.life -= dt;
        h.t += dt;
        if (h.t > 0.55 && !h.armed) {
          h.armed = true;
          for (const p of this.players.values()) {
            if (p.st !== 'alive' || Math.hypot(p.x - h.x, p.z - h.z) > h.r + 0.4 || p.y - h.y > 1) continue;
            this.damagePlayer(p, h.dmg, h.x, h.z);
            this.knock(p, h.x, h.z, 5);
          }
        }
      } else if (h.kind === 'mark') {
        h.life -= dt;
      } else continue;
      if (h.life <= 0) this.hazards.splice(i, 1);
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
        if (p) p.bucks += Number(arg) || 5000;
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
        if (p && ENEMY_TYPES.includes(arg?.type)) this.spawnEnemy(arg.type, arg.x ?? p.x + 8, arg.z ?? p.z, { y: arg.y ?? p.y });
        break;
      case 'tp':
        if (p) this.teleport(p, Number(arg?.x) || 0, Number(arg?.z) || 0, p.yaw, arg?.y !== undefined ? Number(arg.y) : undefined);
        break;
      case 'give':
        if (p && arg?.w) this.econ.give(p, arg.w as WeaponId, !!arg.ripe);
        break;
      case 'power':
        this.econ.powerOn(id);
        break;
      case 'open':
        if (arg?.gate) this.econ.openGate(String(arg.gate), id);
        else for (const g of this.world.def.gates) this.econ.openGate(g.id, id);
        break;
      case 'perk':
        if (p && arg?.perk && arg.perk in PERKS) p.perks.add(arg.perk);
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
      pl.push({
        id: p.id, n: p.name, b: p.bandana, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(p.yaw), pit: r2(p.pit),
        hp: Math.max(0, Math.round(p.hp)), ar: Math.round(p.armor), st: p.st,
        w: [p.slots[0] ? packWeapon(p.slots[0]) : null, p.slots[1] ? packWeapon(p.slots[1]) : null], s: p.slot,
        pk: [...p.perks], bk: Math.floor(p.bucks), rv: r2(p.reviveP), dt: Math.ceil(p.downT), cr: p.carrying,
        ab: p.aboard, k: p.kills, c: p.connected, sr: p.selfRevives, hd: p.heldBy, tk: p.tokens,
      });
    }
    const en = this.enemies.map((e) => {
      let f = 0;
      if (e.slow > 0) f |= EF.Slow;
      if (e.frozenT > 0) f |= EF.Frozen;
      if (e.markT > 0) f |= EF.Marked;
      if (this.hazards.some((h) => h.kind === 'pod' && h.stuck === e.id)) f |= EF.Pod;
      if (e.elite) f |= EF.Elite;
      if (e.type === 'tortoise' && e.st === ES.Tripped) f |= EF.Flipped;
      if (e.rallyT > 0) f |= EF.Rallied;
      if (e.heldPlayer) f |= EF.Held;
      return [
        e.id, ENEMY_TYPES.indexOf(e.type), q(e.x), q(e.z), q(e.y), Math.round(e.yaw * 100),
        Math.max(0, Math.round((e.hp / e.maxHp) * 1000)), e.st, q(Math.max(0, e.t)), e.flash > 0 ? 1 : 0, f | (e.armor << 8),
      ];
    });
    const pr = this.projs
      .filter((p) => p.delay <= 0)
      .map((p) => [
        p.id, PROJ_KINDS.indexOf(p.kind), q(p.x), q(p.y), q(p.z), q(p.vx), q(p.vy), q(p.vz),
        p.owner ? idx.get(p.owner) ?? -1 : -1, p.ripe ? 1 : 0, p.sid,
      ]);
    const hz = this.hazards.map((h) => [
      h.id, HAZ_KINDS.indexOf(h.kind), q(h.x), q(h.z), q(h.r), h.level, q(h.life), Math.round(h.angle * 100), q(h.y),
    ]);
    const md: ModeData = {
      mode: this.modeId, obj: '', wave: this.wave, timer: Math.max(0, Math.ceil(this.phaseT)), shop: this.shopOpen,
      priceMul: this.priceMul, ready: [...this.ready], open: [...this.world.open], boss: null,
    };
    const boss = this.enemies.find((e) => e.id === this.bossId);
    if (boss) md.boss = { name: bossName(boss.type), hp: Math.max(0, boss.hp), max: boss.maxHp, armor: boss.armor };
    this.mode.fill(md);
    return { t: now, ph: this.phase, md, pl, en, pr, hz };
  }
}

function q(v: number) {
  return Math.round(v * 10);
}
function r2(v: number) {
  return Math.round(v * 100) / 100;
}
export function bossName(t: EnemyType) {
  return {
    elephant: 'ZOMBIE ELEPHANT', king: 'PENGUIN KING', armorRhino: 'ARMORED RHINO', alpha: 'HOWLER ALPHA',
    python: 'STRANGLER PYTHON', walrus: 'WALRUS WARLORD',
  }[t as string] ?? t.toUpperCase();
}
function favWeapon(p: Player) {
  let best = '',
    n = 0;
  for (const [w, c] of p.shots) if (c > n) [best, n] = [w, c];
  return best;
}
export { closestT } from './fire';
