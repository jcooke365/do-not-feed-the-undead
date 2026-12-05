// Room logic shared by the Socket.IO server (online rooms) and the in-browser LocalTransport (Play Solo).
import { BANDANAS, MAX_PLAYERS, MODES, SIM_DT, SUBSTEPS, type ModeId } from './constants';
import { MAP_IDS, type MapId } from './maps';
import type { C2S, GameResult, RoomInfo, S2C } from './protocol';
import { Sim, type Records } from './sim/Sim';

export type Out = <K extends keyof S2C>(to: string | null, type: K, data: S2C[K]) => void;

export interface RoomPlayer {
  id: string;
  token: string;
  name: string;
  bandana: number;
  connected: boolean;
  lastSeen: number;
}

export interface RoomOptions {
  debug?: boolean;
  records?: Records;
  now: () => number;
  /** seconds a disconnected chimp keeps its slot */
  holdSeconds?: number;
}

let idCounter = 0;
function rid(len: number) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export function cleanName(n: unknown) {
  const s = String(n ?? '').replace(/[^\p{L}\p{N} _.\-!?]/gu, '').trim().slice(0, 14);
  return s || 'Chimp';
}

export class RoomCore {
  players = new Map<string, RoomPlayer>();
  host = '';
  mode: ModeId = 'frenzy';
  map: MapId = 'promenade';
  phase: 'lobby' | 'game' = 'lobby';
  sim: Sim | null = null;
  result: GameResult | null = null;
  timeScale = 1;
  createdAt: number;
  private resultSent = false;

  constructor(public code: string, public solo: boolean, private out: Out, private opts: RoomOptions) {
    this.createdAt = opts.now();
  }

  get connectedCount() {
    let n = 0;
    for (const p of this.players.values()) if (p.connected) n++;
    return n;
  }

