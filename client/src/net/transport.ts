// Two interchangeable transports: Socket.IO for online rooms, and an in-browser room for Play Solo.
import { io, type Socket } from 'socket.io-client';
import type { C2S, S2C } from '../../../shared/protocol';
import { RoomCore } from '../../../shared/room';
import { TICK_HZ } from '../../../shared/constants';
import type { Records } from '../../../shared/sim/Sim';

type Handler = (d: any) => void;
export type NetStatus = 'connected' | 'reconnecting' | 'offline';

export interface Transport {
  readonly local: boolean;
  send<K extends keyof C2S>(type: K, data?: C2S[K]): void;
  on<K extends keyof S2C>(type: K, cb: (d: S2C[K]) => void): void;
  onStatus(cb: (s: NetStatus) => void): void;
  /** Called after an automatic reconnect so the app can re-attach to its room. */
  onReconnect(cb: () => void): void;
  setHidden(hidden: boolean): void;
  close(): void;
}

export class SocketTransport implements Transport {
  readonly local = false;
  private socket: Socket;
  private statusCbs: ((s: NetStatus) => void)[] = [];
  private reconnectCbs: (() => void)[] = [];
  private everConnected = false;

  constructor(url = location.origin) {
    this.socket = io(url, {
      // WebSocket first, then fall back to HTTP long-polling on networks that block WebSockets.
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnection: true,
      reconnectionDelay: 400,
      reconnectionDelayMax: 3000,
      timeout: 8000,
    });
    this.socket.on('connect', () => {
      this.statusCbs.forEach((c) => c('connected'));
      if (this.everConnected) this.reconnectCbs.forEach((c) => c());
      this.everConnected = true;
    });
    this.socket.on('disconnect', () => this.statusCbs.forEach((c) => c('reconnecting')));
    this.socket.on('connect_error', () => this.statusCbs.forEach((c) => c(this.everConnected ? 'reconnecting' : 'offline')));
  }
  get connected() {
    return this.socket.connected;
  }
  waitConnected(ms = 9000): Promise<boolean> {
    if (this.socket.connected) return Promise.resolve(true);
    return new Promise((res) => {
      const t = setTimeout(() => res(false), ms);
      this.socket.once('connect', () => {
        clearTimeout(t);
        res(true);
      });
    });
  }
  send<K extends keyof C2S>(type: K, data?: C2S[K]) {
    this.socket.emit(type as string, data ?? {});
  }
  on<K extends keyof S2C>(type: K, cb: (d: S2C[K]) => void) {
    this.socket.on(type as string, cb as Handler);
  }
  onStatus(cb: (s: NetStatus) => void) {
    this.statusCbs.push(cb);
  }
  onReconnect(cb: () => void) {
    this.reconnectCbs.push(cb);
  }
  setHidden(hidden: boolean) {
    // Coming back from another app: make sure we're connected right away.
    if (!hidden && !this.socket.connected) this.socket.connect();
  }
  close() {
    this.socket.removeAllListeners();
    this.socket.disconnect();
  }
}

class LocalRecords implements Records {
  private key = 'dnftu.records.v1';
  private read(): Record<string, number> {
    try {
      return JSON.parse(localStorage.getItem(this.key) || '{}');
    } catch {
      return {};
    }
  }
  get(kind: 'rush' | 'frenzy', n: number) {
    return this.read()[`${kind}${n}`] ?? null;
  }
  submit(kind: 'rush' | 'frenzy', n: number, v: number) {
    const d = this.read();
    const c = d[`${kind}${n}`];
    const better = c === undefined || (kind === 'rush' ? v < c : v > c);
    if (better) {
      d[`${kind}${n}`] = v;
      try {
        localStorage.setItem(this.key, JSON.stringify(d));
      } catch {
        /* ignore */
      }
    }
    return better;
  }
}

/** Play Solo: the very same room + simulation, running inside the page. No server needed. */
export class LocalTransport implements Transport {
  readonly local = true;
  private handlers = new Map<string, Handler[]>();
  private core: RoomCore;
  private pid = '';
  private token = '';
  private timer: ReturnType<typeof setInterval>;

  constructor(debug: boolean) {
    this.core = new RoomCore(
      'SOLO',
      true,
      (_to, type, data) => {
        // deliver asynchronously, like a network would
        queueMicrotask(() => (this.handlers.get(type) || []).forEach((h) => h(data)));
      },
      { debug, records: new LocalRecords(), now: () => performance.now() },
    );
    this.timer = setInterval(() => this.core.tick(), 1000 / TICK_HZ);
  }
  send<K extends keyof C2S>(type: K, data?: C2S[K]) {
    const d: any = data ?? {};
    if (type === 'create' || type === 'join') {
      const p = this.core.join(d.name, d.bandana);
      if (typeof p === 'string') return;
      this.pid = p.id;
      this.token = p.token;
      this.emit('joined', { token: p.token, code: 'SOLO', you: p.id });
      this.emit('room', this.core.info());
      return;
    }
    if (type === 'resume') return;
    this.core.handle(this.pid, type, d);
  }
  private emit(type: string, data: unknown) {
    queueMicrotask(() => (this.handlers.get(type) || []).forEach((h) => h(data)));
  }
  on<K extends keyof S2C>(type: K, cb: (d: S2C[K]) => void) {
    const l = this.handlers.get(type) || [];
    l.push(cb as Handler);
    this.handlers.set(type, l);
  }
  onStatus(cb: (s: NetStatus) => void) {
    cb('connected');
  }
  onReconnect() {}
  setHidden(hidden: boolean) {
    // pause the solo game while the player is in another app
    if (!this.pid) return;
    if (hidden) this.core.disconnect(this.pid);
    else this.core.resume(this.token);
  }
  close() {
    clearInterval(this.timer);
    this.handlers.clear();
  }
}
