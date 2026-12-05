import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../shared/constants';
import { MAPS, MAP_IDS, type MapId } from '../../shared/maps';
import { ES, type GameEvent } from '../../shared/protocol';
import { RoomCore } from '../../shared/room';
import { ammoPrice, classicPrice } from '../../shared/sim/economy';
import { Sim, type Records } from '../../shared/sim/Sim';
import { eliteFor, roundCount, roundHpMul, roundKind, roundMix } from '../../shared/sim/survival';
import { PERKS, PRICES, WEAPON_IDS, WEAPONS, type WeaponId } from '../../shared/weapons';

type Mode = 'tram' | 'frenzy' | 'blackout' | 'rush';
function mkSim(mode: Mode, n = 1, records?: Records, map: MapId = 'promenade') {
  const sim = new Sim({ mode, map, debug: true, seed: 42, records });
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
/** a sim whose mode never spawns anything, so enemies and weapons can be tested in isolation */
function sandbox(n = 1, mode: Mode = 'tram') {
  const sim = mkSim(mode, n);
  sim.phase = 'wave';
  (sim.mode as any).tick = () => {};
  return sim;
}
function memRecords(): Records & { data: Record<string, number> } {
  const data: Record<string, number> = {};
  return {
    data,
    get: (k, n) => data[`${k}#${n}`] ?? null,
    submit: (k, n, v) => {
      const c = data[`${k}#${n}`];
      const better = c === undefined || (k === 'rush' ? v < c : v > c);
      if (better) data[`${k}#${n}`] = v;
      return better;
    },
  };
}
function arm(sim: Sim, id: string, w: WeaponId, ripe = false) {
  const p = sim.players.get(id)!;
  sim.econ.give(p, w, ripe);
  return p;
}
function shoot(sim: Sim, id: string, x: number, z: number, dx: number, dz: number, extra: { ch?: number; y?: number; dy?: number } = {}) {
  const p = sim.players.get(id)!;
  p.x = x;
  p.z = z;
  sim.fire(id, { s: p.slot, ox: x, oy: (extra.y ?? p.y) + 1.25, oz: z, dx, dy: extra.dy ?? 0, dz, sid: 1, ch: extra.ch });
}
function tough(e: { hp: number; maxHp: number; st: number; t: number }, hp = 99999) {
  e.hp = e.maxHp = hp;
}

// ====================================================================== enemies

describe('enemy attacks you can learn', () => {
  it('penguin slides belly-first and overshoots when you sidestep', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 25; p.protect = 0;
    const e = sim.spawnEnemy('penguin', 0, 33);
    e.atkCd = 0;
    run(sim, 3, () => {
      if (e.st === ES.Windup && e.t < 0.1) p.x = 3;
    });
    expect(p.hp).toBe(100);
    expect(e.z).toBeLessThan(25 - 3);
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
    p.x = 0; p.z = 25; p.god = true;
    const e = sim.spawnEnemy('flamingo', 0, 36);
    e.atkCd = 0;
    let sawWindup = false, spitAfterWindup = false;
    run(sim, 2, () => {
      if (e.st === ES.Windup) sawWindup = true;
      if (sim.projs.some((q) => q.kind === 'spit')) spitAfterWindup = sawWindup;
    });
    expect(spitAfterWindup).toBe(true);
  });

  it('rhino keeps its hoof scrape, charges, and is stunned when it hits a wall', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 64; p.protect = 0;
    const e = sim.spawnEnemy('rhino', 0, 50);
    e.atkCd = 0;
    let scraped = false, stunned = false;
    const ev = run(sim, 4, () => {
      if (e.st === ES.Windup) { scraped = true; p.x = 5; }
      if (e.st === ES.Stunned) stunned = true;
    });
    expect(scraped).toBe(true);
    expect(ev.some((x) => x.e === 'cue' && x.k === 'scrape')).toBe(true);
    expect(stunned).toBe(true);
    expect(p.hp).toBe(100);
    expect(sim.dmgMul(Object.assign({}, e, { st: ES.Stunned, markT: 0 }))).toBe(2);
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

  it('elephant rears up, sends a jumpable shockwave, and is dazed after its third stomp', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 30; p.god = true;
    const el = sim.spawnEnemy('elephant', 0, 18);
    el.atkCd = 0;
    let reared = false, dazed = false;
    run(sim, 14, () => {
      if (el.st === ES.Windup) reared = true;
      if (el.st === ES.Stunned) dazed = true;
      el.x = 0; el.z = 18;
    });
    expect(reared).toBe(true);
    expect(dazed).toBe(true);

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

  it('a tortoise shell blocks shots from the front and shields the penguins behind it, not from the flank', () => {
    const sim = sandbox();
    arm(sim, 'p0', 'blaster');
    const t = sim.spawnEnemy('tortoise', 0, 17);
    const pg = sim.spawnEnemy('penguin', 0, 14.6);
    for (const e of [t, pg]) { e.st = ES.Recover; e.t = 99; }
    t.yaw = 0; // facing +z, toward the chimp
    const hp0 = t.hp, pgHp = pg.hp;
    shoot(sim, 'p0', 0, 25, 0, -1);
    const ev = run(sim, 0.5, () => { t.st = ES.Recover; pg.st = ES.Recover; });
    expect(ev.some((x) => x.e === 'block' && x.id === t.id)).toBe(true);
    expect(t.hp).toBe(hp0);
    expect(pg.hp).toBe(pgHp);
    sim.players.get('p0')!.slots[0]!.cd = 0;
    shoot(sim, 'p0', 8, 17, -1, 0);
    run(sim, 0.5, () => { t.st = ES.Recover; });
    expect(t.hp).toBeLessThan(hp0);
  });

  it('penguins march in a tortoise’s shadow instead of rushing ahead', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 28; p.god = true;
    const t = sim.spawnEnemy('tortoise', 0, 10);
    const pg = sim.spawnEnemy('penguin', 3, 9);
    run(sim, 2);
    expect(pg.z).toBeLessThan(t.z); // behind the shell
    expect(pg.st).not.toBe(ES.Attack);
  });

  it('a howler that finishes its call brings reinforcements; interrupting it does not', () => {
    const call = (interrupt: boolean) => {
      const sim = sandbox();
      const p = sim.players.get('p0')!;
      p.x = 0; p.z = 30; p.god = true;
      const h = sim.spawnEnemy('howler', 0, 15);
      h.callCd = 0;
      const ev = run(sim, 5, () => {
        if (interrupt && h.st === ES.Call && h.t < 3) sim.damageEnemy(h, h.maxHp * 0.31, 'p0');
      });
      return { n: sim.enemies.length, ev };
    };
    const done = call(false);
    expect(done.ev.some((e) => e.e === 'call' && e.done)).toBe(true);
    expect(done.n).toBeGreaterThanOrEqual(5);
    const cut = call(true);
    expect(cut.ev.some((e) => e.e === 'call' && !e.done)).toBe(true);
    expect(cut.n).toBe(1);
  });

  it('a hyena laughs before it lunges', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 25; p.god = true;
    const h = sim.spawnEnemy('hyena', 0, 30);
    h.atkCd = 0;
    let order = '';
    const ev = run(sim, 3, () => {
      if (h.st === ES.Windup && !order.endsWith('W')) order += 'W';
      if (h.st === ES.Attack && !order.endsWith('A')) order += 'A';
    });
    expect(order.startsWith('WA')).toBe(true);
    expect(ev.some((e) => e.e === 'cue' && e.k === 'laugh')).toBe(true);
  });

  it('python constricts a chimp; teammates break the hold with damage', () => {
    const sim = sandbox(2);
    const a = sim.players.get('p0')!, b = sim.players.get('p1')!;
    a.x = 0; a.z = 25; a.protect = 0;
    b.x = 6; b.z = 30; b.god = true;
    const py = sim.spawnEnemy('python', 0, 17);
    py.atkCd = 0;
    let held = false;
    run(sim, 3, () => {
      if (a.heldBy) held = true;
      if (b.heldBy) sim.release(b);
    });
    expect(held || a.heldBy !== 0).toBe(true);
    if (a.heldBy) sim.damageEnemy(py, py.maxHp * 0.09, 'p1');
    run(sim, 0.2);
    expect(a.heldBy).toBe(0);
    expect(py.st).toBe(ES.Stunned);
  });

  it('walrus barks, belly-slides and is stranded when it slams a wall', () => {
    const sim = sandbox();
    const p = sim.players.get('p0')!;
    p.x = 0; p.z = 64; p.god = true;
    const w = sim.spawnEnemy('walrus', 0, 48);
    w.atkCd = 0;
    let barked = false, stranded = false;
    run(sim, 4, () => {
      if (w.st === ES.Windup) { barked = true; p.x = 6; }
      if (w.st === ES.Stunned) stranded = true;
    });
    expect(barked).toBe(true);
    expect(stranded).toBe(true);
  });
});

