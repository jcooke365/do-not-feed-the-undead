// Weapons: server-side fire validation, projectiles and weapon hazards for all 13 fruit weapons
// (base and Ripened behaviour).
import { GRAVITY, PLAYER_HP } from '../constants';
import { ES, type ProjKind } from '../protocol';
import type { WeaponState } from '../weapons';
import { flipEnemy, freezeEnemy, shellBlocks, staggerEnemy, tripEnemy } from './ai';
import type { Sim } from './Sim';
import { ENEMY_DEF, type Enemy, type Hazard, type Player, type Proj } from './types';

export interface FireMsg {
  s: number;
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
  sid: number;
  ch?: number;
  alt?: number;
}

const lastFire = new WeakMap<WeaponState, number>();
const DEG = Math.PI / 180;

/** Parameter t∈[0,1] of the point on segment (x0,z0)→(x1,z1) closest to (px,pz). */
export function closestT(x0: number, z0: number, x1: number, z1: number, px: number, pz: number) {
  const dx = x1 - x0,
    dz = z1 - z0;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-9) return 0;
  return Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / l2));
}

function rotY(dx: number, dz: number, a: number): [number, number] {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [dx * c - dz * s, dx * s + dz * c];
}

/** Twin Nanners (Ripened): the reload tosses both empty peels as trip traps. */
export function onReloadStart(s: Sim, p: Player, w: WeaponState) {
  if (w.id !== 'twin' || !w.ripe) return;
  for (const side of [-1, 1]) {
    const x = p.x + Math.cos(p.yaw) * side * 0.9,
      z = p.z - Math.sin(p.yaw) * side * 0.9;
    s.addHazard('peel', x, z, { y: p.y, r: 0.8, life: 10, level: 1 });
  }
}

export function fireWeapon(s: Sim, p: Player, m: FireMsg) {
  if ((m.s === 0 || m.s === 1) && p.slots[m.s] && m.s !== p.slot) {
    if (p.carrying >= 0 && p.slots[m.s]!.id !== 'blaster') return;
    p.slot = m.s;
  }
  const w = s.held(p);
  if (!w) return;
  if (p.carrying >= 0 && w.id !== 'blaster') return; // battery carriers only have a free hand for the blaster
  if (!w.canFire(0.65)) return;
  const def = w.def;
  const st = w.stats;

  const dl = Math.hypot(m.dx, m.dy, m.dz) || 1;
  const dx = m.dx / dl;
  const dy = m.dy / dl;
  const dz = m.dz / dl;
  if (!isFinite(dx + dy + dz)) return;
  let ox = m.ox,
    oy = m.oy,
    oz = m.oz;
  if (!isFinite(ox + oy + oz) || Math.hypot(ox - p.x, oz - p.z) > 2 || Math.abs(oy - (p.y + 1.25)) > 2) {
    ox = p.x;
    oy = p.y + 1.25;
    oz = p.z;
  }

  // charge weapons: never trust more charge than time has passed since the last shot
  let ch = 1;
  if (def.fire === 'charge') {
    const since = s.time - (lastFire.get(w) ?? -10);
    ch = Math.max(0, Math.min(1, Number(m.ch) || 0, since - st.interval * 0.65 + 0.15));
  }
  const burst = def.fire === 'burst' ? Math.max(1, Math.min(st.count, w.ammo)) : 1;
  if (burst > 1) w.ammo -= burst - 1;
  const wasReloading = w.reloading;
  const r = w.fire();
  lastFire.set(w, s.time);
  p.shots.set(w.id, (p.shots.get(w.id) ?? 0) + 1);
  if (!wasReloading && w.reloading) onReloadStart(s, p, w);
  if (st.interval >= 0.2) s.events.push({ e: 'fired', id: p.id, w: w.id, ripe: w.ripe });

  if (r === 'overheat' && w.ripe) {
    // Hot Belt vents a ring of burning syrup
    s.addHazard('fire', p.x, p.z, { y: p.y, r: 4.5, life: 3, dmg: 32, owner: p.id });
    s.events.push({ e: 'boom', x: p.x, y: p.y + 0.3, z: p.z, r: 4.5, k: 'fire' });
  }

  if (def.proj === 'spray') {
    spray(s, p, w, ox, oy, oz, dx, dy, dz);
    return;
  }

  const kind: ProjKind = def.proj === 'banana' ? 'banana' : (def.proj as ProjKind);
  const group = w.id === 'breaker' ? new Map<number, number>() : undefined;
  const n = def.fire === 'burst' ? burst : st.count;
  for (let i = 0; i < n; i++) {
    let rx = dx,
      rz = dz,
      ry = dy;
    if (def.fire !== 'burst' && n > 1) {
      [rx, rz] = rotY(dx, dz, (i - (n - 1) / 2) * (st.spread / Math.max(1, n - 1)) * DEG);
    } else if (st.spread > 0 && n === 1) {
      // random cone (belt)
      [rx, rz] = rotY(dx, dz, (s.rand() - 0.5) * st.spread * DEG);
      ry += (s.rand() - 0.5) * st.spread * DEG * 0.6;
    }
    let vy = ry * st.speed;
    if (kind === 'peel') vy += 4;
    else if (kind === 'pod') vy += 2.5;
    const pr: Proj = {
      id: s.id(), kind, owner: p.id, x: ox + rx * 0.4, y: oy + ry * 0.4, z: oz + rz * 0.4,
      vx: rx * st.speed, vy, vz: rz * st.speed, life: st.life, maxLife: st.life,
      dmg: kind === 'pike' ? Math.round(st.dmg * (0.3 + 0.7 * ch)) : st.dmg,
      pierce: kind === 'pike' ? Math.max(1, Math.round(st.pierce * ch)) : st.pierce, radius: st.radius, ripe: w.ripe, phase: 0,
      hit: new Set(), sid: i === 0 ? m.sid : m.sid * 10 + i, grav: st.gravity * GRAVITY, weapon: w.id, charge: ch,
      delay: def.fire === 'burst' ? i * 0.07 : 0, split: false, group,
    };
    s.projs.push(pr);
  }
  if (kind === 'pike' && ch >= 0.95 && w.ripe) {
    // Skewer Pike: a full charge leaves a skewer line on the ground
    const g = s.world.groundAt(p.x, p.z, p.y + 0.5);
    let len = 2;
    while (len < 20 && !s.world.pointBlocked(ox + dx * len, oy - 0.6, oz + dz * len)) len += 1;
    s.addHazard('skewer', ox, oz, { y: g > -50 ? g : p.y, r: len, life: 6, dmg: 30, angle: Math.atan2(dx, dz), owner: p.id });
  }
  if (w.id === 'breaker' && w.ripe) quake(s, p, dx, dz, st.range, st.dmg);
}

