// Feeding Frenzy: the endless round-based survival mode.
// Start in a small part of the map with Blasters; buy gates to open more of it; trader breaks between rounds;
// an elite every 5th round and the map's boss every 10th.
import { MAPS } from '../maps';
import { zoneAt } from '../maps/build';
import type { EnemyType, ModeData } from '../protocol';
import type { EntranceDef, MapDef, MapId } from '../world/types';
import { BaseMode } from './modebase';
import type { Sim } from './Sim';
import { ENEMY_DEF, type Enemy } from './types';

export const MAX_ALIVE = 24;
export const BREAK_TIME = 25;
const PLAYER_SCALE = [1, 1, 1.6, 2.2, 2.8];

export type RoundKind = 'normal' | 'elite' | 'boss';

export function roundKind(n: number): RoundKind {
  if (n % 10 === 0) return 'boss';
  if (n % 5 === 0) return 'elite';
  return 'normal';
}

/** How many animals a round sends (before the elite/boss). */
export function roundCount(n: number, players: number) {
  return Math.round((6 + 2.2 * n + 0.12 * n * n) * PLAYER_SCALE[Math.max(1, Math.min(4, players))]);
}

export function spawnInterval(n: number, players: number) {
  return Math.max(0.35, 2.2 - 0.09 * n) / (1 + 0.3 * (Math.max(1, players) - 1));
}

/** Health multiplier for round n (fodder penguins never scale, so they always pop). */
export function roundHpMul(n: number, type: EnemyType) {
  if (!ENEMY_DEF[type].roundHp) return 1;
  return 1 + 0.09 * Math.max(0, n - 5);
}

export const ELITES: EnemyType[] = ['king', 'armorRhino', 'alpha'];
export const MAP_BOSS: Record<MapId, EnemyType> = { promenade: 'elephant', glasshouse: 'python', polar: 'walrus' };

export function eliteFor(n: number): EnemyType {
  return ELITES[Math.floor((n - 5) / 10) % ELITES.length];
}

/** Species mix for round n: penguins only for rounds 1–2, then flamingos (3), hyenas (4), tortoises (6), howlers (7), rhinos (8). */
export function roundMix(n: number, count: number): [EnemyType, number][] {
  const w: [EnemyType, number, number][] = [
    ['penguin', Math.max(0.35, 1 - 0.05 * n), 1],
    ['flamingo', 0.25, 3],
    ['hyena', 0.2, 4],
    ['tortoise', 0.06, 6],
    ['howler', 0.06, 7],
    ['rhino', 0.1, 8],
  ];
  const live = w.filter(([, , from]) => n >= from);
  const total = live.reduce((a, [, x]) => a + x, 0);
  const out = new Map<EnemyType, number>();
  let used = 0;
  for (const [t, x, from] of live) {
    if (t === 'penguin') continue;
    let c = Math.floor((count * x) / total);
    if (n === from) c = Math.max(1, c); // the round a species is introduced, at least one shows up
    out.set(t, c);
    used += c;
  }
  out.set('penguin', Math.max(0, count - used));
  return [...out.entries()].filter(([, c]) => c > 0);
}

export class Survival extends BaseMode {
  def: MapDef;
  active = new Set<string>();
  kills = 0;
  event = '';
  queue: { type: EnemyType; hpMul: number; elite?: boolean }[] = [];
  spawnT = 0;
  interval = 1;
  bossQueued: EnemyType | null = null;
  best = 0;

  constructor(sim: Sim) {
    super(sim);
    this.def = MAPS[sim.mapId];
    // the parked Rescue Tram is a walk-through car in survival
    sim.world.setOpen('door', true);
  }

  get kind(): RoundKind {
    return roundKind(this.sim.wave);
  }

  start() {
    const s = this.sim;
    this.event = this.def.events.length ? this.def.events[Math.floor(s.rand() * this.def.events.length)] : '';
    this.best = s.records?.get(`survival:${s.mapId}`, s.startCount) ?? 0;
    this.computeZones();
    s.events.push({ e: 'banner', text: this.def.name.toUpperCase(), sub: this.def.tagline });
    this.countdown(5, () => this.startRound(1));
  }

