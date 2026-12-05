import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../shared/constants';
import { ES, type GameEvent } from '../../shared/protocol';
import { Sim, type Records } from '../../shared/sim/Sim';
import { shopOffers, WEAPONS } from '../../shared/weapons';

function mkSim(mode: 'tram' | 'frenzy' | 'blackout' | 'rush', n = 1, records?: Records) {
  const sim = new Sim({ mode, debug: true, seed: 42, records });
  for (let i = 0; i < n; i++) sim.addPlayer(`p${i}`, `P${i}`, i);
  sim.begin();
  return sim;
}
function run(sim: Sim, seconds: number, each?: () => void) {
  const all: GameEvent[] = [];
  for (let t = 0; t < seconds; t += SIM_DT) {
    sim.step(SIM_DT);
    each?.();
    all.push(...sim.events);
    sim.events = [];
  }
  return all;
}
/** a sim with no mode spawning: stays in the countdown so we can test enemies in isolation */
function sandbox(n = 1) {
  const sim = mkSim('tram', n);
  sim.phase = 'wave';
  (sim.mode as any).tick = () => {};
  return sim;
}
function memRecords(): Records & { data: Record<string, number> } {
  const data: Record<string, number> = {};
  return {
    data,
    get: (k, n) => data[`${k}${n}`] ?? null,
    submit: (k, n, v) => {
      const c = data[`${k}${n}`];
      const better = c === undefined || (k === 'rush' ? v < c : v > c);
      if (better) data[`${k}${n}`] = v;
      return better;
    },
  };
}

describe('enemy attacks you can learn', () => {
  it('penguin slides belly-first and overshoots when you sidestep', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 25; p.protect = 0;
    const e = sim.spawnEnemy('penguin', 0, 33);
    e.atkCd = 0;
    run(sim, 3, () => {
      if (e.st === ES.Windup && e.t < 0.1) p.x = 3; // sidestep right before the slide
    });
    expect(p.hp).toBe(100);
    expect(e.z).toBeLessThan(25 - 3); // slid way past where the chimp was
  });

  it('penguin slide hits a chimp who stands still', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 25; p.protect = 0;
    const e = sim.spawnEnemy('penguin', 0, 33);
    e.atkCd = 0;
    run(sim, 2);
    expect(p.hp).toBeLessThan(100);
  });

  it('flamingo pulls its head back before spitting', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 25; p.protect = 0; p.god = true;
    const e = sim.spawnEnemy('flamingo', 0, 36);
    e.atkCd = 0;
    let sawWindup = false, spitAfterWindup = false;
    run(sim, 2, () => {
      if (e.st === ES.Windup) sawWindup = true;
      if (sim.projs.some((q) => q.kind === 'spit')) spitAfterWindup = sawWindup;
    });
    expect(sawWindup).toBe(true);
    expect(spitAfterWindup).toBe(true);
  });

  it('rhino scrapes, charges, and is stunned when it hits a wall', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 64; p.protect = 0;
    const e = sim.spawnEnemy('rhino', 0, 50);
    e.atkCd = 0;
    let scraped = false, stunned = false;
    run(sim, 4, () => {
      if (e.st === ES.Windup) { scraped = true; p.x = 5; }
      if (e.st === ES.Stunned) stunned = true;
    });
    expect(scraped).toBe(true);
    expect(stunned).toBe(true);
    expect(p.hp).toBe(100);
    expect(sim.dmgMul(Object.assign({}, e, { st: ES.Stunned }))).toBe(2);
  });

  it('peels trip a charging rhino', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 25; p.god = true;
    const e = sim.spawnEnemy('rhino', 0, 42);
    e.atkCd = 0;
    sim.addHazard('peel', 0, 34, { r: 0.8, life: 10, level: 1 });
    const ev = run(sim, 2.5);
    expect(ev.some((x) => x.e === 'trip' && x.id === e.id)).toBe(true);
    expect(sim.hazards.filter((h) => h.kind === 'peel').length).toBe(0);
  });

  it('elephant rears up and sends a shockwave you can jump over', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 30; p.protect = 0;
    const el = sim.spawnEnemy('elephant', 0, 18);
    el.atkCd = 0;
    let reared = false;
    run(sim, 1.5, () => {
      if (el.st === ES.Windup) reared = true;
      el.x = 0; el.z = 18;
    });
    expect(reared).toBe(true);
    expect(sim.hazards.some((h) => h.kind === 'shock')).toBe(true);

    const s2 = sandbox();
    const a = s2.players.get('p0')!;
    a.x = 6; a.z = 30; a.protect = 0; a.y = 1.0; // mid-jump
    s2.addHazard('shock', 0, 30, { r: 1, maxR: 20, speed: 10, dmg: 25 });
    run(s2, 1);
    expect(a.hp).toBe(100);
    const s3 = sandbox();
    const b = s3.players.get('p0')!;
    b.x = 6; b.z = 30; b.protect = 0; b.y = 0;
    s3.addHazard('shock', 0, 30, { r: 1, maxR: 20, speed: 10, dmg: 25 });
    run(s3, 1);
    expect(b.hp).toBe(75);
  });
});

