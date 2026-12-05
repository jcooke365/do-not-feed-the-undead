// The zoo layout. X = east, Z = south (north is -Z). Units are meters.
// Pure data + collision helpers, used by the server simulation and the client renderer.

export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  h: number; // visual height
  kind: 'wall' | 'hedge' | 'building' | 'fence' | 'tram' | 'water' | 'prop' | 'arena';
  gate?: GateId;
}
export interface Circle {
  x: number;
  z: number;
  r: number;
  h: number;
  kind: 'fountain' | 'tree' | 'water' | 'prop' | 'generator' | 'cart';
}
/** Keeps entities INSIDE the circle (round boss arenas). */
export interface Bowl {
  x: number;
  z: number;
  r: number;
}

export type GateId = 'g0' | 'g1' | 'g2' | 'door';

export const MAP_HALF = 70;

const boxes: Box[] = [];
const circles: Circle[] = [];
const bowls: Bowl[] = [];

function box(minX: number, maxX: number, minZ: number, maxZ: number, kind: Box['kind'], h = 3, gate?: GateId) {
  boxes.push({ minX, maxX, minZ, maxZ, kind, h, gate });
}
function circ(x: number, z: number, r: number, kind: Circle['kind'], h = 1) {
  circles.push({ x, z, r, kind, h });
}

// ---- Perimeter
box(-72, 72, -72, -70, 'wall', 4);
box(-72, 72, 70, 72, 'wall', 4);
box(-72, -70, -70, 70, 'wall', 4);
box(70, 72, -70, 70, 'wall', 4);

// ---- Central fountain + fruit cart
circ(0, 0, 4.6, 'fountain', 1);
export const FRUIT_CART = { x: 8, z: 7 };
circ(FRUIT_CART.x, FRUIT_CART.z, 1.3, 'cart', 2);

// ---- Elephant house (north). Door on the south side; gate g0 = back door to the east.
box(-14, 14, -64, -63, 'building', 7);
box(-14, -13, -64, -42, 'building', 7);
box(13, 14, -64, -55, 'building', 7);
box(13, 14, -55, -50, 'building', 7, 'g0');
box(13, 14, -50, -42, 'building', 7);
box(-14, -3, -43, -42, 'building', 7);
box(3, 14, -43, -42, 'building', 7);

// ---- Penguin tunnel (west). Gate g1 = service hatch in the north wall.
box(-58, -46, -5, -4, 'building', 4.5);
box(-46, -42, -5, -4, 'building', 4.5, 'g1');
box(-42, -32, -5, -4, 'building', 4.5);
box(-58, -32, 4, 5, 'building', 4.5);
// Penguin pool (icy water) south of the tunnel
box(-62, -38, 12, 24, 'water', 0.4);

// ---- Gift shop (south-west). Door north side; gate g2 = stockroom door on the west.
box(-36, -29, 34, 35, 'building', 5);
box(-23, -16, 34, 35, 'building', 5);
box(-36, -16, 49, 50, 'building', 5);
box(-36, -35, 34, 40, 'building', 5);
box(-36, -35, 40, 45, 'building', 5, 'g2');
box(-36, -35, 45, 50, 'building', 5);
box(-17, -16, 34, 50, 'building', 5);

// ---- Rescue tram (south-east). Car interior x 28..58, z 55..62; doors on its north side.
box(28, 58, 62, 63, 'tram', 3.2);
box(27, 28, 55, 63, 'tram', 3.2);
box(58, 59, 55, 63, 'tram', 3.2);
box(27, 34, 54, 55, 'tram', 3.2);
box(34, 37, 54, 55, 'tram', 3.2, 'door');
box(37, 42, 54, 55, 'tram', 3.2);
box(42, 45, 54, 55, 'tram', 3.2, 'door');
box(45, 50, 54, 55, 'tram', 3.2);
box(50, 53, 54, 55, 'tram', 3.2, 'door');
box(53, 59, 54, 55, 'tram', 3.2);
export const TRAM_ZONE = { minX: 28.3, maxX: 57.7, minZ: 55.3, maxZ: 61.7 };
export const TRAM_PLATFORM = { minX: 26, maxX: 60, minZ: 49, maxZ: 54 };

