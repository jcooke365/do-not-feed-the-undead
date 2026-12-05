// Generic map renderer: turns a shared MapDef (the same data the simulation collides with) into
// merged, textured geometry, then lets the map's theme module add its landmarks and mood.
// Only the selected map's theme is loaded (dynamic import → its own chunk).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PERKS, WEAPONS, type PerkId, type WeaponId } from '../../../shared/weapons';
import type { Box, BoxKind, Circle, Floor, InteractDef, MapDef, MapId, Only, Rect } from '../../../shared/world/types';
import { G, mesh } from './models';
import {
  brickTex, fadedSignTex, fenceTex, glassTex, glowTex, grateTex, kioskTex, leafTex, metalTex, noteTex, plankTex, plasterTex,
  railTex, rockTex, tileTex, waterTex,
} from './surfaces';

export type Quality = 'low' | 'medium' | 'high';

export interface ViewState {
  open: Set<string>;
  paid: Record<string, number>;
  power: boolean;
  crateSpot: string;
  crateSt: string;
  zones: Set<string>;
  survival: boolean;
  dark: number; // 0 = normal, 1 = blackout
  secret?: number[];
  /** camera position, for distance culling of small detail on low/medium */
  cam?: { x: number; z: number };
}

export interface Theme {
  sky: { top: string; mid: string; low: string; moon?: string; stars?: boolean; aurora?: boolean };
  fog: { color: string; near: number; far: number };
  hemi: { sky: string; ground: string; i: number };
  sun: { color: string; i: number; x: number; y: number; z: number };
  outside: string;
  /** materials per collision kind (falls back to defaults) */
  mats?: Partial<Record<BoxKind | 'floor' | 'bridge' | 'stairs' | 'dock' | 'tunnel' | 'platform' | 'ground', THREE.Material>>;
  /** ground: a material for the base y = 0 surface (uv in world metres / tile unless painted) */
  ground: (b: Builder) => { mat: THREE.Material; painted?: boolean; slab?: number; cut?: (b: Box) => boolean };
  decorate: (b: Builder) => void;
  /** per-frame theme animation */
  update?: (dt: number, t: number, st: ViewState) => void;
}

type Batch = Map<THREE.Material, THREE.BufferGeometry[]>;

// ------------------------------------------------------------------ geometry helpers (world-space UVs)

/** Axis-aligned box with UVs in world metres / tile (so textures never stretch). */
export function wbox(minX: number, maxX: number, y0: number, y1: number, minZ: number, maxZ: number, tile = 2, faces = 63) {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], ua: number[], ub: number[], uc: number[], ud: number[]) => {
    const i = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) nor.push(...n);
    uv.push(...ua, ...ub, ...uc, ...ud);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const T = tile;
  // +X, -X, +Y, -Y, +Z, -Z
  if (faces & 1) quad([maxX, y0, maxZ], [maxX, y0, minZ], [maxX, y1, minZ], [maxX, y1, maxZ], [1, 0, 0], [maxZ / T, y0 / T], [minZ / T, y0 / T], [minZ / T, y1 / T], [maxZ / T, y1 / T]);
  if (faces & 2) quad([minX, y0, minZ], [minX, y0, maxZ], [minX, y1, maxZ], [minX, y1, minZ], [-1, 0, 0], [minZ / T, y0 / T], [maxZ / T, y0 / T], [maxZ / T, y1 / T], [minZ / T, y1 / T]);
  if (faces & 4) quad([minX, y1, maxZ], [maxX, y1, maxZ], [maxX, y1, minZ], [minX, y1, minZ], [0, 1, 0], [minX / T, -maxZ / T], [maxX / T, -maxZ / T], [maxX / T, -minZ / T], [minX / T, -minZ / T]);
  if (faces & 8) quad([minX, y0, minZ], [maxX, y0, minZ], [maxX, y0, maxZ], [minX, y0, maxZ], [0, -1, 0], [minX / T, minZ / T], [maxX / T, minZ / T], [maxX / T, maxZ / T], [minX / T, maxZ / T]);
  if (faces & 16) quad([minX, y0, maxZ], [maxX, y0, maxZ], [maxX, y1, maxZ], [minX, y1, maxZ], [0, 0, 1], [minX / T, y0 / T], [maxX / T, y0 / T], [maxX / T, y1 / T], [minX / T, y1 / T]);
  if (faces & 32) quad([maxX, y0, minZ], [minX, y0, minZ], [minX, y1, minZ], [maxX, y1, minZ], [0, 0, -1], [-maxX / T, y0 / T], [-minX / T, y0 / T], [-minX / T, y1 / T], [-maxX / T, y1 / T]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Sloped slab for ramps: top rises from y0 (min edge) to y1 (max edge) along axis. */
function rampGeo(f: Floor, tile: number, thick = 0.3) {
  const g = wbox(f.minX, f.maxX, -thick, 0, f.minZ, f.maxZ, tile);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const t = f.axis === 'x' ? (x - f.minX) / (f.maxX - f.minX) : (z - f.minZ) / (f.maxZ - f.minZ);
    p.setY(i, p.getY(i) + f.y + (f.y1! - f.y) * t);
  }
  g.computeVertexNormals();
  return g;
}

export function cylGeo(x: number, y: number, z: number, r: number, h: number, seg = 12, rTop = r) {
  const g = new THREE.CylinderGeometry(rTop, r, h, seg);
  g.translate(x, y, z);
  return g;
}
export function boxGeo(x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}
export function sphereGeo(x: number, y: number, z: number, r: number, sy = 1, seg = 10) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(4, Math.round(seg * 0.6)));
  g.scale(1, sy, 1);
  g.translate(x, y, z);
  return g;
}

