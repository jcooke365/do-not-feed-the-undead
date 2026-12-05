// Builds the zoo after closing: geometry is generated from the shared map data (so it always matches
// collisions), then merged per material to keep draw calls low on phones.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ARENAS, BOXES, CIRCLES, FRUIT_CART, GENERATORS, LAGOON, MAP_HALF, TRAM_PLATFORM, type GateId,
} from '../../../shared/map';
import { EnemyModel, G } from './models';
import { groundTex, signTex, simpleTex } from './textures';

type Batch = Map<THREE.Material, THREE.BufferGeometry[]>;

const mat = {
  wall: new THREE.MeshLambertMaterial({ color: '#8d6e63', map: simpleTex('#8d6e63', '#5d4037', 300, 64, 1) }),
  hedge: new THREE.MeshLambertMaterial({ color: '#2e7d32', map: simpleTex('#2e7d32', '#81c784', 500, 64, 1) }),
  sand: new THREE.MeshLambertMaterial({ color: '#e8c98f' }),
  sandDark: new THREE.MeshLambertMaterial({ color: '#c9a66b' }),
  ice: new THREE.MeshLambertMaterial({ color: '#bfe9ff' }),
  iceDark: new THREE.MeshLambertMaterial({ color: '#7fc8ef' }),
  teal: new THREE.MeshLambertMaterial({ color: '#26c6da' }),
  white: new THREE.MeshLambertMaterial({ color: '#f5f5f5' }),
  roof: new THREE.MeshLambertMaterial({ color: '#7e57c2' }),
  red: new THREE.MeshLambertMaterial({ color: '#e53935' }),
  yellow: new THREE.MeshLambertMaterial({ color: '#ffd23f' }),
  stone: new THREE.MeshLambertMaterial({ color: '#b0a99f' }),
  trunk: new THREE.MeshLambertMaterial({ color: '#6d4c41' }),
  leaf: new THREE.MeshLambertMaterial({ color: '#43a047' }),
  leaf2: new THREE.MeshLambertMaterial({ color: '#66bb6a' }),
  water: new THREE.MeshLambertMaterial({ color: '#4fc3f7', transparent: true, opacity: 0.85 }),
  pink: new THREE.MeshLambertMaterial({ color: '#ff8fc8', transparent: true, opacity: 0.88 }),
  wood: new THREE.MeshLambertMaterial({ color: '#a1774f' }),
  metal: new THREE.MeshLambertMaterial({ color: '#90a4ae' }),
  dark: new THREE.MeshLambertMaterial({ color: '#263238' }),
  glass: new THREE.MeshLambertMaterial({ color: '#80deea', emissive: new THREE.Color('#0b3a40') }),
  dirt: new THREE.MeshLambertMaterial({ color: '#9c7a54' }),
  gen: new THREE.MeshLambertMaterial({ color: '#546e7a' }),
};

function add(batch: Batch, m: THREE.Material, geo: THREE.BufferGeometry) {
  const l = batch.get(m) ?? [];
  l.push(geo);
  batch.set(m, l);
}
function boxGeo(x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}
function cylGeo(x: number, y: number, z: number, r: number, h: number, seg = 12, rTop = r) {
  const g = new THREE.CylinderGeometry(rTop, r, h, seg);
  g.translate(x, y, z);
  return g;
}
function sphereGeo(x: number, y: number, z: number, r: number, sy = 1) {
  const g = new THREE.SphereGeometry(r, 12, 8);
  g.scale(1, sy, 1);
  g.translate(x, y, z);
  return g;
}

export interface World {
  group: THREE.Group;
  gates: Map<GateId, THREE.Object3D[]>;
  tramDoors: THREE.Mesh[];
  tram: THREE.Group;
  zoneLamps: THREE.MeshBasicMaterial[]; // one per generator zone
  genLights: THREE.Mesh[]; // generator status bulbs
  encRing: THREE.Mesh;
  water: THREE.Mesh[];
  update(dt: number, t: number): void;
}

function sign(text: string, x: number, y: number, z: number, ry: number, opts: Parameters<typeof signTex>[1] = {}, w = 6, h = 1.9) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: signTex(text, opts), transparent: true, side: THREE.DoubleSide }));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  return m;
}

