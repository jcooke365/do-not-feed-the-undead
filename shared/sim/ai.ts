// Enemy AI for every species. Each attack has a readable telegraph state (ES.*) that the client animates.
import { PLAYER_RADIUS } from '../constants';
import { ES } from '../protocol';
import { STEP_UP } from '../world/World';
import type { Sim } from './Sim';
import { ENEMY_DEF, type Enemy, type Player } from './types';

const RALLY_SPEED = 1.4;

// ------------------------------------------------------------------ status helpers (used by weapons too)

/** Peel / slick trip. Returns true if the peel was used. */
export function tripEnemy(s: Sim, e: Enemy): boolean {
  const def = ENEMY_DEF[e.type];
  if (def.boss && e.type !== 'king' && e.type !== 'armorRhino') return false;
  if (e.st === ES.Frozen || e.st === ES.Emerge) return false;
  const charging =
    e.st === ES.Attack && (e.type === 'penguin' || e.type === 'king' || e.type === 'rhino' || e.type === 'armorRhino' || e.type === 'hyena');
  if (charging) {
    if (e.type === 'rhino' || e.type === 'armorRhino') stunEnemy(s, e, 2.6);
    else {
      e.st = e.type === 'king' ? ES.Stunned : ES.Tripped;
      e.t = e.type === 'king' ? 3 : 2.2;
    }
    s.events.push({ e: 'trip', id: e.id });
    return true;
  }
  if ((e.st === ES.Walk || e.st === ES.Call) && !def.boss) {
    if (e.st === ES.Call) interruptCall(s, e);
    e.st = ES.Tripped;
    e.t = 0.9;
    s.events.push({ e: 'trip', id: e.id });
    return true;
  }
  return false;
}

export function stunEnemy(s: Sim, e: Enemy, t: number) {
  e.st = ES.Stunned;
  e.t = t;
  if (e.type === 'armorRhino' && e.armor > 0) {
    e.armor--;
    s.events.push({ e: 'plate', id: e.id });
  }
}

/** Crowd stagger (Breaker pellets, Thunder stun). Bosses shrug it off. */
export function staggerEnemy(s: Sim, e: Enemy, t = 0.6) {
  if (ENEMY_DEF[e.type].boss || e.st === ES.Frozen || e.st === ES.Emerge || e.st === ES.Dive) return;
  if (e.st === ES.Call) interruptCall(s, e);
  if (e.st === ES.Tripped || e.st === ES.Stunned) {
    e.t = Math.max(e.t, t);
    return;
  }
  e.st = ES.Tripped;
  e.t = t;
}

/** Tortoises go belly-up (soft underside exposed for 4 s). Other animals just stagger. */
export function flipEnemy(s: Sim, e: Enemy) {
  if (e.type === 'tortoise') {
    if (e.st !== ES.Tripped) s.events.push({ e: 'trip', id: e.id });
    e.st = ES.Tripped;
    e.t = 4;
    return true;
  }
  staggerEnemy(s, e, 1);
  return false;
}

/** Is a shot coming from (sx,sz) blocked by this tortoise's front shell (110° arc)? */
export function shellBlocks(e: Enemy, sx: number, sz: number) {
  if (e.type !== 'tortoise' || e.st === ES.Tripped || e.st === ES.Frozen) return false;
  const dx = sx - e.x,
    dz = sz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  return (dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw)) / d > Math.cos((55 * Math.PI) / 180);
}

export function freezeEnemy(s: Sim, e: Enemy, by: string, t = 3) {
  if (ENEMY_DEF[e.type].boss) {
    e.slow = Math.max(e.slow, 0.5);
    e.frozenT = Math.max(e.frozenT, 1.2); // bosses get frosted (shatterable) but keep moving, slowed
    e.frozenBy = by;
    return;
  }
  if (e.st === ES.Call) interruptCall(s, e);
  e.frozenT = t;
  e.frozenBy = by;
  e.st = ES.Frozen;
  e.t = t;
}

export function interruptCall(s: Sim, e: Enemy) {
  if (e.st !== ES.Call) return;
  s.events.push({ e: 'call', id: e.id, done: false });
  e.callCd = 14;
  e.callDmg = 0;
  if (e.type === 'alpha') {
    stunEnemy(s, e, 3);
    s.events.push({ e: 'banner', text: 'ALPHA SILENCED!', sub: 'Stunned: double damage for 3 s.' });
  } else {
    e.st = ES.Tripped;
    e.t = 1.2;
  }
}