  // ------------------------------------------------------------------ zones

  /** Zones reachable from the start through open gates; only these spawn animals. */
  computeZones() {
    const w = this.sim.world;
    const act = new Set([this.def.startZone]);
    let grew = true;
    while (grew) {
      grew = false;
      const join = (a: string, b: string) => {
        if (act.has(a) !== act.has(b)) {
          act.add(a);
          act.add(b);
          grew = true;
        }
      };
      for (const g of this.def.gates) if (w.isOpen(g.id)) join(g.a, g.b);
      for (const [a, b, g] of this.def.links) if (!g || w.isOpen(g)) join(a, b);
    }
    this.active = act;
  }

  onGate() {
    const before = this.active.size;
    this.computeZones();
    if (this.active.size > before) this.sim.events.push({ e: 'msg', text: 'New area open: animals can come from there too.' });
  }

  entrances(): EntranceDef[] {
    return this.def.entrances.filter((e) => this.active.has(e.zone));
  }

  pickEntrance(nearX?: number, nearZ?: number): EntranceDef | null {
    const s = this.sim;
    const ents = this.entrances();
    if (!ents.length) return null;
    if (nearX !== undefined && nearZ !== undefined) {
      let best = ents[0];
      let bd = Infinity;
      for (const e of ents) {
        const d = Math.hypot(e.x - nearX, e.z - nearZ);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      return best;
    }
    const ps = [...s.players.values()].filter((p) => p.st === 'alive' && p.connected);
    const weights = ents.map((e) => {
      if (!ps.length) return 1;
      const d = Math.min(...ps.map((p) => Math.hypot(p.x - e.x, p.z - e.z) + Math.abs(p.y - e.y) * 2));
      if (d < 7) return 0.05; // never pop out in someone's face
      return 1 / (1 + d / 18);
    });
    let r = s.rand() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ents.length; i++) {
      r -= weights[i];
      if (r <= 0) return ents[i];
    }
    return ents[ents.length - 1];
  }

  spawnAt(ent: EntranceDef, type: EnemyType, hpMul: number, elite = false) {
    const s = this.sim;
    const a = s.rand() * Math.PI * 2;
    const r = ENEMY_DEF[type].boss ? 0 : s.rand() * 1.2;
    const e = s.spawnEnemy(type, ent.x + Math.cos(a) * r, ent.z + Math.sin(a) * r, { hpMul, y: ent.y, elite, ent: ent.id });
    s.events.push({ e: 'emerge', ent: ent.id, id: e.id });
    return e;
  }

  // ------------------------------------------------------------------ rounds

