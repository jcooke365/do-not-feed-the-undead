// GLASSHOUSE AFTER DARK: humid green, moonlight shafts through the glass vault, a waterfall,
// canopy bridges with hanging vines, fireflies, and a steaming boiler room.
import * as THREE from 'three';
import { boxGeo, cylGeo, sphereGeo, type Builder, type Theme } from '../mapview';
import { G, mesh } from '../models';
import { glassTex, glowTex, leafTex, metalTex, paintedGround, plankTex, rockTex, waterTex } from '../surfaces';

const lam = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });

function ground(b: Builder) {
  const px = b.q === 'low' ? 1024 : 2048;
  const tex = paintedGround(55, px, (g, X, Z, s) => {
    g.fillStyle = '#2a3a1e';
    g.fillRect(0, 0, px, px);
    for (let i = 0; i < px * 6; i++) {
      g.fillStyle = ['rgba(15,30,10,0.5)', 'rgba(90,130,50,0.25)', 'rgba(70,50,30,0.35)'][i % 3];
      g.fillRect(Math.random() * px, Math.random() * px, 2, 2);
    }
    // winding mulch + flagstone paths
    const path = (pts: [number, number][], w: number) => {
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = '#6b5236';
      g.lineWidth = w * s;
      g.beginPath();
      pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.stroke();
      g.strokeStyle = 'rgba(180,170,150,0.35)';
      g.setLineDash([1.2 * s, 0.6 * s]);
      g.lineWidth = w * 0.6 * s;
      g.stroke();
      g.setLineDash([]);
    };
    path([[0, 46], [-6, 34], [4, 22], [0, 10], [-4, -6], [4, -20], [0, -32]], 5);
    path([[-8, 30], [-24, 28], [-38, 22], [-34, 6], [-40, -4], [-36, -18], [-24, -18], [-10, -14]], 4.5);
    path([[0, -20], [12, -22], [24, -22], [34, -24], [40, -36]], 4.5);
    path([[34, -24], [38, -8], [38, 4], [40, 16], [44, 20]], 4);
    path([[4, 20], [0, 20]], 4);
    // pool edge moss + orchid litter
    for (let i = 0; i < 400; i++) {
      g.fillStyle = ['#e040fb', '#ff80ab', '#ffffff', '#ffd54f'][i % 4];
      g.globalAlpha = 0.5;
      g.fillRect(Math.random() * px, Math.random() * px, 2, 2);
    }
    g.globalAlpha = 1;
  });
  return { mat: lam('#ffffff', { map: tex }), painted: true };
}