// ------------------------------------------------------------------ movement

function settle(s: Sim, e: Enemy) {
  const g = s.world.groundAt(e.x, e.z, e.y + STEP_UP);
  if (g > -50) e.y = g;
}

export function moveBy(s: Sim, e: Enemy, mx: number, mz: number) {
  const h = Math.min(2, ENEMY_DEF[e.type].height);
  const r = s.world.resolveCircle(e.x + mx, e.z + mz, e.r, e.y + 0.1, h);
  // never walk off into a hole/pit with no floor
  const g = s.world.groundAt(r.x, r.z, e.y + STEP_UP);
  if (g < -50 || g < e.y - 4) return true;
  e.x = r.x;
  e.z = r.z;
  settle(s, e);
  return r.hit;
}

function moveToward(s: Sim, e: Enemy, tx: number, tz: number, ty: number, speed: number, dt: number, away = false) {
  let dx = tx - e.x,
    dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  if (!away && (d > 3.5 || Math.abs(ty - e.y) > 1)) {
    const f = s.nav.dir(e.x, e.z, e.y);
    if (f) {
      dx = f.x;
      dz = f.z;
    }
  }
  if (away) {
    dx = -dx;
    dz = -dz;
  }
  e.yaw = Math.atan2(away ? -dx : dx, away ? -dz : dz);
  moveBy(s, e, dx * speed * dt, dz * speed * dt);
}

function faceDir(e: Enemy, tx: number, tz: number) {
  const dx = tx - e.x,
    dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  e.dx = dx / d;
  e.dz = dz / d;
  e.yaw = Math.atan2(e.dx, e.dz);
  return d;
}

function los(s: Sim, e: Enemy, p: Player) {
  return s.world.hasLOS(e.x, e.y + 1, e.z, p.x, p.y + 1, p.z);
}

function melee(s: Sim, e: Enemy, p: Player, d: number) {
  if (e.meleeCd <= 0 && d < e.r + 1.0 && Math.abs(p.y - e.y) < 1.6) {
    e.meleeCd = 1.1;
    s.damagePlayer(p, ENEMY_DEF[e.type].melee, e.x, e.z);
  }
}

function contact(s: Sim, e: Enemy, dmg: number, kb: number, hMax = 1.4) {
  const hits: Player[] = [];
  for (const p of s.players.values()) {
    if (p.st !== 'alive' || e.hitSet.has(p.id)) continue;
    if (Math.hypot(p.x - e.x, p.z - e.z) < e.r + PLAYER_RADIUS + 0.15 && p.y - e.y < hMax && p.y - e.y > -0.6) {
      e.hitSet.add(p.id);
      s.damagePlayer(p, dmg, e.x, e.z);
      s.knock(p, e.x, e.z, kb);
      hits.push(p);
    }
  }
  return hits;
}

export function separate(s: Sim) {
  const es = s.enemies;
  for (let i = 0; i < es.length; i++) {
    const a = es[i];
    for (let j = i + 1; j < es.length; j++) {
      const b = es[j];
      if (Math.abs(a.y - b.y) > 1.5) continue;
      const dx = b.x - a.x,
        dz = b.z - a.z;
      const rr = a.r + b.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const push = (rr - d) * 0.5;
      const ax = (dx / d) * push,
        az = (dz / d) * push;
      const wa = ENEMY_DEF[a.type].boss || a.st === ES.Frozen ? 0.1 : 1;
      const wb = ENEMY_DEF[b.type].boss || b.st === ES.Frozen ? 0.1 : 1;
      a.x -= ax * wa;
      a.z -= az * wa;
      b.x += ax * wb;
      b.z += az * wb;
    }
  }
}

// ------------------------------------------------------------------ main step