export function buildWorld(quality: 'low' | 'medium' | 'high'): World {
  const group = new THREE.Group();
  const batch: Batch = new Map();
  const gates = new Map<GateId, THREE.Object3D[]>();
  const tramDoors: THREE.Mesh[] = [];

  // ---- ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(MAP_HALF * 2, MAP_HALF * 2),
    new THREE.MeshLambertMaterial({ map: groundTex(quality === 'low' ? 1024 : 2048) }),
  );
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshLambertMaterial({ color: '#2f6b33' }));
  outside.rotation.x = -Math.PI / 2;
  outside.position.y = -0.05;
  group.add(outside);

  // ---- solid geometry from the shared collision map
  for (const b of BOXES) {
    const sx = b.maxX - b.minX,
      sz = b.maxZ - b.minZ;
    const cx = (b.minX + b.maxX) / 2,
      cz = (b.minZ + b.maxZ) / 2;
    if (b.gate) {
      const m = new THREE.Mesh(G.box, b.gate === 'door' ? mat.yellow : mat.metal);
      m.scale.set(sx, b.h, sz);
      m.position.set(cx, b.h / 2, cz);
      group.add(m);
      if (b.gate === 'door') tramDoors.push(m);
      else {
        // shortcut gate: chain-link look + a lock sign
        const s = sign('SHORTCUT', cx + (sx < sz ? 0.6 : 0), 2.2, cz + (sz < sx ? 0.6 : 0), sx < sz ? Math.PI / 2 : 0, { bg: '#37474f', fg: '#ffeb3b' }, 2.4, 0.8);
        group.add(s);
        const l = gates.get(b.gate) ?? [];
        l.push(m, s);
        gates.set(b.gate, l);
      }
      continue;
    }
    let m: THREE.Material = mat.wall;
    if (b.kind === 'hedge') m = mat.hedge;
    else if (b.kind === 'water') {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), mat.water);
      w.rotation.x = -Math.PI / 2;
      w.position.set(cx, 0.08, cz);
      group.add(w);
      add(batch, mat.iceDark, boxGeo(cx, 0.2, b.minZ - 0.3, sx + 1.2, 0.4, 0.6));
      add(batch, mat.iceDark, boxGeo(cx, 0.2, b.maxZ + 0.3, sx + 1.2, 0.4, 0.6));
      add(batch, mat.iceDark, boxGeo(b.minX - 0.3, 0.2, cz, 0.6, 0.4, sz));
      add(batch, mat.iceDark, boxGeo(b.maxX + 0.3, 0.2, cz, 0.6, 0.4, sz));
      continue;
    } else if (b.kind === 'prop') m = mat.wood;
    else if (b.kind === 'tram') m = mat.red;
    else if (b.kind === 'arena') m = mat.wood;
    else if (b.kind === 'building') {
      // colour buildings by area
      if (cz < -40) m = mat.sand;
      else if (cx < -30 && cz > -6 && cz < 6) m = mat.ice;
      else if (cz > 30 && cx < 0) m = mat.teal;
    }
    if (b.kind === 'tram') continue; // tram is built as its own group below
    add(batch, m, boxGeo(cx, b.h / 2, cz, sx, b.h, sz));
    if (b.kind === 'wall') add(batch, mat.yellow, boxGeo(cx, b.h + 0.1, cz, sx + 0.1, 0.2, sz + 0.1));
    if (b.kind === 'arena') add(batch, mat.wood, boxGeo(cx, b.h + 0.1, cz, sx, 0.2, sz));
  }

  for (const c of CIRCLES) {
    if (c.kind === 'tree') {
      add(batch, mat.trunk, cylGeo(c.x, 1.2, c.z, 0.3, 2.4, 6, 0.22));
      add(batch, mat.leaf, sphereGeo(c.x, 3.4, c.z, 1.9, 0.9));
      add(batch, mat.leaf2, sphereGeo(c.x + 0.5, 4.6, c.z - 0.3, 1.3, 0.9));
    } else if (c.kind === 'generator') {
      add(batch, mat.gen, boxGeo(c.x, 0.7, c.z, 1.3, 1.4, 1.1));
      add(batch, mat.dark, boxGeo(c.x, 1.45, c.z, 0.9, 0.1, 0.7));
    }
  }

  // ---- fountain + giant banana statue (center landmark)
  add(batch, mat.stone, cylGeo(0, 0.45, 0, 4.6, 0.9, 24));
  add(batch, mat.stone, cylGeo(0, 1.2, 0, 0.9, 2.4, 12));
  const water = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.1, 24), mat.water);
  water.position.y = 0.85;
  group.add(water);
  const statueCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.3, 2.3, 0), new THREE.Vector3(1.6, 4.8, 0), new THREE.Vector3(0.2, 7.6, 0));
  const statue = new THREE.Mesh(new THREE.TubeGeometry(statueCurve, 16, 0.75, 10, false), mat.yellow);
  group.add(statue);
  add(batch, mat.trunk, sphereGeo(0.2, 7.7, 0, 0.32));
  const sprays: THREE.Mesh[] = [];
  const sprayMat = new THREE.MeshBasicMaterial({ color: '#b3e5fc', transparent: true, opacity: 0.55 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.6, 6, 1, true), sprayMat);
    s.position.set(Math.cos(a) * 2.6, 1.6, Math.sin(a) * 2.6);
    group.add(s);
    sprays.push(s);
  }

  // ---- fruit cart (shop)
  {
    const { x, z } = FRUIT_CART;
    add(batch, mat.wood, boxGeo(x, 0.9, z, 2.2, 0.9, 1.2));
    add(batch, mat.dark, cylGeo(x - 0.8, 0.35, z + 0.65, 0.35, 0.12, 10).rotateX(0) as THREE.BufferGeometry);
    add(batch, mat.metal, cylGeo(x, 2.1, z, 0.05, 2.4, 6));
    const umb = new THREE.ConeGeometry(1.8, 0.7, 8, 1, true);
    umb.translate(x, 3.4, z);
    add(batch, mat.red, umb);
    const fruitCols = ['#ffd23f', '#ff7043', '#ab47bc', '#66bb6a'];
    fruitCols.forEach((c, i) => {
      const f = new THREE.Mesh(G.sphereLo, new THREE.MeshLambertMaterial({ color: c }));
      f.scale.setScalar(0.22);
      f.position.set(x - 0.7 + i * 0.45, 1.5, z);
      group.add(f);
    });
    group.add(sign('FRUIT CART', x, 4.4, z, -0.6, { bg: '#ff5fa2', fg: '#ffffff', emoji: '🍌' }, 3.2, 1));
  }

  // ---- Penguin tunnel: ice arch roof + neon sign + penguin statue
  {
    const roofMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(4.9, 4.9, 26, 16, 1, true, -Math.PI / 2, Math.PI),
      new THREE.MeshLambertMaterial({ color: '#9fdcff', side: THREE.DoubleSide, transparent: true, opacity: 0.75 }),
    );
    roofMesh.rotation.z = Math.PI / 2;
    roofMesh.position.set(-45, 4.5, 0);
    group.add(roofMesh);
    for (const ex of [-32, -58]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(5, 0.45, 6, 20, Math.PI), mat.iceDark);
      arch.position.set(ex, 4.5, 0);
      arch.rotation.y = Math.PI / 2;
      group.add(arch);
    }
    group.add(sign('PENGUIN TUNNEL', -31.6, 8.4, 0, Math.PI / 2, { bg: '#0b1d3a', fg: '#7fe3ff', glow: '#3ad2ff', emoji: '🐧' }, 8, 2.2));
    const statue = new EnemyModel('penguin');
    statue.root.scale.setScalar(2.2);
    statue.root.position.set(-50, 0.4, 18);
    statue.mats.forEach((m) => m.color.offsetHSL(0, -0.2, 0.1));
    group.add(statue.root);
  }

  // ---- Flamingo lagoon: pink water + giant flamingo statue + reeds
  {
    const lag = new THREE.Mesh(new THREE.CircleGeometry(LAGOON.r, 32), mat.pink);
    lag.rotation.x = -Math.PI / 2;
    lag.position.set(LAGOON.x, 0.1, LAGOON.z);
    group.add(lag);
    add(batch, mat.sandDark, cylGeo(LAGOON.x, 0.15, LAGOON.z, 2.6, 0.5, 16));
    const fl = new EnemyModel('flamingo');
    fl.root.scale.setScalar(3);
    fl.root.position.set(LAGOON.x, 0.3, LAGOON.z);
    fl.root.rotation.y = -Math.PI / 2;
    fl.mats.forEach((m) => m.color.set(m.color.getHex() === 0x9a6b7e ? '#ff7eb3' : m.color));
    group.add(fl.root);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      add(batch, mat.leaf, cylGeo(LAGOON.x + Math.cos(a) * (LAGOON.r + 0.4), 0.7, LAGOON.z + Math.sin(a) * (LAGOON.r + 0.4), 0.06, 1.4, 4));
    }
    group.add(sign('FLAMINGO LAGOON', LAGOON.x - LAGOON.r - 3, 3.2, LAGOON.z + 9, -Math.PI / 2, { bg: '#ff5fa2', fg: '#fff', emoji: '🦩' }, 6, 1.8));
    add(batch, mat.wood, boxGeo(LAGOON.x - LAGOON.r - 3, 1.1, LAGOON.z + 9, 0.2, 2.2, 0.2));
  }

  // ---- Elephant house: dome + tusk arches over the door
  {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#ff8a65' }));
    dome.position.set(0, 7, -53);
    dome.scale.y = 0.6;
    group.add(dome);
    add(batch, mat.sand, boxGeo(0, 7.2, -53, 28, 0.4, 22));
    for (const s of [-1, 1]) {
      const tusk = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.35, 6, 14, Math.PI * 0.8), new THREE.MeshLambertMaterial({ color: '#fff6dc' }));
      tusk.position.set(s * 0.2, 4, -41.5);
      tusk.rotation.z = s > 0 ? 0.25 : Math.PI - 0.25 - Math.PI * 0.8;
      group.add(tusk);
    }
    group.add(sign('ELEPHANT HOUSE', 0, 8.8, -41.6, 0, { bg: '#5d4037', fg: '#ffcc80', emoji: '🐘' }, 9, 2.2));
  }

  // ---- Gift shop: striped awning + giant banana sign on the roof
  {
    add(batch, mat.roof, boxGeo(-26, 5.2, 42, 21, 0.5, 17));
    for (let i = 0; i < 7; i++) add(batch, i % 2 ? mat.white : mat.red, boxGeo(-29 + i * 1, 3.6, 33.3, 1, 0.15, 1.6).rotateX(0) as THREE.BufferGeometry);
    const bigBanana = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-3, 0, 0), new THREE.Vector3(0, -1.6, 0), new THREE.Vector3(3, 0, 0)), 12, 0.7, 8, false),
      mat.yellow,
    );
    bigBanana.position.set(-26, 8, 42);
    group.add(bigBanana);
    group.add(sign('GIFT SHOP', -26, 6.4, 33.7, Math.PI, { bg: '#26c6da', fg: '#fff', emoji: '🎁' }, 6, 1.6));
    group.add(sign('GIFT SHOP', -26, 6.4, 33.7, 0, { bg: '#26c6da', fg: '#fff', emoji: '🎁' }, 6, 1.6));
  }

  // ---- Rescue tram: car + tracks + platform
  const tram = new THREE.Group();
  {
    const red = new THREE.MeshLambertMaterial({ color: '#e53935' });
    for (const b of BOXES) {
      if (b.kind !== 'tram' || b.gate) continue;
      const m = new THREE.Mesh(G.box, red);
      m.scale.set(b.maxX - b.minX, b.h, b.maxZ - b.minZ);
      m.position.set((b.minX + b.maxX) / 2, b.h / 2, (b.minZ + b.maxZ) / 2);
      tram.add(m);
    }
    const roofT = new THREE.Mesh(G.box, mat.yellow);
    roofT.scale.set(32.5, 0.4, 9.2);
    roofT.position.set(43, 3.4, 58.8);
    tram.add(roofT);
    for (let i = 0; i < 6; i++) {
      const w = new THREE.Mesh(G.box, mat.glass);
      w.scale.set(3, 0.9, 0.08);
      w.position.set(31.5 + i * 5, 2.3, 53.95);
      tram.add(w);
    }
    for (const lx of [27.2, 58.8]) {
      const light = new THREE.Mesh(G.sphereLo, new THREE.MeshBasicMaterial({ color: '#fff59d' }));
      light.scale.setScalar(0.3);
      light.position.set(lx, 1.2, 56);
      tram.add(light);
    }
    group.add(tram);
    add(batch, mat.stone, boxGeo((TRAM_PLATFORM.minX + TRAM_PLATFORM.maxX) / 2, 0.05, (TRAM_PLATFORM.minZ + TRAM_PLATFORM.maxZ) / 2, TRAM_PLATFORM.maxX - TRAM_PLATFORM.minX, 0.1, TRAM_PLATFORM.maxZ - TRAM_PLATFORM.minZ));
    for (const rz of [56.8, 61]) add(batch, mat.metal, boxGeo(35, 0.08, rz, 70, 0.12, 0.2));
    group.add(sign('RESCUE TRAM', 43, 5.5, 50, 0, { bg: '#c62828', fg: '#fff', emoji: '🚋' }, 7, 1.9));
    add(batch, mat.metal, boxGeo(39.6, 2.6, 50, 0.15, 5.2, 0.15));
    add(batch, mat.metal, boxGeo(46.4, 2.6, 50, 0.15, 5.2, 0.15));
  }

  // ---- lamp posts (lit per zone in Zoo Blackout)
  const zoneLamps = GENERATORS.map(() => new THREE.MeshBasicMaterial({ color: '#fff3b0' }));
  const plazaLamp = new THREE.MeshBasicMaterial({ color: '#fff3b0' });
  const lamps: [number, number, number][] = [
    [6, -14, -1], [-6, 14, -1], [14, 6, -1], [-14, -6, -1],
    [-4, -36, 0], [4, -36, 0], [-10, -46, 0],
    [-38, -8, 1], [-52, 8, 1], [-30, 6, 1],
    [-20, 30, 2], [-32, 30, 2], [-14, 46, 2],
    [30, 46, -1], [52, 46, -1], [26, -12, -1], [58, 4, -1],
  ];
  for (const [x, z, zone] of lamps) {
    add(batch, mat.dark, cylGeo(x, 1.8, z, 0.08, 3.6, 6));
    const bulb = new THREE.Mesh(G.sphereLo, zone >= 0 ? zoneLamps[zone] : plazaLamp);
    bulb.scale.setScalar(0.28);
    bulb.position.set(x, 3.7, z);
    group.add(bulb);
  }
  const genLights = GENERATORS.map((g) => {
    const b = new THREE.Mesh(G.sphereLo, new THREE.MeshBasicMaterial({ color: '#ff3b30' }));
    b.scale.setScalar(0.22);
    b.position.set(g.x, 1.75, g.z);
    group.add(b);
    group.add(sign('GENERATOR', g.x, 2.6, g.z, 0, { bg: '#263238', fg: '#ffeb3b', emoji: '⚡' }, 2.4, 0.75));
    return b;
  });

  // ---- boss arenas
  {
    const k = ARENAS.king;
    const rink = new THREE.Mesh(new THREE.CircleGeometry(k.r + 1, 40), new THREE.MeshLambertMaterial({ color: '#e3f6ff' }));
    rink.rotation.x = -Math.PI / 2;
    rink.position.set(k.x, 0.02, k.z);
    group.add(rink);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(k.r + 0.6, k.r + 0.6, 2.4, 40, 1, true), new THREE.MeshLambertMaterial({ color: '#7fc8ef', side: THREE.DoubleSide }));
    wall.position.set(k.x, 1.2, k.z);
    group.add(wall);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add(batch, mat.ice, boxGeo(k.x + Math.cos(a) * (k.r + 3), 1.5, k.z + Math.sin(a) * (k.r + 3), 2, 3, 2, a));
    }
    group.add(sign('ICE RINK', k.x, 6, k.z - k.r - 1, 0, { bg: '#0b1d3a', fg: '#7fe3ff', glow: '#3ad2ff', emoji: '👑' }, 8, 2.2));

    const r = ARENAS.rhino;
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(r.r * 2, r.r * 2), mat.dirt);
    dirt.rotation.x = -Math.PI / 2;
    dirt.position.set(r.x, 0.02, r.z);
    group.add(dirt);
    group.add(sign('RHINO PADDOCK', r.x, 5, r.z - r.r - 1.2, 0, { bg: '#4e342e', fg: '#ffcc80', emoji: '🦏' }, 8, 2.2));

    const e = ARENAS.elephant;
    const sandFloor = new THREE.Mesh(new THREE.CircleGeometry(e.r + 1, 40), mat.sand);
    sandFloor.rotation.x = -Math.PI / 2;
    sandFloor.position.set(e.x, 0.02, e.z);
    group.add(sandFloor);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(e.r + 0.6, e.r + 0.6, 3, 40, 1, true), new THREE.MeshLambertMaterial({ color: '#b0a99f', side: THREE.DoubleSide }));
    ring.position.set(e.x, 1.5, e.z);
    group.add(ring);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      add(batch, mat.stone, cylGeo(e.x + Math.cos(a) * (e.r + 2.5), 3, e.z + Math.sin(a) * (e.r + 2.5), 0.8, 6, 8));
    }
    group.add(sign('ELEPHANT ARENA', e.x, 7, e.z - e.r - 1, 0, { bg: '#5d4037', fg: '#ffcc80', emoji: '🐘' }, 8, 2.2));
  }

  // ---- direction signposts at the plaza so friends can call out locations
  const posts: [string, string, number, number, number][] = [
    ['← PENGUIN TUNNEL', '#3a86ff', -9, 4, Math.PI / 2],
    ['FLAMINGO LAGOON →', '#ff5fa2', 9, -4, -Math.PI / 2],
    ['ELEPHANT HOUSE ↑', '#8d6e63', -4, -9, 0],
    ['GIFT SHOP / TRAM ↓', '#26c6da', 4, 9, Math.PI],
  ];
  for (const [t, c, x, z, ry] of posts) {
    add(batch, mat.wood, boxGeo(x, 1.2, z, 0.15, 2.4, 0.15));
    group.add(sign(t, x, 2.3, z, ry, { bg: c, fg: '#fff' }, 3.4, 0.8));
  }

  // ---- merge static batches
  for (const [m, geos] of batch) {
    const merged = mergeGeometries(geos, false);
    if (merged) {
      const me = new THREE.Mesh(merged, m);
      group.add(me);
    }
    geos.forEach((g) => g.dispose());
  }

  // Feeding Frenzy enclosure marker
  const encRing = new THREE.Mesh(
    new THREE.RingGeometry(11.4, 12, 48),
    new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
  );
  encRing.rotation.x = -Math.PI / 2;
  encRing.position.y = 0.06;
  encRing.visible = false;
  group.add(encRing);

  return {
    group,
    gates,
    tramDoors,
    tram,
    zoneLamps,
    genLights,
    encRing,
    water: [water],
    update(dt, t) {
      sprays.forEach((s, i) => {
        s.scale.y = 0.8 + Math.sin(t * 4 + i) * 0.25;
      });
      (encRing.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(t * 4) * 0.25;
      void dt;
    },
  };
}

/** Dusk sky dome with a vertical gradient + moon. */
export function buildSky() {
  const geo = new THREE.SphereGeometry(360, 24, 12);
  const colors: number[] = [];
  const top = new THREE.Color('#2b1b5a'),
    mid = new THREE.Color('#d9467a'),
    low = new THREE.Color('#ffb36b');
  const pos = geo.getAttribute('position');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 360;
    if (y > 0.25) c.copy(mid).lerp(top, Math.min(1, (y - 0.25) / 0.6));
    else c.copy(low).lerp(mid, Math.max(0, (y + 0.05) / 0.3));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  const moon = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), new THREE.MeshBasicMaterial({ color: '#fff4d6', fog: false }));
  moon.position.set(-120, 160, -230);
  moon.scale.setScalar(0.6);
  sky.add(moon);
  sky.renderOrder = -1;
  return sky;
}