/** Bunch Quake: a cone shockwave that knocks the front row back and flips tortoises. */
function quake(s: Sim, p: Player, dx: number, dz: number, range: number, dmg: number) {
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  for (const e of [...s.enemies]) {
    const ex = e.x - p.x,
      ez = e.z - p.z;
    const d = Math.hypot(ex, ez);
    if (d > range + e.r || Math.abs(e.y - p.y) > 2) continue;
    if (d > 0.5 && (ex * dx + ez * dz) / d < Math.cos(40 * DEG)) continue;
    s.damageEnemy(e, dmg * 0.7, p.id, { splash: true, kind: 'quake' });
    if (e.hp <= 0) continue;
    flipEnemy(s, e);
    if (!ENEMY_DEF[e.type].boss) {
      e.pullX = e.x + (ex / (d || 1)) * 3;
      e.pullZ = e.z + (ez / (d || 1)) * 3;
      e.pullT = 0.3;
    }
  }
  s.events.push({ e: 'boom', x: p.x + dx * 2, y: p.y + 0.2, z: p.z + dz * 2, r: range, k: 'quake' });
}

/** Smoothie Sprayer: short damage cone that heals teammates. */
function spray(s: Sim, p: Player, w: WeaponState, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number) {
  const st = w.stats;
  const cosHalf = Math.cos((st.spread / 2) * DEG);
  let hits = 0;
  for (const e of [...s.enemies]) {
    const def = ENEMY_DEF[e.type];
    const ex = e.x - ox,
      ey = e.y + def.height * 0.5 - oy,
      ez = e.z - oz;
    const d = Math.hypot(ex, ey, ez);
    if (d > st.range + e.r) continue;
    if (d > e.r + 0.3 && (ex * dx + ey * dy + ez * dz) / d < cosHalf) continue;
    if (!s.world.hasLOS(ox, oy, oz, e.x, e.y + def.height * 0.5, e.z)) continue;
    s.damageEnemy(e, st.dmg, p.id, { splash: true, kind: 'smoothie' });
    hits++;
  }
  const heal = st.dmg * 0.9;
  for (const q of s.players.values()) {
    if (q === p || q.st !== 'alive') continue;
    const ex = q.x - ox,
      ey = q.y + 0.9 - oy,
      ez = q.z - oz;
    const d = Math.hypot(ex, ey, ez);
    const inCone = d < st.range && (ex * dx + ey * dy + ez * dz) / (d || 1) > cosHalf;
    if (inCone || Math.hypot(q.x - p.x, q.z - p.z) < 3) s.healPlayer(q, heal, p.id);
  }
  if (s.players.size === 1 && hits) s.healPlayer(p, Math.min(4, hits * 2), p.id);
  if (w.ripe) {
    const a = s.hazards.find((h) => h.kind === 'aura' && h.owner === p.id);
    if (a) a.life = 1.5;
    else s.addHazard('aura', p.x, p.z, { y: p.y, r: 4, life: 1.5, owner: p.id, level: 2 });
  }
  s.events.push({ e: 'spray', id: p.id, ripe: w.ripe });
}

