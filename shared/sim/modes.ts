// The four game modes. Each mode drives phases, spawning and objectives on top of the core Sim.
import { scaleCount } from '../constants';
import {
  ARENAS, BATTERY_SPOTS, ENCLOSURES, GENERATORS, SPAWNS, TRAM_ZONE, pointBlocked, spawnPoint,
} from '../map';
import type { EnemyType, ModeData } from '../protocol';
import type { Enemy, Player, Sim } from './Sim';
import type { ModeId } from '../constants';

export interface Mode {
  start(): void;
  tick(dt: number): void;
  fill(md: ModeData): void;
  onWipe(): void;
  onKill?(e: Enemy, by: string): void;
  placePlayer?(p: Player, i: number): void;
  dropBattery?(p: Player): void;
  debugSkip?(): void;
  debug?(cmd: string, arg: any, id: string): void;
}

export function createMode(id: ModeId, sim: Sim): Mode {
  switch (id) {
    case 'tram':
      return new LastTramOut(sim);
    case 'frenzy':
      return new FeedingFrenzy(sim);
    case 'blackout':
      return new ZooBlackout(sim);
    case 'rush':
      return new BossRush(sim);
  }
}

/** Queued spawner: feeds enemies in from spawn points, staying under a cap. */
class Spawner {
  queue: { type: EnemyType; hpMul: number }[] = [];
  t = 0;
  interval = 1;
  points: [number, number][] = SPAWNS;
  constructor(private sim: Sim) {}
  add(type: EnemyType, n: number, hpMul = 1) {
    for (let i = 0; i < n; i++) this.queue.push({ type, hpMul });
  }
  shuffle() {
    const q = this.queue;
    for (let i = q.length - 1; i > 0; i--) {
      const j = Math.floor(this.sim.rand() * (i + 1));
      [q[i], q[j]] = [q[j], q[i]];
    }
  }
  tick(dt: number, cap: number) {
    this.t -= dt;
    if (this.t > 0 || !this.queue.length || this.sim.enemies.length >= cap) return;
    this.t = this.interval;
    const next = this.queue.shift()!;
    const [x, z] = this.pickPoint();
    this.sim.spawnEnemy(next.type, x, z, { hpMul: next.hpMul });
  }
  pickPoint(): [number, number] {
    const ps = [...this.sim.players.values()].filter((p) => p.st === 'alive');
    const far = this.points.filter(([x, z]) => ps.every((p) => Math.hypot(p.x - x, p.z - z) > 16));
    const list = far.length ? far : this.points;
    const [x, z] = list[Math.floor(this.sim.rand() * list.length)];
    return [x + (this.sim.rand() - 0.5) * 3, z + (this.sim.rand() - 0.5) * 3];
  }
  get empty() {
    return this.queue.length === 0;
  }
}

abstract class BaseMode implements Mode {
  spawner: Spawner;
  next: (() => void) | null = null;
  constructor(protected sim: Sim) {
    this.spawner = new Spawner(sim);
  }
  abstract start(): void;
  abstract tick(dt: number): void;
  abstract fill(md: ModeData): void;
  abstract onWipe(): void;

  get n() {
    return this.sim.playerCount;
  }
  cap() {
    return Math.round(14 + 8 * (this.n - 1));
  }
  countdown(sec: number, then: () => void) {
    this.sim.phase = 'countdown';
    this.sim.phaseT = sec;
    this.next = then;
  }
  intermission(sec: number, then: () => void) {
    const s = this.sim;
    s.phase = 'intermission';
    s.phaseT = sec;
    s.shopOpen = true;
    s.ready.clear();
    s.restoreTeam();
    this.next = then;
  }
  /** Handles countdown + intermission timers. Returns true if the phase is a timer phase. */
  tickTimers(dt: number) {
    const s = this.sim;
    if (s.phase !== 'countdown' && s.phase !== 'intermission') return false;
    s.phaseT -= dt;
    if (s.phase === 'intermission') {
      const active = [...s.players.values()].filter((p) => p.connected);
      if (active.length && active.every((p) => s.ready.has(p.id)) && s.phaseT > 3) s.phaseT = 3;
    }
    if (s.phaseT <= 0) {
      s.shopOpen = false;
      const f = this.next;
      this.next = null;
      f?.();
    }
    return true;
  }
  remaining() {
    return this.sim.enemies.length + this.spawner.queue.length;
  }
  clearEnemies() {
    this.sim.enemies.length = 0;
    this.spawner.queue.length = 0;
  }
}