describe('banana weapons', () => {
  it('bananarang hits going out and coming back; strafing steers the return', () => {
    const paths: number[] = [];
    for (const strafe of [0, -1, 1]) {
      const sim = sandbox();
      const p = sim.players.get('p0')!;
      p.x = 0; p.z = 25; p.god = true;
      p.levels.rang = 1; p.ws.rang.setLevel(1);
      const e = sim.spawnEnemy('penguin', 0, 17);
      e.hp = e.maxHp = 9999;
      let hits = 0, minX = 0, maxX = 0;
      sim.fire('p0', { w: 'rang', ox: 0, oy: 1.3, oz: 25, dx: 0, dy: 0, dz: -1, sid: 1 });
      run(sim, 2.5, () => {
        e.st = ES.Tripped; e.t = 5; e.x = 0; e.z = 17;
        if (sim.projs[0]?.phase === 1) p.x += strafe * 6 * SIM_DT; // strafe while it returns
        for (const pr of sim.projs) { minX = Math.min(minX, pr.x); maxX = Math.max(maxX, pr.x); }
        for (const ev of sim.events) if (ev.e === 'hit' && ev.id === e.id) hits++;
      });
      if (strafe === 0) expect(hits).toBe(2); // out AND back through the same penguin
      else expect(hits).toBeGreaterThanOrEqual(1);
      paths.push(strafe < 0 ? minX : maxX);
    }
    expect(paths[1]).toBeLessThan(-1); // strafed left: rang curved left on the way back
    expect(paths[2]).toBeGreaterThan(1); // strafed right: curved right
  });

  it('bananarang upgrades pierce more enemies', () => {
    const count = (level: number) => {
      const sim = sandbox();
      const p = sim.players.get('p0')!;
      p.x = -5; p.z = 22.3; p.god = true;
      p.levels.rang = level; p.ws.rang.setLevel(level);
      const es = [0, 1, 2, 3, 4, 5, 6].map((i) => sim.spawnEnemy('penguin', -3 + i, 22));
      es.forEach((e) => (e.hp = e.maxHp = 9999));
      sim.fire('p0', { w: 'rang', ox: -4, oy: 1.0, oz: 22.3, dx: 1, dy: 0, dz: 0, sid: 1 });
      const hit = new Set<number>();
      run(sim, 0.5, () => {
        es.forEach((e, i) => { e.st = ES.Tripped; e.t = 9; e.x = -3 + i; e.z = 22; });
        for (const ev of sim.events) if (ev.e === 'hit') hit.add(ev.id);
      });
      return hit.size;
    };
    expect(count(1)).toBe(3);
    expect(count(2)).toBe(6);
    expect(count(3)).toBe(7);
  });

  it('blaster level 3 fires a 3-banana spread', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.levels.blaster = 3; p.ws.blaster.setLevel(3);
    sim.fire('p0', { w: 'blaster', ox: p.x, oy: 1.3, oz: p.z, dx: 0, dy: 0, dz: -1, sid: 7 });
    expect(sim.projs.filter((q) => q.kind === 'banana').length).toBe(3);
  });

  it('goo peels burst into puddles that slow a crowd', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 25; p.god = true;
    p.levels.popper = 2; p.ws.popper.setLevel(2);
    sim.fire('p0', { w: 'popper', ox: 0, oy: 1.3, oz: 25, dx: 0, dy: 0.1, dz: -1, sid: 3 });
    run(sim, 1.5);
    const puddle = sim.hazards.find((h) => h.kind === 'puddle');
    expect(puddle).toBeTruthy();
    const e = sim.spawnEnemy('penguin', puddle!.x, puddle!.z);
    run(sim, 0.1);
    expect(e.slow).toBe(0.5);
  });

  it('shop shows price + effect and upgrades are bought per player', () => {
    const offers = shopOffers({ blaster: 1, rang: 0, popper: 0 });
    for (const o of offers) {
      expect(o.price).toBeGreaterThan(0);
      expect(o.effect.length).toBeGreaterThan(10);
    }
    expect(offers[0].price).toBe(WEAPONS.blaster.levels[1].price);
    const sim = mkSim('tram', 2);
    sim.shopOpen = true;
    sim.players.get('p0')!.bucks = 100;
    expect(sim.buy('p0', 'blaster:2')).toBeNull();
    expect(sim.players.get('p0')!.levels.blaster).toBe(2);
    expect(sim.players.get('p1')!.levels.blaster).toBe(1);
    expect(sim.buy('p1', 'blaster:2')).toMatch(/Not enough/);
  });
});