// ------------------------------------------------------------------ projectiles

function triggerPod(h: Hazard) {
  if (h.armed) return;
  h.armed = true;
  h.life = Math.min(h.life, h.level > 1 ? 0.5 : 0.08);
}

function popPod(s: Sim, h: Hazard) {
  h.life = 0;
  s.events.push({ e: 'boom', x: h.x, y: h.y, z: h.z, r: h.r, k: 'pod' });
  for (const e of [...s.enemies]) {
    const d = Math.hypot(e.x - h.x, e.z - h.z);
    if (d > h.r + e.r || Math.abs(e.y - h.y) > 2.5) continue;
    s.damageEnemy(e, h.dmg * (d < h.r * 0.5 ? 1 : 0.7), h.owner, { splash: true, kind: 'toffee' });
    if (h.level > 1 && e.hp > 0 && e.type === 'tortoise') flipEnemy(s, e);
  }
  // chain reaction
  for (const o of s.hazards) {
    if (o !== h && o.kind === 'pod' && o.life > 0 && Math.hypot(o.x - h.x, o.z - h.z) < h.r + 0.6 && Math.abs(o.y - h.y) < 3) {
      o.armed = true;
      o.life = Math.min(o.life, 0.15);
    }
  }
}

function addWell(s: Sim, pr: Proj, x: number, y: number, z: number) {
  const w = s.world;
  const base = { y: Math.max(w.groundAt(x, z, y + 0.5), y - 1.5), r: 7, life: 1.2, dmg: pr.dmg, owner: pr.owner, level: pr.ripe ? 2 : 1 };
  if (pr.ripe) {
    const l = Math.hypot(pr.vx, pr.vz) || 1;
    const px = -pr.vz / l,
      pz = pr.vx / l;
    s.addHazard('well', x + px * 2.5, z + pz * 2.5, base);
    s.addHazard('well', x - px * 2.5, z - pz * 2.5, base);
  } else s.addHazard('well', x, z, base);
  s.events.push({ e: 'boom', x, y, z, r: 2, k: 'lunar' });
}

function stickPod(s: Sim, pr: Proj, x: number, y: number, z: number, on: Enemy | null) {
  const range = s.players.get(pr.owner)?.slots.find((w) => w?.id === 'toffee')?.stats.range ?? (pr.ripe ? 3.8 : 3);
  s.addHazard('pod', x, z, { y, r: range, life: 4, dmg: pr.dmg, owner: pr.owner, level: pr.ripe ? 2 : 1, stuck: on ? on.id : 0 });
}

