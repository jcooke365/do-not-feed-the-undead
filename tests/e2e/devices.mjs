// Phone / tablet matrix: loads the production build in emulated devices
// (portrait + landscape), plays solo with real touch input and checks that
// the stick moves, the right side looks, FIRE shoots and drag-aims, the
// buttons are on-screen and inside the safe area, and nothing throws.
//
//   npm run build && npm run test:devices
//
// Chromium emulation only. iOS Safari (WebKit) is NOT exercised here: do a
// quick manual check on a real iPhone before a launch.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.E2E_PORT || 3108);
const BASE = process.env.E2E_URL || `http://localhost:${PORT}`;
const OUT = path.join(ROOT, 'tests/e2e/out/devices');
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

const MATRIX = [
  'iPhone SE', 'iPhone SE landscape',
  'iPhone 15', 'iPhone 15 landscape',
  'Pixel 7', 'Pixel 7 landscape',
  'Moto G4', 'Moto G4 landscape', // low-end Android
  'Galaxy S24 landscape',
  'Galaxy Tab S9', 'Galaxy Tab S9 landscape',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server = null;
async function startServer() {
  if (process.env.E2E_URL) return;
  server = spawn(process.execPath, [path.join(ROOT, 'dist/server/index.js')], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) return;
    } catch {}
    await sleep(150);
  }
  throw new Error('server did not start');
}