/** Rectangle difference: base minus cuts (axis-aligned). */
function subtract(base: Rect[], cut: Rect): Rect[] {
  const out: Rect[] = [];
  for (const r of base) {
    if (cut.maxX <= r.minX || cut.minX >= r.maxX || cut.maxZ <= r.minZ || cut.minZ >= r.maxZ) {
      out.push(r);
      continue;
    }
    if (cut.minX > r.minX) out.push({ minX: r.minX, maxX: cut.minX, minZ: r.minZ, maxZ: r.maxZ });
    if (cut.maxX < r.maxX) out.push({ minX: cut.maxX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ });
    const x0 = Math.max(r.minX, cut.minX), x1 = Math.min(r.maxX, cut.maxX);
    if (cut.minZ > r.minZ) out.push({ minX: x0, maxX: x1, minZ: r.minZ, maxZ: cut.minZ });
    if (cut.maxZ < r.maxZ) out.push({ minX: x0, maxX: x1, minZ: cut.maxZ, maxZ: r.maxZ });
  }
  return out;
}

const lam = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });

function defaultMats() {
  return {
    wall: lam('#ffffff', { map: brickTex('#7a5b4e') }),
    building: lam('#ffffff', { map: plasterTex('#c9a98a') }),
    hedge: lam('#ffffff', { map: leafTex('#24572b', '#5fae4a') }),
    fence: lam('#ffffff', { map: fenceTex(), alphaTest: 0.5, side: THREE.DoubleSide }),
    rail: lam('#ffffff', { map: railTex(), alphaTest: 0.5, side: THREE.DoubleSide }),
    tram: lam('#d32f2f'),
    water: lam('#3b8fd0', { transparent: true, opacity: 0.8, map: waterTex('#3b8fd0', '#bfe9ff') }),
    prop: lam('#ffffff', { map: plankTex('#8a6240') }),
    arena: lam('#ffffff', { map: plankTex('#7b5a3a') }),
    glass: lam('#ffffff', { map: glassTex('#4aa6c8'), transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
    rock: lam('#ffffff', { map: rockTex('#6e6a63') }),
    ice: lam('#d6f2ff', { emissive: new THREE.Color('#123848'), transparent: true, opacity: 0.88 }),
    crate: lam('#ffffff', { map: plankTex('#b08050') }),
    tank: lam('#ffffff', { map: glassTex('#1c5f7a'), transparent: true, opacity: 0.45, depthWrite: false }),
    barricade: lam('#ffffff', { map: plankTex('#9b6a3a') }),
    counter: lam('#ffffff', { map: plankTex('#6d4c33') }),
    pillar: lam('#ffffff', { map: plasterTex('#b8b0a4') }),
    machine: lam('#ffffff', { map: metalTex('#5d6b75') }),
    pipe: lam('#ffffff', { map: metalTex('#8b5a3c') }),
    plant: lam('#ffffff', { map: leafTex('#1f4d23', '#79c257') }),
    floor: lam('#ffffff', { map: tileTex('#8d8d93', '#4a4a50') }),
    bridge: lam('#ffffff', { map: plankTex('#7e5634') }),
    stairs: lam('#ffffff', { map: plasterTex('#9a948a') }),
    dock: lam('#ffffff', { map: plankTex('#6f5a45') }),
    tunnel: lam('#ffffff', { map: tileTex('#4f5f63', '#2b3437') }),
    platform: lam('#ffffff', { map: tileTex('#9aa0a8', '#5d6168') }),
    grate: lam('#ffffff', { map: grateTex(), alphaTest: 0.5, side: THREE.DoubleSide }),
    ground: lam('#4a7a42'),
  } as Record<string, THREE.Material>;
}

// ------------------------------------------------------------------ builder handed to themes

/** A sign board readable from both sides (a double-sided plane would show mirrored text from behind). */
export function textPlane(w: number, h: number, mat: THREE.Material) {
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(w, h);
  g.add(new THREE.Mesh(geo, mat));
  const back = new THREE.Mesh(geo, mat);
  back.rotation.y = Math.PI;
  back.position.z = -0.01;
  g.add(back);
  return g;
}

export class Builder {
  group = new THREE.Group();
  batch: Batch = new Map();
  mats: Record<string, THREE.Material>;
  anim: ((dt: number, t: number, st: ViewState) => void)[] = [];
  lights: THREE.Light[] = [];
  powerMats: { m: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial; on: string; off: string }[] = [];
  constructor(public def: MapDef, public rules: Only, public q: Quality, theme: Theme) {
    this.mats = { ...defaultMats(), ...(theme.mats ?? {}) } as Record<string, THREE.Material>;
  }
  keep(o: { only?: Only }) {
    return !o.only || o.only === this.rules;
  }
  get survival() {
    return this.rules === 'survival';
  }
  add(m: THREE.Material, geo: THREE.BufferGeometry) {
    let l = this.batch.get(m);
    if (!l) this.batch.set(m, (l = []));
    l.push(geo);
  }
  obj<T extends THREE.Object3D>(o: T) {
    this.group.add(o);
    return o;
  }
  /** Painted sign plane (faded zoo signage). */
  sign(text: string, x: number, y: number, z: number, ry: number, bg: string, fg: string, emoji = '', w = 5, h = 1.4, glow = false) {
    const m = textPlane(w, h, new THREE.MeshBasicMaterial({ map: fadedSignTex(text, bg, fg, emoji), color: glow ? '#ffffff' : '#d8d0c8' }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    return this.obj(m);
  }
  /** emissive bulb that turns on with the power */
  bulb(x: number, y: number, z: number, r: number, on: string, off = '#2a2a2a', powered = false) {
    const m = new THREE.MeshBasicMaterial({ color: powered ? off : on });
    if (powered) this.powerMats.push({ m, on, off });
    const b = new THREE.Mesh(G.sphereLo, m);
    b.position.set(x, y, z);
    b.scale.setScalar(r);
    return this.obj(b);
  }
  /** additive glow sprite */
  halo(x: number, y: number, z: number, s: number, col: string, op = 0.5) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(col), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: op }));
    sp.position.set(x, y, z);
    sp.scale.setScalar(s);
    return this.obj(sp);
  }
  point(col: string, i: number, d: number, x: number, y: number, z: number) {
    if (this.q === 'low' && this.lights.length >= 2) return null;
    if (this.lights.length >= (this.q === 'high' ? 6 : 4)) return null;
    const l = new THREE.PointLight(col, i, d, 1.6);
    l.position.set(x, y, z);
    this.lights.push(l);
    return this.obj(l);
  }
  merge() {
    for (const [m, geos] of this.batch) {
      const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const me = new THREE.Mesh(merged, m);
      me.matrixAutoUpdate = false;
      me.updateMatrix();
      if ((m as THREE.MeshLambertMaterial).transparent) me.renderOrder = 2;
      this.group.add(me);
    }
    this.batch.clear();
  }
}