/** Returns true if the projectile is used up. */
function onHit(s: Sim, pr: Proj, e: Enemy, head: boolean): boolean {
  const w = pr.weapon;
  switch (pr.kind) {
    case 'banana':
    case 'belt':
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: w });
      if (w === 'blaster' && pr.ripe && !pr.split) {
        // Split Peel: the hit forks into two half-damage bananas
        for (const side of [-1, 1]) {
          const [vx, vz] = rotY(pr.vx, pr.vz, side * 22 * DEG);
          s.projs.push({ ...pr, id: s.id(), vx, vz, dmg: Math.round(pr.dmg * 0.5), split: true, life: 0.5, hit: new Set([e.id]), sid: 0 });
        }
      }
      return true;
    case 'slug':
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: w });
      if (pr.ripe && e.hp > 0) {
        e.markT = 5;
        e.markBy = pr.owner;
      }
      return true;
    case 'pellet': {
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: w });
      if (pr.group && e.hp > 0) {
        const c = (pr.group.get(e.id) ?? 0) + 1;
        pr.group.set(e.id, c);
        if (c === 3) staggerEnemy(s, e, 0.7);
      }
      return true;
    }
    case 'pike':
      if (pr.charge >= 0.95 && e.type === 'tortoise') flipEnemy(s, e);
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: w });
      return --pr.pierce <= 0;
    case 'frost': {
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: 'frost' });
      if (e.hp > 0) freezeEnemy(s, e, pr.owner);
      if (pr.ripe) {
        for (const o of s.enemies) if (o !== e && Math.hypot(o.x - e.x, o.z - e.z) < 3 + o.r) freezeEnemy(s, o, pr.owner);
      }
      s.events.push({ e: 'boom', x: e.x, y: e.y + ENEMY_DEF[e.type].height * 0.5, z: e.z, r: pr.ripe ? 3 : 1, k: 'frost' });
      return true;
    }
    case 'bolt': {
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: 'static' });
      const maxN = pr.ripe ? 7 : 3;
      const range = pr.ripe ? 4 : 3;
      const done = new Set([e.id]);
      const pts = [e.x, e.y + 1, e.z];
      let cur = e;
      if (pr.ripe && e.hp > 0) staggerEnemy(s, e, 0.6);
      for (let k = 0; k < maxN; k++) {
        let nx: Enemy | null = null;
        let nd = Infinity;
        for (const o of s.enemies) {
          if (done.has(o.id) || Math.abs(o.y - cur.y) > 2.5) continue;
          const d = Math.hypot(o.x - cur.x, o.z - cur.z) - o.r;
          if (d < range && d < nd) {
            nd = d;
            nx = o;
          }
        }
        if (!nx) break;
        done.add(nx.id);
        pts.push(nx.x, nx.y + 1, nx.z);
        cur = nx;
        s.damageEnemy(nx, pr.dmg * 0.75, pr.owner, { splash: true, kind: 'static' });
        if (pr.ripe && nx.hp > 0) staggerEnemy(s, nx, 0.6);
      }
      if (pts.length > 3) s.events.push({ e: 'chain', pts: pts.map((v) => Math.round(v * 10) / 10) });
      return true;
    }
    case 'pod':
      stickPod(s, pr, e.x, e.y + ENEMY_DEF[e.type].height * 0.6, e.z, e);
      return true;
    case 'lunar':
      addWell(s, pr, e.x, e.y + 1, e.z);
      return true;
    case 'peel':
      s.damageEnemy(e, pr.dmg, pr.owner, { kind: 'popper' });
      if (e.hp > 0) tripEnemy(s, e);
      if (pr.ripe) s.addHazard('puddle', e.x, e.z, { y: e.y, r: 3.6, life: 8, slow: 0.6, level: 2 });
      return true;
    case 'rang': {
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: 'rang' });
      if (--pr.pierce <= 0 && pr.phase === 0) {
        // out of pierce on the way out: turn around early (fresh budget for the return)
        turnRang(s, pr);
        pr.vx = -pr.vx * 0.5;
        pr.vy = -pr.vy * 0.5;
        pr.vz = -pr.vz * 0.5;
        pr.hit.add(e.id);
      }
      return false;
    }
    default:
      s.damageEnemy(e, pr.dmg, pr.owner, { head, kind: w });
      return true;
  }
}

function turnRang(s: Sim, pr: Proj) {
  pr.phase = 1;
  pr.hit.clear();
  pr.pierce = pr.ripe ? 8 : 4;
  if (pr.ripe && !pr.split) {
    // Split-Return: two extra rangs peel off and sweep their own lines home
    for (const side of [-1, 1]) {
      const [vx, vz] = rotY(-pr.vx, -pr.vz, side * 40 * DEG);
      s.projs.push({ ...pr, id: s.id(), vx, vz, vy: -pr.vy, split: true, hit: new Set(), sid: 0, phase: 1, dmg: Math.round(pr.dmg * 0.7) });
    }
  }
}

