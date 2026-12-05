// Layered flow-field pathfinding. The map is a 1 m grid; every walkable surface at a cell
// (ground, deck, bridge, tunnel floor, ramp) is a node. Neighbouring nodes connect when their
// heights differ by less than a step and the way between them is not blocked by a wall.
// A multi-source BFS from every living chimp gives each node a distance; enemies walk
// toward the neighbouring node with the smallest distance on their own level.
import type { World } from '../world/World';

const CELL = 1;
const INFLATE = 0.6;
const STEP = 0.75;
const UNSET = 65535;

export class NavGrid {
  n = 0;
  half = 0;
  /** first node index for each cell, and count */
  cellStart = new Int32Array(0);
  cellCount = new Uint8Array(0);
  nodeY = new Float32Array(0);
  nodeCell = new Int32Array(0);
  /** CSR adjacency */
  adjStart = new Int32Array(0);
  adj = new Int32Array(0);
  adjDiag = new Uint8Array(0);
  dist = new Uint16Array(0);
  private queue = new Int32Array(0);
  private builtFor = -1;
  private builtWorld: World | null = null;

  rebuild(world: World) {
    if (this.builtWorld === world && this.builtFor === world.version) return;
    this.builtWorld = world;
    this.builtFor = world.version;
    const half = world.half;
    const N = Math.round((half * 2) / CELL);
    this.n = N;
    this.half = half;
    const cellStart = new Int32Array(N * N);
    const cellCount = new Uint8Array(N * N);
    const ys: number[] = [];
    const cells: number[] = [];
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const c = iz * N + ix;
        const x = -half + (ix + 0.5) * CELL;
        const z = -half + (iz + 0.5) * CELL;
        cellStart[c] = ys.length;
        for (const y of world.surfacesAt(x, z)) {
          if (blocked(world, x, z, y)) continue;
          ys.push(y);
          cells.push(c);
          cellCount[c]++;
        }
      }
    }
    const M = ys.length;
    const nodeY = Float32Array.from(ys);
    const nodeCell = Int32Array.from(cells);
    const adjStart = new Int32Array(M + 1);
    const adjL: number[] = [];
    const diag: number[] = [];
    for (let i = 0; i < M; i++) {
      adjStart[i] = adjL.length;
      const c = nodeCell[i];
      const cx = c % N,
        cz = (c / N) | 0;
      const y = nodeY[i];
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oz) continue;
          const nx = cx + ox,
            nz = cz + oz;
          if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
          const nc = nz * N + nx;
          for (let k = 0; k < cellCount[nc]; k++) {
            const j = cellStart[nc] + k;
            if (Math.abs(nodeY[j] - y) > STEP) continue;
            if (ox && oz) {
              // no corner cutting: both orthogonal cells need a node at this height
              if (!hasNode(cz * N + nx, y) || !hasNode(nz * N + cx, y)) continue;
            }
            adjL.push(j);
            diag.push(ox && oz ? 1 : 0);
          }
        }
      }
    }
    adjStart[M] = adjL.length;
    function hasNode(cc: number, y: number) {
      for (let k = 0; k < cellCount[cc]; k++) if (Math.abs(nodeY[cellStart[cc] + k] - y) <= STEP) return true;
      return false;
    }
    this.cellStart = cellStart;
    this.cellCount = cellCount;
    this.nodeY = nodeY;
    this.nodeCell = nodeCell;
    this.adjStart = adjStart;
    this.adj = Int32Array.from(adjL);
    this.adjDiag = Uint8Array.from(diag);
    this.dist = new Uint16Array(M).fill(UNSET);
    this.queue = new Int32Array(M);
  }

  cellOf(x: number, z: number) {
    const N = this.n;
    const ix = Math.floor((x + this.half) / CELL);
    const iz = Math.floor((z + this.half) / CELL);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return -1;
    return iz * N + ix;
  }

  /** node at (x,z) whose height is closest to y (within 2.5 m) */
  nodeAt(x: number, z: number, y: number) {
    const c = this.cellOf(x, z);
    if (c < 0) return -1;
    let best = -1,
      bd = 2.5;
    for (let k = 0; k < this.cellCount[c]; k++) {
      const j = this.cellStart[c] + k;
      const d = Math.abs(this.nodeY[j] - y);
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    if (best >= 0) return best;
    // standing right next to a wall: try the neighbours
    const N = this.n;
    const cx = c % N,
      cz = (c / N) | 0;
    for (let oz = -1; oz <= 1; oz++)
      for (let ox = -1; ox <= 1; ox++) {
        const nx = cx + ox,
          nz = cz + oz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const nc = nz * N + nx;
        for (let k = 0; k < this.cellCount[nc]; k++) {
          const j = this.cellStart[nc] + k;
          if (Math.abs(this.nodeY[j] - y) < 1.2) return j;
        }
      }
    return -1;
  }

  /** BFS from the given world points. */
  compute(sources: { x: number; y: number; z: number }[]) {
    const d = this.dist;
    d.fill(UNSET);
    const q = this.queue;
    let head = 0,
      tail = 0;
    for (const s of sources) {
      const nd = this.nodeAt(s.x, s.z, s.y);
      if (nd < 0 || d[nd] === 0) continue;
      d[nd] = 0;
      q[tail++] = nd;
    }
    const as = this.adjStart,
      adj = this.adj;
    while (head < tail) {
      const c = q[head++];
      const v = d[c] + 1;
      for (let k = as[c]; k < as[c + 1]; k++) {
        const nb = adj[k];
        if (d[nb] > v) {
          d[nb] = v;
          q[tail++] = nb;
        }
      }
    }
  }

  /** Distance (in cells) from the nearest chimp, or Infinity. */
  distAt(x: number, z: number, y: number) {
    const nd = this.nodeAt(x, z, y);
    if (nd < 0 || this.dist[nd] === UNSET) return Infinity;
    return this.dist[nd];
  }

  /** Direction (unit vector) to walk from (x,y,z), or null if no path info. */
  dir(x: number, z: number, y = 0): { x: number; z: number } | null {
    const nd = this.nodeAt(x, z, y);
    if (nd < 0) return null;
    const d = this.dist;
    let best = d[nd],
      bn = -1;
    for (let k = this.adjStart[nd]; k < this.adjStart[nd + 1]; k++) {
      const nb = this.adj[k];
      const v = d[nb] + (this.adjDiag[k] ? 0.4 : 0);
      if (v < best) {
        best = v;
        bn = nb;
      }
    }
    if (bn < 0) return null;
    const N = this.n;
    const c = this.nodeCell[bn];
    const tx = -this.half + ((c % N) + 0.5) * CELL;
    const tz = -this.half + (((c / N) | 0) + 0.5) * CELL;
    const dx = tx - x,
      dz = tz - z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) return null;
    return { x: dx / l, z: dz / l };
  }
}

function blocked(world: World, x: number, z: number, y: number) {
  const r = world.resolveCircle(x, z, INFLATE, y + 0.1, 1.2);
  return r.hit && Math.hypot(r.x - x, r.z - z) > 0.05;
}