// ====================================================================== the arsenal

describe('the fruit arsenal: 13 weapons, each with a Ripened form', () => {
  it('every weapon has a name, role, price/source and a Ripened upgrade that changes behaviour', () => {
    expect(WEAPON_IDS.length).toBe(13);
    for (const w of WEAPON_IDS) {
      const d = WEAPONS[w];
      expect(d.ripe.name).not.toBe(d.name);
      expect(d.ripe.effect.length).toBeGreaterThan(20);
      expect(d.desc.length).toBeGreaterThan(20);
      if (d.source === 'kiosk') expect(d.price).toBeGreaterThan(0);
    }
    expect(WEAPONS.lunar.source).toBe('crate');
  });

  it('Banana Blaster: Ripened hits fork into two bananas', () => {
    const sim = sandbox();
    arm(sim, 'p0', 'blaster', true);
    const e = sim.spawnEnemy('flamingo', 0, 19);
    tough(e);
    e.st = ES.Recover; e.t = 99;
    shoot(sim, 'p0', 0, 25, 0, -1);
    let forks = 0;
    run(sim, 0.3, () => { forks = Math.max(forks, sim.projs.filter((q) => q.split).length); });
    expect(forks).toBe(2);
  });

  it('Bananarang hits going out and coming back; strafing steers the return; Ripened splits on the way back', () => {
    const paths: number[] = [];
    for (const strafe of [0, -1, 1]) {
      const sim = sandbox();
      const p = arm(sim, 'p0', 'rang');
      p.god = true;
      const e = sim.spawnEnemy('penguin', 0, 17);
      tough(e);
      let hits = 0, minX = 0, maxX = 0;
      shoot(sim, 'p0', 0, 25, 0, -1);
      run(sim, 2.5, () => {
        e.st = ES.Tripped; e.t = 5; e.x = 0; e.z = 17;
        if (sim.projs[0]?.phase === 1) p.x += strafe * 6 * SIM_DT;
        for (const pr of sim.projs) { minX = Math.min(minX, pr.x); maxX = Math.max(maxX, pr.x); }
        for (const ev of sim.events) if (ev.e === 'hit' && ev.id === e.id) hits++;
      });
      if (strafe === 0) expect(hits).toBe(2);
      paths.push(strafe < 0 ? minX : maxX);
    }
    expect(paths[1]).toBeLessThan(-1);
    expect(paths[2]).toBeGreaterThan(1);

    const sim = sandbox();
    arm(sim, 'p0', 'rang', true);
    shoot(sim, 'p0', 0, 25, 0, -1);
    let most = 0;
    run(sim, 1.2, () => { most = Math.max(most, sim.projs.filter((q) => q.kind === 'rang').length); });
    expect(most).toBe(3);
  });

  it('Peel Popper: peels trip; Ripened peels burst into slick puddles', () => {
    const sim = sandbox();
    arm(sim, 'p0', 'popper', true);
    shoot(sim, 'p0', 0, 25, 0, -1, { dy: 0.1 });
    run(sim, 1.5);
    const puddle = sim.hazards.find((h) => h.kind === 'puddle');
    expect(puddle).toBeTruthy();
    const e = sim.spawnEnemy('flamingo', puddle!.x, puddle!.z);
    run(sim, 0.1);
    expect(e.slow).toBeCloseTo(0.6);
  });

  it('Twin Nanners: fast alternating shots; Ripened fires both at once and the reload drops peel traps', () => {
    const sim = sandbox();
    const p = arm(sim, 'p0', 'twin', true);
    shoot(sim, 'p0', 0, 25, 0, -1);
    expect(sim.projs.length).toBe(2);
    const w = sim.held(p)!;
    w.ammo = 1;
    w.cd = 0;
    shoot(sim, 'p0', 0, 25, 0, -1);
    expect(w.reloading).toBe(true);
    expect(sim.hazards.filter((h) => h.kind === 'peel').length).toBe(2);
  });

  it('Bunch Breaker: three pellets on one animal staggers it; Ripened quake flips a tortoise', () => {
    const sim = sandbox();
    arm(sim, 'p0', 'breaker');
    const e = sim.spawnEnemy('flamingo', 0, 22);
    tough(e);
    shoot(sim, 'p0', 0, 25, 0, -1);
    run(sim, 0.2);
    expect(e.st).toBe(ES.Tripped);

    const s2 = sandbox();
    arm(s2, 'p0', 'breaker', true);
    const t = s2.spawnEnemy('tortoise', 0, 21);
    tough(t);
    t.yaw = 0;
    shoot(s2, 'p0', 0, 25, 0, -1);
    run(s2, 0.1);
    expect(t.st).toBe(ES.Tripped); // flipped belly-up
    expect(s2.snapshot(0).en[0][10] & 32).toBe(32);
  });

  it('Cavendish Repeater: a burst is three slugs; Ripened bursts mark the target for +25% team damage', () => {
    const sim = sandbox();
    const p = arm(sim, 'p0', 'cavendish', true);
    const e = sim.spawnEnemy('flamingo', 0, 15);
    tough(e);
    e.st = ES.Recover; e.t = 99;
    const before = sim.held(p)!.ammo;
    shoot(sim, 'p0', 0, 25, 0, -1, { y: 0, dy: 0.02 });
    expect(sim.held(p)!.ammo).toBe(before - 3);
    run(sim, 0.4, () => { e.st = ES.Recover; });
    expect(e.markT).toBeGreaterThan(0);
    expect(sim.dmgMul(e)).toBeCloseTo(1.25);
  });

  it('Plantain Pike: charge is validated against server time; a full charge pierces a line and flips tortoises', () => {
    const sim = sandbox();
    const p = arm(sim, 'p0', 'pike');
    run(sim, 1.2);
    const es = [0, 1, 2, 3].map((i) => sim.spawnEnemy('flamingo', 0, 20 - i * 1.5));
    es.forEach((e) => tough(e));
    shoot(sim, 'p0', 0, 25, 0, -1, { ch: 1 });
    expect(sim.projs[0].charge).toBe(1);
    run(sim, 0.4, () => es.forEach((e) => { e.st = ES.Recover; e.t = 9; }));
    expect(es.every((e) => e.hp < e.maxHp)).toBe(true);
    // immediately firing again: the client claims a full charge but no time has passed
    sim.held(p)!.cd = 0;
    shoot(sim, 'p0', 0, 25, 0, -1, { ch: 1 });
    expect(sim.projs[sim.projs.length - 1].charge).toBeLessThan(0.6);

    const s2 = sandbox();
    arm(s2, 'p0', 'pike', true);
    run(s2, 1.2);
    const t = s2.spawnEnemy('tortoise', 0, 18);
    tough(t);
    t.yaw = 0; t.st = ES.Recover; t.t = 9;
    shoot(s2, 'p0', 0, 25, 0, -1, { ch: 1 });
    run(s2, 0.3);
    expect(t.st).toBe(ES.Tripped);
    expect(s2.hazards.some((h) => h.kind === 'skewer')).toBe(true);
  });

  it('Banana Belt: overheating locks it up; the Ripened Hot Belt vents a fire ring instead', () => {
    for (const ripe of [false, true]) {
      const sim = sandbox();
      const p = arm(sim, 'p0', 'belt', ripe);
      const w = sim.held(p)!;
      w.heat = 0.99;
      shoot(sim, 'p0', 0, 25, 0, -1);
      if (ripe) {
        expect(w.lockT).toBe(0);
        expect(sim.hazards.some((h) => h.kind === 'fire')).toBe(true);
      } else expect(w.lockT).toBeGreaterThan(2);
    }
  });

  it('Frost Splitter: freezes; a teammate’s heavy hit shatters it and both earn Bucks', () => {
    const sim = sandbox(2, 'frenzy');
    arm(sim, 'p0', 'frost');
    arm(sim, 'p1', 'cavendish');
    const e = sim.spawnEnemy('hyena', 0, 18);
    const near = sim.spawnEnemy('hyena', 1.5, 18);
    tough(e, 2000);
    tough(near, 2000);
    shoot(sim, 'p0', 0, 25, 0, -1, { dy: 0.0 });
    run(sim, 0.3, () => { near.st = ES.Recover; near.t = 9; near.x = 1.5; near.z = 18; });
    expect(e.st).toBe(ES.Frozen);
    const a0 = sim.players.get('p0')!.bucks, b0 = sim.players.get('p1')!.bucks;
    const hp = e.hp;
    sim.damageEnemy(e, 40, 'p1');
    expect(hp - e.hp).toBe(100); // ×2.5
    expect(near.hp).toBeLessThan(2000); // shatter splash
    expect(sim.players.get('p0')!.bucks).toBeGreaterThan(a0);
    expect(sim.players.get('p1')!.bucks).toBeGreaterThan(b0);
  });

  it('Static Bunch: chains to 3 packed animals; Thunder chains to 7 and stuns', () => {
    for (const [ripe, want] of [[false, 4], [true, 8]] as const) {
      const sim = sandbox();
      arm(sim, 'p0', 'static', ripe);
      const es = Array.from({ length: 9 }, (_, i) => sim.spawnEnemy('flamingo', (i % 3) * 1.6 - 1.6, 16 - Math.floor(i / 3) * 1.6));
      es.forEach((e) => { tough(e); e.st = ES.Recover; e.t = 9; });
      shoot(sim, 'p0', 0, 25, 0, -1, { dy: 0.03 });
      run(sim, 0.3, () => es.forEach((e) => { if (e.st !== ES.Tripped) { e.st = ES.Recover; e.t = 9; } }));
      expect(es.filter((e) => e.hp < e.maxHp).length).toBe(want);
      if (ripe) expect(es.some((e) => e.st === ES.Tripped)).toBe(true);
    }
  });

  it('Toffee Pods: pods stick to animals; shooting one sets off a chain reaction', () => {
    const sim = sandbox();
    arm(sim, 'p0', 'toffee');
    const e = sim.spawnEnemy('flamingo', 0, 19);
    tough(e);
    e.st = ES.Recover; e.t = 9;
    shoot(sim, 'p0', 0, 25, 0, -1, { dy: 0.05 });
    run(sim, 0.5, () => { e.st = ES.Recover; });
    expect(sim.hazards.some((h) => h.kind === 'pod' && h.stuck === e.id)).toBe(true);

    const s2 = sandbox();
    arm(s2, 'p0', 'blaster');
    for (const x of [0, 2, 4]) s2.addHazard('pod', x, 15, { y: 0.15, r: 3, life: 4, dmg: 70, owner: 'p0' });
    s2.players.get('p0')!.y = -1.1; // aim at floor height
    shoot(s2, 'p0', 0, 25, 0, -1, { y: -1.1 });
    const ev = run(s2, 0.7);
    expect(ev.filter((x) => x.e === 'boom' && x.k === 'pod').length).toBe(3);
  });

  it('Smoothie Sprayer: heals teammates in the cone; small self-heal when solo', () => {
    const sim = sandbox(2);
    const a = arm(sim, 'p0', 'smoothie');
    const b = sim.players.get('p1')!;
    b.hp = 40; b.x = 0; b.z = 21;
    shoot(sim, 'p0', 0, 25, 0, -1);
    expect(b.hp).toBeGreaterThan(40);
    expect(a.healed).toBeGreaterThan(0);

    const solo = sandbox();
    const s = arm(solo, 'p0', 'smoothie');
    s.hp = 50;
    const e = solo.spawnEnemy('flamingo', 0, 22);
    tough(e);
    shoot(solo, 'p0', 0, 25, 0, -1);
    expect(s.hp).toBeGreaterThan(50);
    expect(s.hp).toBeLessThanOrEqual(54);
  });

  it('Lunar Bunch: a well pulls animals together, then flings them', () => {
    const sim = sandbox();
    arm(sim, 'p0', 'lunar');
    const es = [[-3, 15], [3, 15], [0, 12]].map(([x, z]) => sim.spawnEnemy('flamingo', x, z));
    es.forEach((e) => tough(e));
    sim.addHazard('well', 0, 15, { y: 0, r: 7, life: 1.2, dmg: 160, owner: 'p0' });
    let closest = 9;
    const ev = run(sim, 1.3, () => { closest = Math.min(closest, Math.hypot(es[0].x, es[0].z - 15)); });
    expect(closest).toBeLessThan(1.5);
    expect(ev.some((x) => x.e === 'boom' && x.k === 'fling')).toBe(true);
    expect(es.every((e) => e.hp < e.maxHp)).toBe(true);
  });
});