describe('economy, co-op and scaling', () => {
  it('every teammate earns Banana Bucks and the first upgrade is affordable after wave 1 (tram)', () => {
    const sim = mkSim('tram', 2);
    run(sim, 30, () => {
      for (const e of [...sim.enemies]) sim.killEnemy(e, 'p0');
    });
    expect(sim.phase).toBe('intermission');
    for (const p of sim.players.values()) expect(p.bucks).toBeGreaterThanOrEqual(100);
  });

  it('first upgrade is affordable early in every mode', () => {
    const fr = mkSim('frenzy');
    run(fr, 1);
    fr.debugCmd('p0', 'skip', null);
    run(fr, 30, () => { for (const e of [...fr.enemies]) fr.killEnemy(e, 'p0'); });
    expect(fr.players.get('p0')!.bucks).toBeGreaterThanOrEqual(100);

    const bo = mkSim('blackout');
    run(bo, 3.5);
    bo.debugCmd('p0', 'skip', null);
    run(bo, 0.5);
    expect(bo.players.get('p0')!.bucks).toBeGreaterThanOrEqual(100);

    const ru = mkSim('rush');
    run(ru, 3.5);
    ru.debugCmd('p0', 'skip', null);
    run(ru, 0.2);
    expect(ru.players.get('p0')!.bucks).toBeGreaterThanOrEqual(100);
  });

  it('difficulty scales with group size', () => {
    const one = mkSim('tram', 1);
    const four = mkSim('tram', 4);
    run(one, 3.1);
    run(four, 3.1);
    const q1 = (one.mode as any).spawner.queue.length + one.enemies.length;
    const q4 = (four.mode as any).spawner.queue.length + four.enemies.length;
    expect(q4).toBeGreaterThan(q1 * 2.5);
    const e1 = one.spawnEnemy('penguin', 0, 20);
    const e4 = four.spawnEnemy('penguin', 0, 20);
    expect(e4.maxHp).toBeGreaterThan(e1.maxHp);
  });

  it('teammates revive downed chimps', () => {
    const sim = sandbox(2);
    const a = sim.players.get('p0')!, b = sim.players.get('p1')!;
    sim.downPlayer(b);
    expect(b.st).toBe('down');
    a.x = b.x + 1; a.z = b.z;
    run(sim, 3.2);
    expect(b.st).toBe('alive');
    expect(a.revives).toBe(1);
  });

  it('downed chimps bleed out without help', () => {
    const sim = sandbox(2);
    const b = sim.players.get('p1')!;
    sim.players.get('p0')!.x = 30;
    sim.downPlayer(b);
    run(sim, 31);
    expect(b.st).toBe('dead');
  });
});