// ======================================================================= 1. Last Tram Out

const TRAM_WAVES: [EnemyType, number][][] = [
  [['penguin', 8]],
  [['penguin', 10], ['flamingo', 4]],
  [['penguin', 10], ['flamingo', 6], ['rhino', 2]],
  [['penguin', 12], ['flamingo', 7], ['rhino', 3]],
  [['penguin', 14], ['flamingo', 8], ['rhino', 5]],
];

class LastTramOut extends BaseMode {
  tramSt: 'away' | 'arriving' | 'open' | 'gone' = 'away';
  tramT = 0;
  countdownT = 60;
  aboard = new Set<string>();

  start() {
    this.countdown(3, () => this.startWave(1));
  }
  startWave(n: number) {
    const s = this.sim;
    s.wave = n;
    s.phase = 'wave';
    for (const [type, count] of TRAM_WAVES[n - 1]) this.spawner.add(type, Math.round(count * scaleCount(this.n)));
    this.spawner.shuffle();
    this.spawner.interval = Math.max(0.35, 1.2 - n * 0.12) / scaleCount(this.n);
    s.events.push({ e: 'wave', n, text: `WAVE ${n} / 5` });
  }
  startBoss() {
    const s = this.sim;
    s.phase = 'boss';
    s.wave = 6;
    s.spawnEnemy('elephant', 0, -36);
    s.events.push({ e: 'banner', text: 'THE ZOMBIE ELEPHANT', sub: 'Watch it rear up, then JUMP the shockwave!' });
  }
  startTram() {
    const s = this.sim;
    s.phase = 'tram';
    this.tramSt = 'arriving';
    this.tramT = 5;
    s.events.push({ e: 'banner', text: 'THE LAST TRAM IS COMING', sub: 'Head to the Rescue Tram station!' });
  }
  tick(dt: number) {
    const s = this.sim;
    if (this.tickTimers(dt)) return;
    if (s.phase === 'wave') {
      this.spawner.tick(dt, this.cap());
      if (this.remaining() === 0) {
        s.award(50, `Wave ${s.wave} cleared`);
        if (s.wave < 5) this.intermission(20, () => this.startWave(s.wave + 1));
        else this.intermission(25, () => this.startBoss());
      }
    } else if (s.phase === 'boss') {
      // a light trickle of penguins keeps the fight busy
      if (this.spawner.empty && s.enemies.length < 4 + this.n * 2) {
        this.spawner.add('penguin', 1);
        this.spawner.interval = 5;
      }
      this.spawner.tick(dt, this.cap());
    } else if (s.phase === 'tram') {
      this.tickTram(dt);
    }
  }
  tickTram(dt: number) {
    const s = this.sim;
    if (this.spawner.empty) {
      this.spawner.add(s.rand() < 0.6 ? 'penguin' : 'flamingo', 1);
      this.spawner.interval = 2.5 / scaleCount(this.n);
    }
    this.spawner.tick(dt, this.cap());
    if (this.tramSt === 'arriving') {
      this.tramT -= dt;
      if (this.tramT <= 0) {
        this.tramSt = 'open';
        s.open.add('door');
        s.events.push({ e: 'banner', text: 'DOORS OPEN!', sub: 'Get every surviving chimp aboard!' });
      }
      return;
    }
    if (this.tramSt !== 'open') return;
    this.countdownT -= dt;
    this.aboard.clear();
    for (const p of s.players.values()) {
      const inside = p.st === 'alive' && p.x > TRAM_ZONE.minX && p.x < TRAM_ZONE.maxX && p.z > TRAM_ZONE.minZ && p.z < TRAM_ZONE.maxZ;
      p.aboard = inside;
      if (inside) this.aboard.add(p.id);
    }
    const survivors = [...s.players.values()].filter((p) => p.st !== 'dead' && p.connected);
    const allAboard = survivors.length > 0 && survivors.every((p) => this.aboard.has(p.id));
    if (allAboard) {
      this.tramSt = 'gone';
      const lost = [...s.players.values()].filter((p) => !this.aboard.has(p.id));
      s.end(true, 'ALL ABOARD! 🚋', [
        'The last tram pulls out of the zoo with every surviving chimp.',
        lost.length ? `Lost along the way: ${lost.map((p) => p.name).join(', ')}` : 'Nobody left behind!',
      ], undefined, new Set(this.aboard));
    } else if (this.countdownT <= 0) {
      this.tramSt = 'gone';
      const left = [...s.players.values()].filter((p) => !this.aboard.has(p.id));
      if (this.aboard.size) {
        s.end(true, 'THE TRAM LEFT', [
          `${this.aboard.size} chimp${this.aboard.size > 1 ? 's' : ''} escaped.`,
          `Left behind: ${left.map((p) => p.name).join(', ')}`,
        ], undefined, new Set(this.aboard));
      } else s.end(false, 'MISSED THE LAST TRAM', ['Nobody made it aboard. The zoo is theirs now.'], undefined, new Set());
    }
  }
  onWipe() {
    const s = this.sim;
    s.end(false, 'OVERRUN!', [
      s.phase === 'tram' ? 'So close... the tram was right there.' : `The animals got you on ${s.wave > 5 ? 'the boss fight' : `wave ${s.wave}`}.`,
    ]);
  }
  onKill(e: Enemy) {
    if (e.type === 'elephant' && this.sim.phase === 'boss') {
      this.clearEnemies();
      this.sim.restoreTeam();
      this.startTram();
    }
  }
  fill(md: ModeData) {
    const s = this.sim;
    const left = this.remaining();
    if (s.phase === 'countdown') md.obj = 'Get ready! Protect each other.';
    else if (s.phase === 'wave') md.obj = `Wave ${s.wave}/5 · ${left} animal${left === 1 ? '' : 's'} left`;
    else if (s.phase === 'intermission') md.obj = s.wave >= 5 ? 'Fruit cart open! The ZOMBIE ELEPHANT is coming…' : `Fruit cart open! Wave ${s.wave + 1} in ${Math.ceil(s.phaseT)}s`;
    else if (s.phase === 'boss') md.obj = 'Defeat the Zombie Elephant! Jump its shockwaves.';
    else if (s.phase === 'tram') {
      md.obj = this.tramSt === 'arriving' ? 'The last tram is arriving at the Rescue Tram station!' : `All aboard! Tram leaves in ${Math.ceil(this.countdownT)}s`;
    }
    md.tram = { st: this.tramSt, aboard: [...this.aboard], countdown: Math.ceil(this.countdownT) };
  }
  debugSkip() {
    const s = this.sim;
    if (s.phase === 'wave') this.clearEnemies();
    else if (s.phase === 'intermission' || s.phase === 'countdown') s.phaseT = 0;
    else if (s.phase === 'boss') {
      const b = s.enemies.find((e) => e.id === s.bossId);
      if (b) s.killEnemy(b, [...s.players.keys()][0]);
    } else if (s.phase === 'tram') {
      if (this.tramSt === 'arriving') this.tramT = 0;
    }
  }
  debug(cmd: string, arg: any) {
    const s = this.sim;
    if (cmd === 'toBoss') {
      this.clearEnemies();
      s.wave = 5;
      this.startBoss();
    } else if (cmd === 'toTram') {
      this.clearEnemies();
      this.startTram();
      this.tramT = 0.1;
    } else if (cmd === 'board') {
      for (const p of s.players.values()) if (p.st === 'alive' && (!arg?.id || arg.id === p.id)) s.teleport(p, 36 + Math.random() * 10, 58);
    } else if (cmd === 'tramTime') this.countdownT = Number(arg) || 1;
  }
}

