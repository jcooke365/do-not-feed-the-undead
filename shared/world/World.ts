// Runtime collision world for one room: a MapDef filtered for the rule set, with open gates.
// Shared by the authoritative Sim and the client's own movement prediction.
import type { Box, Bowl, Circle, Floor, Hole, MapDef, Only } from './types';

export const STEP_UP = 0.65; // how high a chimp/animal can step without jumping
const BUCKET = 8;

export interface Hit {
  x: number;
  z: number;
  hit: boolean;
}

export class World {
  boxes: Box[];
  circles: Circle[];
  bowls: Bowl[];
  floors: Floor[];
  holes: Hole[];
  open = new Set<string>();
  /** bumps every time a gate opens/closes (nav rebuild key) */
  version = 0;
  half: number;
  private bx = new Map<number, number[]>();
  private cx = new Map<number, number[]>();

  constructor(public def: MapDef, public rules: Only) {
    const keep = (o: { only?: Only }) => !o.only || o.only === rules;
    this.boxes = def.boxes.filter(keep);
    this.circles = def.circles.filter(keep);
    this.bowls = def.bowls;
    this.floors = def.floors.filter(keep);
    this.holes = def.holes.filter(keep);
    this.half = def.half;
    this.boxes.forEach((b, i) => this.index(this.bx, b.minX, b.maxX, b.minZ, b.maxZ, i));
    this.circles.forEach((c, i) => this.index(this.cx, c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r, i));
  }

  private key(ix: number, iz: number) {
    return (ix + 512) * 2048 + (iz + 512);
  }
  private index(m: Map<number, number[]>, x0: number, x1: number, z0: number, z1: number, i: number) {
    for (let ix = Math.floor(x0 / BUCKET); ix <= Math.floor(x1 / BUCKET); ix++) {
      for (let iz = Math.floor(z0 / BUCKET); iz <= Math.floor(z1 / BUCKET); iz++) {
        const k = this.key(ix, iz);
        let a = m.get(k);
        if (!a) m.set(k, (a = []));
        a.push(i);
      }
    }
  }
  private near<T>(m: Map<number, number[]>, list: T[], x0: number, x1: number, z0: number, z1: number, out: Set<T>) {
    out.clear();
    for (let ix = Math.floor(x0 / BUCKET); ix <= Math.floor(x1 / BUCKET); ix++) {
      for (let iz = Math.floor(z0 / BUCKET); iz <= Math.floor(z1 / BUCKET); iz++) {
        const a = m.get(this.key(ix, iz));
        if (a) for (const i of a) out.add(list[i]);
      }
    }
    return out;
  }
  private sb = new Set<Box>();
  private sc = new Set<Circle>();

  setOpen(id: string, open: boolean) {
    if (open === this.open.has(id)) return;
    if (open) this.open.add(id);
    else this.open.delete(id);
    this.version++;
  }
  isOpen(id: string) {
    return this.open.has(id);
  }

  private boxSolid(b: Box) {
    return !(b.gate && this.open.has(b.gate));
  }
  private circSolid(c: Circle) {
    return !(c.gate && this.open.has(c.gate));
  }

  inBounds(x: number, z: number) {
    return Math.abs(x) < this.half && Math.abs(z) < this.half;
  }