export function stepProjectiles(s: Sim, dt: number) {
  const world = s.world;
  for (let i = s.projs.length - 1; i >= 0; i--) {
    const pr = s.projs[i];
    if (pr.delay > 0) {
      pr.delay -= dt;
      if (pr.delay > 0) continue;
      // burst follow-up slugs leave from where the shooter is now
      const o = s.players.get(pr.owner);
      if (o) {
        pr.x = o.x;
        pr.y = o.y + 1.25;
        pr.z = o.z;
      }
    }
    pr.life -= dt;
    const ox = pr.x,
      oy = pr.y,
      oz = pr.z;
    let dead = pr.life <= 0;

    if (pr.kind === 'rang') {
      if (pr.phase === 0 && (pr.life < pr.maxLife - 0.6 || world.pointBlocked(pr.x, pr.y, pr.z))) turnRang(s, pr);
      if (pr.phase === 1) {
        const owner = s.players.get(pr.owner);
        if (!owner) dead = true;
        else {
          // homes on the thrower's CURRENT position: strafing steers the return arc
          const dx = owner.x - pr.x,
            dy = owner.y + 1.1 - pr.y,
            dz = owner.z - pr.z;
          const d = Math.hypot(dx, dy, dz) || 1;
          const sp = 25;
          const k = Math.min(1, dt * (pr.split ? 3.5 : 6));
          pr.vx += ((dx / d) * sp - pr.vx) * k;
          pr.vy += ((dy / d) * sp - pr.vy) * k;
          pr.vz += ((dz / d) * sp - pr.vz) * k;
          if (d < 1.3) dead = true;
        }
      }
    } else if (pr.grav) pr.vy -= pr.grav * dt;
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    pr.z += pr.vz * dt;

    if (!pr.owner) {
      // animal spit / venom vs chimps
      for (const p of s.players.values()) {
        if (p.st !== 'alive') continue;
        const dx = p.x - pr.x,
          dz = p.z - pr.z,
          dy = p.y + 0.9 - pr.y;
        if (dx * dx + dz * dz < 0.8 * 0.8 && Math.abs(dy) < 1.1) {
          s.damagePlayer(p, pr.dmg, pr.x - pr.vx * 0.2, pr.z - pr.vz * 0.2);
          dead = true;
          break;
        }
      }
      const g = world.groundAt(pr.x, pr.z, pr.y + 0.3);
      if (!dead && ((g > -50 && pr.y <= g) || world.pointBlocked(pr.x, pr.y, pr.z))) {
        dead = true;
        s.events.push({ e: 'splat', x: pr.x, y: Math.max(g, pr.y), z: pr.z, k: 3 });
      }
      if (dead) s.projs.splice(i, 1);
      continue;
    }

    // shooting a toffee pod sets it off
    if (pr.kind !== 'pod' && pr.kind !== 'lunar') {
      for (const h of s.hazards) {
        if (h.kind !== 'pod' || h.armed) continue;
        const t = closestT(ox, oz, pr.x, pr.z, h.x, h.z);
        const cx = ox + (pr.x - ox) * t,
          cz = oz + (pr.z - oz) * t,
          cy = oy + (pr.y - oy) * t;
        if ((cx - h.x) ** 2 + (cz - h.z) ** 2 < 0.36 && Math.abs(cy - h.y) < 0.7) triggerPod(h);
      }
    }

    // swept hits against enemy cylinders, nearest first (a tortoise shell shields what is behind it)
    if (!dead) {
      const cands: { e: Enemy; t: number; cy: number }[] = [];
      for (const e of s.enemies) {
        if (pr.hit.has(e.id) || e.st === ES.Dive) continue;
        const def = ENEMY_DEF[e.type];
        const t = closestT(ox, oz, pr.x, pr.z, e.x, e.z);
        const cx = ox + (pr.x - ox) * t,
          cz = oz + (pr.z - oz) * t,
          cy = oy + (pr.y - oy) * t;
        const rr = e.r + pr.radius;
        if ((cx - e.x) ** 2 + (cz - e.z) ** 2 > rr * rr) continue;
        if (cy < e.y - 0.3 || cy > e.y + def.height + 0.3) continue;
        cands.push({ e, t, cy });
      }
      cands.sort((a, b) => a.t - b.t);
      for (const c of cands) {
        const e = c.e;
        if (e.hp <= 0) continue;
        if (pr.kind === 'rang' && pr.pierce <= 0) break;
        pr.hit.add(e.id);
        const def = ENEMY_DEF[e.type];
        const head = c.cy > e.y + def.height * def.head;
        if (pr.kind !== 'bolt' && pr.kind !== 'lunar' && pr.kind !== 'pod' && shellBlocks(e, ox, oz) && !(pr.kind === 'pike' && pr.charge >= 0.95)) {
          s.events.push({ e: 'block', id: e.id, x: e.x, y: e.y + 0.8, z: e.z });
          if (pr.kind === 'rang' && pr.phase === 0) {
            turnRang(s, pr);
            pr.vx = -pr.vx * 0.5;
            pr.vz = -pr.vz * 0.5;
            pr.hit.add(e.id);
            continue;
          }
          dead = true;
          break;
        }
        if (onHit(s, pr, e, head)) {
          dead = true;
          break;
        }
      }
    }

    // world collision
    if (!dead) {
      const g = world.groundAt(pr.x, pr.z, pr.y + 0.3);
      const onGround = g > -50 && pr.y <= g + 0.05;
      const blocked = world.pointBlocked(pr.x, pr.y, pr.z);
      switch (pr.kind) {
        case 'rang':
          break;
        case 'peel':
          if (onGround) {
            dead = true;
            s.addHazard('peel', pr.x, pr.z, { y: g, r: 0.8, life: 14, level: pr.ripe ? 2 : 1 });
            if (pr.ripe) s.addHazard('puddle', pr.x, pr.z, { y: g, r: 3.6, life: 8, slow: 0.6, level: 2 });
          } else if (blocked) {
            pr.vx *= -0.3;
            pr.vz *= -0.3;
            pr.x = ox;
            pr.z = oz;
          }
          break;
        case 'pod':
          if (onGround || blocked) {
            dead = true;
            stickPod(s, pr, ox, onGround ? g + 0.15 : oy, oz, null);
          }
          break;
        case 'lunar':
          if (onGround || blocked || pr.life <= dt) {
            dead = true;
            addWell(s, pr, ox, oy, oz);
          }
          break;
        default:
          if (onGround || blocked) {
            dead = true;
            s.events.push({ e: 'splat', x: pr.x, y: Math.max(onGround ? g : pr.y, 0.05), z: pr.z, k: pr.kind === 'frost' ? 4 : 1 });
          }
      }
    } else if (pr.kind === 'lunar' && pr.life <= 0) addWell(s, pr, pr.x, pr.y, pr.z);
    if (dead) {
      const j = s.projs.indexOf(pr);
      if (j >= 0) s.projs.splice(j, 1);
    }
  }
}

