// Procedural canvas textures (no image assets).
import * as THREE from 'three';
import { BANDANAS } from '../../../shared/constants';
import { BOXES, CIRCLES, ENCLOSURES, LAGOON, MAP_HALF, TRAM_PLATFORM } from '../../../shared/map';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function tex(c: HTMLCanvasElement, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 2;
  return t;
}

let furTex: THREE.Texture | null = null;
/** Streaky fur for the chimp arms. */
export function fur() {
  if (furTex) return furTex;
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#3a271b';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * 128,
      y = Math.random() * 128;
    const l = 6 + Math.random() * 12;
    const shade = 30 + Math.random() * 50;
    g.strokeStyle = `rgba(${shade + 40},${shade + 18},${shade},${0.35 + Math.random() * 0.4})`;
    g.lineWidth = 1 + Math.random() * 1.2;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + (Math.random() - 0.5) * 4, y + l * 0.5, x + (Math.random() - 0.5) * 6, y + l);
    g.stroke();
  }
  furTex = tex(c, 1);
  return furTex;
}

const bandanaCache = new Map<number, THREE.Texture>();
export function bandanaTex(i: number) {
  const hit = bandanaCache.get(i);
  if (hit) return hit;
  const b = BANDANAS[i] ?? BANDANAS[0];
  const [c, g] = canvas(128, 32);
  g.fillStyle = b.color;
  g.fillRect(0, 0, 128, 32);
  g.fillStyle = b.accent;
  g.strokeStyle = b.accent;
  if (b.pattern === 'dots') {
    for (let x = 6; x < 128; x += 14) for (let y = 6; y < 32; y += 12) {
      g.beginPath();
      g.arc(x + ((y / 12) % 2) * 7, y, 3, 0, Math.PI * 2);
      g.fill();
    }
  } else if (b.pattern === 'stripes') {
    for (let x = -32; x < 128; x += 12) {
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x, 32);
      g.lineTo(x + 24, 0);
      g.stroke();
    }
  } else {
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= 128; x += 8) g.lineTo(x, x % 16 ? 8 : 24);
    g.stroke();
  }
  const t = tex(c);
  t.repeat.set(3, 1);
  bandanaCache.set(i, t);
  return t;
}