async function drag(cdp, x0, y0, x1, y1, steps = 8, id = 1, holdMs = 0) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id }] });
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, id }] });
    await sleep(30);
  }
  if (holdMs) await sleep(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function runDevice(browser, name) {
  const d = devices[name];
  const ctx = await browser.newContext({ ...d });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const checks = {};
  const t0 = Date.now();
  await page.goto(BASE + '/?debug=1');
  await page.waitForSelector('#b-solo', { state: 'visible' });
  checks.loadMs = Date.now() - t0;
  const slug = name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  await page.screenshot({ path: `${OUT}/${slug}-title.png` });
  await page.tap('#b-solo');
  await page.waitForSelector('#b-start', { state: 'visible' });
  await page.tap('#modes [data-mode="frenzy"]');
  await page.waitForSelector('#maps [data-map="promenade"]', { state: 'visible' });
  await sleep(200);
  await page.screenshot({ path: `${OUT}/${slug}-lobby.png` });
  checks.mapPicker = await page.evaluate(() => {
    const r = document.querySelectorAll('#maps .mapc');
    return r.length === 3 || `${r.length} maps`;
  });
  await page.tap('#b-start');
  await page.waitForSelector('#hud:not(.hidden)');
  await page.waitForFunction(() => window.__dnftu.state().phase === 'wave' || window.__dnftu.state().phase === 'countdown', null, { timeout: 15000 });
  await page.evaluate(() => {
    const t = window.__dnftu.app.transport;
    window.__fires = 0;
    const s = t.send.bind(t);
    t.send = (k, v) => {
      if (k === 'fire') window.__fires++;
      return s(k, v);
    };
    window.__dnftu.send('debug', { cmd: 'god' });
  });
  await sleep(500);
  checks.touchUI = await page.evaluate(() => document.body.classList.contains('touch') && !document.getElementById('touch').classList.contains('hidden'));

  // all buttons fully on-screen and not overlapping each other
  checks.buttonsOnScreen = await page.evaluate(() => {
    const vw = innerWidth, vh = innerHeight;
    const ids = ['btn-fire', 'btn-jump', 'btn-swap', 'btn-reload', 'btn-mute', 'btn-settings'];
    const rects = ids.map((id) => [id, document.getElementById(id).getBoundingClientRect()]);
    const bad = rects.filter(([, r]) => r.width > 0 && (r.left < 0 || r.top < 0 || r.right > vw + 0.5 || r.bottom > vh + 0.5)).map(([id]) => id);
    const vis = rects.filter(([, r]) => r.width > 0);
    for (let i = 0; i < vis.length; i++)
      for (let j = i + 1; j < vis.length; j++) {
        const a = vis[i][1], b = vis[j][1];
        if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) bad.push(`${vis[i][0]}×${vis[j][0]}`);
      }
    const small = vis.filter(([id, r]) => id.startsWith('btn-') && Math.min(r.width, r.height) < 40).map(([id]) => `${id} small`);
    return [...bad, ...small].length ? [...bad, ...small].join(',') : true;
  });

  const cdp = await ctx.newCDPSession(page);
  const vw = d.viewport.width, vh = d.viewport.height;
  const fireBox = await page.locator('#btn-fire').boundingBox();

  // move stick (left thumb pushes up = forward)
  const p0 = await page.evaluate(() => ({ x: window.__dnftu.game.x, z: window.__dnftu.game.z, yaw: window.__dnftu.game.yaw }));
  await drag(cdp, vw * 0.18, vh * 0.75, vw * 0.18, vh * 0.75 - 60, 6, 1, 900);
  const p1 = await page.evaluate(() => ({ x: window.__dnftu.game.x, z: window.__dnftu.game.z, yaw: window.__dnftu.game.yaw }));
  checks.stickMoves = Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.8 || `moved ${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2)} m`;

  // look: swipe on the right side (away from buttons, upper middle)
  await drag(cdp, vw * 0.6, vh * 0.3, vw * 0.6 - 120, vh * 0.3, 8, 2);
  const p2 = await page.evaluate(() => window.__dnftu.game.yaw);
  checks.swipeLooks = Math.abs(p2 - p1.yaw) > 0.1 || `yaw Δ ${(p2 - p1.yaw).toFixed(3)}`;

  // fire + drag to aim while shooting
  const f0 = await page.evaluate(() => window.__fires);
  const fx = fireBox.x + fireBox.width / 2, fy = fireBox.y + fireBox.height / 2;
  await drag(cdp, fx, fy, fx - 90, fy - 20, 10, 3, 400);
  const f1 = await page.evaluate(() => ({ n: window.__fires, yaw: window.__dnftu.game.yaw }));
  checks.fireShoots = f1.n - f0 >= 2 || `fires ${f1.n - f0}`;
  checks.fireDragAims = Math.abs(f1.yaw - p2) > 0.1 || `yaw Δ ${(f1.yaw - p2).toFixed(3)}`;

  // two thumbs at once: move + look simultaneously
  const q0 = await page.evaluate(() => ({ x: window.__dnftu.game.x, z: window.__dnftu.game.z, yaw: window.__dnftu.game.yaw }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vw * 0.18, y: vh * 0.75, id: 5 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: vw * 0.18 + 60, y: vh * 0.75, id: 5 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vw * 0.18 + 60, y: vh * 0.75, id: 5 }, { x: vw * 0.62, y: vh * 0.3, id: 6 }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: vw * 0.18 + 60, y: vh * 0.75, id: 5 }, { x: vw * 0.62 + i * 12, y: vh * 0.3, id: 6 }] });
    await sleep(60);
  }
  await sleep(300);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const q1 = await page.evaluate(() => ({ x: window.__dnftu.game.x, z: window.__dnftu.game.z, yaw: window.__dnftu.game.yaw }));
  checks.twoThumbs = (Math.hypot(q1.x - q0.x, q1.z - q0.z) > 0.4 && Math.abs(q1.yaw - q0.yaw) > 0.05) || `moved ${Math.hypot(q1.x - q0.x, q1.z - q0.z).toFixed(2)} yawΔ ${(q1.yaw - q0.yaw).toFixed(3)}`;

  // auto-fire: enable setting, spawn an enemy in front, aim at it
  checks.autoFire = await page.evaluate(async () => {
    const g = window.__dnftu.game;
    // toggle the checkbox the same way a player would
    const cb = document.getElementById('s-auto');
    if (!cb.checked) cb.click();
    window.__dnftu.send('debug', { cmd: 'clear' });
    window.__dnftu.send('debug', { cmd: 'tp', arg: { x: 0, z: 14 } });
    await new Promise((r) => setTimeout(r, 600));
    window.__dnftu.send('debug', { cmd: 'spawn', arg: { type: 'rhino', x: 0, z: 21 } });
    window.__fires = 0;
    const end = Date.now() + 6000;
    while (Date.now() < end) {
      const e = [...g.enemies.values()].find((v) => v.type === 'rhino' && v.model.dying < 0);
      if (e) g.aimAt(e.x, 1.0, e.z);
      await new Promise((r) => setTimeout(r, 100));
      if (window.__fires >= 2) return true;
    }
    return `fires ${window.__fires}`;
  });

  await sleep(400);
  await page.screenshot({ path: `${OUT}/${slug}-game.png` });
  const st = await page.evaluate(() => window.__dnftu.state());
  checks.fps = st.fps;
  checks.draws = st.draws;
  checks.dpr = await page.evaluate(() => window.__dnftu.game.renderer.getPixelRatio());

  // ---- busy round: three thumbs at once (stick + look + FIRE held) with enemies around
  await page.evaluate(() => {
    const d = (c, a) => window.__dnftu.send('debug', { cmd: c, arg: a });
    d('tp', { x: 0, z: 14 });
    for (let i = 0; i < 6; i++) d('spawn', { type: i % 2 ? 'hyena' : 'penguin', x: -8 + i * 3, z: -14 });
  });
  await sleep(700);
  const b0 = await page.evaluate(() => ({ x: window.__dnftu.game.x, z: window.__dnftu.game.z, yaw: window.__dnftu.game.yaw, f: (window.__fires = 0) }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vw * 0.18, y: vh * 0.75, id: 11 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: vw * 0.18 + 50, y: vh * 0.75, id: 11 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vw * 0.18 + 50, y: vh * 0.75, id: 11 }, { x: fx, y: fy, id: 12 }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: vw * 0.18 + 50, y: vh * 0.75, id: 11 }, { x: fx - i * 6, y: fy - i, id: 12 }] });
    await sleep(70);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const b1 = await page.evaluate(() => ({ x: window.__dnftu.game.x, z: window.__dnftu.game.z, yaw: window.__dnftu.game.yaw, f: window.__fires, en: window.__dnftu.state().enemies.length }));
  const moved = Math.hypot(b1.x - b0.x, b1.z - b0.z);
  checks.moveAimFireTogether = (moved > 0.4 && Math.abs(b1.yaw - b0.yaw) > 0.05 && b1.f >= 2) || `moved ${moved.toFixed(2)} yawΔ ${(b1.yaw - b0.yaw).toFixed(3)} fires ${b1.f}`;
  checks.combatEnemies = b1.en > 0 || 'no enemies around';

  // ---- USE button at a gate: shows with the prompt, chips in, and stays clear of the other controls
  await page.evaluate(() => {
    window.__dnftu.send('debug', { cmd: 'bucks', arg: 3000 });
    window.__dnftu.send('debug', { cmd: 'tp', arg: { x: 0, z: -27 } });
  });
  await sleep(700);
  await page.evaluate(() => window.__dnftu.game.aimAt(0, 1.5, -40));
  await sleep(300);
  checks.useLayout = await page.evaluate(() => {
    const vw = innerWidth, vh = innerHeight;
    const ids = ['btn-fire', 'btn-jump', 'btn-swap', 'btn-reload', 'btn-use', 'btn-mute', 'btn-settings', 'btn-shop-top', 'slots', 'prompt'];
    const rects = ids.map((id) => [id, document.getElementById(id).getBoundingClientRect()]).filter(([, r]) => r.width > 0);
    const bad = [];
    if (!rects.find(([id]) => id === 'btn-use')) bad.push('USE hidden');
    if (!rects.find(([id]) => id === 'prompt')) bad.push('prompt hidden');
    for (const [id, r] of rects) if (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5) bad.push(`${id} off-screen`);
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i][1], b = rects[j][1];
        if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) bad.push(`${rects[i][0]}×${rects[j][0]}`);
      }
    return bad.length ? bad.join(',') : true;
  });
  await page.screenshot({ path: `${OUT}/${slug}-use.png` });
  const useBox = await page.locator('#btn-use').boundingBox().catch(() => null);
  if (useBox) {
    const ux = useBox.x + useBox.width / 2, uy = useBox.y + useBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ux, y: uy, id: 21 }] });
    await sleep(120);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(500);
  }
  checks.useChipsIn = await page.evaluate(() => (window.__dnftu.state().md.surv.paid.hall ?? 0) >= 250 || `paid ${window.__dnftu.state().md.surv.paid.hall ?? 0}`);

  // ---- SWAP with one thumb between two weapons
  await page.evaluate(() => window.__dnftu.send('debug', { cmd: 'give', arg: { w: 'breaker' } }));
  await page.waitForFunction(() => window.__dnftu.state().slots[1]?.id === 'breaker' || window.__dnftu.state().slots[0]?.id === 'breaker', null, { timeout: 4000 }).catch(() => {});
  const s0 = await page.evaluate(() => window.__dnftu.state().cur);
  const swapBox = await page.locator('#btn-swap').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: swapBox.x + swapBox.width / 2, y: swapBox.y + swapBox.height / 2, id: 22 }] });
  await sleep(80);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(400);
  const s1 = await page.evaluate(() => window.__dnftu.state().cur);
  checks.swapOneThumb = s1 !== s0 || `still ${s1}`;

  // ---- Fruit Cart: walk up, USE opens the sheet and it fits
  const cart = await page.evaluate(() => window.__dnftu.game.world.def.interact.find((i) => i.kind === 'cart'));
  await page.evaluate((c) => window.__dnftu.send('debug', { cmd: 'tp', arg: { x: c.x, z: c.z + 2 } }), cart);
  await sleep(700);
  await page.evaluate((c) => window.__dnftu.game.aimAt(c.x, 1, c.z), cart);
  await sleep(300);
  const ub = await page.locator('#btn-use').boundingBox().catch(() => null);
  if (ub) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ub.x + ub.width / 2, y: ub.y + ub.height / 2, id: 23 }] });
    await sleep(100);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await sleep(500);
  checks.shopFits = await page.evaluate(() => {
    if (!document.getElementById('modal-shop').classList.contains('show')) return 'cart did not open';
    const s = document.querySelector('#modal-shop .sheet').getBoundingClientRect();
    return (s.width > 0 && s.left >= -1 && s.right <= innerWidth + 1 && s.top >= -1) || `${s.left},${s.top},${s.right}`;
  });
  await page.screenshot({ path: `${OUT}/${slug}-shop.png` });
  checks.errors = errors.filter((e) => !/WebGL|GPU stall|GL_/i.test(e));
  await ctx.close();
  return checks;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await startServer();
  const browser = await chromium.launch({ args: GL_ARGS });
  let failed = 0;
  const all = {};
  try {
    for (const name of MATRIX) {
      let c;
      try {
        c = await runDevice(browser, name);
      } catch (e) {
        c = { crashed: String(e.message || e).split('\n')[0] };
      }
      all[name] = c;
      const bad = Object.entries(c).filter(([k, v]) => (k === 'errors' ? v.length : k === 'crashed' || v === false || typeof v === 'string'));
      if (bad.length) failed++;
      const info = `load ${c.loadMs ?? '?'} ms, ${c.fps ?? '?'} fps (swiftshader), dpr ${c.dpr ?? '?'}, ${c.draws ?? '?'} draws`;
      console.log(`${bad.length ? '✘' : '✔'} ${name.padEnd(26)} ${info}${bad.length ? `\n    ${bad.map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n    ')}` : ''}`);
    }
  } finally {
    await browser.close();
    server?.kill();
  }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(all, null, 2));
  console.log(`\n${MATRIX.length - failed}/${MATRIX.length} device profiles passed. Screenshots: tests/e2e/out/devices/`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  server?.kill();
  process.exit(1);
});