// ====================================================================== survival: rounds, economy, maps

describe('Feeding Frenzy survival rounds', () => {
  it('rounds escalate: penguins first, new species in order, elites every 5th, bosses every 10th', () => {
    const types = (n: number) => roundMix(n, roundCount(n, 1)).map(([t]) => t);
    expect(types(1)).toEqual(['penguin']);
    expect(types(2)).toEqual(['penguin']);
    expect(types(3)).toContain('flamingo');
    expect(types(4)).toContain('hyena');
    expect(types(5)).not.toContain('tortoise');
    expect(types(6)).toContain('tortoise');
    expect(types(7)).toContain('howler');
    expect(types(8)).toContain('rhino');
    expect(roundCount(10, 1)).toBeGreaterThan(roundCount(3, 1) * 2);
    expect(roundCount(5, 4)).toBeGreaterThan(roundCount(5, 1) * 2.5);
    expect([5, 10, 15, 20].map(roundKind)).toEqual(['elite', 'boss', 'elite', 'boss']);
    expect([5, 15, 25].map(eliteFor)).toEqual(['king', 'armorRhino', 'alpha']);
    expect(roundHpMul(20, 'penguin')).toBe(1); // fodder never gets spongy
    expect(roundHpMul(20, 'rhino')).toBeGreaterThan(2);
  });

  it('round 2 ends with enough Bucks for ONE of: a gate, a kiosk weapon, or saving up', () => {
    const sim = mkSim('frenzy');
    let guard = 0;
    while (!(sim.phase === 'intermission' && sim.wave === 2) && guard++ < 4000) {
      run(sim, 0.1, () => {
        for (const e of [...sim.enemies]) if (e.st !== ES.Emerge) sim.damageEnemy(e, e.hp, 'p0');
      });
    }
    const b = sim.players.get('p0')!.bucks;
    expect(b).toBeGreaterThanOrEqual(750); // the cheapest gate
    expect(b).toBeGreaterThanOrEqual(WEAPONS.twin.price);
    expect(b).toBeLessThan(750 + WEAPONS.popper.price); // but not both
  });

  it('a round banner and trader break with ready-up', () => {
    const sim = mkSim('frenzy', 2);
    const ev = run(sim, 5.2);
    expect(ev.some((e) => e.e === 'wave' && e.n === 1 && e.text === 'ROUND 1')).toBe(true);
    sim.debugCmd('p0', 'skip', null);
    run(sim, 0.2);
    expect(sim.phase).toBe('intermission');
    expect(sim.phaseT).toBeGreaterThan(20);
    sim.setReady('p0');
    sim.setReady('p1');
    run(sim, 3.2);
    expect(sim.phase).toBe('wave');
    expect(sim.wave).toBe(2);
  });

  it('animals emerge only from entrances in open zones; opening a gate adds its entrances', () => {
    const sim = mkSim('frenzy');
    const mode = sim.mode as any;
    expect([...mode.active]).toEqual(['plaza']);
    sim.players.get('p0')!.god = true;
    const ev = run(sim, 15);
    const ents = new Set(ev.filter((e) => e.e === 'emerge').map((e) => (e as any).ent));
    expect(ents.size).toBeGreaterThan(0);
    for (const id of ents) expect(MAPS.promenade.entrances.find((x) => x.id === id)!.zone).toBe('plaza');
    sim.econ.openGate('hall', 'p0');
    expect(mode.active.has('hall')).toBe(true);
  });

  it('gates are paid in a shared pool and open for everyone', () => {
    const sim = sandbox(2, 'frenzy');
    const [a, b] = [sim.players.get('p0')!, sim.players.get('p1')!];
    a.bucks = 500; b.bucks = 500;
    sim.teleport(a, 0, -27);
    sim.teleport(b, 1, -27);
    expect(sim.use('p0', 'hall')).toBeNull();
    a.useT = 0;
    expect(sim.use('p0', 'hall')).toBeNull();
    a.useT = 0;
    expect(sim.use('p0', 'hall')).toMatch(/Need/);
    expect(sim.econ.paid.hall).toBe(500);
    expect(sim.snapshot(0).md.surv!.paid.hall).toBe(500);
    expect(sim.use('p1', 'hall')).toBeNull();
    expect(sim.world.isOpen('hall')).toBe(true);
    expect(b.bucks).toBe(250);
    // the barricade is gone: walk straight through
    const r = sim.world.resolveCircle(0, -29, 0.45, 0.05, 1.5);
    expect(r.hit).toBe(false);
  });

  it('kiosks sell a weapon (two slots, the new one replaces the held weapon when full) and refill ammo', () => {
    const sim = sandbox(1, 'frenzy');
    const p = sim.players.get('p0')!;
    sim.teleport(p, 22.5, -8);
    p.bucks = 5000;
    expect(sim.use('p0', 'k_twin')).toBeNull();
    expect(p.slots.map((w) => w?.id)).toEqual(['blaster', 'twin']);
    expect(p.slot).toBe(1);
    sim.held(p)!.ammo = 3;
    sim.held(p)!.reserve = 0;
    p.useT = 0;
    const before = p.bucks;
    expect(sim.use('p0', 'k_twin')).toBeNull();
    expect(before - p.bucks).toBe(ammoPrice('twin', false));
    expect(sim.held(p)!.ammo).toBe(WEAPONS.twin.base.mag);
    sim.teleport(p, -22.5, 8);
    p.useT = 0;
    expect(sim.use('p0', 'k_popper')).toBeNull();
    expect(p.slots.map((w) => w?.id)).toEqual(['blaster', 'popper']);
    sim.swap('p0', 0);
    expect(sim.held(p)!.id).toBe('blaster');
  });

  it('power turns on the Ripening Press and perk stands; perks are lost when downed', () => {
    const sim = sandbox(1, 'frenzy');
    const p = sim.players.get('p0')!;
    p.bucks = 20000;
    sim.teleport(p, 38, 32.5);
    expect(sim.use('p0', 'press')).toMatch(/power/);
    sim.teleport(p, -8, -54.5);
    p.useT = 0;
    expect(sim.use('p0', 'power')).toBeNull();
    expect(sim.econ.power).toBe(true);
    sim.teleport(p, 38, 32.5);
    p.useT = 0;
    expect(sim.use('p0', 'press')).toBeNull();
    expect(sim.held(p)!.ripe).toBe(true);
    expect(p.bucks).toBe(20000 - PRICES.press + 100);
    sim.teleport(p, -12.5, -33);
    p.useT = 0;
    expect(sim.use('p0', 'perk_quick')).toBeNull();
    expect(p.perks.has('quick')).toBe(true);
    run(sim, 0.1);
    expect(sim.held(p)!.reloadMul).toBeCloseTo(0.6);
    p.selfRevives = 0;
    sim.downPlayer(p);
    expect(p.perks.size).toBe(0);
    expect(PERKS.quick.price).toBeGreaterThan(0);
  });

  it('the Mystery Produce Crate rolls a weapon, offers it to the roller, and moves after a rotten banana', () => {
    const sim = sandbox(1, 'frenzy');
    const p = sim.players.get('p0')!;
    p.bucks = 50000;
    const spot = sim.world.def.interact.find((i) => i.id === sim.econ.crate.spot)!;
    sim.teleport(p, spot.x + 1.5, spot.z, 0, spot.y);
    expect(sim.use('p0', spot.id)).toBeNull();
    run(sim, 3.1);
    expect(sim.econ.crate.st).toBe('offer');
    const w = sim.econ.crate.w!;
    p.useT = 0;
    expect(sim.use('p0', spot.id)).toBeNull();
    expect(p.slots.some((s) => s?.id === w)).toBe(true);
    // keep rolling until the crate wanders off
    let moved = false;
    for (let i = 0; i < 10 && !moved; i++) {
      p.useT = 0;
      const b = p.bucks;
      sim.use('p0', spot.id);
      run(sim, 3.1);
      if (sim.econ.crate.st === 'moving') {
        moved = true;
        expect(p.bucks).toBe(b); // refunded
      } else {
        p.useT = 0;
        sim.use('p0', spot.id);
      }
    }
    expect(moved).toBe(true);
    run(sim, 6.2);
    expect(sim.econ.crate.spot).not.toBe(spot.id);
  });

  it('kills, assists, revives and healing all earn per-player Bucks so support keeps pace', () => {
    const sim = sandbox(2, 'frenzy');
    const [a, b] = [sim.players.get('p0')!, sim.players.get('p1')!];
    for (let i = 0; i < 10; i++) {
      const e = sim.spawnEnemy('flamingo', 0, 20 + i);
      sim.damageEnemy(e, e.maxHp * 0.4, 'p1'); // support softens up
      sim.damageEnemy(e, e.maxHp, 'p0'); // carry gets the kill
    }
    expect(a.kills).toBe(10);
    expect(b.assists).toBe(10);
    a.hp = 20;
    sim.healPlayer(a, 60, 'p1');
    sim.downPlayer(a);
    sim.revivePlayer(a, 'p1');
    expect(b.bucks).toBeGreaterThan(a.bucks * 0.75);
  });

  it('a wipe shows the map, round reached, team stats and saves the best round per map', () => {
    const rec = memRecords();
    const sim = mkSim('frenzy', 1, rec, 'glasshouse');
    while (sim.wave < 3 || sim.phase !== 'wave') {
      sim.debugCmd('p0', 'skip', null);
      run(sim, 0.2);
    }
    const p = sim.players.get('p0')!;
    p.selfRevives = 0;
    sim.downPlayer(p);
    run(sim, 0.2);
    expect(sim.result?.map).toBe('glasshouse');
    expect(sim.result?.round).toBe(3);
    expect(sim.result?.stats[0].earned).toBeGreaterThanOrEqual(0);
    expect(rec.data['survival:glasshouse#1']).toBe(3);
    expect(sim.result?.record?.isBest).toBe(true);
  });

  it('elite and boss rounds bring the right animals on each map', () => {
    for (const [map, boss] of [['promenade', 'elephant'], ['glasshouse', 'python'], ['polar', 'walrus']] as const) {
      const sim = mkSim('frenzy', 1, undefined, map);
      sim.players.get('p0')!.god = true;
      run(sim, 5.2);
      sim.debugCmd('p0', 'round', 5);
      run(sim, 2);
      expect(sim.enemies.some((e) => e.type === 'king')).toBe(true);
      sim.debugCmd('p0', 'round', 10);
      run(sim, 2);
      expect(sim.enemies.some((e) => e.type === boss)).toBe(true);
      expect(sim.snapshot(0).md.boss).toBeTruthy();
    }
  });
});