// ======================================================================= 2. Feeding Frenzy

const TWISTS = [
  { name: 'Penguin Stampede', desc: 'A huge waddle of penguins incoming!' },
  { name: 'Fruit-Cart Sale', desc: 'Everything at the fruit cart is half price!' },
  { name: 'Flamingo Fog', desc: 'Pink fog rolls in… listen for the hiss.' },
  { name: 'Rhino Rush', desc: 'A crash of rhinos. Lure them into walls!' },
  { name: 'Banana Rain', desc: 'Double Banana Bucks this wave!' },
];

class FeedingFrenzy extends BaseMode {
  enc = 0;
  votes = new Map<string, number>();
  kills = 0;
  completed = 0;
  twist = '';
  twistIdx = 0;

  start() {
    this.sim.events.push({ e: 'banner', text: 'FEEDING FRENZY', sub: 'Vote for an enclosure to defend!' });
    this.intermission(15, () => this.startWave(1));
  }
  pickEnclosure() {
    const tally = new Map<number, number>();
    for (const v of this.votes.values()) tally.set(v, (tally.get(v) ?? 0) + 1);
    if (!tally.size) return;
    const top = Math.max(...tally.values());
    const best = [...tally.entries()].filter(([, c]) => c === top).map(([e]) => e);
    const hostVote = this.sim.hostId ? this.votes.get(this.sim.hostId) : undefined;
    if (best.length > 1 && hostVote !== undefined && best.includes(hostVote)) this.enc = hostVote;
    else if (!best.includes(this.enc)) this.enc = best[0];
  }
  spawnRing() {
    const e = ENCLOSURES[this.enc];
    const pts: [number, number][] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const r of [28, 22, 34]) {
        const x = e.x + Math.cos(a) * r,
          z = e.z + Math.sin(a) * r;
        if (Math.abs(x) < 66 && Math.abs(z) < 66 && !pointBlocked(x, z, 0.5, this.sim.open)) {
          pts.push([x, z]);
          break;
        }
      }
    }
    this.spawner.points = pts.length ? pts : SPAWNS;
  }
  startWave(n: number) {
    const s = this.sim;
    this.pickEnclosure();
    this.spawnRing();
    s.wave = n;
    s.phase = 'wave';
    s.priceMul = 1;
    s.bucksMul = 1;
    this.twist = '';
    const sc = scaleCount(this.n);
    const hpMul = 1 + 0.07 * (n - 1);
    let pen = 6 + 2 * n,
      fla = Math.floor((n - 1) * 1.5),
      rhi = Math.max(0, Math.floor((n - 2) / 2));
    this.spawner.interval = Math.max(0.3, 1.1 - n * 0.05) / sc;
    if (n % 3 === 0) {
      const t = TWISTS[this.twistIdx++ % TWISTS.length];
      this.twist = t.name;
      s.events.push({ e: 'banner', text: `TWIST: ${t.name.toUpperCase()}`, sub: t.desc });
      if (t.name === 'Penguin Stampede') {
        pen += 14;
        this.spawner.interval = 0.25;
      } else if (t.name === 'Fruit-Cart Sale') {
        s.priceMul = 0.5;
      } else if (t.name === 'Flamingo Fog') {
        fla += 6;
      } else if (t.name === 'Rhino Rush') {
        rhi += 4;
        pen = Math.round(pen / 2);
      } else if (t.name === 'Banana Rain') s.bucksMul = 2;
    } else s.events.push({ e: 'wave', n, text: `WAVE ${n}` });
    this.spawner.add('penguin', Math.round(pen * sc), hpMul);
    this.spawner.add('flamingo', Math.round(fla * sc), hpMul);
    this.spawner.add('rhino', Math.round(rhi * sc), hpMul);
    if (this.twist !== 'Penguin Stampede') this.spawner.shuffle();
  }
  tick(dt: number) {
    const s = this.sim;
    // the sale keeps the cart open during the wave too
    if (s.phase === 'wave') s.shopOpen = this.twist === 'Fruit-Cart Sale';
    if (this.tickTimers(dt)) return;
    if (s.phase !== 'wave') return;
    this.spawner.tick(dt, this.cap() + 4);
    if (this.remaining() === 0) {
      this.completed = s.wave;
      s.award(50, `Wave ${s.wave} survived`);
      const e = ENCLOSURES[this.enc];
      const holders = [...s.players.values()].filter((p) => p.st === 'alive' && Math.hypot(p.x - e.x, p.z - e.z) < e.r + 4);
      if (holders.length) s.award(25, `Held the ${e.name}`);
      const keepSale = this.twist === 'Fruit-Cart Sale';
      this.intermission(18, () => this.startWave(s.wave + 1));
      if (keepSale) s.priceMul = 0.5;
      else s.priceMul = 1;
      s.bucksMul = 1;
    }
  }
  score() {
    return this.completed * 1000 + this.kills * 10;
  }
  onKill() {
    this.kills++;
  }
  onWipe() {
    const s = this.sim;
    const score = this.score();
    const n = s.startCount;
    const prev = s.records?.get('frenzy', n) ?? null;
    const best = s.records?.submit('frenzy', n, score) ?? false;
    s.end(false, 'THE FRENZY IS OVER', [
      `Waves survived: ${this.completed}`,
      `Team eliminations: ${this.kills}`,
      `Score: ${score.toLocaleString('en-US')}`,
    ], { label: `Best score (${n}P)`, value: (best ? score : prev ?? score).toLocaleString('en-US'), isBest: best });
  }
  fill(md: ModeData) {
    const s = this.sim;
    const e = ENCLOSURES[this.enc];
    if (s.phase === 'intermission') md.obj = `Vote where to defend! Wave ${s.wave + 1} in ${Math.ceil(s.phaseT)}s`;
    else if (s.phase === 'wave') md.obj = `Wave ${s.wave} · Defend the ${e.name} · ${this.remaining()} left`;
    else md.obj = 'Get ready!';
    md.sub = `Score ${this.score().toLocaleString('en-US')}`;
    const votes: Record<string, number> = {};
    for (const [k, v] of this.votes) votes[k] = v;
    md.frenzy = { enc: this.enc, votes, score: this.score(), kills: this.kills, twist: this.twist, nextTwist: 3 - (s.wave % 3) };
  }
  vote(id: string, enc: number) {
    if (enc >= 0 && enc < ENCLOSURES.length) this.votes.set(id, enc);
  }
  debugSkip() {
    const s = this.sim;
    if (s.phase === 'wave') this.clearEnemies();
    else s.phaseT = 0;
  }
}