function decorate(b: Builder) {
  const M = b.mats;
  const frame = lam('#ffffff', { map: metalTex('#2f3d36') });
  const H = 14;

  // ---- glass vault: iron arches + a translucent scratched-glass roof
  for (let x = -50; x <= 50; x += 10) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(52, 0.35, 5, 40, Math.PI), frame);
    arch.position.set(x, H, 0);
    arch.rotation.y = Math.PI / 2;
    arch.scale.set(1, 0.32, 1);
    b.obj(arch);
  }
  const roofMat = lam('#ffffff', { map: glassTex('#2e6b5a'), transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  const vault = new THREE.Mesh(new THREE.CylinderGeometry(52, 52, 104, 24, 1, true, 0, Math.PI), roofMat);
  vault.scale.set(0.32, 1, 1);
  vault.rotation.set(0, 0, Math.PI / 2);
  vault.position.y = H;
  vault.renderOrder = 3;
  b.obj(vault);

  // ---- moonlight shafts (additive cones from the roof)
  const shaftMat = new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const shafts: [number, number][] = [[-12, 26], [18, 8], [-36, -10], [8, -28], [36, 30]];
  if (b.q !== 'low') for (const [x, z] of shafts) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 4.5, 22, 14, 1, true), shaftMat);
    c.position.set(x, 11, z);
    c.rotation.z = 0.18;
    b.obj(c);
  }

  // ---- waterfall
  const fallTex = waterTex('#7fd7ff', '#ffffff').clone();
  fallTex.needsUpdate = true;
  fallTex.repeat.set(3, 2);
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(14, 10), new THREE.MeshBasicMaterial({ map: fallTex, transparent: true, opacity: 0.75, depthWrite: false }));
  fall.position.set(0, 5, -43.9);
  b.obj(fall);
  b.anim.push((dt) => (fallTex.offset.y += dt * 1.4));
  b.add(lam('#ffffff', { map: rockTex('#4b4f47') }), sphereGeo(-10, 3, -46, 4, 1.2, 8));
  b.add(lam('#ffffff', { map: rockTex('#4b4f47') }), sphereGeo(10, 4, -46, 4.5, 1.3, 8));
  const foam = b.halo(0, 0.8, -42, 9, 'rgba(220,250,255,0.9)', 0.35);
  b.anim.push((_dt, t) => (foam.material.opacity = 0.3 + Math.sin(t * 6) * 0.06));
  b.sign('WATERFALL GROTTO', 0, 11.2, -43.6, 0, '#1b5e20', '#e8f5e9', '💧', 7, 1.8);

  // ---- hanging vines from the bridges + giant leaves on the floor
  const vine = lam('#2d6a2a');
  for (let i = 0; i < (b.q === 'low' ? 24 : 60); i++) {
    const side = i % 4;
    const k = (Math.random() - 0.5) * 60;
    const x = side === 0 ? k : side === 1 ? k : side === 2 ? -30 + (Math.random() - 0.5) * 3 : 30 + (Math.random() - 0.5) * 3;
    const z = side === 0 ? -30 + (Math.random() - 0.5) * 3 : side === 1 ? 30 + (Math.random() - 0.5) * 3 : k;
    const len = 1.5 + Math.random() * 3;
    b.add(vine, cylGeo(x, 5.7 - len / 2, z, 0.04, len, 4));
    b.add(vine, sphereGeo(x, 5.7 - len, z, 0.14, 1.6, 5));
  }
  const bigLeaf = lam('#ffffff', { map: leafTex('#2b6b2b', '#a5d86a'), side: THREE.DoubleSide });
  for (let i = 0; i < (b.q === 'low' ? 14 : 34); i++) {
    const x = (Math.random() - 0.5) * 96, z = (Math.random() - 0.5) * 96;
    const g = new THREE.CircleGeometry(1.6, 9);
    g.scale(0.55, 1, 1);
    g.translate(0, 1.6, 0);
    g.rotateX(-0.9 - Math.random() * 0.4);
    g.rotateY(Math.random() * 6.28);
    g.translate(x, 0, z);
    b.add(bigLeaf, g);
  }
  // orchids on the ferns
  const orchid = [lam('#e040fb', { emissive: new THREE.Color('#3a0a40') }), lam('#ff80ab'), lam('#fff59d')];
  for (const c of b.def.circles) if (c.kind === 'plant') for (let k = 0; k < 3; k++) b.add(orchid[k], sphereGeo(c.x + Math.cos(k * 2.1) * c.r * 0.8, c.h * 0.5 + 0.3 * k, c.z + Math.sin(k * 2.1) * c.r * 0.8, 0.18, 0.7, 6));

  // ---- boiler room: pipes, gauges, steam
  const pipe = lam('#ffffff', { map: metalTex('#8b5a3c') });
  for (let i = 0; i < 5; i++) b.add(pipe, cylGeo(30 + i * 3.6, 7, -5, 0.22, 14, 8));
  const pz = boxGeo(38, 9, -5, 16, 0.5, 0.5);
  b.add(pipe, pz);
  for (const c of b.def.circles) if (c.kind === 'tank') b.add(lam('#b85c2c'), cylGeo(c.x, c.h + 0.4, c.z, 0.25, 0.8, 8));
  const steam: THREE.Sprite[] = [];
  for (let i = 0; i < 4; i++) {
    const s = b.halo(44, 4 + i, -26, 2.5, 'rgba(230,230,230,0.7)', 0.2);
    steam.push(s);
  }
  b.anim.push((dt, t) => steam.forEach((s, i) => {
    s.position.y = 3.4 + ((t * 0.8 + i * 0.9) % 4);
    s.material.opacity = 0.25 * (1 - ((t * 0.8 + i * 0.9) % 4) / 4);
    void dt;
  }));
  b.sign('BOILER ROOM', 25, 4.4, -14, -Math.PI / 2, '#3e2723', '#ffab40', '♨️', 5, 1.3);
  b.point('#ff8a3d', 18, 22, 40, 4, -28);

  // ---- zone signs
  b.sign('ORCHID CLEARING', -8, 4.3, 48.8, Math.PI, '#4a148c', '#f3e5f5', '🌺', 6, 1.5);
  b.sign('FERN GULLY', -23.6, 4.6, 34, Math.PI / 2, '#1b5e20', '#c8e6c9', '🌿', 5, 1.3);
  b.sign('CANOPY WALK', -38, 8.2, -4, Math.PI / 2, '#33691e', '#f1f8e9', '🌳', 5, 1.3);
  b.sign('SERVICE TUNNEL', 6, 1.8, 17.5, 0, '#263238', '#80deea', '⚠️', 4, 1);

  // tunnel ceiling lights
  for (let x = 12; x <= 38; x += 6) b.bulb(x, -0.35, 20, 0.12, '#b2ff59', '#202020', true);

  // ---- pitcher plants (secret)
  if (b.survival) {
    const cup = lam('#7cb342', { emissive: new THREE.Color('#1b3a00') });
    const lip = lam('#c2185b');
    b.def.interact.filter((i) => i.kind === 'secret').forEach((it, i) => {
      const g = new THREE.Group();
      g.position.set(it.x, it.y, it.z);
      g.add(mesh(G.cyl, cup, 0, 0.6, 0, 0.32, 1.2, 0.32));
      g.add(mesh(G.torus, lip, 0, 1.22, 0, 0.33, 0.33, 0.33));
      const lid = mesh(G.sphere, cup, 0, 1.45, -0.15, 0.32, 0.06, 0.32);
      g.add(lid);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(200,255,120,0.9)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 }));
      glow.position.y = 1.2;
      glow.scale.setScalar(1.4);
      g.add(glow);
      b.obj(g);
      b.anim.push((_dt, t, st) => {
        const fed = (st.secret ?? []).includes(i);
        lid.rotation.x = fed ? 0 : -0.6 + Math.sin(t * 3 + i) * 0.3;
        glow.visible = !fed;
      });
    });
  }

  // ---- fireflies
  if (b.q !== 'low') {
    const n = 120;
    const pos = new Float32Array(n * 3);
    const base = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      base[i * 3] = (Math.random() - 0.5) * 96;
      base[i * 3 + 1] = 0.6 + Math.random() * 9;
      base[i * 3 + 2] = (Math.random() - 0.5) * 96;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#d8ff6b', size: 0.22, map: glowTex('rgba(255,255,200,1)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pts.frustumCulled = false;
    b.obj(pts);
    b.anim.push((_dt, t) => {
      for (let i = 0; i < n; i++) {
        pos[i * 3] = base[i * 3] + Math.sin(t * 0.5 + i) * 1.2;
        pos[i * 3 + 1] = base[i * 3 + 1] + Math.sin(t * 0.9 + i * 1.7) * 0.5;
        pos[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.4 + i) * 1.2;
      }
      geo.getAttribute('position').needsUpdate = true;
    });
  }
  b.point('#9fe8ff', 10, 40, -12, 12, 20);
  b.point('#b2ff59', 8, 30, -30, 9, -10);
  void M;
  void plankTex;
}

export const theme: Theme = {
  sky: { top: '#03110d', mid: '#0c2a22', low: '#1d4a3a', moon: '#e8fff6', stars: true },
  fog: { color: '#183d30', near: 12, far: 85 },
  hemi: { sky: '#b6ffd8', ground: '#1e2a14', i: 0.95 },
  sun: { color: '#bfe8ff', i: 0.9, x: 30, y: 80, z: 20 },
  outside: '#0a1a12',
  mats: {
    glass: new THREE.MeshLambertMaterial({ map: glassTex('#3d8a6e'), transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    bridge: new THREE.MeshLambertMaterial({ map: plankTex('#6a4a2c') }),
    rock: new THREE.MeshLambertMaterial({ map: rockTex('#56584f') }),
    wall: new THREE.MeshLambertMaterial({ map: rockTex('#4a4c48') }),
  },
  ground,
  decorate,
};