// ------------------------------------------------------------------ MapView

export interface MapView {
  def: MapDef;
  group: THREE.Group;
  theme: Theme;
  lights: THREE.Light[];
  gates: Map<string, THREE.Object3D[]>;
  interact: Map<string, THREE.Object3D>;
  update(dt: number, t: number, st: ViewState): void;
}

const ENT_COL: Record<string, string> = { enclosure: '#ff7043', vent: '#90a4ae', service: '#ffca28', hatch: '#8d6e63', icehole: '#4fc3f7', roof: '#a5d6a7' };

export async function loadMap(def: MapDef, rules: Only, q: Quality): Promise<MapView> {
  const mod = await (def.id === 'glasshouse'
    ? import('./themes/glasshouse')
    : def.id === 'polar'
      ? import('./themes/polar')
      : import('./themes/promenade'));
  return buildMap(def, rules, q, mod.theme);
}

export function buildMap(def: MapDef, rules: Only, q: Quality, theme: Theme): MapView {
  const b = new Builder(def, rules, q, theme);
  const M = b.mats;
  const gates = new Map<string, THREE.Object3D[]>();
  const interact = new Map<string, THREE.Object3D>();
  const anim = b.anim;

  // ---- ground (cut around holes / sea)
  const gr = theme.ground(b);
  let rects: Rect[] = [{ minX: -def.half, maxX: def.half, minZ: -def.half, maxZ: def.half }];
  for (const h of def.holes) if (b.keep(h)) rects = subtract(rects, h);
  if (gr.cut) for (const bx of def.boxes) if (b.keep(bx) && gr.cut(bx)) rects = subtract(rects, bx);
  const half = def.half;
  for (const r of rects) {
    if (r.maxX - r.minX < 0.01 || r.maxZ - r.minZ < 0.01) continue;
    const g = wbox(r.minX, r.maxX, -(gr.slab ?? 0.02), 0, r.minZ, r.maxZ, 4, gr.slab ? 1 | 2 | 4 | 16 | 32 : 4);
    if (gr.painted) {
      const p = g.getAttribute('position');
      const uv = g.getAttribute('uv');
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + half) / (2 * half), 1 - (p.getZ(i) + half) / (2 * half));
    }
    b.add(gr.mat, g);
  }
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), lam(theme.outside));
  outside.rotation.x = -Math.PI / 2;
  outside.position.y = gr.slab ? -3 : -0.06;
  b.obj(outside);

  // ---- boxes
  for (const bx of def.boxes) {
    if (!b.keep(bx)) continue;
    if (bx.kind === 'water' && (bx.tag === 'sea' || bx.tag === 'flood')) {
      if (bx.tag === 'flood') {
        const m = new THREE.Mesh(wbox(bx.minX, bx.maxX, bx.y0, bx.y0 + bx.h * 0.6, bx.minZ, bx.maxZ, 2), M.water);
        b.obj(m);
        gates.set(bx.gate!, [...(gates.get(bx.gate!) ?? []), m]);
      }
      continue;
    }
    if (bx.kind === 'water') {
      b.add(M.water, wbox(bx.minX, bx.maxX, bx.y0, bx.y0 + bx.h * 0.6, bx.minZ, bx.maxZ, 3, 4));
      continue;
    }
    const mat = M[bx.kind] ?? M.wall;
    const y1 = bx.y0 + bx.h;
    if (bx.gate) {
      const o = gateObject(bx, mat === M.tram ? M.tram : bx.gate === 'heat' ? M.ice : M.barricade, M);
      b.obj(o);
      gates.set(bx.gate, [...(gates.get(bx.gate) ?? []), o]);
      continue;
    }
    if (bx.kind === 'fence' || bx.kind === 'rail') {
      // thin see-through panels on both long faces only + a solid cap rail
      const long = bx.maxX - bx.minX > bx.maxZ - bx.minZ;
      const mx = (bx.minX + bx.maxX) / 2, mz = (bx.minZ + bx.maxZ) / 2;
      b.add(mat, long ? wbox(bx.minX, bx.maxX, bx.y0, y1, mz, mz, bx.h, 16) : wbox(mx, mx, bx.y0, y1, bx.minZ, bx.maxZ, bx.h, 1));
      continue;
    }
    if (bx.kind === 'tank') {
      b.add(mat, wbox(bx.minX, bx.maxX, bx.y0, y1, bx.minZ, bx.maxZ, 4));
      continue;
    }
    if (bx.kind === 'plant' && q !== 'low') {
      // vine wall: leafy box plus a few clumps poking out
      b.add(mat, wbox(bx.minX, bx.maxX, bx.y0, y1, bx.minZ, bx.maxZ, 2));
      const len = Math.max(bx.maxX - bx.minX, bx.maxZ - bx.minZ);
      for (let i = 0; i < len / 3; i++) {
        const k = (i + 0.5) / Math.ceil(len / 3);
        const x = bx.maxX - bx.minX > bx.maxZ - bx.minZ ? bx.minX + k * (bx.maxX - bx.minX) : (bx.minX + bx.maxX) / 2;
        const z = bx.maxX - bx.minX > bx.maxZ - bx.minZ ? (bx.minZ + bx.maxZ) / 2 : bx.minZ + k * (bx.maxZ - bx.minZ);
        b.add(mat, sphereGeo(x, y1 - 0.2 + Math.random() * 0.6, z, 0.9 + Math.random() * 0.6, 0.7, 7));
      }
      continue;
    }
    b.add(mat, wbox(bx.minX, bx.maxX, bx.y0, y1, bx.minZ, bx.maxZ, bx.kind === 'building' || bx.kind === 'wall' ? 3 : 2));
    if (bx.kind === 'counter' || bx.kind === 'prop') b.add(M.machine, wbox(bx.minX - 0.05, bx.maxX + 0.05, y1, y1 + 0.06, bx.minZ - 0.05, bx.maxZ + 0.05, 1));
  }

  // ---- floors (bridges, platforms, ramps, stairs, tunnels)
  for (const f of def.floors) {
    if (!b.keep(f)) continue;
    const mat = (M[f.kind] ?? M.floor) as THREE.Material;
    if (f.y1 !== undefined && f.axis) {
      if (f.kind === 'stairs') {
        const len = f.axis === 'x' ? f.maxX - f.minX : f.maxZ - f.minZ;
        const n = Math.max(2, Math.round(len / 0.45));
        for (let i = 0; i < n; i++) {
          const t0 = i / n, t1 = (i + 1) / n;
          const yTop = f.y + (f.y1 - f.y) * (f.y1 > f.y ? t1 : t0);
          const yb = Math.min(f.y, f.y1) - 0.05;
          if (f.axis === 'x') b.add(mat, wbox(f.minX + len * t0, f.minX + len * t1, yb, yTop, f.minZ, f.maxZ, 1));
          else b.add(mat, wbox(f.minX, f.maxX, yb, yTop, f.minZ + len * t0, f.minZ + len * t1, 1));
        }
      } else b.add(mat, rampGeo(f, 2));
      continue;
    }
    if (f.kind === 'grate') {
      b.add(mat, wbox(f.minX, f.maxX, f.y - 0.04, f.y + 0.01, f.minZ, f.maxZ, 1, 4 | 8));
      continue;
    }
    const thick = f.kind === 'bridge' ? 0.35 : f.kind === 'tunnel' ? 0.2 : 0.4;
    b.add(mat, wbox(f.minX, f.maxX, f.y - thick, f.y, f.minZ, f.maxZ, 2));
    if (f.kind === 'bridge') {
      // under-beams so bridges read as bridges from the jungle floor
      const long = f.maxX - f.minX > f.maxZ - f.minZ;
      for (const s of [0.15, 0.85]) {
        if (long) b.add(M.machine, wbox(f.minX, f.maxX, f.y - 0.7, f.y - thick, f.minZ + (f.maxZ - f.minZ) * s - 0.12, f.minZ + (f.maxZ - f.minZ) * s + 0.12, 2));
        else b.add(M.machine, wbox(f.minX + (f.maxX - f.minX) * s - 0.12, f.minX + (f.maxX - f.minX) * s + 0.12, f.y - 0.7, f.y - thick, f.minZ, f.maxZ, 2));
      }
    }
  }

  // ---- circles
  for (const c of def.circles) {
    if (!b.keep(c)) continue;
    circle(b, c);
  }

  // ---- entrances (survival): visible, glow when their zone is spawning
  if (b.survival) {
    for (const e of def.entrances) {
      const col = ENT_COL[e.kind];
      const g = new THREE.Group();
      g.position.set(e.x, e.y, e.z);
      g.rotation.y = e.yaw;
      const glowMat = new THREE.MeshBasicMaterial({ color: '#330000', transparent: true, opacity: 0.85 });
      if (e.kind === 'icehole' || e.kind === 'hatch' || (e.kind === 'roof' && e.y > 1) || e.kind === 'roof') {
        const hole = new THREE.Mesh(new THREE.CircleGeometry(e.kind === 'icehole' ? 1.4 : 0.9, 18), glowMat);
        hole.rotation.x = -Math.PI / 2;
        hole.position.y = 0.04;
        g.add(hole);
        const rim = new THREE.Mesh(new THREE.RingGeometry(e.kind === 'icehole' ? 1.4 : 0.9, e.kind === 'icehole' ? 1.75 : 1.1, 18), lam(e.kind === 'icehole' ? '#e6f7ff' : '#3c4248'));
        rim.rotation.x = -Math.PI / 2;
        rim.position.y = 0.05;
        g.add(rim);
        if (e.kind !== 'icehole') for (let i = -2; i <= 2; i++) g.add(mesh(G.box, M.machine, i * 0.32, 0.07, 0, 0.06, 0.04, 1.6));
      } else {
        // door frame with a dark opening, hazard stripes and a sign
        g.add(mesh(G.box, M.machine, -1.1, 1.3, 0, 0.25, 2.6, 0.3));
        g.add(mesh(G.box, M.machine, 1.1, 1.3, 0, 0.25, 2.6, 0.3));
        g.add(mesh(G.box, M.machine, 0, 2.65, 0, 2.45, 0.25, 0.3));
        const op = mesh(new THREE.PlaneGeometry(1, 1), glowMat, 0, 1.25, 0.05, 1.95, e.kind === 'vent' ? 1.2 : 2.5, 1);
        if (e.kind === 'vent') op.position.y = 0.8;
        g.add(op);
        const stripe = new THREE.MeshLambertMaterial({ color: col });
        for (let i = 0; i < 4; i++) {
          const s = mesh(G.box, stripe, -0.75 + i * 0.5, 0.06, 0.25, 0.22, 0.06, 0.4);
          s.rotation.y = 0.6;
          g.add(s);
        }
      }
      b.obj(g);
      anim.push((_dt, t, st) => {
        const active = st.zones.has(e.zone);
        glowMat.color.setRGB(active ? 0.35 + Math.sin(t * 3 + e.x) * 0.15 : 0.05, active ? 0.02 : 0.03, active ? 0.02 : 0.04);
      });
    }
  }

  // ---- interactables
  for (const it of def.interact) {
    if (it.kind === 'cart' ? false : !b.survival) continue;
    const o = interactObject(b, it);
    if (o) {
      interact.set(it.id, o);
      b.obj(o);
    }
  }
  // gate signs (survival)
  if (b.survival) for (const g of def.gates) gateSign(b, g.id, g.name, g.price, g.kind, g.x, g.y, g.z);
  // secret clue
  if (b.survival) {
    const s = def.secret;
    // a pinned note that always faces you (readable from any side of the corkboard)
    const note = new THREE.Sprite(new THREE.SpriteMaterial({ map: noteTex(s.clue) }));
    note.position.set(s.clueAt.x, s.clueAt.y, s.clueAt.z);
    note.scale.set(1.1, 1.1, 1);
    b.obj(note);
    b.add(b.mats.counter, boxGeo(s.clueAt.x, s.clueAt.y - 1.2, s.clueAt.z, 0.12, 1.4, 0.12));
  }

  theme.decorate(b);
  b.merge();

  // Distance culling for un-merged detail (kiosks, signs, props, interactables). Gates are excluded:
  // their visibility is driven by the open/close animation. Fog hides the cut on low/medium.
  const cullR = q === 'low' ? 42 : q === 'medium' ? 70 : 0;
  const gateSet = new Set<THREE.Object3D>();
  for (const objs of gates.values()) for (const o of objs) gateSet.add(o);
  const cullable: { nodes: THREE.Object3D[]; x: number; z: number; r: number; far: boolean }[] = [];
  if (cullR) {
    const box = new THREE.Box3();
    const sph = new THREE.Sphere();
    b.group.updateMatrixWorld(true);
    for (const o of b.group.children) {
      if (gateSet.has(o) || (o as THREE.Light).isLight || !((o as THREE.Group).isGroup || (o as THREE.Sprite).isSprite)) continue;
      box.setFromObject(o);
      if (box.isEmpty()) continue;
      box.getBoundingSphere(sph);
      if (sph.radius > 12) continue; // big landmarks stay
      const nodes: THREE.Object3D[] = [];
      o.traverse((n) => nodes.push(n));
      cullable.push({ nodes, x: sph.center.x, z: sph.center.z, r: sph.radius, far: false });
    }
  }
  let cullT = 0;

  const view: MapView = {
    def,
    group: b.group,
    theme,
    lights: b.lights,
    gates,
    interact,
    update(dt, t, st) {
      cullT -= dt;
      if (cullR && st.cam && cullT <= 0) {
        cullT = 0.25;
        for (const c of cullable) {
          const far = Math.hypot(c.x - st.cam.x, c.z - st.cam.z) - c.r > cullR;
          if (far === c.far) continue;
          c.far = far;
          // layers, not .visible: gameplay state (found secrets, open gates, the crate) owns .visible
          for (const n of c.nodes) n.layers.set(far ? 1 : 0);
        }
      }
      for (const [g, objs] of gates) {
        const open = st.open.has(g);
        for (const o of objs) {
          if (open && o.visible) {
            o.userData.fall = (o.userData.fall ?? 0) + dt * 2.5;
            o.position.y = -o.userData.fall * 2;
            if (o.userData.fall > 1) o.visible = false;
          } else if (!open) {
            o.visible = true;
            o.userData.fall = 0;
            o.position.y = 0;
          }
        }
      }
      for (const pm of b.powerMats) pm.m.color.set(st.power ? pm.on : pm.off);
      for (const f of anim) f(dt, t, st);
      theme.update?.(dt, t, st);
    },
  };
  return view;
}