  /** Height of a floor/ramp surface at (x,z), or NaN if the point is outside it. */
  static surface(f: Floor, x: number, z: number) {
    if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) return NaN;
    if (f.y1 === undefined || !f.axis) return f.y;
    const t = f.axis === 'x' ? (x - f.minX) / (f.maxX - f.minX) : (z - f.minZ) / (f.maxZ - f.minZ);
    return f.y + (f.y1 - f.y) * t;
  }

  baseGround(x: number, z: number) {
    for (const h of this.holes) if (x > h.minX && x < h.maxX && z > h.minZ && z < h.maxZ) return -100;
    return 0;
  }

  /** The highest walkable surface at (x,z) that is not above `yRef + STEP_UP`. */
  groundAt(x: number, z: number, yRef: number) {
    let g = this.baseGround(x, z);
    if (g > yRef + STEP_UP) g = -100;
    for (const f of this.floors) {
      const s = World.surface(f, x, z);
      if (s === s && s <= yRef + STEP_UP && s > g) g = s;
    }
    return g;
  }

  /** All surfaces at (x,z) (for the nav graph). */
  surfacesAt(x: number, z: number): number[] {
    const out: number[] = [];
    if (this.baseGround(x, z) === 0) out.push(0);
    for (const f of this.floors) {
      const s = World.surface(f, x, z);
      if (s === s && !out.some((o) => Math.abs(o - s) < 0.3)) out.push(s);
    }
    return out;
  }

  /** Push a vertical capsule (x,z,r) standing at y with height h out of solid geometry. */
  resolveCircle(x: number, z: number, r: number, y = 0, h = 1.6): Hit {
    let hit = false;
    const bs = this.near(this.bx, this.boxes, x - r - 1, x + r + 1, z - r - 1, z + r + 1, this.sb);
    const cs = this.near(this.cx, this.circles, x - r - 1, x + r + 1, z - r - 1, z + r + 1, this.sc);
    for (let iter = 0; iter < 2; iter++) {
      for (const b of bs) {
        if (!this.boxSolid(b)) continue;
        if (y + h <= b.y0 + 0.05 || y >= b.y0 + b.h - 0.05) continue;
        // allow stepping onto low props only via floors; boxes are walls
        if (x + r < b.minX || x - r > b.maxX || z + r < b.minZ || z - r > b.maxZ) continue;
        const cx = Math.max(b.minX, Math.min(x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
        const dx = x - cx;
        const dz = z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          x = cx + (dx / d) * r;
          z = cz + (dz / d) * r;
        } else {
          const l = x - b.minX, rr = b.maxX - x, t = z - b.minZ, bb = b.maxZ - z;
          const m = Math.min(l, rr, t, bb);
          if (m === l) x = b.minX - r;
          else if (m === rr) x = b.maxX + r;
          else if (m === t) z = b.minZ - r;
          else z = b.maxZ + r;
        }
      }
      for (const c of cs) {
        if (!this.circSolid(c)) continue;
        if (y + h <= c.y0 + 0.05 || y >= c.y0 + c.h - 0.05) continue;
        const dx = x - c.x;
        const dz = z - c.z;
        const rr = c.r + r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        hit = true;
        const d = Math.sqrt(d2) || 1e-4;
        x = c.x + (dx / d) * rr;
        z = c.z + (dz / d) * rr;
      }
      for (const w of this.bowls) {
        const dx = x - w.x;
        const dz = z - w.z;
        const d = Math.hypot(dx, dz);
        if (d > w.r + 40) continue;
        if (d > w.r - r) {
          hit = true;
          x = w.x + (dx / d) * (w.r - r);
          z = w.z + (dz / d) * (w.r - r);
        }
      }
    }
    // keep inside the main square (boss arenas live far outside it, at x ≥ 200)
    if (Math.abs(x) < this.half + 20 && Math.abs(z) < this.half + 20) {
      const lim = this.half - r;
      if (Math.abs(x) > lim) {
        x = Math.sign(x) * lim;
        hit = true;
      }
      if (Math.abs(z) > lim) {
        z = Math.sign(z) * lim;
        hit = true;
      }
    }
    return { x, z, hit };
  }

  /** True if a point is inside solid geometry (projectile hits). */
  pointBlocked(x: number, y: number, z: number): boolean {
    const bs = this.near(this.bx, this.boxes, x, x, z, z, this.sb);
    for (const b of bs) {
      if (!this.boxSolid(b) || b.noShot) continue;
      if (y < b.y0 || y > b.y0 + b.h) continue;
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return true;
    }
    const cs = this.near(this.cx, this.circles, x, x, z, z, this.sc);
    for (const c of cs) {
      if (!this.circSolid(c) || c.kind === 'water') continue;
      if (y < c.y0 || y > c.y0 + c.h + 0.2) continue;
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < c.r * c.r) return true;
    }
    for (const f of this.floors) {
      const s = World.surface(f, x, z);
      if (s === s && y < s && y > s - 0.35) return true;
    }
    if (y < this.baseGround(x, z)) return true;
    for (const w of this.bowls) {
      const d = Math.hypot(x - w.x, z - w.z);
      if (d < w.r + 30 && d > w.r && y < 2.5) return true;
    }
    return false;
  }

  /** 3D line of sight (samples every 0.7 m). */
  hasLOS(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const n = Math.ceil(d / 0.7);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.pointBlocked(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t)) return false;
    }
    return true;
  }
}