// ---- Flamingo lagoon (east)
export const LAGOON = { x: 48, z: -10, r: 12 };
circ(LAGOON.x, LAGOON.z, LAGOON.r, 'water', 0.3);

// ---- Plaza hedges (L shapes at the corners, leaving the cross paths open)
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    const x0 = sx > 0 ? 12 : -26;
    const x1 = sx > 0 ? 26 : -12;
    const zEdge0 = sz > 0 ? 14 : -16;
    box(x0, x1, zEdge0, zEdge0 + 2, 'hedge', 1.6);
    const hx0 = sx > 0 ? 24 : -26;
    const hz0 = sz > 0 ? 16 : -26;
    box(hx0, hx0 + 2, hz0, hz0 + 10, 'hedge', 1.6);
  }
}

// ---- Trees and small props
const trees: [number, number][] = [
  [-30, -30], [-40, -40], [-55, -55], [30, -32], [40, -45], [58, -50], [-62, 0], [62, 18],
  [-8, 28], [12, 30], [30, 30], [-50, 55], [5, 55], [-60, -20], [20, -28], [-20, -36],
  [36, 20], [-45, 30], [50, 34], [-5, -30],
];
for (const [x, z] of trees) circ(x, z, 0.8, 'tree', 6);
// Benches
box(-6, -3, 9, 10, 'prop', 0.6);
box(3, 6, -10, -9, 'prop', 0.6);
box(-10, -9, -6, -3, 'prop', 0.6);

// ---- Generators (Zoo Blackout)
export const GENERATORS = [
  { x: -8, z: -58, area: 'Elephant House', gate: 'g0' as GateId, light: { x: 0, z: -48 } },
  { x: -52, z: 2.4, area: 'Penguin Tunnel', gate: 'g1' as GateId, light: { x: -45, z: 0 } },
  { x: -30, z: 46, area: 'Gift Shop', gate: 'g2' as GateId, light: { x: -26, z: 40 } },
];
for (const g of GENERATORS) circ(g.x, g.z, 0.7, 'generator', 1.4);

export const BATTERY_SPOTS: [number, number][] = [
  [-60, -50], [55, -55], [60, 25], [20, 40], [-60, 34], [-5, -25], [30, -30], [-40, -25],
];

// ---- Boss arenas (far away from the zoo so they never overlap)
export const ARENAS = {
  king: { x: 200, z: 0, r: 24, name: 'Ice Rink' },
  rhino: { x: 300, z: 0, r: 22, name: 'Rhino Paddock' },
  elephant: { x: 400, z: 0, r: 26, name: 'Elephant Arena' },
};
bowls.push({ x: ARENAS.king.x, z: ARENAS.king.z, r: ARENAS.king.r });
bowls.push({ x: ARENAS.elephant.x, z: ARENAS.elephant.z, r: ARENAS.elephant.r });
{
  const a = ARENAS.rhino;
  box(a.x - a.r - 1, a.x + a.r + 1, a.z - a.r - 1, a.z - a.r, 'arena', 2.5);
  box(a.x - a.r - 1, a.x + a.r + 1, a.z + a.r, a.z + a.r + 1, 'arena', 2.5);
  box(a.x - a.r - 1, a.x - a.r, a.z - a.r, a.z + a.r, 'arena', 2.5);
  box(a.x + a.r, a.x + a.r + 1, a.z - a.r, a.z + a.r, 'arena', 2.5);
}

export const BOXES: readonly Box[] = boxes;
export const CIRCLES: readonly Circle[] = circles;
export const BOWLS: readonly Bowl[] = bowls;