// ------------------------------------------------------------------ pieces

function gateObject(bx: Box, mat: THREE.Material, M: Record<string, THREE.Material>) {
  const g = new THREE.Group();
  const y1 = bx.y0 + bx.h;
  if (mat === M.tram || mat === M.ice) {
    g.add(new THREE.Mesh(wbox(bx.minX, bx.maxX, bx.y0, y1, bx.minZ, bx.maxZ, 2), mat));
    return g;
  }
  // barricade: boards nailed across + a chain with a padlock
  const long = bx.maxX - bx.minX >= bx.maxZ - bx.minZ;
  const len = long ? bx.maxX - bx.minX : bx.maxZ - bx.minZ;
  const mx = (bx.minX + bx.maxX) / 2, mz = (bx.minZ + bx.maxZ) / 2;
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < Math.max(2, Math.round(bx.h / 0.45)); i++) {
    const y = bx.y0 + 0.25 + i * 0.45;
    if (y > y1 - 0.1) break;
    const bg = new THREE.BoxGeometry(len + 0.2, 0.28, 0.08);
    bg.rotateZ((i % 2 ? 1 : -1) * 0.06);
    if (!long) bg.rotateY(Math.PI / 2);
    bg.translate(mx, y, mz);
    geos.push(bg);
  }
  for (const s of [-1, 1]) {
    const post = new THREE.BoxGeometry(0.18, bx.h, 0.18);
    post.translate(long ? mx + s * (len / 2 - 0.1) : mx, bx.y0 + bx.h / 2, long ? mz : mz + s * (len / 2 - 0.1));
    geos.push(post);
  }
  g.add(new THREE.Mesh(mergeGeometries(geos.map((q) => q.toNonIndexed()))!, mat));
  const lock = mesh(G.box, new THREE.MeshLambertMaterial({ color: '#ffcc33', emissive: new THREE.Color('#5a3d00') }), mx, bx.y0 + bx.h * 0.5, mz, 0.3, 0.36, 0.3);
  g.add(lock);
  return g;
}

