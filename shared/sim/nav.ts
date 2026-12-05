// Flow-field pathfinding over a 1 m grid covering the zoo. Multi-source BFS from every
// living chimp; enemies step toward the neighbouring cell with the smallest distance.
import { BOXES, CIRCLES, MAP_HALF, type GateId } from '../map';

const CELL = 1;
const N = (MAP_HALF * 2) / CELL; // 140
const INFLATE = 0.7;

export class NavGrid {
  blocked = new Uint8Array(N * N);
  dist = new Uint16Array(N * N);
  private queue = new Int32Array(N * N);
  private builtFor = '';

  rebuild(open: ReadonlySet<GateId>) {
    const key = [...open].sort().join(',');
    if (key === this.builtFor) return;
    this.builtFor = key;
    const b = this.blocked;
    b.fill(0);
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const x = -MAP_HALF + (ix + 0.5) * CELL;
        const z = -MAP_HALF + (iz + 0.5) * CELL;
        if (solid(x, z, open)) b[iz * N + ix] = 1;
      }
    }
  }

  /** BFS from the given world points. */
  compute(sources: { x: number; z: number }[]) {
    const d = this.dist;
    d.fill(65535);
    const q = this.queue;
    let head = 0,
      tail = 0;
    for (const s of sources) {
      const c = cellOf(s.x, s.z);
      if (c < 0) continue;
      if (d[c] !== 0) {
        d[c] = 0;
        q[tail++] = c;
      }
    }
    const b = this.blocked;
    while (head < tail) {
      const c = q[head++];
      const cx = c % N,
        cz = (c / N) | 0;
      const nd = d[c] + 1;
      if (cx > 0) visit(c - 1);
      if (cx < N - 1) visit(c + 1);
      if (cz > 0) visit(c - N);
      if (cz < N - 1) visit(c + N);
      function visit(n: number) {
        if (b[n] || d[n] <= nd) return;
        d[n] = nd;
        q[tail++] = n;
      }
    }
  }

  /** Direction (unit vector) to walk from (x,z), or null if no path info. */
  dir(x: number, z: number): { x: number; z: number } | null {
    const c = cellOf(x, z);
    if (c < 0) return null;
    const d = this.dist;
    const cx = c % N,
      cz = (c / N) | 0;
    let best = d[c];
    let bx = 0,
      bz = 0;
    for (let oz = -1; oz <= 1; oz++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oz) continue;
        const nx = cx + ox,
          nz = cz + oz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const n = nz * N + nx;
        if (this.blocked[n]) continue;
        // no corner cutting
        if (ox && oz && (this.blocked[cz * N + nx] || this.blocked[nz * N + cx])) continue;
        const v = d[n] + (ox && oz ? 0.4 : 0);
        if (v < best) {
          best = v;
          bx = ox;
          bz = oz;
        }
      }
    }
    if (!bx && !bz) return null;
    const l = Math.hypot(bx, bz);
    return { x: bx / l, z: bz / l };
  }
}

function cellOf(x: number, z: number) {
  const ix = Math.floor((x + MAP_HALF) / CELL);
  const iz = Math.floor((z + MAP_HALF) / CELL);
  if (ix < 0 || iz < 0 || ix >= N || iz >= N) return -1;
  return iz * N + ix;
}

function solid(x: number, z: number, open: ReadonlySet<GateId>) {
  for (const b of BOXES) {
    if (b.gate && open.has(b.gate)) continue;
    if (x > b.minX - INFLATE && x < b.maxX + INFLATE && z > b.minZ - INFLATE && z < b.maxZ + INFLATE) return true;
  }
  for (const c of CIRCLES) {
    const r = c.r + INFLATE;
    if ((x - c.x) ** 2 + (z - c.z) ** 2 < r * r) return true;
  }
  return false;
}