// ------------------------------------------------------------------ weapon hazards

export function stepWeaponHazards(s: Sim, dt: number) {
  for (let i = s.hazards.length - 1; i >= 0; i--) {
    const h = s.hazards[i];
    if (!h) continue;
    switch (h.kind) {
      case 'peel':
        h.life -= dt;
        for (const e of s.enemies) {
          if (Math.abs(e.y - h.y) > 1 || Math.hypot(e.x - h.x, e.z - h.z) > e.r + 0.8) continue;
          if (tripEnemy(s, e)) {
            h.life = 0;
            if (h.level >= 2) s.addHazard('puddle', h.x, h.z, { y: h.y, r: 3.6, life: 8, slow: 0.6, level: 2 });
            break;
          }
        }
        break;
      case 'puddle':
        h.life -= dt;
        // Slick puddle: anything charging through it slips
        if (h.level >= 2) {
          for (const e of s.enemies) {
            if (e.st === ES.Attack && Math.hypot(e.x - h.x, e.z - h.z) < h.r && Math.abs(e.y - h.y) < 1) tripEnemy(s, e);
          }
        }
        break;
      case 'pod': {
        if (h.stuck) {
          const e = s.enemies.find((q) => q.id === h.stuck);
          if (e) {
            h.x = e.x;
            h.z = e.z;
            h.y = e.y + ENEMY_DEF[e.type].height * 0.6;
          } else h.stuck = 0;
        }
        h.life -= dt;
        if (h.level > 1 && h.life < 0.5) {
          h.armed = true;
          // Taffy: pull animals in before the pop
          for (const e of s.enemies) {
            if (ENEMY_DEF[e.type].boss || Math.abs(e.y - h.y) > 2.5) continue;
            const d = Math.hypot(e.x - h.x, e.z - h.z);
            if (d < 5.5 && d > 0.6) {
              e.pullX = h.x;
              e.pullZ = h.z;
              e.pullT = Math.max(e.pullT, 0.1);
            }
          }
        }
        if (h.life <= 0) popPod(s, h);
        break;
      }
      case 'well': {
        h.life -= dt;
        for (const e of s.enemies) {
          if (Math.abs(e.y - h.y) > 3) continue;
          const d = Math.hypot(e.x - h.x, e.z - h.z);
          if (d > h.r) continue;
          if (ENEMY_DEF[e.type].boss) e.slow = Math.max(e.slow, 0.6);
          e.pullX = h.x;
          e.pullZ = h.z;
          e.pullT = Math.max(e.pullT, 0.1);
        }
        if (h.life <= 0) {
          // fling!
          const mul = h.level > 1 ? 1.4 : 1;
          for (const e of [...s.enemies]) {
            const d = Math.hypot(e.x - h.x, e.z - h.z);
            if (d > h.r + 1 || Math.abs(e.y - h.y) > 3) continue;
            s.damageEnemy(e, h.dmg * mul * (ENEMY_DEF[e.type].boss ? 0.6 : 1), h.owner, { splash: true, kind: 'lunar' });
            if (e.hp <= 0) continue;
            flipEnemy(s, e);
            if (!ENEMY_DEF[e.type].boss) {
              const a = d > 0.2 ? Math.atan2(e.x - h.x, e.z - h.z) : s.rand() * Math.PI * 2;
              e.pullX = e.x + Math.sin(a) * 6;
              e.pullZ = e.z + Math.cos(a) * 6;
              e.pullT = 0.45;
            }
          }
          s.events.push({ e: 'boom', x: h.x, y: h.y + 1, z: h.z, r: h.r, k: 'fling' });
        }
        break;
      }
      case 'skewer': {
        h.life -= dt;
        h.t += dt;
        if (h.t >= 0.5) {
          h.t = 0;
          const sx = Math.sin(h.angle),
            sz = Math.cos(h.angle);
          for (const e of [...s.enemies]) {
            if (Math.abs(e.y - h.y) > 1.5) continue;
            const along = (e.x - h.x) * sx + (e.z - h.z) * sz;
            if (along < 0 || along > h.r) continue;
            const perp = Math.abs((e.x - h.x) * sz - (e.z - h.z) * sx);
            if (perp < e.r + 0.5) s.damageEnemy(e, h.dmg, h.owner, { splash: true, kind: 'pike' });
          }
        }
        break;
      }
      case 'fire': {
        h.life -= dt;
        h.t += dt;
        if (h.t >= 0.25) {
          h.t = 0;
          for (const e of [...s.enemies]) {
            if (Math.abs(e.y - h.y) < 1.5 && Math.hypot(e.x - h.x, e.z - h.z) < h.r + e.r) s.damageEnemy(e, h.dmg * 0.25, h.owner, { splash: true, kind: 'belt' });
          }
        }
        break;
      }
      case 'aura': {
        const o = s.players.get(h.owner);
        h.life -= dt;
        if (!o || o.st !== 'alive') {
          h.life = 0;
          break;
        }
        h.x = o.x;
        h.z = o.z;
        h.y = o.y;
        h.t += dt;
        if (h.t >= 0.5) {
          h.t = 0;
          for (const q of s.players.values()) {
            if (q.st === 'alive' && q.hp < PLAYER_HP && Math.hypot(q.x - h.x, q.z - h.z) < h.r) s.healPlayer(q, q === o ? 1 : 3, o.id);
          }
        }
        break;
      }
      default:
        continue;
    }
    if (h.life <= 0) {
      const j = s.hazards.indexOf(h);
      if (j >= 0) s.hazards.splice(j, 1);
    }
  }
}
