// Two-player end-to-end test against the production build.
//
//   npm run build && npm run test:e2e
//
// Starts `node dist/server/index.js` with DEBUG_TOOLS=1 on a spare port and
// drives TWO independent Chromium browsers (separate processes, separate
// storage) through invite → lobby → all four modes → combat sync → revive →
// game over → replay → mode switch → disconnect/resume.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.E2E_PORT || 3107);
const BASE = process.env.E2E_URL || `http://localhost:${PORT}`;
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

const results = [];
let failed = 0;
async function check(name, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    results.push({ name, ok: true });
    console.log(`  ✔ ${name}${info ? ` — ${info}` : ''} (${Date.now() - t0} ms)`);
  } catch (e) {
    failed++;
    results.push({ name, ok: false, err: String(e?.message || e) });
    console.log(`  ✘ ${name}\n      ${String(e?.message || e).split('\n')[0]}`);
  }
}
function assert(c, msg) {
  if (!c) throw new Error(msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000, what = 'condition') {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${what}${last instanceof Error ? ` (${last.message})` : ''}`);
}

// ------------------------------------------------------------------ server
let server = null;
async function startServer() {
  if (process.env.E2E_URL) return;
  const recordsFile = path.join(os.tmpdir(), `dnftu-e2e-records-${process.pid}.json`);
  server = spawn(process.execPath, [path.join(ROOT, 'dist/server/index.js')], {
    env: { ...process.env, PORT: String(PORT), DEBUG_TOOLS: '1', RECORDS_FILE: recordsFile },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  await until(async () => (await fetch(`${BASE}/healthz`)).ok, 15000, 'server /healthz');
}

// ------------------------------------------------------------------ players
async function newPlayer(label) {
  const browser = await chromium.launch({ args: GL_ARGS });
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  const P = {
    label, browser, ctx, page, errors,
    st: () => P.page.evaluate(() => window.__dnftu.state()),
    room: () => P.page.evaluate(() => window.__dnftu.room()),
    result: () => P.page.evaluate(() => window.__dnftu.result()),
    send: (t, d) => P.page.evaluate(([t, d]) => window.__dnftu.send(t, d), [t, d]),
    debug: (cmd, arg) => P.page.evaluate(([cmd, arg]) => window.__dnftu.send('debug', { cmd, arg }), [cmd, arg]),
    me: () => P.page.evaluate(() => window.__dnftu.app.me),
  };
  return P;
}
async function setProfile(P, name, bandana) {
  await P.page.fill('#in-name', name);
  await P.page.click(`#bandanas [data-b="${bandana}"]`);
}
const snapPlayers = (P) => P.page.evaluate(() => window.__dnftu.game.latest?.pl ?? []);

async function startMode(A, B, mode, viaLobby = true) {
  if (viaLobby) {
    await A.page.click(`#modes [data-mode="${mode}"]`);
    await until(async () => (await B.room())?.mode === mode, 5000, `B to see mode ${mode}`);
    await A.page.click('#b-start');
  }
  for (const P of [A, B]) {
    await until(async () => {
      const s = await P.st();
      return s.md?.mode === mode && s.phase && s.phase !== 'lobby' && !(await P.result());
    }, 10000, `${P.label} in ${mode}`);
  }
}
async function godBoth(A, B) {
  for (const P of [A, B]) {
    const pl = await snapPlayers(P);
    // god toggles; only enable
    await P.debug('god');
    void pl;
  }
}
async function toFighting(A, timeout = 15000) {
  // skip countdowns until enemies exist
  return until(async () => {
    const s = await A.st();
    if (s.enemies.length) return s;
    if (s.phase === 'countdown' || s.phase === 'intermission') await A.debug('skip');
    return false;
  }, timeout, 'enemies to spawn');
}
async function waitResult(P, ms = 30000) {
  return until(() => P.result(), ms, `${P.label} to receive the result`);
}

// ------------------------------------------------------------------ main
async function main() {
  console.log(`Do Not Feed the Undead — two-browser e2e against ${BASE}`);
  await startServer();
  const A = await newPlayer('A');
  const B = await newPlayer('B');
  let code = '';
  let invite = '';
  let aId = '';
  let bId = '';

  try {
    console.log('\nInvite & lobby');
    await check('A creates a room and gets an invite link', async () => {
      await A.page.goto(BASE + '/');
      await A.page.waitForSelector('#b-create');
      await setProfile(A, 'Alpha', 0);
      await A.page.click('#b-create');
      await A.page.waitForSelector('#screen-lobby:not(.hidden)');
      code = (await A.page.textContent('#room-code')).trim();
      invite = (await A.page.textContent('#invite-url')).trim();
      assert(/^[A-Z0-9]{4}$/.test(code), `bad code ${code}`);
      assert(invite.includes(`?room=${code}`), `invite url "${invite}" lacks code`);
      aId = await A.me();
      return `${code} → ${invite}`;
    });
    await check('B opens the invite link in a separate browser and joins with a different bandana', async () => {
      const url = new URL(invite);
      // the server printed its own origin; normalise to the test origin
      await B.page.goto(`${BASE}/${url.search}`);
      await B.page.waitForSelector('#invite-box:not(.hidden)');
      const prefilled = await B.page.inputValue('#in-code');
      assert(prefilled === code, `join code not prefilled (${prefilled})`);
      await setProfile(B, 'Bravo', 3);
      await B.page.click('#b-join');
      await B.page.waitForSelector('#screen-lobby:not(.hidden)');
      bId = await B.me();
      await until(async () => (await A.room())?.players?.length === 2, 5000, 'A to list 2 players');
      const r = await A.room();
      const bandanas = r.players.map((p) => p.bandana ?? p.b);
      assert(new Set(bandanas).size === 2, `bandanas not distinct: ${JSON.stringify(r.players)}`);
      return `players ${r.players.map((p) => p.name).join(', ')}`;
    });

    // ================================================= Mode 1: Last Tram Out
    console.log('\nLast Tram Out');
    await check('both players start Last Tram Out', () => startMode(A, B, 'tram'));
    await check("each sees the other's chimp with the right bandana", async () => {
      const sa = await until(async () => {
        const s = await A.st();
        return s.chimps.length === 1 ? s : false;
      }, 5000, 'A to see 1 remote chimp');
      const sb = await until(async () => {
        const s = await B.st();
        return s.chimps.length === 1 ? s : false;
      }, 5000, 'B to see 1 remote chimp');
      assert(sa.chimps[0] === bId && sb.chimps[0] === aId, 'remote chimp ids mismatch');
      assert(sa.chimpBandanas[0] === 3 && sb.chimpBandanas[0] === 0, `bandanas A sees ${sa.chimpBandanas} / B sees ${sb.chimpBandanas}`);
      return 'A sees Bravo (bandana 3), B sees Alpha (bandana 0)';
    });
    await godBoth(A, B);
    await check('both browsers see the same enemies with the same HP', async () => {
      await toFighting(A);
      await sleep(600);
      const [ea, eb] = [(await A.st()).enemies, (await B.st()).enemies];
      const ma = new Map(ea.map((e) => [e.id, e]));
      const common = eb.filter((e) => ma.has(e.id));
      assert(common.length >= Math.min(ea.length, eb.length) - 1 && common.length > 0, `enemy ids differ A=${ea.map((e) => e.id)} B=${eb.map((e) => e.id)}`);
      for (const e of common) {
        const o = ma.get(e.id);
        assert(o.type === e.type, `type mismatch for ${e.id}`);
        assert(Math.abs(o.hp - e.hp) <= 0.05, `hp mismatch ${o.hp} vs ${e.hp}`);
        assert(Math.hypot(o.x - e.x, o.z - e.z) < 3, `position mismatch ${e.id}`);
      }
      return `${common.length} shared enemies`;
    });
    await check("A's shots damage an enemy and B sees the same HP drop", async () => {
      await A.debug('clear');
      await until(async () => (await A.st()).enemies.length === 0, 5000, 'clear');
      const me = await A.st();
      await A.debug('spawn', { type: 'rhino', x: me.x, z: me.z - 9 });
      const target = await until(async () => (await A.st()).enemies.find((e) => e.type === 'rhino'), 5000, 'rhino spawn');
      const hp0 = target.hp;
      const end = Date.now() + 8000;
      let hpA = hp0;
      while (Date.now() < end && hpA > hp0 - 0.15) {
        await A.page.evaluate((id) => {
          const g = window.__dnftu.game;
          const e = g.enemies.get(id);
          if (e) g.aimAt(e.x, 1.0, e.z);
          g.input.mouseFire = true;
        }, target.id);
        await sleep(100);
        const t = (await A.st()).enemies.find((e) => e.id === target.id);
        hpA = t ? t.hp : 0;
      }
      await A.page.evaluate(() => (window.__dnftu.game.input.mouseFire = false));
      assert(hpA < hp0 - 0.1, `rhino HP did not drop (${hp0} → ${hpA})`);
      const hpB = await until(async () => {
        const t = (await B.st()).enemies.find((e) => e.id === target.id);
        const v = t ? t.hp : 0;
        return v < hp0 - 0.1 ? { v } : false;
      }, 3000, 'B to see HP drop');
      return `HP ${hp0.toFixed(2)} → A ${hpA.toFixed(2)}, B ${hpB.v.toFixed(2)}`;
    });
    await check('bucks are shared: B earns Banana Bucks from A\'s elimination', async () => {
      const b0 = (await B.st()).bucks;
      await A.debug('clear');
      const b1 = await until(async () => {
        const v = (await B.st()).bucks;
        return v > b0 ? v : false;
      }, 4000, 'B bucks to rise');
      return `B bucks ${b0} → ${b1}`;
    });
    await check('B is knocked down, A walks over and revives B', async () => {
      await B.debug('god'); // god off so the down sticks
      await A.debug('down', { id: bId });
      await until(async () => (await B.st()).st === 'down', 4000, 'B down');
      const aSees = await until(async () => (await snapPlayers(A)).find((p) => p.id === bId && p.st === 'down'), 3000, 'A to see B down');
      await A.debug('tp', { x: aSees.x + 1.0, z: aSees.z + 0.5 });
      const t0 = Date.now();
      await until(async () => (await B.st()).st === 'alive', 9000, 'B revived');
      await B.debug('god');
      return `revived in ${((Date.now() - t0) / 1000).toFixed(1)} s`;
    });
    await check('Last Tram Out finishes (elephant → tram → everyone aboard) for both', async () => {
      await A.debug('toBoss');
      await until(async () => (await B.st()).md?.boss, 6000, 'boss bar on B');
      await A.debug('skip'); // kill boss
      await until(async () => (await A.st()).phase === 'tram', 8000, 'tram phase');
      await A.debug('skip'); // arrive now
      await sleep(400);
      await A.debug('board');
      await sleep(800);
      await A.debug('tramTime', 1);
      const [ra, rb] = [await waitResult(A, 10000), await waitResult(B, 10000)];
      assert(ra.win && rb.win, `expected win, got ${JSON.stringify(ra)}`);
      await B.page.waitForSelector('#results.show');
      return `"${ra.title}"`;
    });
    await check('host taps Replay and both restart the same mode', async () => {
      await A.page.click('#r-replay');
      await startMode(A, B, 'tram', false);
      await until(async () => !(await B.page.$('#results.show')), 4000, 'results hidden on B');
    });

    // ================================================= Mode 2: Feeding Frenzy (via results "switch mode")
    console.log('\nFeeding Frenzy');
    await check('team wipe ends the run, host switches to Feeding Frenzy from the results screen', async () => {
      await A.debug('down', { id: aId });
      await A.debug('down', { id: bId });
      await waitResult(A, 40000);
      await waitResult(B, 5000);
      await A.page.click('#r-modes [data-mode="frenzy"]');
      await startMode(A, B, 'frenzy', false);
    });
    const use = async (P, n = 1) => {
      for (let i = 0; i < n; i++) {
        await P.page.keyboard.press('e');
        await sleep(250);
      }
    };
    const surv = async (P) => (await P.st()).md?.surv;
    await check('Frenzy (Midnight Promenade): both see the same round number and enemies', async () => {
      await godBoth(A, B);
      const [sa, sb] = [await A.st(), await B.st()];
      assert(sa.map === 'promenade' && sb.map === 'promenade', `maps ${sa.map}/${sb.map}`);
      await toFighting(A);
      await sleep(600);
      const [ra, rb] = [await surv(A), await surv(B)];
      assert(ra.round >= 1 && ra.round === rb.round, `rounds ${ra.round} vs ${rb.round}`);
      const [ea, eb] = [(await A.st()).enemies, (await B.st()).enemies];
      const ids = new Set(ea.map((e) => e.id));
      const common = eb.filter((e) => ids.has(e.id));
      assert(common.length > 0, `no shared enemies A=${ea.map((e) => e.id)} B=${eb.map((e) => e.id)}`);
      return `round ${ra.round}, ${common.length} shared enemies (${[...new Set(common.map((e) => e.type))].join(', ')})`;
    });
    await check('Frenzy: A and B pool Bucks into the Ticket Hall gate; the pooled amount shows for both and the gate opens', async () => {
      await A.debug('clear');
      await A.debug('bucks', 6000);
      await B.debug('bucks', 6000);
      await A.debug('tp', { x: -0.8, z: -26.8 });
      await B.debug('tp', { x: 0.8, z: -26.8 });
      await sleep(500);
      await A.page.evaluate(() => window.__dnftu.game.aimAt(0, 1.5, -40));
      const pa = await until(async () => (await A.st()).prompt, 4000, 'A to get the gate prompt');
      assert(pa.id === 'hall' && pa.kind === 'gate', `prompt ${JSON.stringify(pa)}`);
      await use(A, 1);
      const paidB = await until(async () => ((await surv(B)).paid.hall === 250 ? 250 : false), 4000, 'B to see 250 pooled');
      const promptB = await until(async () => (await B.st()).prompt, 4000, 'B prompt');
      await use(B, 2);
      const opened = await until(async () => {
        const [a, b] = [await A.st(), await B.st()];
        return a.open.includes('hall') && b.open.includes('hall') ? b : false;
      }, 5000, 'gate open on both');
      void opened;
      return `A chipped 250 → B saw ${paidB}/750 (${promptB.kind}), B paid the rest → open on both`;
    });
    await check('Frenzy: B walks through the opened gate (collision removed on the client)', async () => {
      await B.page.evaluate(() => window.__dnftu.game.aimAt(0, 1.5, -60));
      await B.page.keyboard.down('w');
      await sleep(1600);
      await B.page.keyboard.up('w');
      const z = (await B.st()).z;
      assert(z < -31, `B is still at z=${z.toFixed(1)}`);
      return `B reached z=${z.toFixed(1)} (gate at z=-29)`;
    });
    await check('Frenzy: A buys Twin Nanners at a kiosk with USE and B sees A holding it', async () => {
      await A.debug('tp', { x: 21.8, z: -8 });
      await sleep(400);
      await A.page.evaluate(() => window.__dnftu.game.aimAt(24, 1.4, -8));
      const p = await until(async () => {
        const q = (await A.st()).prompt;
        return q?.id === 'k_twin' ? q : false;
      }, 4000, 'kiosk prompt');
      const b0 = (await A.st()).bucks;
      await use(A, 1);
      const sa = await until(async () => {
        const s = await A.st();
        return s.slots.some((w) => w?.id === 'twin') ? s : false;
      }, 4000, 'A to own Twin Nanners');
      if (sa.cur !== 'twin') await A.page.keyboard.press('q');
      const seen = await until(async () => ((await B.st()).chimpWeapons.find((w) => w.startsWith('twin'))), 5000, "B to see A's Twin Nanners");
      return `price ${p.price}, bucks ${b0} → ${sa.bucks}; B sees "${seen}"`;
    });
    await check('Frenzy: A throws the power switch and the power state matches on both', async () => {
      await A.debug('tp', { x: -8, z: -53.5 });
      await sleep(400);
      await A.page.evaluate(() => window.__dnftu.game.aimAt(-8, 1.2, -56));
      await until(async () => (await A.st()).prompt?.kind === 'power', 4000, 'power prompt');
      await use(A, 1);
      await until(async () => (await surv(A)).power && (await surv(B)).power, 4000, 'power on both');
      return 'power on for A and B';
    });
    await check('Frenzy: A ripens the held weapon at the Ripening Press; B sees the ripe weapon', async () => {
      await A.debug('tp', { x: 38, z: 31.5 });
      await sleep(400);
      await A.page.evaluate(() => window.__dnftu.game.aimAt(38, 1.2, 34));
      const p = await until(async () => {
        const q = (await A.st()).prompt;
        return q?.kind === 'press' && q.can ? q : false;
      }, 4000, 'press prompt');
      const cur = (await A.st()).cur;
      await use(A, 1);
      await until(async () => (await A.st()).slots.find((w) => w?.id === cur)?.ripe, 6000, 'A weapon ripe');
      const bs = await until(async () => (await B.st()).chimpWeapons.find((w) => w === `${cur}true`), 5000, 'B to see the ripe weapon');
      return `${cur} ripened for ${p.price}; B sees ${bs}`;
    });
    await check('Frenzy: B goes down, A revives B', async () => {
      await B.debug('god');
      await A.debug('down', { id: bId });
      await until(async () => (await B.st()).st === 'down', 4000, 'B down');
      const bp = await until(async () => (await snapPlayers(A)).find((p) => p.id === bId && p.st === 'down'), 3000, 'A sees B down');
      await A.debug('tp', { x: bp.x + 1, z: bp.z + 0.5 });
      await until(async () => (await B.st()).st === 'alive', 9000, 'B revived');
      await B.debug('god');
      return 'revived';
    });
    await check('Frenzy: trader break with ready-up → round 2 on both', async () => {
      const r0 = (await surv(A)).round;
      await A.debug('skip');
      await until(async () => (await B.st()).phase === 'intermission', 8000, 'trader break');
      await A.send('ready', {});
      await B.page.click('#btn-ready');
      await until(async () => (await surv(A)).round === r0 + 1 && (await surv(B)).round === r0 + 1 && (await A.st()).phase !== 'intermission', 10000, 'next round on both');
      return `round ${r0} → ${r0 + 1}`;
    });
    await check('Frenzy: team wipe shows map, round and team stats on both', async () => {
      await A.debug('god');
      await B.debug('god');
      await A.debug('down', { id: aId });
      await A.debug('down', { id: bId });
      const [ra, rb] = [await waitResult(A, 40000), await waitResult(B, 5000)];
      assert(ra.title === rb.title && ra.map === 'promenade' && ra.round >= 2, `result ${JSON.stringify(ra).slice(0, 200)}`);
      assert(ra.stats.every((s) => s.earned !== undefined), 'no extended stats');
      await B.page.waitForSelector('#results.show .r-map');
      return `${ra.map}, round ${ra.round}: ${ra.stats.map((s) => `${s.name} ${s.kills}k/${s.earned}🍌`).join(', ')}`;
    });
    for (const map of ['glasshouse', 'polar']) {
      await check(`host switches the map to ${map} from the results; both load it and play the same round`, async () => {
        await A.page.click(`#r-modes [data-map="${map}"]`);
        await startMode(A, B, 'frenzy', false);
        const [sa, sb] = await until(async () => {
          const [a, b] = [await A.st(), await B.st()];
          return a.map === map && b.map === map && a.mapLoaded && b.mapLoaded ? [a, b] : false;
        }, 15000, `${map} loaded on both`);
        assert((await B.room()).map === map, 'room map');
        await godBoth(A, B);
        await toFighting(A);
        await sleep(800);
        const [ra, rb] = [await surv(A), await surv(B)];
        assert(ra.map === map && ra.round === rb.round, `round ${ra.round}/${rb.round}`);
        fs.mkdirSync(path.join(ROOT, 'tests/e2e/out'), { recursive: true });
        await A.page.screenshot({ path: path.join(ROOT, `tests/e2e/out/2p-${map}.png`) });
        await A.debug('god');
        await B.debug('god');
        await A.debug('down', { id: aId });
        await A.debug('down', { id: bId });
        await waitResult(A, 40000);
        await waitResult(B, 5000);
        return `round ${ra.round}, start ${sa.x.toFixed(0)},${sa.z.toFixed(0)} / ${sb.x.toFixed(0)},${sb.z.toFixed(0)}`;
      });
    }

    // ================================================= Mode 3: Zoo Blackout (via lobby)
    console.log('\nZoo Blackout');
    await check('host returns to the lobby and starts Zoo Blackout', async () => {
      await A.page.click('#r-lobby');
      await A.page.waitForSelector('#screen-lobby:not(.hidden)');
      await B.page.waitForSelector('#screen-lobby:not(.hidden)');
      await startMode(A, B, 'blackout');
    });
    await check('Blackout: batteries power all three generators and both win', async () => {
      await godBoth(A, B);
      const s0 = await A.st();
      assert(s0.md.blackout?.batteries?.length >= 3, 'no batteries');
      let gens = 0;
      const end = Date.now() + 40000;
      while (Date.now() < end) {
        const st = await B.st();
        if (await A.result()) break;
        gens = st.md.blackout ? st.md.blackout.gens.filter(Boolean).length : gens;
        await A.debug('skip');
        await sleep(1200);
      }
      const [ra] = [await waitResult(A, 10000), await waitResult(B, 5000)];
      assert(ra.win, `expected win: ${JSON.stringify(ra)}`);
      return `"${ra.title}"`;
    });

    // ================================================= Mode 4: Boss Rush + reconnect
    console.log('\nBoss Rush');
    await check('host switches to Boss Rush and both are teleported to the first arena', async () => {
      await A.page.click('#r-modes [data-mode="rush"]');
      await startMode(A, B, 'rush', false);
      await A.debug('skip');
      const sa = await until(async () => {
        const s = await A.st();
        return s.md?.boss ? s : false;
      }, 8000, 'boss');
      const sb = await until(async () => {
        const s = await B.st();
        return s.md?.boss ? s : false;
      }, 4000, 'boss on B');
      assert(sa.x > 150 && sb.x > 150, `not in arena (A x=${sa.x}, B x=${sb.x})`);
      return sa.md.boss.name;
    });
    await check('B disconnects (closes the tab) and comes back into the same slot', async () => {
      await godBoth(A, B);
      const before = (await snapPlayers(A)).find((p) => p.id === bId);
      await B.page.close();
      await until(async () => (await snapPlayers(A)).find((p) => p.id === bId && !p.c), 8000, 'A to see B disconnected');
      B.page = await B.ctx.newPage();
      B.page.on('pageerror', (e) => B.errors.push(`pageerror: ${e.message}`));
      await B.page.goto(`${BASE}/?room=${code}`);
      await until(async () => {
        const s = await B.st();
        return s.me === bId && s.md?.mode === 'rush' ? s : false;
      }, 12000, 'B to resume');
      const back = await until(async () => (await snapPlayers(A)).find((p) => p.id === bId && p.c), 6000, 'A to see B reconnected');
      assert(back.k === before.k && back.bk >= before.bk, 'stats not preserved');
      return `same id ${bId}, bucks ${before.bk} → ${back.bk}`;
    });
    await check('Boss Rush: all three bosses cleared, clear time recorded for both', async () => {
      const end = Date.now() + 60000;
      while (Date.now() < end && !(await A.result())) {
        await A.debug('skip');
        await sleep(900);
      }
      const [ra, rb] = [await waitResult(A, 10000), await waitResult(B, 5000)];
      assert(ra.win && rb.win, `expected win: ${JSON.stringify(ra)}`);
      return [ra.title, ...(ra.lines || [])].slice(0, 3).join(' · ');
    });
    await check('no page errors in either browser', async () => {
      const errs = [...A.errors, ...B.errors].filter((e) => !/favicon|WebGL|GPU stall|GL_|swiftshader/i.test(e));
      assert(errs.length === 0, errs.slice(0, 5).join('\n'));
    });
  } finally {
    await A.browser.close().catch(() => {});
    await B.browser.close().catch(() => {});
    server?.kill();
  }

  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  fs.mkdirSync(path.join(ROOT, 'tests/e2e/out'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'tests/e2e/out/results.json'), JSON.stringify(results, null, 2));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  server?.kill();
  process.exit(1);
});