function gateSign(b: Builder, id: string, name: string, price: number, kind: string, x: number, y: number, z: number) {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 128;
  const g2 = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.position.set(x, y + 3.1, z);
  sp.scale.set(3.3, 1.1, 1);
  b.obj(sp);
  let last = '';
  b.anim.push((_dt, _t, st) => {
    const open = st.open.has(id);
    const paid = st.paid[id] ?? 0;
    const key = `${open}|${paid}|${st.power}`;
    if (key === last) return;
    last = key;
    sp.visible = !open;
    if (open) return;
    g2.clearRect(0, 0, 384, 128);
    g2.fillStyle = 'rgba(20,14,30,0.82)';
    g2.beginPath();
    g2.roundRect(4, 4, 376, 120, 18);
    g2.fill();
    g2.textAlign = 'center';
    g2.fillStyle = '#fff';
    g2.font = '800 30px system-ui, sans-serif';
    g2.fillText(name, 192, 42);
    if (price > 0) {
      g2.fillStyle = '#3a2f4a';
      g2.fillRect(30, 62, 324, 22);
      g2.fillStyle = '#ffd23f';
      g2.fillRect(30, 62, (324 * paid) / price, 22);
      g2.font = '800 28px system-ui, sans-serif';
      g2.fillText(`🍌 ${paid} / ${price}`, 192, 114);
    } else {
      g2.fillStyle = '#7fe3ff';
      g2.font = '700 24px system-ui, sans-serif';
      g2.fillText(kind === 'objective' ? '🔒 Needs power' : '', 192, 90);
    }
    tex.needsUpdate = true;
  });
}