export function stepEnemy(s: Sim, e: Enemy, dt: number) {
  const def = ENEMY_DEF[e.type];
  if (e.flash > 0) e.flash -= dt;
  if (e.atkCd > 0) e.atkCd -= dt;
  if (e.meleeCd > 0) e.meleeCd -= dt;
  if (e.callCd > 0) e.callCd -= dt;
  if (e.markT > 0) e.markT -= dt;
  if (e.rallyT > 0) e.rallyT -= dt;
  e.t -= dt;

  // frost
  if (e.frozenT > 0) {
    e.frozenT -= dt;
    if (e.frozenT <= 0) {
      e.frozenBy = '';
      if (e.st === ES.Frozen) {
        e.st = ES.Walk;
        e.atkCd = Math.max(e.atkCd, 0.5);
      }
    }
    if (e.st === ES.Frozen) return;
  }
  // gravity wells / taffy pull / fling
  if (e.pullT > 0) {
    e.pullT -= dt;
    const dx = e.pullX - e.x,
      dz = e.pullZ - e.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.3) {
      const sp = Math.min(d / dt, def.boss ? 3 : 11);
      moveBy(s, e, (dx / d) * sp * dt, (dz / d) * sp * dt);
    }
    if (!def.boss) return;
  }
  if (e.st === ES.Emerge) {
    if (e.t <= 0) {
      e.st = ES.Walk;
      e.atkCd = Math.max(e.atkCd, 0.6);
    }
    return;
  }

  // puddle / boss frost slow
  let slow = e.frozenT > 0 ? 0.5 : 0;
  for (const h of s.hazards) {
    if (h.kind === 'puddle' && Math.abs(h.y - e.y) < 1.2 && Math.hypot(e.x - h.x, e.z - h.z) < h.r + e.r * 0.5) slow = Math.max(slow, h.slow);
  }
  e.slow = slow;
  const sm = (1 - slow) * (e.rallyT > 0 ? RALLY_SPEED : 1);
  const p = e.heldPlayer ? s.players.get(e.heldPlayer) ?? null : s.nearestPlayer(e.x, e.z, e.y);
  const speed = def.speed * sm;

  if (e.st === ES.Tripped || e.st === ES.Stunned) {
    if (e.t <= 0) {
      e.st = ES.Walk;
      e.atkCd = Math.max(e.atkCd, 0.6);
    }
    return;
  }
  if (!p && e.st === ES.Walk) return;
  const dist = p ? Math.hypot(p.x - e.x, p.z - e.z) : 99;

  switch (e.type) {
    case 'penguin':
    case 'king':
      return aiPenguin(s, e, p, dist, speed, dt, sm);
    case 'flamingo':
      return aiFlamingo(s, e, p, dist, speed, dt);
    case 'rhino':
    case 'armorRhino':
      return aiRhino(s, e, p, dist, speed, dt, sm);
    case 'elephant':
      return aiElephant(s, e, p, dist, speed, dt);
    case 'hyena':
      return aiHyena(s, e, p, dist, speed, dt, sm);
    case 'tortoise':
      return aiTortoise(s, e, p, dist, speed, dt);
    case 'howler':
    case 'alpha':
      return aiHowler(s, e, p, dist, speed, dt, sm);
    case 'python':
      return aiPython(s, e, p, dist, speed, dt, sm);
    case 'walrus':
      return aiWalrus(s, e, p, dist, speed, dt, sm);
  }
}

function recover(e: Enemy) {
  if (e.t <= 0) e.st = ES.Walk;
}

// ------------------------------------------------------------------ penguins & king