// ======================================================================= 3. Zoo Blackout

class ZooBlackout extends BaseMode {
  light = 300;
  gens = [false, false, false];
  batteries: { id: number; x: number; z: number; carrier: string | null; used: boolean; touched: boolean }[] = [];
  deadT = new Map<string, number>();

  start() {
    const s = this.sim;
    s.open.delete('g0');
    s.open.delete('g1');
    s.open.delete('g2');
    const spots = [...BATTERY_SPOTS];
    for (let i = spots.length - 1; i > 0; i--) {
      const j = Math.floor(s.rand() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    this.batteries = spots.slice(0, 5).map(([x, z], i) => ({ id: i, x, z, carrier: null, used: false, touched: false }));
    this.spawner.interval = 3;
    this.countdown(3, () => {
      s.phase = 'mission';
      s.events.push({ e: 'banner', text: 'ZOO BLACKOUT', sub: 'Find batteries 🔋 and carry them to the generators ⚡' });
    });
  }
  done() {
    return this.gens.filter(Boolean).length;
  }
  tick(dt: number) {
    const s = this.sim;
    if (this.tickTimers(dt)) return;
    if (s.phase !== 'mission') return;
    this.light -= dt;
    if (this.light <= 0) {
      s.end(false, 'LIGHTS OUT', [`The emergency lights died with ${this.done()}/3 generators running.`]);
      return;
    }
    // continuous spawns
    if (this.spawner.empty) {
      const r = s.rand();
      const rhinoChance = this.done() >= 1 ? 0.25 : 0.12;
      this.spawner.add(r < rhinoChance ? 'rhino' : r < 0.45 ? 'flamingo' : 'penguin', 1);
      this.spawner.interval = Math.max(0.9, 3.2 - this.done() * 0.4 - s.time / 150) / scaleCount(this.n);
    }
    this.spawner.tick(dt, Math.round(8 + 4 * this.n + 3 * this.done()));

    // batteries
    for (const b of this.batteries) {
      if (b.used) continue;
      if (b.carrier) {
        const p = s.players.get(b.carrier);
        if (!p || p.st !== 'alive' || !p.connected) {
          b.carrier = null;
          if (p) p.carrying = -1;
          continue;
        }
        b.x = p.x;
        b.z = p.z;
        GENERATORS.forEach((g, i) => {
          if (this.gens[i] || b.used) return;
          if (Math.hypot(p.x - g.x, p.z - g.z) < 2.8) {
            this.gens[i] = true;
            b.used = true;
            b.carrier = null;
            p.carrying = -1;
            s.open.add(g.gate);
            this.light += 45;
            s.award(100, `${g.area} generator restored`);
            s.events.push({ e: 'gen', i, by: p.id });
            s.events.push({ e: 'banner', text: `${g.area.toUpperCase()} POWERED ⚡`, sub: 'Lights on, shortcut open! +45s emergency power' });
          }
        });
      } else {
        for (const p of s.players.values()) {
          if (p.st !== 'alive' || p.carrying >= 0 || !p.connected) continue;
          if (Math.hypot(p.x - b.x, p.z - b.z) < 1.8) {
            b.carrier = p.id;
            p.carrying = b.id;
            s.events.push({ e: 'pick', id: p.id, bat: b.id });
            if (!b.touched) {
              b.touched = true;
              s.award(25, 'Battery found');
            }
            break;
          }
        }
      }
    }
    if (this.done() === 3) {
      s.end(true, 'POWER RESTORED! ⚡', [
        'All three generators are humming. The zoo lights blaze on!',
        `Emergency power to spare: ${Math.floor(this.light)}s`,
      ]);
      return;
    }
    // eliminated chimps come back after 15 s while a teammate is standing
    for (const p of s.players.values()) {
      if (p.st !== 'dead') {
        this.deadT.delete(p.id);
        continue;
      }
      const t = (this.deadT.get(p.id) ?? 15) - dt;
      this.deadT.set(p.id, t);
      if (t <= 0 && [...s.players.values()].some((q) => q.st === 'alive')) s.respawnPlayer(p);
    }
  }
  dropBattery(p: Player) {
    const b = this.batteries.find((b) => b.carrier === p.id);
    if (b) {
      b.carrier = null;
      b.x = p.x;
      b.z = p.z;
    }
  }
  onWipe() {
    this.sim.end(false, 'LOST IN THE DARK', [`Generators restored: ${this.done()}/3`]);
  }
  fill(md: ModeData) {
    const s = this.sim;
    const m = Math.floor(this.light / 60),
      sec = Math.floor(this.light % 60);
    md.obj = s.phase === 'countdown' ? 'The power is out…' : `Generators ${this.done()}/3 · Emergency lights ${m}:${String(sec).padStart(2, '0')}`;
    md.sub = 'Visit the fruit cart at the fountain to shop';
    md.timer = Math.ceil(this.light);
    md.blackout = {
      gens: [...this.gens],
      batteries: this.batteries.filter((b) => !b.used).map((b) => ({ id: b.id, x: Math.round(b.x * 10) / 10, z: Math.round(b.z * 10) / 10, carrier: b.carrier })),
      light: Math.ceil(this.light),
    };
  }
  debugSkip() {
    const s = this.sim;
    if (s.phase === 'countdown') {
      s.phaseT = 0;
      return;
    }
    const i = this.gens.indexOf(false);
    const p = [...s.players.values()].find((q) => q.st === 'alive');
    const b = this.batteries.find((b) => !b.used);
    if (i < 0 || !p || !b) return;
    if (p.carrying >= 0) this.dropBattery(p);
    p.carrying = -1;
    b.carrier = p.id;
    p.carrying = b.id;
    s.teleport(p, GENERATORS[i].x + 1.5, GENERATORS[i].z);
  }
  debug(cmd: string, arg: any) {
    if (cmd === 'light') this.light = Number(arg) || 2;
  }
}

// ======================================================================= 4. Boss Rush

const RUSH: { type: EnemyType; arena: keyof typeof ARENAS; name: string; sub: string }[] = [
  { type: 'king', arena: 'king', name: 'THE PENGUIN KING', sub: 'Peels trip his royal slide. His armor drops while he is stunned.' },
  { type: 'armorRhino', arena: 'rhino', name: 'THE ARMORED RHINO', sub: 'Make it charge into the walls to knock its plates off!' },
  { type: 'elephant', arena: 'elephant', name: 'THE ZOMBIE ELEPHANT', sub: 'Rears up on both feet. JUMP the shockwave!' },
];

class BossRush extends BaseMode {
  stage = 0;
  fightTime = 0;
  best: number | null = null;

  start() {
    this.best = this.sim.records?.get('rush', this.sim.players.size) ?? null;
    this.teleportAll(0);
    this.countdown(3, () => this.startFight(0));
  }
  arenaSpawn(stage: number, i: number) {
    const a = ARENAS[RUSH[stage].arena];
    return { x: a.x + (i - 1.5) * 2.5, z: a.z + a.r - 5 };
  }
  placePlayer(p: Player, i: number) {
    const sp = this.arenaSpawn(this.stage, i);
    p.x = sp.x;
    p.z = sp.z;
    p.yaw = 0;
  }
  teleportAll(stage: number) {
    let i = 0;
    for (const p of this.sim.players.values()) {
      const sp = this.arenaSpawn(stage, i++);
      this.sim.teleport(p, sp.x, sp.z, 0);
    }
  }
  startFight(stage: number) {
    const s = this.sim;
    this.stage = stage;
    s.wave = stage + 1;
    s.phase = 'boss';
    const r = RUSH[stage];
    const a = ARENAS[r.arena];
    s.spawnEnemy(r.type, a.x, a.z - a.r * 0.45);
    s.events.push({ e: 'banner', text: r.name, sub: r.sub });
  }
  tick(dt: number) {
    const s = this.sim;
    if (this.tickTimers(dt)) return;
    if (s.phase === 'boss') this.fightTime += dt;
  }
  onKill(e: Enemy) {
    const s = this.sim;
    if (s.phase !== 'boss' || e.type !== RUSH[this.stage].type) return;
    this.clearEnemies();
    if (this.stage < RUSH.length - 1) {
      s.award(60, 'Boss bounty');
      const nextStage = this.stage + 1;
      this.intermission(25, () => {
        this.teleportAll(nextStage);
        this.stage = nextStage;
        this.countdown(3, () => this.startFight(nextStage));
      });
    } else {
      const ms = Math.round(this.fightTime * 1000);
      const n = s.startCount;
      const isBest = s.records?.submit('rush', n, ms) ?? false;
      const best = isBest ? ms : this.best ?? ms;
      s.end(true, 'BOSS RUSH CLEARED! 👑', [
        `Clear time: ${fmtTime(ms)}`,
        'Penguin King ✓  Armored Rhino ✓  Zombie Elephant ✓',
      ], { label: `Fastest clear (${n}P)`, value: fmtTime(best), isBest });
    }
  }
  onWipe() {
    this.sim.end(false, 'ROYALLY DEFEATED', [`Fell to ${RUSH[this.stage].name.toLowerCase().replace(/^the /, 'the ')} after ${fmtTime(this.fightTime * 1000)}.`]);
  }
  fill(md: ModeData) {
    const s = this.sim;
    const r = RUSH[this.stage];
    if (s.phase === 'boss') md.obj = `Boss ${this.stage + 1}/3 · ${r.name}`;
    else if (s.phase === 'intermission') md.obj = `Fruit cart open! Next: ${RUSH[this.stage + 1]?.name ?? ''} in ${Math.ceil(s.phaseT)}s`;
    else md.obj = `Get ready: ${r.name}`;
    md.sub = `Clear time ${fmtTime(this.fightTime * 1000)}`;
    md.rush = { stage: this.stage, time: Math.round(this.fightTime * 10) / 10, best: this.best, boss: r.name };
  }
  debugSkip() {
    const s = this.sim;
    if (s.phase === 'boss') {
      const b = s.enemies.find((e) => e.id === s.bossId);
      if (b) s.killEnemy(b, [...s.players.keys()][0]);
    } else s.phaseT = 0;
  }
}

export function fmtTime(ms: number) {
  const t = Math.max(0, ms) / 1000;
  const m = Math.floor(t / 60);
  const sec = t - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}

export { LastTramOut, FeedingFrenzy, ZooBlackout, BossRush, spawnPoint };