// ---- Areas & landmarks (callouts)
export const AREAS = [
  { id: 'fountain', name: 'Banana Fountain', x: 0, z: 0, r: 14 },
  { id: 'tunnel', name: 'Penguin Tunnel', x: -45, z: 0, r: 16 },
  { id: 'lagoon', name: 'Flamingo Lagoon', x: 46, z: -10, r: 18 },
  { id: 'elephant', name: 'Elephant House', x: 0, z: -52, r: 16 },
  { id: 'gift', name: 'Gift Shop', x: -26, z: 42, r: 14 },
  { id: 'tram', name: 'Rescue Tram', x: 43, z: 55, r: 16 },
  { id: 'king', name: 'Ice Rink', x: 200, z: 0, r: 30 },
  { id: 'rhino', name: 'Rhino Paddock', x: 300, z: 0, r: 30 },
  { id: 'elarena', name: 'Elephant Arena', x: 400, z: 0, r: 30 },
];
export function areaName(x: number, z: number): string {
  let best = 'Zoo Paths';
  let bd = Infinity;
  for (const a of AREAS) {
    const d = Math.hypot(x - a.x, z - a.z);
    if (d < a.r && d < bd) {
      bd = d;
      best = a.name;
    }
  }
  return best;
}

// Enemy spawn points around the zoo edge
export const SPAWNS: [number, number][] = [
  [-62, -62], [30, -64], [62, -35], [64, 14], [64, 66], [10, 64], [-50, 64], [-64, 30], [-64, -25], [-30, -64],
];

// Feeding Frenzy enclosures
export const ENCLOSURES = [
  { id: 0, name: 'Penguin Tunnel', x: -45, z: 8, r: 12 },
  { id: 1, name: 'Flamingo Lagoon', x: 32, z: -4, r: 12 },
  { id: 2, name: 'Elephant House', x: 0, z: -50, r: 12 },
  { id: 3, name: 'Gift Shop', x: -26, z: 40, r: 12 },
];

export const PLAYER_SPAWN = { x: 0, z: 12 };
export function spawnPoint(i: number) {
  return { x: PLAYER_SPAWN.x + (i - 1.5) * 2.2, z: PLAYER_SPAWN.z };
}

// ---------------------------------------------------------------- collision

export interface Hit {
  x: number;
  z: number;
  hit: boolean;
}

/** Push a circle (x,z,r) out of all solid geometry. `open` lists gates that are currently open. */
export function resolveCircle(x: number, z: number, r: number, open: ReadonlySet<GateId>): Hit {
  let hit = false;
  for (let iter = 0; iter < 2; iter++) {
    for (const b of boxes) {
      if (b.gate && open.has(b.gate)) continue;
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
        // center inside box: push out along the shallowest axis
        const l = x - b.minX, rr = b.maxX - x, t = z - b.minZ, bb = b.maxZ - z;
        const m = Math.min(l, rr, t, bb);
        if (m === l) x = b.minX - r;
        else if (m === rr) x = b.maxX + r;
        else if (m === t) z = b.minZ - r;
        else z = b.maxZ + r;
      }
    }
    for (const c of circles) {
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
    for (const w of bowls) {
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
  return { x, z, hit };
}

/** True if a point is inside solid geometry (used for projectile wall hits). */
export function pointBlocked(x: number, z: number, y: number, open: ReadonlySet<GateId>): boolean {
  for (const b of boxes) {
    if (b.gate && open.has(b.gate)) continue;
    if (b.kind === 'water') continue;
    if (y > b.h) continue;
    if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return true;
  }
  for (const c of circles) {
    if (c.kind === 'water') continue;
    if (y > c.h + (c.kind === 'tree' ? 0 : 0.2)) continue;
    const dx = x - c.x, dz = z - c.z;
    if (dx * dx + dz * dz < c.r * c.r) return true;
  }
  for (const w of bowls) {
    const d = Math.hypot(x - w.x, z - w.z);
    if (d < w.r + 30 && d > w.r && y < 2.5) return true;
  }
  return false;
}

/** Line-of-sight check on the ground plane (samples every 0.8 m). */
export function hasLOS(x0: number, z0: number, x1: number, z1: number, open: ReadonlySet<GateId>): boolean {
  const d = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.ceil(d / 0.8);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (pointBlocked(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 1.0, open)) return false;
  }
  return true;
}

export function inZoo(x: number, z: number) {
  return Math.abs(x) < MAP_HALF && Math.abs(z) < MAP_HALF;
}
