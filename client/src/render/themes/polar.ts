// POLAR PIER: icy cyan under an aurora, red warning lights on the docks, glass viewing tubes
// through tanks full of kelp, jellies, sharks and seals, ice floes on black water.
import * as THREE from 'three';
import { boxGeo, cylGeo, sphereGeo, type Builder, type Theme } from '../mapview';
import { G, mesh } from '../models';
import { glassTex, glowTex, metalTex, paintedGround, plankTex, tileTex, waterTex } from '../surfaces';

const lam = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o });

function ground(b: Builder) {
  const px = b.q === 'low' ? 1024 : 2048;
  const tex = paintedGround(60, px, (g, X, Z, s) => {
    // dock planks everywhere, frosted
    g.fillStyle = '#5b4a3c';
    g.fillRect(0, 0, px, px);
    g.strokeStyle = 'rgba(20,14,10,0.6)';
    g.lineWidth = Math.max(1, 0.06 * s);
    for (let x = -60; x < 60; x += 0.6) {
      g.beginPath();
      g.moveTo(X(x), 0);
      g.lineTo(X(x), px);
      g.stroke();
    }
    for (let i = 0; i < px * 3; i++) {
      g.fillStyle = 'rgba(220,240,255,0.35)';
      g.fillRect(Math.random() * px, Math.random() * px, 2, 2);
    }
    // indoor floors: lobby tiles, tubes, generator room, shed
    const tile = (x0: number, z0: number, x1: number, z1: number, col: string) => {
      g.fillStyle = col;
      g.fillRect(X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);
      g.strokeStyle = 'rgba(0,0,0,0.3)';
      g.beginPath();
      for (let x = x0; x <= x1; x += 1) {
        g.moveTo(X(x), Z(z0));
        g.lineTo(X(x), Z(z1));
      }
      for (let z = z0; z <= z1; z += 1) {
        g.moveTo(X(x0), Z(z));
        g.lineTo(X(x1), Z(z));
      }
      g.stroke();
    };
    tile(-20, 18, 20, 58, '#7fa6b5');
    tile(-36, 18, -20, 24, '#6a8792');
    tile(-50, 24, -20, 44, '#3b5a6b');
    tile(20, 10, 50, 44, '#3b5a6b');
    tile(-58, -10, -36, 24, '#55585c');
    tile(36, -10, 58, 10, '#8a8f94');
    // hazard edges on the piers
    g.fillStyle = '#ffd23f';
    for (const x of [-6, 6, -50, -44, 44, 50]) g.fillRect(X(x) - 0.12 * s, Z(-60), 0.24 * s, 50 * s);
    // snowdrifts
    for (let i = 0; i < 60; i++) {
      const x = (Math.random() - 0.5) * 120, z = -60 + Math.random() * 50;
      const gr = g.createRadialGradient(X(x), Z(z), 1, X(x), Z(z), (1 + Math.random() * 3) * s);
      gr.addColorStop(0, 'rgba(240,250,255,0.85)');
      gr.addColorStop(1, 'rgba(240,250,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, px, px);
    }
  });
  return { mat: lam('#ffffff', { map: tex }), painted: true, slab: 0.9, cut: (bx: { tag?: string }) => bx.tag === 'sea' };
}

function decorate(b: Builder) {
  const t0 = performance.now();
  // ---- black sea with drifting ice floes
  const seaTex = waterTex('#0b2733', '#6fb7cf').clone();
  seaTex.needsUpdate = true;
  seaTex.repeat.set(30, 30);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshPhongMaterial({ color: '#16404f', map: seaTex, shininess: 80, specular: new THREE.Color('#5aa0b8') }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.85;
  b.obj(sea);
  b.anim.push((dt) => {
    seaTex.offset.x += dt * 0.01;
    seaTex.offset.y += dt * 0.006;
  });
  const floeMat = lam('#e8f7ff', { emissive: new THREE.Color('#0d2a36') });
  const floes: THREE.Mesh[] = [];
  for (const bx of b.def.boxes) {
    if (bx.tag !== 'sea') continue;
    const area = (bx.maxX - bx.minX) * (bx.maxZ - bx.minZ);
    for (let i = 0; i < Math.min(5, area / 120); i++) {
      const f = new THREE.Mesh(G.cylLo, floeMat);
      const r = 0.8 + Math.random() * 2;
      f.scale.set(r, 0.25, r * (0.6 + Math.random() * 0.5));
      f.position.set(bx.minX + 1.5 + Math.random() * (bx.maxX - bx.minX - 3), -0.75, bx.minZ + 1.5 + Math.random() * (bx.maxZ - bx.minZ - 3));
      f.rotation.y = Math.random() * 6;
      b.obj(f);
      floes.push(f);
    }
  }
  b.anim.push((_dt, t) => floes.forEach((f, i) => (f.position.y = -0.78 + Math.sin(t * 0.8 + i) * 0.05)));
  // pier pilings
  const pile = lam('#3c2f26');
  for (let z = -58; z < -10; z += 4) for (const x of [-6.3, 6.3, -50.3, -43.7, 43.7, 50.3]) b.add(pile, cylGeo(x, -0.9, z, 0.22, 1.6, 6));
  for (let x = -50; x <= 50; x += 4) for (const z of [-34.3, -25.7]) b.add(pile, cylGeo(x, -0.9, z, 0.22, 1.6, 6));

  // ---- aurora ribbons
  const aur = (col: string, y: number, z: number, rot: number) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createLinearGradient(0, 64, 0, 0);
    gr.addColorStop(0, col);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(420, 70, 40, 1);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, opacity: 0.55 }));
    m.position.set(0, y, z);
    m.rotation.y = rot;
    m.renderOrder = -1;
    b.obj(m);
    const p = geo.getAttribute('position');
    const base = Float32Array.from(p.array as Float32Array);
    b.anim.push((_dt, t) => {
      for (let i = 0; i < p.count; i++) p.setZ(i, base[i * 3 + 2] + Math.sin(base[i * 3] * 0.02 + t * 0.4) * 18);
      p.needsUpdate = true;
    });
  };
  aur('rgba(60,255,170,0.9)', 120, -220, 0.1);
  aur('rgba(140,90,255,0.8)', 140, -250, -0.15);

  // ---- tank contents
  const kelp = lam('#3f7f3a');
  const anims: ((t: number) => void)[] = [];
  for (const bx of b.def.boxes) {
    if (bx.kind !== 'tank') continue;
    const cx = (bx.minX + bx.maxX) / 2, cz = (bx.minZ + bx.maxZ) / 2;
    const w = bx.maxX - bx.minX, d = bx.maxZ - bx.minZ;
    const inner = new THREE.Mesh(G.box, new THREE.MeshBasicMaterial({ color: bx.tag === 'jelly' ? '#1a1240' : '#0c3a4a', transparent: true, opacity: 0.55, depthWrite: false }));
    inner.scale.set(w - 0.4, bx.h - 0.3, d - 0.4);
    inner.position.set(cx, bx.h / 2, cz);
    b.obj(inner);
    const rnd = (k: number) => [bx.minX + 1 + Math.random() * (w - 2), bx.minZ + 1 + Math.random() * (d - 2), k] as const;
    if (bx.tag === 'kelp' || bx.tag === 'coral' || bx.tag === 'shark') for (let i = 0; i < w * d * 0.04; i++) {
      const [x, z] = rnd(0);
      const h = 1.5 + Math.random() * 3;
      b.add(bx.tag === 'coral' ? lam(['#ff7043', '#ec407a', '#ffca28'][i % 3]) : kelp, bx.tag === 'coral' ? sphereGeo(x, 0.4, z, 0.4 + Math.random() * 0.5, 0.8, 6) : cylGeo(x, h / 2, z, 0.08, h, 4));
    }
    const fishN = bx.tag === 'shark' ? 2 : bx.tag === 'jelly' ? 6 : bx.tag === 'penguin' || bx.tag === 'seal' ? 2 : 5;
    for (let i = 0; i < fishN; i++) {
      let o: THREE.Object3D;
      if (bx.tag === 'jelly') {
        const g = new THREE.Group();
        g.add(mesh(new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff8ad8', transparent: true, opacity: 0.6 })));
        for (let k = 0; k < 5; k++) g.add(mesh(G.cylLo, new THREE.MeshBasicMaterial({ color: '#ffc0ef' }), Math.cos(k) * 0.25, -0.5, Math.sin(k) * 0.25, 0.015, 1, 0.015));
        o = g;
      } else if (bx.tag === 'shark') {
        const g = new THREE.Group();
        g.add(mesh(G.sphere, lam('#6c7a86'), 0, 0, 0, 0.45, 0.4, 1.6));
        const fin = mesh(G.cone, lam('#6c7a86'), 0, 0.5, -0.1, 0.2, 0.6, 0.35);
        g.add(fin);
        o = g;
      } else if (bx.tag === 'seal') o = mesh(G.sphere, lam('#5d5148'), 0, 0, 0, 0.45, 0.4, 1.1);
      else if (bx.tag === 'penguin') o = mesh(G.sphere, lam('#20262a'), 0, 0, 0, 0.3, 0.3, 0.6);
      else o = mesh(G.sphere, lam(['#ffb300', '#4fc3f7', '#f06292'][i % 3]), 0, 0, 0, 0.12, 0.14, 0.3);
      b.obj(o);
      const ph = Math.random() * 6, sp = 0.2 + Math.random() * 0.3, yy = 1 + Math.random() * (bx.h - 2);
      anims.push((t) => {
        const a = t * sp + ph;
        o.position.set(cx + Math.cos(a) * (w / 2 - 1.2), bx.tag === 'jelly' ? yy + Math.sin(t + ph) * 0.6 : yy, cz + Math.sin(a) * (d / 2 - 1.2));
        if (bx.tag !== 'jelly') o.rotation.y = -a;
      });
    }
  }
  b.anim.push((_dt, t) => anims.forEach((f) => f(t)));
  // jellyfish column glow
  b.halo(0, 2.4, 36, 8, 'rgba(255,120,220,0.7)', 0.35);
  b.point('#7fe3ff', 16, 30, 0, 5, 36);

  // ---- red warning lights on the docks (blinking) + cranes
  const warn = new THREE.MeshBasicMaterial({ color: '#ff1a1a' });
  const warnHalo: THREE.SpriteMaterial[] = [];
  for (const [x, z] of [[-6, -58], [6, -58], [-50, -58], [50, -58], [-6, -26], [6, -26], [-50, -26], [50, -26]] as const) {
    b.add(lam('#2a2f36'), cylGeo(x, 1.1, z, 0.08, 2.2, 6));
    b.obj(mesh(G.sphereLo, warn, x, 2.3, z, 0.16));
    warnHalo.push(b.halo(x, 2.3, z, 2.4, 'rgba(255,40,40,0.9)', 0.5).material);
  }
  b.anim.push((_dt, t) => {
    const on = Math.sin(t * 3) > 0;
    warn.color.set(on ? '#ff1a1a' : '#3a0808');
    warnHalo.forEach((m) => (m.opacity = on ? 0.55 : 0.05));
  });
  b.point('#ff3030', 8, 20, 0, 3, -40);
  const crane = lam('#ffffff', { map: metalTex('#c78a1a') });
  for (const [x, z] of [[9, -46], [-41, -18]] as const) {
    b.add(crane, boxGeo(x, 5, z, 0.6, 10, 0.6));
    b.add(crane, boxGeo(x - 3, 10, z, 7, 0.5, 0.5));
    b.add(lam('#2a2a2a'), cylGeo(x - 6, 7.5, z, 0.03, 5, 4));
  }

  // ---- signs
  b.sign('AQUARIUM', 0, 5, 18.6, 0, '#01579b', '#e1f5fe', '🐋', 7, 1.6, true);
  b.sign('WEST TUBE', -19.2, 3.3, 41, Math.PI / 2, '#006064', '#e0f7fa', '🐟', 3.6, 0.9);
  b.sign('EAST TUBE', 19.2, 3.3, 41, -Math.PI / 2, '#006064', '#e0f7fa', '🦈', 3.6, 0.9);
  b.sign('GENERATOR ROOM', -47, 5.3, 23.4, Math.PI, '#37474f', '#ffeb3b', '⚡', 6, 1.4);
  b.sign('RESEARCH SHED', 47, 4.4, 10.6, 0, '#4e342e', '#ffe0b2', '🔬', 6, 1.4);
  b.sign('PIER END', 0, 3, -59.4, 0, '#263238', '#ff8a80', '⚓', 4, 1);
  b.sign('TIDE BELLS', 0, 3.6, -57.2, Math.PI, '#263238', '#b3e5fc', '🔔', 4, 1);

  // ---- secret: buoy bells
  if (b.survival) {
    const brass = lam('#c9a227', { emissive: new THREE.Color('#3a2a00') });
    b.def.interact.filter((i) => i.kind === 'secret').forEach((it, i) => {
      const g = new THREE.Group();
      g.position.set(it.x, it.y, it.z);
      g.add(mesh(G.cyl, lam('#c62828'), 0, 0.9, 0, 0.08, 1.8, 0.08));
      g.add(mesh(G.box, lam('#c62828'), 0, 1.8, 0, 1, 0.1, 0.1));
      const bell = new THREE.Group();
      bell.position.y = 1.75;
      bell.add(mesh(new THREE.ConeGeometry(0.35, 0.5, 12, 1, true), brass, 0, -0.25, 0));
      g.add(bell);
      b.obj(g);
      let last = 0;
      b.anim.push((_dt, t, st) => {
        const rung = (st.secret ?? []).includes(i);
        if (rung && !last) last = t;
        bell.rotation.z = last && t - last < 2 ? Math.sin((t - last) * 18) * 0.5 * (1 - (t - last) / 2) : 0;
        if (!rung) last = 0;
      });
    });
  }

  // ---- snow
  if (b.q !== 'low') {
    const n = 500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 120;
      pos[i * 3 + 1] = Math.random() * 20;
      pos[i * 3 + 2] = -60 + Math.random() * 80;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 0.12, map: glowTex('rgba(255,255,255,1)'), transparent: true, depthWrite: false }));
    pts.frustumCulled = false;
    b.obj(pts);
    b.anim.push((dt) => {
      for (let i = 0; i < n; i++) {
        pos[i * 3 + 1] -= dt * (1 + (i % 5) * 0.2);
        pos[i * 3] += Math.sin(i + pos[i * 3 + 1]) * dt * 0.4;
        if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 20;
      }
      geo.getAttribute('position').needsUpdate = true;
    });
  }
  void t0;
}

export const theme: Theme = {
  sky: { top: '#020814', mid: '#0a2340', low: '#2d5d7a', moon: '#e6f4ff', stars: true, aurora: true },
  fog: { color: '#123247', near: 25, far: 130 },
  hemi: { sky: '#cfefff', ground: '#1a2a3a', i: 1.05 },
  sun: { color: '#bfe3ff', i: 0.9, x: -40, y: 70, z: -80 },
  outside: '#06141c',
  mats: {
    building: new THREE.MeshLambertMaterial({ map: metalTex('#5f7480') }),
    wall: new THREE.MeshLambertMaterial({ map: metalTex('#43525c') }),
    glass: new THREE.MeshLambertMaterial({ map: glassTex('#6fc3e0'), transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }),
    tank: new THREE.MeshLambertMaterial({ map: glassTex('#2b8fb3'), transparent: true, opacity: 0.4, depthWrite: false }),
    crate: new THREE.MeshLambertMaterial({ map: plankTex('#8a6a3a') }),
    counter: new THREE.MeshLambertMaterial({ map: tileTex('#cfd8dc', '#90a4ae', 4) }),
  },
  ground,
  decorate,
};
