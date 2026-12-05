// Procedural canvas textures (no image assets).
import * as THREE from 'three';
import { BANDANAS } from '../../../shared/constants';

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
