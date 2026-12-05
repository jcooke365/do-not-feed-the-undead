// MIDNIGHT PROMENADE: dusk purple sky, sodium lamps on wet tile, the banana fountain, the lagoon
// flamingo, the penguin tunnel, the elephant house, the gift shop and the rescue tram.
import * as THREE from 'three';
import { ARENAS, FRUIT_CART, LAGOON, TRAM_PLATFORM, UPPER } from '../../../../shared/maps/promenade';
import { boxGeo, cylGeo, sphereGeo, type Builder, type Theme } from '../mapview';
import { EnemyModel, G, mesh } from '../models';
import { leafTex, paintedGround, plasterTex, tileTex } from '../surfaces';

const lam = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });

function ground(b: Builder) {
  const px = b.q === 'low' ? 1024 : 2048;
  const tex = paintedGround(70, px, (g, X, Z, s) => {
    g.fillStyle = '#35622f';
    g.fillRect(0, 0, px, px);
    for (let i = 0; i < px * 5; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(20,60,25,0.4)' : 'rgba(120,180,80,0.25)';
      g.fillRect(Math.random() * px, Math.random() * px, 2, 3);
    }
    // wet tiled paths with grout lines and puddles
    const tile = (x0: number, z0: number, x1: number, z1: number, col = '#9e978c') => {
      g.fillStyle = col;
      g.fillRect(X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);
      g.strokeStyle = 'rgba(40,35,30,0.35)';
      g.lineWidth = Math.max(1, s * 0.06);
      g.beginPath();
      for (let x = Math.ceil(x0); x <= x1; x += 1.2) {
        g.moveTo(X(x), Z(z0));
        g.lineTo(X(x), Z(z1));
      }
      for (let z = Math.ceil(z0); z <= z1; z += 1.2) {
        g.moveTo(X(x0), Z(z));
        g.lineTo(X(x1), Z(z));
      }
      g.stroke();
    };
    tile(-4, -70, 4, 70);
    tile(-70, -4, 70, 4);
    tile(-30, -30, 30, -26);
    tile(-30, 26, 30, 30);
    tile(-30, -30, -26, 30);
    tile(26, -30, 30, 30);
    tile(-56, -30, -48, 60);
    tile(48, -60, 56, 30);
    tile(-30, 44, 70, 52);
    tile(-16, -41, 16, -30, '#b5a58a'); // ticket hall floor
    tile(-14, -64, 14, -42, '#a88a6a'); // elephant house floor
    tile(-58, -4, -32, 4, '#a9d3e6'); // penguin tunnel ice
    tile(-36, 34, -16, 50, '#c9b3d9'); // gift shop
    tile(TRAM_PLATFORM.minX, TRAM_PLATFORM.minZ, TRAM_PLATFORM.maxX, TRAM_PLATFORM.maxZ, '#8e939b');
    // plaza rings
    g.fillStyle = '#c8b893';
    g.beginPath();
    g.arc(X(0), Z(0), 13 * s, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(90,70,50,0.45)';
    g.lineWidth = 0.4 * s;
    for (let r = 6; r <= 13; r += 1.75) {
      g.beginPath();
      g.arc(X(0), Z(0), r * s, 0, Math.PI * 2);
      g.stroke();
    }
    // tram tracks
    g.fillStyle = '#4b3a2e';
    g.fillRect(X(0), Z(55.5), 70 * s, 7 * s);
    g.fillStyle = '#b9bec6';
    g.fillRect(X(0), Z(56.8), 70 * s, 0.3 * s);
    g.fillRect(X(0), Z(60.8), 70 * s, 0.3 * s);
    g.fillStyle = '#ffd23f';
    g.fillRect(X(TRAM_PLATFORM.minX), Z(TRAM_PLATFORM.maxZ - 0.4), (TRAM_PLATFORM.maxX - TRAM_PLATFORM.minX) * s, 0.3 * s);
    // puddles (dark, reflective-looking)
    for (let i = 0; i < 70; i++) {
      const x = (Math.random() - 0.5) * 120, z = (Math.random() - 0.5) * 120;
      const gr = g.createRadialGradient(X(x), Z(z), 1, X(x), Z(z), (1 + Math.random() * 2.5) * s);
      gr.addColorStop(0, 'rgba(25,20,50,0.55)');
      gr.addColorStop(0.7, 'rgba(60,40,90,0.25)');
      gr.addColorStop(1, 'rgba(60,40,90,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, px, px);
    }
    // lagoon shore
    g.fillStyle = '#d9c7a0';
    g.beginPath();
    g.arc(X(LAGOON.x), Z(LAGOON.z), (LAGOON.r + 2.5) * s, 0, Math.PI * 2);
    g.fill();
  });
  const mat = b.q === 'low'
    ? lam('#ffffff', { map: tex })
    : new THREE.MeshPhongMaterial({ map: tex, shininess: 60, specular: new THREE.Color('#3a3550') });
  return { mat, painted: true };
}

function decorate(b: Builder) {
  const M = b.mats;
  const stone = lam('#ffffff', { map: plasterTex('#b0a99f') });
  const yellow = lam('#ffd23f');
  const water = lam('#4fc3f7', { transparent: true, opacity: 0.85 });

  // ---- fountain + giant banana statue
  b.add(stone, cylGeo(0, 0.45, 0, 4.6, 0.9, 28));
  b.add(stone, cylGeo(0, 1.2, 0, 0.9, 2.4, 14));
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.1, 28), water);
  pool.position.y = 0.85;
  b.obj(pool);
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.3, 2.3, 0), new THREE.Vector3(1.6, 4.8, 0), new THREE.Vector3(0.2, 7.6, 0));
  b.obj(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.75, 12, false), yellow));
  b.add(lam('#5d4130'), sphereGeo(0.2, 7.7, 0, 0.32));
  const sprayMat = new THREE.MeshBasicMaterial({ color: '#b3e5fc', transparent: true, opacity: 0.5, depthWrite: false });
  const sprays: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.6, 6, 1, true), sprayMat);
    s.position.set(Math.cos(a) * 2.6, 1.6, Math.sin(a) * 2.6);
    b.obj(s);
    sprays.push(s);
  }
  b.anim.push((_dt, t) => sprays.forEach((s, i) => (s.scale.y = 0.8 + Math.sin(t * 4 + i) * 0.25)));
  b.point('#ffb36b', 30, 26, 0, 6, 0);

  // ---- flamingo lagoon
  const lag = new THREE.Mesh(new THREE.CircleGeometry(LAGOON.r, 40), lam('#ff8fc8', { transparent: true, opacity: 0.88 }));
  lag.rotation.x = -Math.PI / 2;
  lag.position.set(LAGOON.x, 0.1, LAGOON.z);
  b.obj(lag);
  b.add(stone, cylGeo(LAGOON.x, 0.15, LAGOON.z, 2.6, 0.5, 16));
  const fl = new EnemyModel('flamingo');
  fl.root.scale.setScalar(3);
  fl.root.position.set(LAGOON.x, 0.3, LAGOON.z);
  fl.root.rotation.y = -Math.PI / 2;
  fl.hp.g.visible = false;
  b.obj(fl.root);
  const reed = lam('#3f7d3a');
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    b.add(reed, cylGeo(LAGOON.x + Math.cos(a) * (LAGOON.r + 0.4), 0.7, LAGOON.z + Math.sin(a) * (LAGOON.r + 0.4), 0.06, 1.4, 4));
  }
  b.sign('FLAMINGO LAGOON', LAGOON.x - LAGOON.r - 3, 3.2, LAGOON.z + 9, -Math.PI / 2, '#ff5fa2', '#fff', '🦩', 6, 1.8);
  b.add(M.counter, boxGeo(LAGOON.x - LAGOON.r - 3, 1.1, LAGOON.z + 9, 0.2, 2.2, 0.2));

  // ---- penguin tunnel
  const roof = new THREE.Mesh(
    new THREE.CylinderGeometry(4.9, 4.9, 26, 18, 1, true, -Math.PI / 2, Math.PI),
    lam('#9fdcff', { side: THREE.DoubleSide, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  roof.rotation.z = Math.PI / 2;
  roof.position.set(-45, 4.5, 0);
  b.obj(roof);
  for (const ex of [-32, -58]) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(5, 0.45, 6, 20, Math.PI), lam('#7fc8ef'));
    arch.position.set(ex, 4.5, 0);
    arch.rotation.y = Math.PI / 2;
    b.obj(arch);
  }
  b.sign('PENGUIN TUNNEL', -31.6, 8.4, 0, Math.PI / 2, '#0b1d3a', '#7fe3ff', '🐧', 8, 2.2, true);
  const statue = new EnemyModel('penguin');
  statue.root.scale.setScalar(2.2);
  statue.root.position.set(-50, 0.4, 18);
  statue.hp.g.visible = false;
  b.obj(statue.root);
  b.point('#7fe3ff', 14, 18, -45, 3.5, 0);

  // ---- elephant house
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), lam('#ffffff', { map: plasterTex('#d67b5d') }));
  dome.position.set(0, 7, -53);
  dome.scale.y = 0.6;
  b.obj(dome);
  b.add(stone, boxGeo(0, 7.2, -53, 28, 0.4, 22));
  for (const s of [-1, 1]) {
    const tusk = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.35, 6, 14, Math.PI * 0.8), lam('#fff6dc'));
    tusk.position.set(s * 0.2, 4, -41.5);
    tusk.rotation.z = s > 0 ? 0.25 : Math.PI - 0.25 - Math.PI * 0.8;
    b.obj(tusk);
  }
  b.sign('ELEPHANT HOUSE', 0, 8.8, -41.6, 0, '#5d4037', '#ffcc80', '🐘', 9, 2.2);

  // ---- gift shop
  b.add(lam('#7e57c2'), boxGeo(-26, 5.2, 42, 21, 0.5, 17));
  for (let i = 0; i < 7; i++) b.add(i % 2 ? lam('#f5f5f5') : lam('#e53935'), boxGeo(-29 + i, 3.6, 33.3, 1, 0.15, 1.6));
  const bigBanana = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-3, 0, 0), new THREE.Vector3(0, -1.6, 0), new THREE.Vector3(3, 0, 0)), 12, 0.7, 8, false),
    yellow,
  );
  bigBanana.position.set(-26, 8, 42);
  b.obj(bigBanana);
  b.sign('GIFT SHOP', -26, 6.4, 33.6, 0, '#26c6da', '#fff', '🎁', 6, 1.6);

  // ---- rescue tram car details + tracks
  b.add(yellow, boxGeo(43, 3.4, 58.8, 32.5, 0.4, 9.2));
  const glass = lam('#80deea', { emissive: new THREE.Color('#0b3a40') });
  for (let i = 0; i < 6; i++) b.add(glass, boxGeo(31.5 + i * 5, 2.3, 53.95, 3, 0.9, 0.08));
  for (const lx of [27.2, 58.8]) b.bulb(lx, 1.2, 56, 0.3, '#fff59d');
  for (const rz of [56.8, 61]) b.add(M.machine, boxGeo(35, 0.08, rz, 70, 0.12, 0.2));
  b.sign('RESCUE TRAM', 43, 5.5, 49.7, 0, '#c62828', '#fff', '🚋', 7, 1.9);
  b.add(M.machine, boxGeo(39.6, 2.6, 49.7, 0.15, 5.2, 0.15));
  b.add(M.machine, boxGeo(46.4, 2.6, 49.7, 0.15, 5.2, 0.15));

  // ---- upper platform: support columns + long-view sign
  for (let x = UPPER.minX + 2; x < UPPER.maxX; x += 6) for (const z of [UPPER.minZ + 0.6, UPPER.maxZ - 0.6]) b.add(stone, cylGeo(x, UPPER.y / 2, z, 0.3, UPPER.y, 8));
  b.sign('UPPER PLATFORM', 44, UPPER.y + 2.6, UPPER.minZ - 0.1, 0, '#37474f', '#ffd23f', '🔭', 6, 1.4);

  // ---- ticket hall roof + signage (survival layout)
  if (b.survival) {
    b.add(lam('#ffffff', { map: tileTex('#6d4c41', '#3e2723', 3) }), boxGeo(0, 5.8, -35.5, 33, 0.5, 12));
    b.sign('TICKET HALL', 0, 4.6, -29.4, 0, '#283593', '#ffeb3b', '🎟️', 6, 1.4, true);
    b.sign('ADMIT ONE', -8.5, 2.3, -35.2, 0, '#b71c1c', '#fff8e1', '', 2.4, 0.6);
    b.sign('NO REFUNDS', 8.5, 2.3, -35.2, 0, '#b71c1c', '#fff8e1', '', 2.4, 0.6);
    b.point('#ffd28a', 18, 16, 0, 4.5, -35);
    // keeper path + zone signs on the plaza fence
    b.sign('WEST WALK', -30.3, 3.3, 0, Math.PI / 2, '#2e7d32', '#fff', '🐧', 3.6, 0.9);
    b.sign('LAGOON WALK', 30.3, 3.3, 0, -Math.PI / 2, '#ad1457', '#fff', '🦩', 3.6, 0.9);
    b.sign('TRAM STATION', 17, 3.3, 30.3, Math.PI, '#c62828', '#fff', '🚋', 3.6, 0.9);
  }

  // ---- sodium lamp posts with warm halos
  const lamps: [number, number][] = [
    [6, -14], [-6, 14], [14, 6], [-14, -6], [-4, -44], [4, -44], [-38, -8], [-52, 8], [-30, 6], [-20, 30], [-32, 30], [-14, 46],
    [30, 46], [52, 46], [26, -12], [58, 4], [22, 22], [-22, -22], [40, 30], [-52, -40], [52, -40],
  ];
  const haloOp: THREE.SpriteMaterial[] = [];
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffcf7a' });
  for (const [x, z] of lamps) {
    b.add(lam('#22262e'), cylGeo(x, 1.9, z, 0.08, 3.8, 6));
    b.add(lam('#22262e'), boxGeo(x, 3.85, z, 0.5, 0.08, 0.08));
    const bulb = new THREE.Mesh(G.sphereLo, bulbMat);
    bulb.scale.setScalar(0.25);
    bulb.position.set(x, 3.7, z);
    b.obj(bulb);
    const h = b.halo(x, 3.7, z, 3.2, 'rgba(255,190,90,0.9)', 0.55);
    haloOp.push(h.material);
  }
  b.anim.push((_dt, _t, st) => {
    const on = st.dark < 0.5;
    bulbMat.color.set(on ? '#ffcf7a' : '#333333');
    haloOp.forEach((m) => (m.opacity = on ? 0.55 : 0));
  });

  // ---- direction signposts on the plaza
  const posts: [string, string, number, number, number, string][] = [
    ['PENGUIN TUNNEL', '#3a86ff', -9, 4, Math.PI / 2, '←'],
    ['FLAMINGO LAGOON', '#ff5fa2', 9, -4, -Math.PI / 2, '→'],
    ['ELEPHANT HOUSE', '#8d6e63', -4, -9, 0, '↑'],
    ['GIFT SHOP · TRAM', '#26c6da', 4, 9, Math.PI, '↓'],
  ];
  for (const [t, c, x, z, ry, arrow] of posts) {
    b.add(M.counter, boxGeo(x, 1.2, z, 0.15, 2.4, 0.15));
    b.sign(t, x, 2.3, z, ry, c, '#fff', arrow, 3.4, 0.8);
  }

  // ---- benches and bins
  for (const bx of b.def.boxes) if (bx.tag === 'bench') b.add(M.machine, boxGeo((bx.minX + bx.maxX) / 2, 0.75, (bx.minZ + bx.maxZ) / 2 + 0.4, bx.maxX - bx.minX, 0.5, 0.08));

  // ---- secret: lost plush chimps
  if (b.survival) {
    const plushMat = lam('#8d6e63');
    const face = lam('#e0b088');
    b.def.interact.filter((i) => i.kind === 'secret').forEach((it, i) => {
      const g = new THREE.Group();
      g.position.set(it.x, it.y, it.z);
      g.add(mesh(G.sphere, plushMat, 0, 0.25, 0, 0.22, 0.25, 0.2));
      g.add(mesh(G.sphere, plushMat, 0, 0.6, 0, 0.18));
      g.add(mesh(G.sphere, face, 0, 0.58, 0.13, 0.12, 0.1, 0.07));
      g.add(mesh(G.sphere, lam('#ff5fa2'), 0, 0.68, 0, 0.19, 0.05, 0.19));
      b.obj(g);
      b.anim.push((_dt, t, st) => {
        g.visible = !(st.secret ?? []).includes(i);
        g.rotation.y = Math.sin(t + i) * 0.4;
      });
    });
  }

  // ---- boss arenas (Boss Rush, classic)
  if (!b.survival) {
    const k = ARENAS.king;
    const rink = new THREE.Mesh(new THREE.CircleGeometry(k.r + 1, 40), lam('#e3f6ff'));
    rink.rotation.x = -Math.PI / 2;
    rink.position.set(k.x, 0.02, k.z);
    b.obj(rink);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(k.r + 0.6, k.r + 0.6, 2.4, 40, 1, true), lam('#7fc8ef', { side: THREE.DoubleSide }));
    wall.position.set(k.x, 1.2, k.z);
    b.obj(wall);
    b.sign('ICE RINK', k.x, 6, k.z - k.r - 1, 0, '#0b1d3a', '#7fe3ff', '👑', 8, 2.2, true);
    const r = ARENAS.rhino;
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(r.r * 2, r.r * 2), lam('#9c7a54'));
    dirt.rotation.x = -Math.PI / 2;
    dirt.position.set(r.x, 0.02, r.z);
    b.obj(dirt);
    b.sign('RHINO PADDOCK', r.x, 5, r.z - r.r - 1.2, 0, '#4e342e', '#ffcc80', '🦏', 8, 2.2);
    const e = ARENAS.elephant;
    const sand = new THREE.Mesh(new THREE.CircleGeometry(e.r + 1, 40), lam('#e8c98f'));
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(e.x, 0.02, e.z);
    b.obj(sand);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(e.r + 0.6, e.r + 0.6, 3, 40, 1, true), lam('#b0a99f', { side: THREE.DoubleSide }));
    ring.position.set(e.x, 1.5, e.z);
    b.obj(ring);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      b.add(stone, cylGeo(e.x + Math.cos(a) * (e.r + 2.5), 3, e.z + Math.sin(a) * (e.r + 2.5), 0.8, 6, 8));
    }
    b.sign('ELEPHANT ARENA', e.x, 7, e.z - e.r - 1, 0, '#5d4037', '#ffcc80', '🐘', 8, 2.2);
  }
  void FRUIT_CART;
  void leafTex;
}

export const theme: Theme = {
  sky: { top: '#1d1240', mid: '#7a2f6e', low: '#e8875a', moon: '#fff4d6', stars: true },
  fog: { color: '#5a2c5e', near: 30, far: 150 },
  hemi: { sky: '#ffd0b0', ground: '#3b2a55', i: 1.05 },
  sun: { color: '#ffb48a', i: 1.1, x: -60, y: 50, z: -40 },
  outside: '#1f3a22',
  ground,
  decorate,
};