  info(): RoomInfo {
    return {
      code: this.code,
      solo: this.solo,
      host: this.host,
      mode: this.mode,
      map: this.map,
      phase: this.phase,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, bandana: p.bandana, connected: p.connected })),
      result: this.result,
    };
  }

  broadcastRoom() {
    this.out(null, 'room', this.info());
  }

  join(name: string, bandana: number): RoomPlayer | string {
    if (this.players.size >= MAX_PLAYERS) return 'That room is full (4 chimps max).';
    const p: RoomPlayer = {
      id: `p${++idCounter}${rid(3)}`,
      token: rid(20),
      name: cleanName(name),
      bandana: clampBandana(bandana),
      connected: true,
      lastSeen: this.opts.now(),
    };
    this.players.set(p.id, p);
    if (!this.host) this.host = p.id;
    if (this.sim && !this.sim.result) {
      this.sim.addPlayer(p.id, p.name, p.bandana);
    }
    this.broadcastRoom();
    return p;
  }

  resume(token: string): RoomPlayer | null {
    for (const p of this.players.values()) {
      if (p.token === token) {
        p.connected = true;
        p.lastSeen = this.opts.now();
        if (this.sim) {
          if (this.sim.players.has(p.id)) this.sim.setConnected(p.id, true);
          else if (!this.sim.result) this.sim.addPlayer(p.id, p.name, p.bandana);
        }
        if (!this.players.get(this.host)?.connected) this.host = p.id;
        this.broadcastRoom();
        return p;
      }
    }
    return null;
  }

  disconnect(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false;
    p.lastSeen = this.opts.now();
    this.sim?.setConnected(id, false);
    this.broadcastRoom();
  }

  remove(id: string) {
    if (!this.players.delete(id)) return;
    this.sim?.removePlayer(id);
    if (this.host === id) this.host = this.pickHost();
    this.broadcastRoom();
  }

  private pickHost() {
    for (const p of this.players.values()) if (p.connected) return p.id;
    return this.players.keys().next().value ?? '';
  }

  /** Drop players that have been gone too long. Returns true when the room is empty. */
  prune(): boolean {
    const now = this.opts.now();
    const hold = (this.opts.holdSeconds ?? 90) * 1000;
    for (const p of [...this.players.values()]) {
      if (!p.connected && now - p.lastSeen > hold) this.remove(p.id);
    }
    // hand the host role over if the host has been away for a while
    const h = this.players.get(this.host);
    if (h && !h.connected && now - h.lastSeen > 15000) {
      const n = this.pickHost();
      if (n !== this.host && this.players.get(n)?.connected) {
        this.host = n;
        this.broadcastRoom();
      }
    }
    return this.players.size === 0;
  }

  private startGame() {
    const sim = new Sim({ mode: this.mode, map: this.map, debug: this.opts.debug, records: this.opts.records });
    sim.hostId = this.host;
    for (const p of this.players.values()) {
      sim.addPlayer(p.id, p.name, p.bandana);
      if (!p.connected) sim.setConnected(p.id, false);
    }
    sim.begin();
    this.sim = sim;
    this.result = null;
    this.resultSent = false;
    this.phase = 'game';
    this.timeScale = 1;
    this.broadcastRoom();
    this.out(null, 'snap', sim.snapshot(this.opts.now()));
  }

  handle<K extends keyof C2S>(id: string, type: K, raw: C2S[K]) {
    const p = this.players.get(id);
    if (!p) return;
    p.lastSeen = this.opts.now();
    const data = (raw ?? {}) as any;
    const isHost = id === this.host;
    const sim = this.sim;
    switch (type) {
      case 'profile':
        p.name = cleanName(data.name);
        p.bandana = clampBandana(data.bandana);
        if (sim?.players.get(id)) {
          sim.players.get(id)!.bandana = p.bandana;
          sim.players.get(id)!.name = p.name;
        }
        this.broadcastRoom();
        break;
      case 'mode':
        if (isHost && (this.phase === 'lobby' || this.result) && data.mode in MODES) {
          this.mode = data.mode;
          this.broadcastRoom();
        }
        break;
      case 'map':
        if (isHost && (this.phase === 'lobby' || this.result) && (MAP_IDS as string[]).includes(data.map)) {
          this.map = data.map;
          this.broadcastRoom();
        }
        break;
      case 'start':
        if (isHost && this.phase === 'lobby') this.startGame();
        break;
      case 'replay':
        if (isHost && this.phase === 'game' && this.result) this.startGame();
        break;
      case 'lobby':
        if (isHost && this.phase === 'game' && this.result) {
          this.phase = 'lobby';
          this.sim = null;
          this.result = null;
          this.broadcastRoom();
        }
        break;
      case 'leave':
        this.remove(id);
        break;
      case 'input':
        sim?.input(id, data);
        break;
      case 'fire':
        sim?.fire(id, data);
        break;
      case 'reload':
        sim?.reload(id);
        break;
      case 'swap':
        sim?.swap(id, Number(data.s));
        break;
      case 'buy': {
        const err = sim?.buy(id, String(data.item));
        if (err) this.out(id, 'err', { msg: err });
        break;
      }
      case 'use': {
        const err = sim?.use(id, String(data.id));
        if (err) this.out(id, 'err', { msg: err });
        break;
      }
      case 'vote':
        sim?.vote(id, Number(data.enc));
        break;
      case 'ready':
        sim?.setReady(id);
        break;
      case 'debug':
        if (!this.opts.debug) return;
        if (data.cmd === 'ts') this.timeScale = Math.max(0.1, Math.min(8, Number(data.arg) || 1));
        else sim?.debugCmd(id, String(data.cmd), data.arg);
        break;
    }
  }

  /** One network tick (1 / TICK_HZ seconds). */
  tick() {
    const sim = this.sim;
    if (!sim || this.phase !== 'game') return;
    if (this.connectedCount === 0) return; // everybody switched apps: pause
    if (!sim.result) {
      const steps = Math.max(1, Math.round(SUBSTEPS * this.timeScale));
      for (let i = 0; i < steps; i++) sim.step(SIM_DT);
    }
    if (sim.events.length) {
      this.out(null, 'ev', sim.events);
      sim.events = [];
    }
    this.out(null, 'snap', sim.snapshot(this.opts.now()));
    if (sim.result && !this.resultSent) {
      this.resultSent = true;
      this.result = sim.result;
      this.out(null, 'ended', sim.result);
      this.broadcastRoom();
    }
  }
}

function clampBandana(b: unknown) {
  const n = Math.floor(Number(b));
  return n >= 0 && n < BANDANAS.length ? n : 0;
}

export function makeRoomCode(taken: (c: string) => boolean) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
    if (!taken(c)) return c;
  }
}
