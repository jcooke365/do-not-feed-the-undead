// The classic game modes (Last Tram Out, Zoo Blackout, Boss Rush) plus the factory.
// Feeding Frenzy, the flagship survival mode, lives in survival.ts.
import { scaleCount, type ModeId } from '../constants';
import { ARENAS, BATTERY_SPOTS, GENERATORS, TRAM_ZONE, spawnPoint } from '../map';
import type { EnemyType, ModeData } from '../protocol';
import { BaseMode, type Mode } from './modebase';
import type { Enemy, Player, Sim } from './Sim';
import { Survival } from './survival';

export type { Mode } from './modebase';

export function createMode(id: ModeId, sim: Sim): Mode {
  switch (id) {
    case 'tram':
      return new LastTramOut(sim);
    case 'frenzy':
      return new Survival(sim);
    case 'blackout':
      return new ZooBlackout(sim);
    case 'rush':
      return new BossRush(sim);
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
        s.world.setOpen('door', true);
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

// ======================================================================= 3. Zoo Blackout

class ZooBlackout extends BaseMode {
  light = 300;
  gens = [false, false, false];
  batteries: { id: number; x: number; z: number; carrier: string | null; used: boolean; touched: boolean }[] = [];
  deadT = new Map<string, number>();

  start() {
    const s = this.sim;
    for (const g of ['g0', 'g1', 'g2']) s.world.setOpen(g, false);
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
            s.world.setOpen(g.gate, true);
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

export { LastTramOut, ZooBlackout, BossRush, spawnPoint };