describe('four modes run to completion', () => {
  it('Last Tram Out: five waves, elephant, tram boarding win', () => {
    const sim = mkSim('tram', 2);
    let guard = 0;
    while (sim.phase !== 'tram' && guard++ < 400) {
      sim.debugCmd('p0', 'skip', null);
      run(sim, 0.5);
    }
    expect(sim.phase).toBe('tram');
    expect(sim.wave).toBe(6);
    run(sim, 5.5);
    expect(sim.open.has('door')).toBe(true);
    const md = sim.snapshot(0).md;
    expect(md.tram?.st).toBe('open');
    sim.debugCmd('p0', 'board', { id: 'p0' });
    run(sim, 0.3);
    expect(sim.snapshot(0).md.tram?.aboard).toEqual(['p0']);
    expect(sim.result).toBeNull(); // p1 still needs help
    sim.debugCmd('p0', 'board', null);
    run(sim, 0.3);
    expect(sim.result?.win).toBe(true);
    expect(sim.result?.stats.every((s) => s.escaped)).toBe(true);
  });

  it('Last Tram Out: tram leaves without stragglers', () => {
    const sim = mkSim('tram', 2);
    sim.debugCmd('p0', 'toTram', null);
    run(sim, 0.5);
    sim.debugCmd('p0', 'board', { id: 'p0' });
    sim.debugCmd('p0', 'tramTime', 0.5);
    run(sim, 1);
    expect(sim.result?.title).toBe('THE TRAM LEFT');
    expect(sim.result?.stats.find((s) => s.id === 'p1')?.escaped).toBe(false);
  });

  it('Feeding Frenzy: twists every third wave and a score', () => {
    const rec = memRecords();
    const sim = mkSim('frenzy', 1, rec);
    sim.vote('p0', 2);
    const banners: string[] = [];
    while (sim.wave < 9 || sim.phase !== 'wave') {
      sim.debugCmd('p0', 'skip', null);
      const ev = run(sim, 0.2, () => { for (const e of [...sim.enemies]) sim.killEnemy(e, 'p0'); });
      for (const e of ev) if (e.e === 'banner') banners.push(e.text);
      if (sim.wave > 12) break;
    }
    expect((sim.mode as any).enc).toBe(2);
    expect(banners.filter((b) => b.startsWith('TWIST')).length).toBe(3);
    sim.players.get('p0')!.selfRevives = 0;
    sim.downPlayer(sim.players.get('p0')!);
    run(sim, 0.2);
    expect(sim.result).toBeTruthy();
    const score = sim.snapshot(0).md.frenzy!.score;
    expect(score).toBeGreaterThanOrEqual(8000);
    expect(rec.data.frenzy1).toBe(score);
  });

  it('Zoo Blackout: generators in any order light the zoo and open shortcuts', () => {
    const sim = mkSim('blackout');
    run(sim, 3.5);
    expect(sim.open.has('g0')).toBe(false);
    const mode = sim.mode as any;
    const p = sim.players.get('p0')!;
    p.god = true;
    // grab a battery, deliver to the Gift Shop generator first (index 2)
    const b = mode.batteries[0];
    sim.teleport(p, b.x, b.z);
    run(sim, 0.2);
    expect(p.carrying).toBe(b.id);
    // carrier can still fire the blaster
    const before = sim.projs.length;
    sim.fire('p0', { w: 'blaster', ox: p.x, oy: 1.3, oz: p.z, dx: 0, dy: 0, dz: -1, sid: 9 });
    expect(sim.projs.length).toBe(before + 1);
    sim.teleport(p, -30, 44.5);
    run(sim, 0.2);
    expect(mode.gens).toEqual([false, false, true]);
    expect(sim.open.has('g2')).toBe(true);
    sim.debugCmd('p0', 'skip', null);
    run(sim, 0.2);
    sim.debugCmd('p0', 'skip', null);
    run(sim, 0.2);
    expect(sim.result?.win).toBe(true);
    expect(['g0', 'g1', 'g2'].every((g) => sim.open.has(g as any))).toBe(true);
  });

  it('Zoo Blackout: lights die = loss', () => {
    const sim = mkSim('blackout');
    run(sim, 3.5);
    sim.debugCmd('p0', 'light', 0.5);
    run(sim, 1);
    expect(sim.result?.win).toBe(false);
  });

  it('Boss Rush: three bosses in their own arenas, clear time recorded', () => {
    const rec = memRecords();
    const sim = mkSim('rush', 2, rec);
    const seen: string[] = [];
    let guard = 0;
    while (!sim.result && guard++ < 200) {
      run(sim, 0.5);
      const boss = sim.enemies.find((e) => e.id === sim.bossId);
      if (boss && !seen.includes(boss.type)) {
        seen.push(boss.type);
        const p = sim.players.get('p0')!;
        expect(Math.hypot(p.x - boss.x, p.z - boss.z)).toBeLessThan(40); // players are in that arena
      }
      sim.debugCmd('p0', 'skip', null);
    }
    expect(seen).toEqual(['king', 'armorRhino', 'elephant']);
    expect(sim.result?.win).toBe(true);
    expect(rec.data.rush2).toBeGreaterThan(0);
    expect(sim.result?.record?.isBest).toBe(true);
  });

  it('armored rhino loses plates when it slams into its arena wall', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    sim.teleport(p, 300, 15);
    p.protect = 0;
    const r = sim.spawnEnemy('armorRhino', 300, -5);
    r.atkCd = 0;
    run(sim, 4, () => { if (r.st === ES.Windup) p.x = 306; });
    expect(r.armor).toBeLessThan(3);
  });
});