/** Text sign texture (neon or painted). */
export function signTex(text: string, opts: { bg?: string; fg?: string; sub?: string; w?: number; h?: number; glow?: string; emoji?: string } = {}) {
  const w = opts.w ?? 512,
    h = opts.h ?? 160;
  const [c, g] = canvas(w, h);
  g.fillStyle = opts.bg ?? '#1d1640';
  g.beginPath();
  (g as any).roundRect ? (g as any).roundRect(4, 4, w - 8, h - 8, 26) : g.rect(4, 4, w - 8, h - 8);
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = opts.glow ?? opts.fg ?? '#ffd23f';
  g.stroke();
  g.fillStyle = opts.fg ?? '#ffd23f';
  if (opts.glow) {
    g.shadowColor = opts.glow;
    g.shadowBlur = 18;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fs = Math.floor(h * (opts.sub ? 0.36 : 0.46));
  g.font = `900 ${fs}px "Arial Black", Impact, system-ui, sans-serif`;
  const label = opts.emoji ? `${opts.emoji} ${text}` : text;
  let size = fs;
  while (g.measureText(label).width > w - 40 && size > 10) {
    size -= 2;
    g.font = `900 ${size}px "Arial Black", Impact, system-ui, sans-serif`;
  }
  g.fillText(label, w / 2, opts.sub ? h * 0.4 : h / 2);
  if (opts.sub) {
    g.font = `700 ${Math.floor(h * 0.2)}px system-ui, sans-serif`;
    g.fillText(opts.sub, w / 2, h * 0.76);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function nameTagTex(name: string, color: string) {
  const [c, g] = canvas(256, 64);
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.beginPath();
  (g as any).roundRect ? (g as any).roundRect(2, 8, 252, 48, 20) : g.rect(2, 8, 252, 48);
  g.fill();
  g.fillStyle = color;
  g.font = '800 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name, 128, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The painted zoo ground: grass, cream paths, plaza, pools, tram tracks. */
export function groundTex(size: number) {
  const [c, g] = canvas(size, size);
  const s = size / (MAP_HALF * 2);
  const X = (x: number) => (x + MAP_HALF) * s;
  const Z = (z: number) => (z + MAP_HALF) * s;
  g.fillStyle = '#4caf50';
  g.fillRect(0, 0, size, size);
  // grass speckles
  for (let i = 0; i < size * 6; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(30,110,40,0.35)' : 'rgba(140,210,90,0.25)';
    g.fillRect(Math.random() * size, Math.random() * size, 2 * (size / 1024), 3 * (size / 1024));
  }
  const path = (pts: [number, number][], w: number) => {
    g.strokeStyle = '#e9d8a6';
    g.lineWidth = w * s;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
    g.stroke();
    g.strokeStyle = 'rgba(160,120,70,0.35)';
    g.lineWidth = 0.5 * s;
    g.stroke();
  };
  // main cross + ring paths
  path([[0, 0], [0, -44]], 7);
  path([[0, 0], [-34, 0], [-62, 0]], 7);
  path([[0, 0], [30, 0], [34, -2]], 7);
  path([[0, 0], [0, 30], [-26, 30], [-26, 34]], 7);
  path([[0, 30], [20, 40], [42, 48]], 7);
  path([[-50, -30], [-20, -36], [20, -36], [50, -30], [60, 0], [56, 30], [42, 48]], 5);
  path([[-50, -30], [-62, 0], [-60, 30], [-40, 50], [-26, 52]], 5);
  path([[-45, -5], [-44, -14], [-40, -26]], 4);
  // plaza
  g.fillStyle = '#f1e2b8';
  g.beginPath();
  g.arc(X(0), Z(0), 12 * s, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#d4b483';
  g.lineWidth = 0.6 * s;
  for (let r = 6; r <= 12; r += 3) {
    g.beginPath();
    g.arc(X(0), Z(0), r * s, 0, Math.PI * 2);
    g.stroke();
  }
  // lagoon shore
  g.fillStyle = '#f5e6c4';
  g.beginPath();
  g.arc(X(LAGOON.x), Z(LAGOON.z), (LAGOON.r + 2.5) * s, 0, Math.PI * 2);
  g.fill();
  // building floors
  for (const b of BOXES) {
    if (b.kind === 'building' || b.kind === 'tram') continue;
  }
  g.fillStyle = '#c9b18a';
  g.fillRect(X(-14), Z(-64), 28 * s, 22 * s); // elephant house floor
  g.fillStyle = '#9ec5d8';
  g.fillRect(X(-58), Z(-4), 26 * s, 8 * s); // tunnel ice floor
  g.fillStyle = '#d8c3e8';
  g.fillRect(X(-36), Z(34), 20 * s, 16 * s); // gift shop floor
  // tram platform + tracks
  g.fillStyle = '#9aa0a8';
  g.fillRect(X(TRAM_PLATFORM.minX), Z(TRAM_PLATFORM.minZ), (TRAM_PLATFORM.maxX - TRAM_PLATFORM.minX) * s, (TRAM_PLATFORM.maxZ - TRAM_PLATFORM.minZ) * s);
  g.fillStyle = '#ffd23f';
  g.fillRect(X(TRAM_PLATFORM.minX), Z(TRAM_PLATFORM.maxZ - 0.5), (TRAM_PLATFORM.maxX - TRAM_PLATFORM.minX) * s, 0.4 * s);
  g.fillStyle = '#5b4636';
  g.fillRect(X(0), Z(56), 70 * s, 6 * s);
  g.fillStyle = '#c0c4cc';
  g.fillRect(X(0), Z(56.8), 70 * s, 0.35 * s);
  g.fillRect(X(0), Z(60.8), 70 * s, 0.35 * s);
  // enclosure markings (Feeding Frenzy)
  g.setLineDash([2 * s, 1.5 * s]);
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 0.4 * s;
  for (const e of ENCLOSURES) {
    g.beginPath();
    g.arc(X(e.x), Z(e.z), e.r * s, 0, Math.PI * 2);
    g.stroke();
  }
  g.setLineDash([]);
  // dirt under trees
  for (const c0 of CIRCLES) {
    if (c0.kind !== 'tree') continue;
    g.fillStyle = 'rgba(90,60,30,0.5)';
    g.beginPath();
    g.arc(X(c0.x), Z(c0.z), 1.8 * s, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function simpleTex(color: string, speck: string, n = 400, size = 128, repeat = 8) {
  const [c, g] = canvas(size, size);
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) {
    g.fillStyle = speck;
    g.globalAlpha = Math.random() * 0.5;
    g.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  g.globalAlpha = 1;
  return tex(c, repeat);
}

export function radialTex(inner: string, outer: string) {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
