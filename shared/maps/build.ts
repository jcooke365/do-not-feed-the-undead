// Small builder used by the map files to keep geometry declarations short.
import type {
  Box, BoxKind, Circle, CircleKind, EntranceDef, EntranceKind, Floor, FloorKind, GateDef, Hole, InteractDef, InteractKind,
  Landmark, MapDef, Only, Rect, ZoneDef,
} from '../world/types';

export class MapBuilder {
  boxes: Box[] = [];
  circles: Circle[] = [];
  floors: Floor[] = [];
  holes: Hole[] = [];
  zones: ZoneDef[] = [];
  gates: GateDef[] = [];
  entrances: EntranceDef[] = [];
  interact: InteractDef[] = [];
  landmarks: Landmark[] = [];
  only: Only | undefined;

  box(minX: number, maxX: number, minZ: number, maxZ: number, kind: BoxKind, h = 3, o: Partial<Box> = {}) {
    const b: Box = { minX, maxX, minZ, maxZ, kind, h, y0: 0, ...o };
    if (this.only && !b.only) b.only = this.only;
    this.boxes.push(b);
    return b;
  }
  circ(x: number, z: number, r: number, kind: CircleKind, h = 1, o: Partial<Circle> = {}) {
    const c: Circle = { x, z, r, kind, h, y0: 0, ...o };
    if (this.only && !c.only) c.only = this.only;
    this.circles.push(c);
    return c;
  }
  floor(minX: number, maxX: number, minZ: number, maxZ: number, y: number, kind: FloorKind = 'deck', o: Partial<Floor> = {}) {
    const f: Floor = { minX, maxX, minZ, maxZ, y, kind, ...o };
    if (this.only && !f.only) f.only = this.only;
    this.floors.push(f);
    return f;
  }
  /** ramp rising from y0 at the min edge to y1 at the max edge of `axis` */
  ramp(minX: number, maxX: number, minZ: number, maxZ: number, axis: 'x' | 'z', y0: number, y1: number, kind: FloorKind = 'ramp') {
    return this.floor(minX, maxX, minZ, maxZ, y0, kind, { axis, y1 });
  }
  hole(minX: number, maxX: number, minZ: number, maxZ: number) {
    const h: Hole = { minX, maxX, minZ, maxZ };
    if (this.only) h.only = this.only;
    this.holes.push(h);
  }
  /** Horizontal wall line along X at z (thickness t), with optional gaps [x0,x1, gate?] */
  wallX(x0: number, x1: number, z: number, kind: BoxKind, h: number, gaps: [number, number, string?][] = [], t = 0.5, o: Partial<Box> = {}) {
    const sorted = [...gaps].sort((a, b) => a[0] - b[0]);
    let x = x0;
    for (const [g0, g1, gate] of sorted) {
      if (g0 > x) this.box(x, g0, z - t / 2, z + t / 2, kind, h, o);
      if (gate) this.box(g0, g1, z - t / 2, z + t / 2, 'barricade', h, { ...o, gate });
      x = g1;
    }
    if (x < x1) this.box(x, x1, z - t / 2, z + t / 2, kind, h, o);
  }
  wallZ(z0: number, z1: number, x: number, kind: BoxKind, h: number, gaps: [number, number, string?][] = [], t = 0.5, o: Partial<Box> = {}) {
    const sorted = [...gaps].sort((a, b) => a[0] - b[0]);
    let z = z0;
    for (const [g0, g1, gate] of sorted) {
      if (g0 > z) this.box(x - t / 2, x + t / 2, z, g0, kind, h, o);
      if (gate) this.box(x - t / 2, x + t / 2, g0, g1, 'barricade', h, { ...o, gate });
      z = g1;
    }
    if (z < z1) this.box(x - t / 2, x + t / 2, z, z1, kind, h, o);
  }
  zone(id: string, name: string, rects: Rect[], y = 0) {
    this.zones.push({ id, name, rects, y });
  }
  gate(g: GateDef) {
    this.gates.push(g);
  }
  entrance(id: string, kind: EntranceKind, x: number, z: number, yaw: number, zone: string, name: string, y = 0) {
    this.entrances.push({ id, kind, x, y, z, yaw, zone, name });
  }
  use(id: string, kind: InteractKind, x: number, z: number, yaw: number, zone: string, name: string, item?: string, y = 0) {
    this.interact.push({ id, kind, x, y, z, yaw, zone, name, item });
    // free-standing machines are solid; kiosks hang on walls, secrets are small
    if (kind === 'crate' || kind === 'press' || kind === 'perk') this.circ(x, z, 0.6, 'prop', 1.7, { y0: y, tag: kind });
  }
  mark(name: string, x: number, z: number, r: number, y?: number) {
    this.landmarks.push({ name, x, z, r, y });
  }
  done(rest: Omit<MapDef, 'boxes' | 'circles' | 'floors' | 'holes' | 'zones' | 'gates' | 'entrances' | 'interact' | 'landmarks' | 'bowls'> & { bowls?: MapDef['bowls'] }): MapDef {
    return {
      bowls: [],
      ...rest,
      boxes: this.boxes, circles: this.circles, floors: this.floors, holes: this.holes, zones: this.zones,
      gates: this.gates, entrances: this.entrances, interact: this.interact, landmarks: this.landmarks,
    };
  }
}

export function zoneAt(def: MapDef, x: number, z: number, y = 0): string | null {
  let best: string | null = null;
  let bestDy = Infinity;
  for (const zn of def.zones) {
    for (const r of zn.rects) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        const dy = Math.abs((zn.y ?? 0) - y);
        if (dy < bestDy) {
          bestDy = dy;
          best = zn.id;
        }
      }
    }
  }
  return best;
}

export function landmarkName(def: MapDef, x: number, z: number, y = 0): string {
  let best = '';
  let bd = Infinity;
  for (const a of def.landmarks) {
    if (a.y !== undefined && Math.abs(a.y - y) > 2) continue;
    const d = Math.hypot(x - a.x, z - a.z);
    if (d < a.r && d < bd) {
      bd = d;
      best = a.name;
    }
  }
  if (best) return best;
  const zn = zoneAt(def, x, z, y);
  return zn ? def.zones.find((q) => q.id === zn)!.name : 'Zoo Paths';
}