function nearTortoise(s: Sim, e: Enemy) {
  let best: Enemy | null = null;
  let bd = 64;
  for (const o of s.enemies) {
    if (o.type !== 'tortoise' || o.st === ES.Tripped || Math.abs(o.y - e.y) > 1) continue;
    const d = (o.x - e.x) ** 2 + (o.z - e.z) ** 2;
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

function aiPenguin(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
  const king = e.type === 'king';
  const slideSpeed = king ? 15 : 13;
  switch (e.st) {
    case ES.Walk: {
      if (!p) return;
      if (king) {
        e.summonT -= dt;
        e.flopT -= dt;
        if (e.summonT <= 0) {
          e.st = ES.Summon;
          e.t = 0.9;
          s.events.push({ e: 'cue', id: e.id, k: 'summon' });
          return;
        }
        if (e.flopT <= 0 && dist < 9) {
          e.st = ES.Sweep;
          e.t = 0.9;
          return;
        }
      } else {
        // flock behind a tortoise: march in its shadow until the shell is close to the chimps
        const t = dist > 5 ? nearTortoise(s, e) : null;
        if (t) {
          const tp = Math.hypot(p.x - t.x, p.z - t.z) || 1;
          const bx = t.x - ((p.x - t.x) / tp) * (t.r + 1.2) + Math.sin(e.id) * 0.8;
          const bz = t.z - ((p.z - t.z) / tp) * (t.r + 1.2) + Math.cos(e.id) * 0.8;
          if (Math.hypot(bx - e.x, bz - e.z) > 0.6) moveToward(s, e, bx, bz, t.y, Math.max(speed, ENEMY_DEF.tortoise.speed * 1.4), dt);
          e.yaw = Math.atan2(p.x - e.x, p.z - e.z);
          return;
        }
      }
      moveToward(s, e, p.x, p.z, p.y, speed, dt);
      melee(s, e, p, dist);
      const range = king ? 16 : 9;
      if (dist < range && dist > 2 && e.atkCd <= 0 && Math.abs(p.y - e.y) < 1 && los(s, e, p)) {
        e.st = ES.Windup;
        e.t = king ? 1.0 : 0.65;
        faceDir(e, p.x, p.z);
        e.slideT = (dist + (king ? 9 : 6)) / slideSpeed; // overshoots: sidestep it!
      }
      break;
    }
    case ES.Windup:
      if (e.t <= 0) {
        e.st = ES.Attack;
        e.t = e.slideT;
        e.hitSet.clear();
      }
      break;
    case ES.Attack: {
      const hit = moveBy(s, e, e.dx * slideSpeed * sm * dt, e.dz * slideSpeed * sm * dt);
      contact(s, e, king ? 25 : 18, king ? 9 : 6, king ? 1.4 : 0.8);
      if (hit && king && e.t < e.slideT - 0.2) {
        stunEnemy(s, e, 2);
        s.events.push({ e: 'trip', id: e.id });
      } else if (hit || e.t <= 0) {
        e.st = ES.Recover;
        e.t = king ? 0.8 : 0.9;
        e.atkCd = king ? 1.8 : 2.2 + s.rand();
      }
      break;
    }
    case ES.Recover:
      recover(e);
      break;
    case ES.Summon:
      if (e.t <= 0) {
        const n = 3 + Math.min(3, s.playerCount - 1);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          s.spawnEnemy('penguin', e.x + Math.cos(a) * 4, e.z + Math.sin(a) * 4, { y: e.y });
        }
        e.summonT = 13;
        e.st = ES.Walk;
      }
      break;
    case ES.Sweep: {
      // belly flop: hops and lands with a jumpable shockwave
      const base = s.world.groundAt(e.x, e.z, e.y + 3);
      e.y = (base > -50 ? base : 0) + Math.sin(Math.max(0, Math.min(1, 1 - e.t / 0.9)) * Math.PI) * 2.5;
      if (e.t <= 0) {
        settle(s, e);
        s.addHazard('shock', e.x, e.z, { y: e.y, r: e.r, maxR: 11, speed: 9, dmg: 18, life: 3 });
        s.events.push({ e: 'shock', x: e.x, z: e.z });
        e.flopT = 9;
        e.st = ES.Recover;
        e.t = 0.7;
      }
      break;
    }
    default:
      e.st = ES.Walk;
  }
}

// ------------------------------------------------------------------ flamingo

function aiFlamingo(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number) {
  switch (e.st) {
    case ES.Walk: {
      if (!p) return;
      const sees = dist < 17 && los(s, e, p);
      if (dist > 12 || !sees) moveToward(s, e, p.x, p.z, p.y, speed, dt);
      else if (dist < 6.5) moveToward(s, e, p.x, p.z, p.y, speed * 0.8, dt, true);
      else {
        const dx = (p.x - e.x) / dist,
          dz = (p.z - e.z) / dist;
        moveBy(s, e, -dz * e.strafe * speed * 0.45 * dt, dx * e.strafe * speed * 0.45 * dt);
        if (s.rand() < dt * 0.3) e.strafe *= -1;
        e.yaw = Math.atan2(dx, dz);
      }
      melee(s, e, p, dist);
      if (e.atkCd <= 0 && sees) {
        e.st = ES.Windup;
        e.t = 0.8;
        faceDir(e, p.x, p.z);
      }
      break;
    }
    case ES.Windup:
      if (p) faceDir(e, p.x, p.z);
      if (e.t <= 0) {
        if (p) spit(s, e, p, 'spit', 14, 1.8);
        e.st = ES.Recover;
        e.t = 0.5;
        e.atkCd = 2.4 + s.rand() * 0.8;
      }
      break;
    case ES.Recover:
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}

function spit(s: Sim, e: Enemy, p: Player, kind: 'spit' | 'venom', dmg: number, h: number) {
  const y0 = e.y + h;
  const d = Math.hypot(p.x - e.x, p.z - e.z);
  const T = Math.max(0.35, Math.min(1.2, d / 16));
  const g = 18;
  const ty = p.y + 0.9;
  s.projs.push({
    id: s.id(), kind, owner: '', x: e.x + e.dx * 0.6, y: y0, z: e.z + e.dz * 0.6, vx: (p.x - e.x) / T,
    vy: (ty - y0 + 0.5 * g * T * T) / T, vz: (p.z - e.z) / T, life: 2.5, maxLife: 2.5, dmg, pierce: 1, radius: 0.45,
    ripe: false, phase: 0, hit: new Set(), sid: 0, grav: g, weapon: '', charge: 0, delay: 0, split: false,
  });
}

// ------------------------------------------------------------------ rhinos

function aiRhino(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
  const armored = e.type === 'armorRhino';
  const chargeSpeed = armored ? 20 : 16;
  switch (e.st) {
    case ES.Walk:
      if (!p) return;
      moveToward(s, e, p.x, p.z, p.y, speed, dt);
      melee(s, e, p, dist);
      if (dist < (armored ? 30 : 20) && dist > 3 && e.atkCd <= 0 && Math.abs(p.y - e.y) < 1 && los(s, e, p)) {
        e.st = ES.Windup; // hoof scrape: the charge direction locks now
        e.t = armored ? 0.9 : 1.0;
        faceDir(e, p.x, p.z);
        s.events.push({ e: 'cue', id: e.id, k: 'scrape' });
      }
      break;
    case ES.Windup:
      if (e.t <= 0) {
        e.st = ES.Attack;
        e.t = (armored ? 40 : 28) / chargeSpeed;
        e.hitSet.clear();
      }
      break;
    case ES.Attack: {
      const hit = moveBy(s, e, e.dx * chargeSpeed * sm * dt, e.dz * chargeSpeed * sm * dt);
      contact(s, e, armored ? 35 : 28, 11);
      if (hit) {
        stunEnemy(s, e, armored ? 3 : 2.5); // slammed into a wall!
        s.events.push({ e: 'shock', x: e.x, z: e.z });
      } else if (e.t <= 0) {
        e.st = ES.Recover;
        e.t = 1.0;
        e.atkCd = armored ? 1.6 : 3 + s.rand();
        if (armored && ++e.charges % 2 === 1) e.atkCd = 0.2; // armored rhinos double-charge
      }
      break;
    }
    case ES.Recover:
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}

// ------------------------------------------------------------------ hyena: circles, laughs, lunges

function aiHyena(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
  switch (e.st) {
    case ES.Walk: {
      if (!p) return;
      if (dist > 8 || !los(s, e, p)) moveToward(s, e, p.x, p.z, p.y, speed, dt);
      else {
        // circle the prey
        const dx = (p.x - e.x) / dist,
          dz = (p.z - e.z) / dist;
        const inward = dist > 6 ? 0.5 : dist < 4.5 ? -0.5 : 0;
        moveBy(s, e, (-dz * e.strafe + dx * inward) * speed * 0.8 * dt, (dx * e.strafe + dz * inward) * speed * 0.8 * dt);
        e.yaw = Math.atan2(dx, dz);
        if (e.atkCd <= 0 && Math.abs(p.y - e.y) < 1) {
          e.st = ES.Windup; // the laugh
          e.t = 0.6;
          faceDir(e, p.x, p.z);
          s.events.push({ e: 'cue', id: e.id, k: 'laugh' });
        }
      }
      melee(s, e, p, dist);
      break;
    }
    case ES.Windup:
      if (p) faceDir(e, p.x, p.z);
      if (e.t <= 0) {
        e.st = ES.Attack;
        e.t = Math.min(0.6, (dist + 2) / 14);
        e.hitSet.clear();
      }
      break;
    case ES.Attack: {
      const hit = moveBy(s, e, e.dx * 14 * sm * dt, e.dz * 14 * sm * dt);
      if (contact(s, e, 14, 4, 1).length || hit || e.t <= 0) {
        e.st = ES.Recover;
        e.t = 0.6;
        e.atkCd = 2.2 + s.rand() * 1.5;
        e.strafe = s.rand() < 0.5 ? 1 : -1;
      }
      break;
    }
    case ES.Recover:
      if (p) moveToward(s, e, p.x, p.z, p.y, speed * 0.5, dt, true);
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}

// ------------------------------------------------------------------ tortoise: slow, shielded, headbutts

function aiTortoise(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number) {
  switch (e.st) {
    case ES.Walk:
      if (!p) return;
      moveToward(s, e, p.x, p.z, p.y, speed, dt);
      // the shell always turns toward the nearest chimp
      if (dist < 12) e.yaw = Math.atan2(p.x - e.x, p.z - e.z);
      if (dist < e.r + 1.6 && e.atkCd <= 0) {
        e.st = ES.Windup;
        e.t = 0.7;
        faceDir(e, p.x, p.z);
      }
      break;
    case ES.Windup:
      if (e.t <= 0) {
        for (const q of s.players.values()) {
          const d = Math.hypot(q.x - e.x, q.z - e.z);
          if (q.st === 'alive' && d < e.r + 1.8 && Math.abs(q.y - e.y) < 1.4) {
            s.damagePlayer(q, ENEMY_DEF.tortoise.melee * 1.5, e.x, e.z);
            s.knock(q, e.x, e.z, 8);
          }
        }
        e.st = ES.Recover;
        e.t = 0.8;
        e.atkCd = 2;
      }
      break;
    case ES.Recover:
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}

// ------------------------------------------------------------------ howler monkey + alpha: interruptible calls

function aiHowler(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
  const alpha = e.type === 'alpha';
  switch (e.st) {
    case ES.Walk: {
      if (!p) return;
      const sees = los(s, e, p);
      // howlers hang back to call; alphas brawl
      if (!alpha && dist < 9 && sees) moveToward(s, e, p.x, p.z, p.y, speed * 0.7, dt, true);
      else moveToward(s, e, p.x, p.z, p.y, speed, dt);
      melee(s, e, p, dist);
      if (e.callCd <= 0 && dist < 26 && sees) {
        e.st = ES.Call;
        e.t = alpha ? 2.5 : 3.5;
        e.callDmg = 0;
        s.events.push({ e: 'cue', id: e.id, k: alpha ? 'rally' : 'howl' });
        return;
      }
      if (alpha && e.atkCd <= 0 && dist < 10 && dist > 2.5 && Math.abs(p.y - e.y) < 1) {
        e.st = ES.Windup; // chest-beat before a leap
        e.t = 0.7;
        faceDir(e, p.x, p.z);
      }
      break;
    }
    case ES.Call: {
      if (p) e.yaw = Math.atan2(p.x - e.x, p.z - e.z);
      const need = e.maxHp * (alpha ? 0.15 : 0.3);
      if (e.callDmg >= need) {
        interruptCall(s, e);
        return;
      }
      if (e.t <= 0) {
        s.events.push({ e: 'call', id: e.id, done: true });
        e.callCd = alpha ? 12 : 14;
        e.st = ES.Recover;
        e.t = 0.5;
        if (alpha) {
          for (const o of s.enemies) if (Math.hypot(o.x - e.x, o.z - e.z) < 16) o.rallyT = 8;
          s.events.push({ e: 'banner', text: 'THE ALPHA RALLIES THE PACK!', sub: 'Nearby animals move 40% faster for 8 s.' });
        } else s.reinforce(e, 4 + Math.floor(s.rand() * 3));
      }
      break;
    }
    case ES.Windup:
      if (e.t <= 0) {
        e.st = ES.Attack;
        e.t = 0.5;
        e.hitSet.clear();
      }
      break;
    case ES.Attack: {
      const hit = moveBy(s, e, e.dx * 15 * sm * dt, e.dz * 15 * sm * dt);
      contact(s, e, 22, 8);
      if (hit || e.t <= 0) {
        e.st = ES.Recover;
        e.t = 0.7;
        e.atkCd = 2.6;
      }
      break;
    }
    case ES.Recover:
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}

// ------------------------------------------------------------------ zombie elephant (Promenade boss)

function aiElephant(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number) {
  const enraged = e.hp < e.maxHp * 0.5;
  switch (e.st) {
    case ES.Walk:
      if (!p) return;
      e.summonT -= dt;
      if (enraged && e.summonT <= 0) {
        e.st = ES.Summon;
        e.t = 1.2;
        s.events.push({ e: 'cue', id: e.id, k: 'trumpet' });
        return;
      }
      moveToward(s, e, p.x, p.z, p.y, speed * (enraged ? 1.2 : 1), dt);
      melee(s, e, p, dist);
      if (e.atkCd <= 0) {
        if (dist < 6) {
          e.st = ES.Sweep;
          e.t = 0.75;
          faceDir(e, p.x, p.z);
          s.events.push({ e: 'cue', id: e.id, k: 'sweep' });
        } else if (dist < 24) {
          e.st = ES.Windup; // rears up on both front feet
          e.t = 1.2;
          faceDir(e, p.x, p.z);
          s.events.push({ e: 'cue', id: e.id, k: 'rear' });
        }
      }
      break;
    case ES.Windup:
      if (e.t <= 0) {
        s.addHazard('shock', e.x, e.z, { y: e.y, r: e.r, maxR: 26, speed: 10, dmg: 25, life: 4 });
        s.events.push({ e: 'shock', x: e.x, z: e.z });
        for (const q of s.players.values()) {
          if (Math.hypot(q.x - e.x, q.z - e.z) < e.r + 1.2) s.damagePlayer(q, 30, e.x, e.z);
        }
        // every third stomp leaves it dazed: the punish window
        if (++e.charges % 3 === 0) {
          stunEnemy(s, e, 3);
          s.events.push({ e: 'banner', text: 'THE ELEPHANT IS DAZED!', sub: 'Double damage for 3 seconds.' });
        } else {
          e.st = ES.Recover;
          e.t = 1.0;
        }
        e.atkCd = enraged ? 1.8 : 2.8;
      }
      break;
    case ES.Sweep:
      if (e.t <= 0) {
        for (const q of s.players.values()) {
          const dx = q.x - e.x,
            dz = q.z - e.z;
          const d = Math.hypot(dx, dz);
          if (d < 7 && (dx * e.dx + dz * e.dz) / (d || 1) > 0.3 && Math.abs(q.y - e.y) < 2) {
            s.damagePlayer(q, 22, e.x, e.z);
            s.knock(q, e.x, e.z, 12);
          }
        }
        e.st = ES.Recover;
        e.t = 0.7;
        e.atkCd = 1.6;
      }
      break;
    case ES.Summon:
      if (e.t <= 0) {
        for (let i = 0; i < 3; i++) s.spawnEnemy('penguin', e.x + (i - 1) * 3, e.z + 4, { y: e.y });
        s.spawnEnemy('flamingo', e.x, e.z - 5, { y: e.y });
        e.summonT = 14;
        e.st = ES.Walk;
      }
      break;
    case ES.Recover:
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}

// ------------------------------------------------------------------ strangler python (Glasshouse boss)

function aiPython(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
  // constricting a chimp: teammates must deal 8% of its health to free them
  if (e.heldPlayer) {
    const held = s.players.get(e.heldPlayer);
    const solo = s.players.size === 1;
    if (!held || held.st !== 'alive' || e.heldDmg >= e.maxHp * 0.08 || (solo && e.t <= 0)) {
      if (held) {
        s.release(held);
        s.knock(held, e.x, e.z, 6);
      }
      e.heldPlayer = '';
      e.heldDmg = 0;
      stunEnemy(s, e, 2);
      s.events.push({ e: 'banner', text: 'BROKE FREE!', sub: 'The python is reeling: hit it!' });
      return;
    }
    e.x = held.x - Math.sin(e.yaw) * 0.4;
    e.z = held.z - Math.cos(e.yaw) * 0.4;
    e.y = held.y;
    if (e.meleeCd <= 0) {
      e.meleeCd = 0.5;
      const protect = held.protect;
      held.protect = 0;
      s.damagePlayer(held, 5, e.x, e.z);
      held.protect = protect;
    }
    return;
  }
  switch (e.st) {
    case ES.Walk:
      if (!p) return;
      moveToward(s, e, p.x, p.z, p.y, speed, dt);
      melee(s, e, p, dist);
      if (e.atkCd <= 0) {
        if (dist < 5 && s.rand() < 0.5) {
          e.st = ES.Sweep; // tail rattles, then sweeps: jump it
          e.t = 0.8;
          faceDir(e, p.x, p.z);
          s.events.push({ e: 'cue', id: e.id, k: 'rattle' });
        } else if (dist < 12 && los(s, e, p)) {
          e.st = ES.Windup; // the hiss
          e.t = 0.75;
          faceDir(e, p.x, p.z);
          e.slideT = Math.min(0.9, (dist + 1.5) / 18);
          s.events.push({ e: 'cue', id: e.id, k: 'hiss' });
        }
      }
      break;
    case ES.Windup:
      if (e.t <= 0) {
        e.st = ES.Attack;
        e.t = e.slideT;
        e.hitSet.clear();
      }
      break;
    case ES.Attack: {
      moveBy(s, e, e.dx * 18 * sm * dt, e.dz * 18 * sm * dt);
      const hits = contact(s, e, 12, 0, 1.6);
      const victim = hits.find((h) => h.st === 'alive' && !h.heldBy);
      if (victim) {
        e.heldPlayer = victim.id;
        e.heldDmg = 0;
        e.t = 2.5;
        victim.heldBy = e.id;
        s.events.push({ e: 'held', id: victim.id, by: e.id, on: true });
        e.st = ES.Walk;
        e.atkCd = 3;
        return;
      }
      if (e.t <= 0) {
        // missed: head on the floor, exposed
        stunEnemy(s, e, 1.6);
        e.atkCd = 1.5;
      }
      break;
    }
    case ES.Sweep:
      if (e.t <= 0) {
        s.addHazard('shock', e.x, e.z, { y: e.y, r: e.r, maxR: 8, speed: 12, dmg: 18, life: 2 });
        s.events.push({ e: 'shock', x: e.x, z: e.z });
        e.st = ES.Recover;
        e.t = 0.6;
        e.atkCd = 1.8;
      }
      break;
    case ES.Recover:
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}

// ------------------------------------------------------------------ walrus warlord (Polar Pier boss)

function aiWalrus(s: Sim, e: Enemy, p: Player | null, dist: number, speed: number, dt: number, sm: number) {
  switch (e.st) {
    case ES.Walk: {
      if (!p) return;
      moveToward(s, e, p.x, p.z, p.y, speed, dt);
      melee(s, e, p, dist);
      e.summonT -= dt;
      if (e.summonT <= 0 && e.hp < e.maxHp * 0.7) {
        // dive under the ice and resurface under a chimp (marked spot)
        e.st = ES.Dive;
        e.t = 2.6;
        e.summonT = 16;
        e.pullX = p.x;
        e.pullZ = p.z;
        s.addHazard('mark', p.x, p.z, { y: p.y, r: 3, life: 2.6 });
        s.events.push({ e: 'cue', id: e.id, k: 'dive' });
        return;
      }
      if (e.atkCd <= 0) {
        if (dist < 9) {
          e.st = ES.Sweep; // rears its tusks
          e.t = 1.0;
          faceDir(e, p.x, p.z);
          s.events.push({ e: 'cue', id: e.id, k: 'tusks' });
        } else if (dist < 28 && los(s, e, p)) {
          e.st = ES.Windup; // the bark
          e.t = 0.9;
          faceDir(e, p.x, p.z);
          s.events.push({ e: 'cue', id: e.id, k: 'bark' });
        }
      }
      break;
    }
    case ES.Windup:
      if (e.t <= 0) {
        e.st = ES.Attack;
        e.t = 2.2;
        e.hitSet.clear();
      }
      break;
    case ES.Attack: {
      const hit = moveBy(s, e, e.dx * 17 * sm * dt, e.dz * 17 * sm * dt);
      contact(s, e, 30, 12);
      if (hit && e.t < 2.0) {
        stunEnemy(s, e, 4); // stranded on the ice
        s.events.push({ e: 'shock', x: e.x, z: e.z });
        s.events.push({ e: 'banner', text: 'WALRUS STRANDED!', sub: 'Double damage for 4 seconds.' });
      } else if (e.t <= 0) {
        e.st = ES.Recover;
        e.t = 1;
        e.atkCd = 2.5;
      }
      break;
    }
    case ES.Sweep:
      if (e.t <= 0) {
        // tusk slam: a line of ice spikes rises ahead (they telegraph for half a second)
        for (let i = 0; i < 6; i++) {
          const d = 2 + i * 1.8;
          const x = e.x + e.dx * d,
            z = e.z + e.dz * d;
          const g = s.world.groundAt(x, z, e.y + 1);
          s.addHazard('spike', x, z, { y: g > -50 ? g : e.y, r: 1.1, life: 2.2, dmg: 20, t: -i * 0.06 });
        }
        e.st = ES.Recover;
        e.t = 0.8;
        e.atkCd = 2.2;
      }
      break;
    case ES.Dive:
      if (e.t <= 0) {
        e.x = e.pullX;
        e.z = e.pullZ;
        settle(s, e);
        s.addHazard('shock', e.x, e.z, { y: e.y, r: e.r, maxR: 9, speed: 10, dmg: 22, life: 2 });
        s.events.push({ e: 'shock', x: e.x, z: e.z });
        e.st = ES.Recover;
        e.t = 0.9;
      }
      break;
    case ES.Recover:
      recover(e);
      break;
    default:
      e.st = ES.Walk;
  }
}