function circle(b: Builder, c: Circle) {
  const M = b.mats;
  const y = c.y0;
  switch (c.kind) {
    case 'tree': {
      b.add(M.trunkMat ?? (M.trunkMat = lam('#5d4130')), cylGeo(c.x, y + c.h * 0.3, c.z, c.r * 0.5, c.h * 0.6, 7, c.r * 0.35));
      const lm = M.treeLeaf ?? (M.treeLeaf = lam('#ffffff', { map: leafTex('#2e5e2e', '#6aa84f') }));
      b.add(lm, sphereGeo(c.x, y + c.h * 0.7, c.z, c.r * 3, 0.8, 8));
      b.add(lm, sphereGeo(c.x + c.r, y + c.h * 0.92, c.z - c.r, c.r * 2.1, 0.8, 7));
      return;
    }
    case 'palm': {
      const tm = M.palmTrunk ?? (M.palmTrunk = lam('#7a5a3c'));
      const lean = Math.sin(c.x * 3.1) * 0.25;
      for (let i = 0; i < 6; i++) b.add(tm, cylGeo(c.x + lean * i * 0.5, y + i * (c.h / 6) + c.h / 12, c.z, c.r * (1 - i * 0.08), c.h / 6 + 0.05, 7));
      const fm = M.frond ?? (M.frond = lam('#ffffff', { map: leafTex('#2f6e2a', '#8fd06a'), side: THREE.DoubleSide }));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const g = new THREE.PlaneGeometry(0.9, 4.2);
        g.translate(0, 2.1, 0);
        g.rotateX(-1.15);
        g.rotateY(a);
        g.translate(c.x + lean * 3, y + c.h, c.z);
        b.add(fm, g);
      }
      return;
    }
    case 'plant': {
      const pm = M.fern ?? (M.fern = lam('#ffffff', { map: leafTex('#24572b', '#7dc95a'), side: THREE.DoubleSide }));
      b.add(pm, sphereGeo(c.x, y + c.h * 0.35, c.z, c.r, 0.55, 8));
      if (b.q !== 'low') for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + c.x;
        const g = new THREE.PlaneGeometry(c.r * 0.5, c.h * 0.9);
        g.translate(0, c.h * 0.45, 0);
        g.rotateX(-0.5);
        g.rotateY(a);
        g.translate(c.x + Math.cos(a) * c.r * 0.6, y, c.z + Math.sin(a) * c.r * 0.6);
        b.add(pm, g);
      }
      return;
    }
    case 'water': {
      const g = new THREE.CircleGeometry(c.r, 36);
      g.rotateX(-Math.PI / 2);
      g.translate(c.x, y + c.h, c.z);
      b.add(M.water, g);
      b.add(M.stairs, cylGeo(c.x, y + 0.05, c.z, c.r + 0.6, 0.1, 36));
      return;
    }
    case 'pillar':
      b.add(c.tag === 'trunk' ? (M.palmTrunk ?? (M.palmTrunk = lam('#7a5a3c'))) : M.pillar, cylGeo(c.x, y + c.h / 2, c.z, c.r, c.h, 10));
      return;
    case 'bollard':
      b.add(M.machine, cylGeo(c.x, y + c.h / 2, c.z, c.r, c.h, 8, c.r * 0.8));
      b.add(M.machine, sphereGeo(c.x, y + c.h, c.z, c.r * 0.85, 0.6, 8));
      return;
    case 'rock':
      b.add(M.rock, sphereGeo(c.x, y + c.h * 0.4, c.z, c.r, c.h / c.r, 7));
      return;
    case 'tank':
      b.add(M.tank, cylGeo(c.x, y + c.h / 2, c.z, c.r, c.h, 20));
      b.add(M.machine, cylGeo(c.x, y + c.h + 0.15, c.z, c.r + 0.1, 0.3, 20));
      b.add(M.machine, cylGeo(c.x, y + 0.15, c.z, c.r + 0.1, 0.3, 20));
      return;
    case 'generator': {
      b.add(M.machine, boxGeo(c.x, y + 0.7, c.z, 1.3, 1.4, 1.0));
      b.add(M.pipe, cylGeo(c.x + 0.45, y + 1.7, c.z, 0.12, 0.8, 6));
      return;
    }
    case 'fountain':
    case 'cart':
    case 'prop':
      return; // themes / interactables draw these
  }
}