describe('maps', () => {
  for (const id of MAP_IDS) {
    it(`${id}: every kiosk, perk, crate spot, power switch and gate is reachable once open`, () => {
      const sim = mkSim('frenzy', 1, undefined, id);
      for (const g of sim.world.def.gates) sim.world.setOpen(g.id, true);
      sim.nav.rebuild(sim.world);
      const st = sim.world.def.starts[0];
      sim.nav.compute([st]);
      const unreachable: string[] = [];
      const reach = (x: number, y: number, z: number) => {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          for (const r of [1.4, 2.2]) if (isFinite(sim.nav.distAt(x + Math.cos(a) * r, z + Math.sin(a) * r, y))) return true;
        }
        return false;
      };
      for (const it of sim.world.def.interact) if (!reach(it.x, it.y, it.z)) unreachable.push(it.id);
      for (const g of sim.world.def.gates) if (!reach(g.x, g.y, g.z)) unreachable.push(g.id);
      for (const e of sim.world.def.entrances) if (!reach(e.x, e.y, e.z)) unreachable.push(e.id);
      expect(unreachable).toEqual([]);
    });

    it(`${id}: no walkway is cut in two (each zone is one connected area)`, () => {
      const sim = mkSim('frenzy', 1, undefined, id);
      for (const g of sim.world.def.gates) sim.world.setOpen(g.id, true);
      sim.nav.rebuild(sim.world);
      sim.nav.compute([sim.world.def.starts[0]]);
      for (const zn of sim.world.def.zones) {
        let ok = 0, cut = 0;
        for (const r of zn.rects)
          for (let x = r.minX + 0.5; x < r.maxX; x += 1)
            for (let z = r.minZ + 0.5; z < r.maxZ; z += 1) {
              const nd = sim.nav.nodeAt(x, z, zn.y ?? 0);
              if (nd < 0) continue;
              if (isFinite(sim.nav.distAt(x, z, zn.y ?? 0))) ok++;
              else cut++;
            }
        expect(cut / Math.max(1, ok + cut), `${zn.id}: ${cut} stranded cells`).toBeLessThan(0.03);
      }
    });

    it(`${id}: with only the start area open, animals still reach the team`, () => {
      const sim = mkSim('frenzy', 1, undefined, id);
      const p = sim.players.get('p0')!;
      p.god = true;
      run(sim, 25);
      expect(sim.enemies.length).toBeGreaterThan(0);
      const close = sim.enemies.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 8).length;
      expect(close).toBeGreaterThan(0);
    });
  }

  it('the host picks the map in the lobby; everyone gets it', () => {
    const sent: any[] = [];
    const room = new RoomCore('ABCD', false, (_to, type, data) => sent.push([type, data]), { now: () => 0, debug: true });
    const a = room.join('A', 0) as any;
    const b = room.join('B', 1) as any;
    room.handle(b.id, 'map', { map: 'polar' });
    expect(room.map).toBe('promenade');
    room.handle(a.id, 'map', { map: 'glasshouse' });
    expect(room.info().map).toBe('glasshouse');
    room.handle(a.id, 'mode', { mode: 'frenzy' });
    room.handle(a.id, 'start', {});
    expect(room.sim?.mapId).toBe('glasshouse');
  });
});