  startRound(n: number) {
    const s = this.sim;
    s.wave = n;
    s.phase = 'wave';
    s.shopOpen = false;
    const players = this.n;
    const kind = roundKind(n);
    let count = roundCount(n, players);
    if (kind === 'elite') count = Math.round(count * 0.6);
    if (kind === 'boss') count = Math.round(count * 0.4);
    if (this.event === 'stampede' && n % 6 === 0) count = Math.round(count * 1.5);
    this.queue = [];
    for (const [type, c] of roundMix(n, count)) for (let i = 0; i < c; i++) this.queue.push({ type, hpMul: roundHpMul(n, type) });
    for (let i = this.queue.length - 1; i > 0; i--) {
      const j = Math.floor(s.rand() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
    this.interval = spawnInterval(n, players) * (this.event === 'stampede' && n % 6 === 0 ? 0.5 : 1);
    this.spawnT = 1.5;
    this.bossQueued = kind === 'boss' ? MAP_BOSS[s.mapId] : kind === 'elite' ? eliteFor(n) : null;
    const text = kind === 'boss' ? `ROUND ${n}: BOSS` : kind === 'elite' ? `ROUND ${n}: ELITE` : `ROUND ${n}`;
    s.events.push({ e: 'wave', n, text, kind });
    if (this.event === 'stampede' && n % 6 === 0) s.events.push({ e: 'banner', text: 'STAMPEDE!', sub: 'Something spooked the herd. Here they all come.' });
    if (this.event === 'feeding' && n % 4 === 0) {
      s.econ.doubleT = Math.max(s.econ.doubleT, 30);
      s.events.push({ e: 'banner', text: 'FEEDING TIME!', sub: 'The keepers left the buckets out: double Bucks for 30 s.' });
    }
  }

  spawnBoss(type: EnemyType) {
    const s = this.sim;
    const n = s.wave;
    const isBoss = !ENEMY_DEF[type].elite;
    const hpMul = isBoss ? 1 + 0.5 * (Math.floor(n / 10) - 1) : 1 + 0.35 * Math.floor((n - 5) / 10);
    const b = this.def.bossSpawn;
    const zone = zoneAt(this.def, b.x, b.z, b.y);
    let e: Enemy;
    if (isBoss && zone && this.active.has(zone)) {
      e = s.spawnEnemy(type, b.x, b.z, { hpMul, y: b.y, ent: 'boss' });
      s.events.push({ e: 'emerge', ent: 'boss', id: e.id });
    } else {
      // the farthest open entrance, so the team sees it coming
      const ps = [...s.players.values()].filter((p) => p.st === 'alive');
      const ents = this.entrances();
      let ent = ents[0];
      let bd = -1;
      for (const en of ents) {
        const d = ps.length ? Math.min(...ps.map((p) => Math.hypot(p.x - en.x, p.z - en.z))) : 0;
        if (d > bd) {
          bd = d;
          ent = en;
        }
      }
      if (!ent) return;
      e = this.spawnAt(ent, type, hpMul, true);
    }
    s.events.push({
      e: 'banner',
      text: isBoss ? `THE ${ENEMY_NAME_UP(type)}` : `ELITE: ${ENEMY_NAME_UP(type)}`,
      sub: BOSS_TIPS[type] ?? '',
    });
    s.events.push({ e: 'cue', id: e.id, k: isBoss ? 'boss' : 'elite' });
  }

  tick(dt: number) {
    const s = this.sim;
    if (this.tickTimers(dt)) {
      s.shopOpen = false;
      return;
    }
    if (s.phase !== 'wave') return;
    if (this.bossQueued && this.spawnT <= 0.5) {
      this.spawnBoss(this.bossQueued);
      this.bossQueued = null;
    }
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.queue.length && s.enemies.length < MAX_ALIVE) {
      this.spawnT = this.interval;
      const q = this.queue.shift()!;
      const ent = this.pickEntrance();
      if (ent) this.spawnAt(ent, q.type, q.hpMul, q.elite);
    }
    if (!this.queue.length && !this.bossQueued && s.enemies.length === 0) this.endRound();
  }

  endRound() {
    const s = this.sim;
    const n = s.wave;
    s.award(10 * n, `Round ${n} survived`);
    s.events.push({ e: 'banner', text: `ROUND ${n} SURVIVED`, sub: `Trader break: ${BREAK_TIME} s. Fruit Cart, kiosks and gates are open for business. Ready up to skip.` });
    this.intermission(BREAK_TIME, () => this.startRound(n + 1));
    s.shopOpen = false;
  }

  override remaining() {
    return this.sim.enemies.length + this.queue.length + (this.bossQueued ? 1 : 0);
  }

  reinforce(e: Enemy, n: number) {
    const s = this.sim;
    const ent = this.pickEntrance(e.x, e.z);
    const pool: EnemyType[] = s.wave >= 4 ? ['penguin', 'hyena', 'flamingo'] : ['penguin'];
    for (let i = 0; i < n; i++) {
      const type = pool[Math.floor(s.rand() * pool.length)];
      if (ent) this.spawnAt(ent, type, roundHpMul(s.wave, type));
      else s.spawnEnemy(type, e.x + Math.cos(i) * 5, e.z + Math.sin(i) * 5, { y: e.y, hpMul: roundHpMul(s.wave, type) });
    }
    s.events.push({ e: 'msg', text: `The howl was answered: reinforcements from the ${ent?.name ?? 'trees'}!` });
  }

  onKill() {
    this.kills++;
  }

  onWipe() {
    const s = this.sim;
    const n = s.startCount;
    const round = s.wave;
    const prev = this.best;
    const isBest = s.records?.submit(`survival:${s.mapId}`, n, round) ?? false;
    s.end(false, 'THE ZOO WINS', [
      `${this.def.name} · reached round ${round}`,
      `Team eliminations: ${this.kills}`,
      isBest ? 'A new best for this map!' : prev ? `Best on this map: round ${prev}` : 'First run on this map!',
    ], { label: `Best round · ${this.def.name} (${n}P)`, value: String(isBest ? round : Math.max(prev, round)), isBest });
  }

  fill(md: ModeData) {
    const s = this.sim;
    const left = this.remaining();
    const k = this.kind;
    if (s.phase === 'countdown') md.obj = `${this.def.name}: get ready!`;
    else if (s.phase === 'wave') md.obj = `Round ${s.wave}${k !== 'normal' ? (k === 'boss' ? ' · BOSS' : ' · ELITE') : ''} · ${left} left`;
    else if (s.phase === 'intermission') md.obj = `Trader break · Round ${s.wave + 1} in ${Math.ceil(s.phaseT)}s`;
    else md.obj = '';
    const e = s.econ;
    const nextKind = s.phase === 'intermission' ? roundKind(s.wave + 1) : k;
    md.sub = nextKind === 'boss' ? 'A boss is coming…' : nextKind === 'elite' ? 'An elite is coming…' : undefined;
    md.surv = {
      map: s.mapId, round: s.wave, left, paid: { ...e.paid }, power: e.power,
      crate: { spot: e.crate.spot, st: e.crate.st, w: e.crate.w && e.crate.st === 'offer' ? e.crate.w : null, who: e.crate.who, t: Math.max(0, Math.round(e.crate.t * 10) / 10) },
      press: { busy: e.press.busy, t: Math.max(0, Math.round(e.press.t * 10) / 10) },
      zones: [...this.active], secret: [...e.secret], doubleT: Math.max(0, Math.ceil(e.doubleT)), event: this.event, best: this.best,
      next: nextKind,
    };
  }

  debugSkip() {
    const s = this.sim;
    if (s.phase === 'wave') {
      this.queue = [];
      this.bossQueued = null;
      s.enemies.length = 0;
    } else s.phaseT = 0;
  }

  debug(cmd: string, arg: any) {
    const s = this.sim;
    if (cmd === 'round') {
      const n = Math.max(1, Math.floor(Number(arg) || 1));
      this.queue = [];
      this.bossQueued = null;
      s.enemies.length = 0;
      s.shopOpen = false;
      this.startRound(n);
    } else if (cmd === 'event') this.event = String(arg ?? '');
  }
}

function ENEMY_NAME_UP(t: EnemyType) {
  return {
    elephant: 'ZOMBIE ELEPHANT', king: 'PENGUIN KING', armorRhino: 'ARMORED RHINO', alpha: 'HOWLER ALPHA', python: 'STRANGLER PYTHON',
    walrus: 'WALRUS WARLORD',
  }[t as string] ?? t.toUpperCase();
}

const BOSS_TIPS: Partial<Record<EnemyType, string>> = {
  elephant: 'It rears up: JUMP the shockwave. Every third stomp leaves it dazed.',
  python: 'Hiss = lunge. Dodge it and its head is exposed. If it grabs a friend, shoot it to break the hold. Jump the tail sweep.',
  walrus: 'Bark = belly slide: make it hit a wall and it is stranded. Spikes rise where the tusks slam. Watch the marked ice when it dives.',
  king: 'Peels trip his royal slide. He summons penguins: keep moving.',
  armorRhino: 'Bait its charges into walls to knock its plates off.',
  alpha: 'When it rallies, hit it hard to silence (and stun) it.',
};