const perkCol = (k: string) => PERKS[k as PerkId]?.color ?? '#ffffff';

function interactObject(b: Builder, it: InteractDef): THREE.Object3D | null {
  const M = b.mats;
  const g = new THREE.Group();
  g.position.set(it.x, it.y, it.z);
  g.rotation.y = it.yaw;
  switch (it.kind) {
    case 'kiosk': {
      const w = WEAPONS[it.item as WeaponId];
      const board = textPlane(1.5, 1.9, new THREE.MeshBasicMaterial({ map: kioskTex(w.name, w.icon, `${w.price}`, w.role, '#ffd23f') }));
      board.position.set(0, 1.75, 0);
      g.add(board);
      g.add(mesh(G.box, M.counter, 0, 0.55, 0.35, 1.7, 1.1, 0.6));
      // awning
      const aw = mesh(G.box, new THREE.MeshLambertMaterial({ color: '#c62828' }), 0, 2.95, 0.4, 1.9, 0.08, 0.9);
      aw.rotation.x = 0.35;
      g.add(aw);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,220,90,0.8)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
      halo.position.set(0, 1.8, 0.15);
      halo.scale.setScalar(2.6);
      g.add(halo);
      return g;
    }
    case 'cart': {
      g.add(mesh(G.box, M.counter, 0, 0.9, 0, 2.2, 0.9, 1.2));
      for (const s of [-1, 1]) {
        const wh = mesh(G.cyl, lam('#263238'), s * 0.8, 0.35, 0.65, 0.35, 0.1, 0.35);
        wh.rotation.x = Math.PI / 2;
        g.add(wh);
      }
      g.add(mesh(G.cyl, M.machine, 0, 2.1, 0, 0.05, 2.4, 0.05));
      const umb = mesh(new THREE.ConeGeometry(1.8, 0.7, 8, 1, true), lam('#e53935', { side: THREE.DoubleSide }), 0, 3.4, 0);
      g.add(umb);
      ['#ffd23f', '#ff7043', '#ab47bc', '#66bb6a', '#ffd23f'].forEach((c, i) => g.add(mesh(G.sphereLo, lam(c), -0.8 + i * 0.4, 1.5, 0, 0.2)));
      const s = textPlane(2.8, 0.9, new THREE.MeshBasicMaterial({ map: fadedSignTex('FRUIT CART', '#ff5fa2', '#ffffff', '🍌') }));
      s.position.set(0, 4.3, 0);
      g.add(s);
      b.anim.push((_dt, t) => (s.rotation.y = t * 0.5));
      return g;
    }
    case 'crate': {
      // a pallet always; the glowing crate itself only at the active spot
      g.add(mesh(G.box, M.crate, 0, 0.08, 0, 1.4, 0.16, 1.1));
      const crate = new THREE.Group();
      crate.add(mesh(G.box, M.crate, 0, 0.75, 0, 1.3, 1.15, 1.0));
      const q = textPlane(0.8, 0.8, new THREE.MeshBasicMaterial({ map: fadedSignTex('?', '#6a1b9a', '#ffd23f', '', 128, 128) }));
      q.position.set(0, 0.8, 0.51);
      crate.add(q);
      const q2 = q.clone();
      q2.position.z = -0.51;
      crate.add(q2);
      const lid = mesh(G.box, M.crate, 0, 1.38, 0, 1.36, 0.1, 1.06);
      crate.add(lid);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.9, 24, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: '#b388ff', transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      beam.position.y = 12;
      crate.add(beam);
      const fruit = new THREE.Group();
      fruit.position.y = 1.6;
      crate.add(fruit);
      g.add(crate);
      b.anim.push((_dt, t, st) => {
        const here = st.crateSpot === it.id;
        crate.visible = here && st.crateSt !== 'moving';
        lid.position.y = st.crateSt === 'roll' || st.crateSt === 'offer' ? 1.9 : 1.38;
        lid.rotation.z = st.crateSt === 'roll' || st.crateSt === 'offer' ? 0.6 : 0;
        (beam.material as THREE.MeshBasicMaterial).opacity = 0.16 + Math.sin(t * 3) * 0.06;
        crate.rotation.y = st.crateSt === 'roll' ? Math.sin(t * 30) * 0.05 : 0;
      });
      return g;
    }
    case 'press': {
      // the Ripening Press: a giant fruit press with a screw, a drum and a glowing vat
      const body = lam('#ffffff', { map: metalTex('#6a4a8a') });
      g.add(mesh(G.box, body, 0, 0.6, 0, 1.5, 1.2, 1.2));
      g.add(mesh(G.cyl, M.machine, -0.55, 1.9, 0, 0.08, 2.6, 0.08));
      g.add(mesh(G.cyl, M.machine, 0.55, 1.9, 0, 0.08, 2.6, 0.08));
      g.add(mesh(G.box, M.machine, 0, 3.15, 0, 1.4, 0.2, 0.3));
      const screw = mesh(G.cyl, lam('#c9b037'), 0, 2.4, 0, 0.1, 1.4, 0.1);
      g.add(screw);
      const plate = mesh(G.cyl, M.machine, 0, 1.7, 0, 0.5, 0.12, 0.5);
      g.add(plate);
      const vatMat = new THREE.MeshBasicMaterial({ color: '#333333' });
      b.powerMats.push({ m: vatMat, on: '#9dff3b', off: '#333333' });
      g.add(mesh(G.cyl, vatMat, 0, 1.24, 0, 0.55, 0.1, 0.55));
      const s = textPlane(2.2, 0.6, new THREE.MeshBasicMaterial({ map: fadedSignTex('RIPENING PRESS', '#4a148c', '#ffd23f', '🍌') }));
      s.position.set(0, 3.6, 0);
      g.add(s);
      b.bulb(it.x + 0.6, it.y + 1.35, it.z + 0.61, 0.08, '#39ff14', '#ff3b30', true);
      b.anim.push((dt, t, st) => {
        plate.position.y = st.power ? 1.55 + Math.abs(Math.sin(t * 1.5)) * 0.2 : 1.7;
        screw.rotation.y += st.power ? dt * 2 : 0;
      });
      return g;
    }
    case 'perk': {
      const col = perkCol(it.item!);
      const p = PERKS[it.item as PerkId];
      g.add(mesh(G.box, lam(col), 0, 1.0, 0, 1.0, 2.0, 0.7));
      const panelMat = new THREE.MeshBasicMaterial({ color: '#222222', map: fadedSignTex(p.name.toUpperCase(), '#111111', col, p.icon, 256, 320) });
      b.powerMats.push({ m: panelMat, on: '#ffffff', off: '#3a3a3a' });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.05), panelMat);
      panel.position.set(0, 1.3, 0.36);
      g.add(panel);
      g.add(mesh(G.box, lam('#222'), 0, 0.35, 0.36, 0.6, 0.18, 0.04));
      return g;
    }
    case 'power': {
      g.add(mesh(G.box, M.machine, 0, 1.3, 0, 1.2, 1.6, 0.4));
      const lever = new THREE.Group();
      lever.position.set(0.4, 1.3, 0.25);
      lever.add(mesh(G.cyl, lam('#c62828'), 0, 0.3, 0, 0.05, 0.6, 0.05));
      lever.add(mesh(G.sphereLo, lam('#c62828'), 0, 0.62, 0, 0.09));
      g.add(lever);
      const s = textPlane(1.6, 0.5, new THREE.MeshBasicMaterial({ map: fadedSignTex('POWER', '#263238', '#ffeb3b', '⚡') }));
      s.position.set(0, 2.45, 0.21);
      g.add(s);
      const bulb = new THREE.MeshBasicMaterial({ color: '#ff3b30' });
      b.powerMats.push({ m: bulb, on: '#39ff14', off: '#ff3b30' });
      g.add(mesh(G.sphereLo, bulb, -0.35, 1.8, 0.22, 0.09));
      b.anim.push((_dt, _t, st) => (lever.rotation.x = st.power ? 2.6 : 0.5));
      return g;
    }
    case 'secret':
      return null; // themes draw their own secret items (plush chimps / pitcher plants / bells)
  }
  return null;
}
