// HTTP + Socket.IO server. Serves the built client and runs one authoritative RoomCore per private room.
import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { TICK_HZ } from '../shared/constants';
import type { C2S } from '../shared/protocol';
import { makeRoomCode, RoomCore } from '../shared/room';
import { FileRecords } from './records';

const PORT = Number(process.env.PORT) || 3000;
const DEBUG = process.env.DEBUG_TOOLS === '1';
const here = path.dirname(fileURLToPath(import.meta.url));
const clientDir = [path.resolve(here, '../client'), path.resolve(here, '../dist/client'), path.resolve(process.cwd(), 'dist/client')].find((d) =>
  existsSync(path.join(d, 'index.html')),
);

const app = express();
app.disable('x-powered-by');
app.get('/healthz', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});
app.get('/config.json', (_req, res) => {
  res.json({ debug: DEBUG });
});
if (clientDir) {
  app.use(express.static(clientDir, { maxAge: '1h', index: 'index.html' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(clientDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.type('text').send('Client not built. Run `npm run build`, or use `npm run dev` and open http://localhost:5173');
  });
}

const http = createServer(app);
const io = new Server(http, {
  cors: { origin: true },
  pingInterval: 10000,
  pingTimeout: 8000,
  perMessageDeflate: { threshold: 1024 },
});

const records = new FileRecords(path.resolve(process.cwd(), process.env.RECORDS_FILE || 'server/records.json'));

interface RoomEntry {
  core: RoomCore;
  sockets: Map<string, Socket>; // player id -> socket
}
const rooms = new Map<string, RoomEntry>();

function createRoom(): RoomEntry {
  const code = makeRoomCode((c) => rooms.has(c));
  const entry: RoomEntry = {
    sockets: new Map(),
    core: null as unknown as RoomCore,
  };
  entry.core = new RoomCore(
    code,
    false,
    (to, type, data) => {
      if (to === null) io.to(`room:${code}`).emit(type, data);
      else entry.sockets.get(to)?.emit(type, data);
    },
    { debug: DEBUG, records, now: () => Date.now() },
  );
  rooms.set(code, entry);
  return entry;
}

io.on('connection', (socket) => {
  let entry: RoomEntry | null = null;
  let pid = '';

  const attach = (e: RoomEntry, id: string, token: string) => {
    entry = e;
    pid = id;
    const old = e.sockets.get(id);
    if (old && old.id !== socket.id) old.disconnect(true);
    e.sockets.set(id, socket);
    socket.join(`room:${e.core.code}`);
    socket.emit('joined', { token, code: e.core.code, you: id });
    socket.emit('room', e.core.info());
    if (e.core.result) socket.emit('ended', e.core.result);
  };

  socket.on('create', (d: C2S['create']) => {
    if (entry) return;
    const e = createRoom();
    const p = e.core.join(d?.name, d?.bandana);
    if (typeof p === 'string') return socket.emit('err', { msg: p });
    attach(e, p.id, p.token);
  });

  socket.on('join', (d: C2S['join']) => {
    if (entry) return;
    const code = String(d?.code ?? '').toUpperCase().trim();
    const e = rooms.get(code);
    if (!e) return socket.emit('err', { msg: `Room ${code || '?'} not found. Check the code with your friend.`, code: 'noroom' });
    const p = e.core.join(d?.name, d?.bandana);
    if (typeof p === 'string') return socket.emit('err', { msg: p });
    attach(e, p.id, p.token);
  });

  socket.on('resume', (d: C2S['resume']) => {
    if (entry) return;
    const e = rooms.get(String(d?.code ?? '').toUpperCase());
    const p = e?.core.resume(String(d?.token ?? ''));
    if (!e || !p) return socket.emit('err', { msg: 'That game has ended.', code: 'noresume' });
    attach(e, p.id, p.token);
  });

  const forward = <K extends keyof C2S>(type: K) =>
    socket.on(type as string, (d: C2S[K]) => {
      if (!entry || !pid) return;
      entry.core.handle(pid, type, d);
      if (type === 'leave') {
        socket.leave(`room:${entry.core.code}`);
        entry.sockets.delete(pid);
        entry = null;
        pid = '';
      }
    });
  (['profile', 'mode', 'map', 'start', 'input', 'fire', 'reload', 'swap', 'buy', 'use', 'vote', 'ready', 'replay', 'lobby', 'leave', 'debug'] as const).forEach(
    forward,
  );

  socket.on('disconnect', () => {
    if (!entry || !pid) return;
    if (entry.sockets.get(pid) === socket) {
      entry.sockets.delete(pid);
      entry.core.disconnect(pid);
    }
  });
});

// Network tick: step every room and broadcast snapshots.
setInterval(() => {
  for (const e of rooms.values()) e.core.tick();
}, 1000 / TICK_HZ);

// Housekeeping: drop long-gone players and empty rooms.
setInterval(() => {
  for (const [code, e] of rooms) {
    const empty = e.core.prune();
    if (empty || (e.core.connectedCount === 0 && Date.now() - e.core.createdAt > 6 * 3600 * 1000)) rooms.delete(code);
  }
}, 5000);

http.listen(PORT, () => {
  console.log(`🍌 Do Not Feed the Undead running on http://localhost:${PORT}${DEBUG ? ' (debug tools ON)' : ''}`);
  if (!clientDir) console.log('   (client not built: run `npm run build` first)');
});
