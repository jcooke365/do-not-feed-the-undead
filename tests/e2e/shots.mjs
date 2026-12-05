// In-game screenshot per map (high quality) + an fps probe with 4x CPU throttling on low quality.
//   npm run build && node tests/e2e/shots.mjs
// Uses SwiftShader (software GPU): fps numbers are a lower bound, not a real-phone measurement.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'tests/e2e/out/maps');
const PORT = 3109, BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, [path.join(ROOT, 'dist/server/index.js')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await sleep(1200);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

const SCENES = {
  promenade: { weapon: 'cavendish', ripe: false, me: { x: 9, z: 18 }, look: { x: 0, y: 2.2, z: 0 }, foes: [['rhino', -3, 10], ['penguin', 4, 9], ['penguin', 6, 7], ['flamingo', -7, 8]] },
  glasshouse: { weapon: 'static', ripe: true, me: { x: 0, z: 40 }, look: { x: 0, y: 2, z: 24 }, foes: [['howler', -2, 27], ['tortoise', 2, 28], ['penguin', 3.5, 30], ['hyena', -4, 31]] },
  polar: { weapon: 'frost', ripe: false, me: { x: 6, z: 45 }, look: { x: -2, y: 1.6, z: 33 }, foes: [['walrus', -5, 33], ['penguin', 1, 36], ['penguin', 4, 37]] },
};

async function play(quality, map, viewport, dpr) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  await ctx.addInitScript((q) => localStorage.setItem('dnftu.settings.v1', JSON.stringify({ name: 'Bongo', bandana: 1, quality: q })), quality);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE + '/?debug=1');
  await page.click('#b-solo');
  await page.waitForSelector('#b-start');
  await page.click('#modes [data-mode="frenzy"]');
  await page.click(`#maps [data-map="${map}"]`);
  await page.click('#b-start');
  await page.waitForFunction((m) => { const s = window.__dnftu.state(); return s.map === m && s.mapLoaded && s.phase; }, map, { timeout: 20000 });
  const dbg = (c, a) => page.evaluate(([c, a]) => window.__dnftu.send('debug', { cmd: c, arg: a }), [c, a]);
  await dbg('god');
  await dbg('skip');
  await sleep(300);
  return { ctx, page, dbg, errs };
}

const report = {};
for (const [map, sc] of Object.entries(SCENES)) {
  const { ctx, page, dbg, errs } = await play('high', map, { width: 1280, height: 720 }, 2);
  await dbg('clear');
  await dbg('give', { w: sc.weapon, ripe: sc.ripe });
  await dbg('tp', sc.me);
  await sleep(600);
  await page.keyboard.press('2');
  for (const [type, x, z] of sc.foes) await dbg('spawn', { type, x, z });
  await sleep(1500);
  await page.evaluate((l) => window.__dnftu.game.aimAt(l.x, l.y, l.z), sc.look);
  await page.evaluate(() => (window.__dnftu.game.input.mouseFire = true));
  await sleep(450);
  await page.evaluate((l) => window.__dnftu.game.aimAt(l.x, l.y, l.z), sc.look);
  await page.screenshot({ path: path.join(OUT, `${map}.png`) });
  await page.evaluate(() => (window.__dnftu.game.input.mouseFire = false));
  const st = await page.evaluate(() => window.__dnftu.state());
  report[map] = { weapon: st.cur, enemies: st.enemies.map((e) => e.type), draws: st.draws, tris: st.tris, errors: errs };
  await ctx.close();
}

// fps probe: low quality, midrange-phone viewport, 4x CPU throttle, a busy round of 24 enemies
for (const map of Object.keys(SCENES)) {
  const { ctx, page, dbg, errs } = await play('low', map, { width: 800, height: 400 }, 1);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const s0 = await page.evaluate(() => window.__dnftu.state());
  for (let i = 0; i < 24; i++) await dbg('spawn', { type: ['penguin', 'hyena', 'flamingo', 'tortoise'][i % 4], x: s0.x - 10 + (i % 6) * 4, z: s0.z - 14 - Math.floor(i / 6) * 3 });
  await page.evaluate(() => (window.__dnftu.game.input.mouseFire = true));
  const fps = await page.evaluate(async () => {
    let n = 0;
    const t0 = performance.now();
    await new Promise((r) => { const f = () => { n++; if (performance.now() - t0 < 6000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); });
    return Math.round((n / (performance.now() - t0)) * 1000);
  });
  const st = await page.evaluate(() => window.__dnftu.state());
  report[map].fpsLowThrottled4x = fps;
  report[map].busyEnemies = st.enemies.length;
  report[map].busyDraws = st.draws;
  report[map].errors.push(...errs);
  await ctx.close();
}
await browser.close();
server.kill();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
