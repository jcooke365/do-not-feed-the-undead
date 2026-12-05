// Shared mode plumbing: the Mode interface, a queued spawner and the countdown/intermission timers.
import { SPAWNS } from '../map';
import type { EnemyType, ModeData } from '../protocol';
import type { Sim } from './Sim';
import type { Enemy, Player } from './types';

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
  reinforce?(e: Enemy, n: number): void;
  onGate?(id: string): void;
}

export type SpawnOpts = { hpMul?: number; elite?: boolean };

/** Queued spawner: feeds enemies in from spawn points, staying under a cap. */
export class Spawner {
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

export abstract class BaseMode implements Mode {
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