// ====================================================================== co-op and the classic modes

describe('co-op and scaling', () => {
  it('teammates revive downed chimps', () => {
    const sim = sandbox(2);
    const a = sim.players.get('p0')!, b = sim.players.get('p1')!;
    sim.downPlayer(b);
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

  it('difficulty scales with group size (classic)', () => {
    const one = mkSim('tram', 1);
    const four = mkSim('tram', 4);
    run(one, 3.1);
    run(four, 3.1);
    const q1 = (one.mode as any).spawner.queue.length + one.enemies.length;
    const q4 = (four.mode as any).spawner.queue.length + four.enemies.length;
    expect(q4).toBeGreaterThan(q1 * 2.5);
    expect(four.spawnEnemy('penguin', 0, 20).maxHp).toBeGreaterThan(one.spawnEnemy('penguin', 0, 20).maxHp);
  });

  it('classic modes: team Bucks buy weapons and Ripening at the between-wave cart', () => {
    const sim = mkSim('tram', 2);
    run(sim, 30, () => { for (const e of [...sim.enemies]) sim.killEnemy(e, 'p0'); });
    expect(sim.phase).toBe('intermission');
    const p = sim.players.get('p0')!;
    expect(p.bucks).toBeGreaterThanOrEqual(classicPrice('popper'));
    expect(sim.players.get('p1')!.bucks).toBeGreaterThanOrEqual(classicPrice('popper'));
    p.bucks = 5000;
    expect(sim.buy('p0', 'rang')).toBeNull();
    expect(sim.held(p)!.id).toBe('rang');
    expect(sim.buy('p0', 'ripe')).toBeNull();
    expect(sim.held(p)!.ripe).toBe(true);
    expect(sim.held(p)!.infinite).toBe(true);
    expect(sim.buy('p1', 'lunar')).toBe('Unknown item');
  });
});

describe('classic modes still run to completion', () => {
  it('Last Tram Out: five waves, elephant, tram boarding win', () => {
    const sim = mkSim('tram', 2);
    let guard = 0;
    while (sim.phase !== 'tram' && guard++ < 400) {
      sim.debugCmd('p0', 'skip', null);
      run(sim, 0.5);
    }
    expect(sim.phase).toBe('tram');
    run(sim, 5.5);
    expect(sim.open.has('door')).toBe(true);
    sim.debugCmd('p0', 'board', { id: 'p0' });
    run(sim, 0.3);
    expect(sim.result).toBeNull();
    sim.debugCmd('p0', 'board', null);
    run(sim, 0.3);
    expect(sim.result?.win).toBe(true);
  });

  it('Zoo Blackout: generators light the zoo and open shortcuts; the carrier can still shoot', () => {
    const sim = mkSim('blackout');
    run(sim, 3.5);
    expect(sim.open.has('g0')).toBe(false);
    const mode = sim.mode as any;
    const p = sim.players.get('p0')!;
    p.god = true;
    const b = mode.batteries[0];
    sim.teleport(p, b.x, b.z);
    run(sim, 0.2);
    expect(p.carrying).toBe(b.id);
    const before = sim.projs.length;
    shoot(sim, 'p0', p.x, p.z, 0, -1);
    expect(sim.projs.length).toBe(before + 1);
    sim.teleport(p, -30, 44.5);
    run(sim, 0.2);
    expect(mode.gens).toEqual([false, false, true]);
    sim.debugCmd('p0', 'skip', null);
    run(sim, 0.2);
    sim.debugCmd('p0', 'skip', null);
    run(sim, 0.2);
    expect(sim.result?.win).toBe(true);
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
        expect(Math.hypot(p.x - boss.x, p.z - boss.z)).toBeLessThan(40);
      }
      sim.debugCmd('p0', 'skip', null);
    }
    expect(seen).toEqual(['king', 'armorRhino', 'elephant']);
    expect(sim.result?.win).toBe(true);
    expect(rec.data['rush#2']).toBeGreaterThan(0);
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

describe('map starts', () => {
  it('every survival start position is free to move from on every map', async () => {
    const { MAPS } = await import('../../shared/maps');
    const { World } = await import('../../shared/world/World');
    for (const def of Object.values(MAPS)) {
      const w = new World(def, 'survival');
      for (const s of def.starts) {
        for (const [dx, dz] of [[0, -0.3], [0, 0.3], [0.3, 0], [-0.3, 0]]) {
          const r = w.resolveCircle(s.x + dx, s.z + dz, 0.45, s.y + 0.05, 1.5);
          expect(r.hit, `${def.id} start ${s.x},${s.z} blocked moving ${dx},${dz}`).toBe(false);
        }
      }
    }
  });
});
