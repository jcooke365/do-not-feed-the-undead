// Procedural surface textures for the maps (no image assets): wet tile, scratched aquarium glass,
// faded zoo signage, planks, brick, leaves, rock, ice, iron fences and grates.
// Every texture is tiled in WORLD units by the map geometry (1 repeat = `size` metres, see mapview).
import * as THREE from 'three';

function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}
function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const cache = new Map<string, THREE.Texture>();
function cached(key: string, make: () => THREE.Texture) {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}
function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, cols: string[], a0 = 0.05, a1 = 0.25, s0 = 1, s1 = 3) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = rnd(a0, a1);
    g.fillStyle = cols[i % cols.length];
    const s = rnd(s0, s1);
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
  g.globalAlpha = 1;
}

/** Square tiles with grout and wet streaks (Promenade paths, Aquarium lobby). */
export function tileTex(base: string, grout: string, n = 4) {
  return cached(`tile${base}${grout}${n}`, () => {
    const S = 256;
    const [c, g] = canvas(S);
    g.fillStyle = grout;
    g.fillRect(0, 0, S, S);
    const t = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const col = new THREE.Color(base).offsetHSL(0, 0, rnd(-0.05, 0.04));
      g.fillStyle = `#${col.getHexString()}`;
      g.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
    }
    speckle(g, S, S, 900, ['#000', '#fff'], 0.03, 0.12);
    // wet sheen streaks and puddle darkening
    for (let i = 0; i < 6; i++) {
      const gr = g.createRadialGradient(rnd(0, S), rnd(0, S), 2, rnd(0, S), rnd(0, S), rnd(30, 80));
      gr.addColorStop(0, 'rgba(10,20,40,0.28)');
      gr.addColorStop(1, 'rgba(10,20,40,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }
    return tex(c);
  });
}

/** Roughness-like gloss map for wet floors (white = shiny). */
export function wetTex() {
  return cached('wet', () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = '#555';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 10; i++) {
      const x = rnd(0, S), y = rnd(0, S);
      const gr = g.createRadialGradient(x, y, 1, x, y, rnd(12, 36));
      gr.addColorStop(0, 'rgba(255,255,255,0.9)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }
    return tex(c, false);
  });
}

export function plankTex(base: string) {
  return cached(`plank${base}`, () => {
    const S = 256;
    const [c, g] = canvas(S);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const col = new THREE.Color(base).offsetHSL(rnd(-0.01, 0.01), 0, rnd(-0.07, 0.05));
      g.fillStyle = `#${col.getHexString()}`;
      g.fillRect(0, (r * S) / rows, S, S / rows);
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, (r * S) / rows, S, 2);
      const off = rnd(0, S);
      g.fillRect(off, (r * S) / rows, 2, S / rows);
      for (let k = 0; k < 14; k++) {
        g.strokeStyle = `rgba(0,0,0,${rnd(0.05, 0.15)})`;
        g.beginPath();
        const y = (r * S) / rows + rnd(4, S / rows - 2);
        g.moveTo(0, y);
        g.bezierCurveTo(S / 3, y + rnd(-2, 2), (2 * S) / 3, y + rnd(-2, 2), S, y);
        g.stroke();
      }
    }
    speckle(g, S, S, 300, ['#000'], 0.05, 0.2);
    return tex(c);
  });
}

export function brickTex(base: string, mortar = '#3b3030') {
  return cached(`brick${base}`, () => {
    const S = 256;
    const [c, g] = canvas(S);
    g.fillStyle = mortar;
    g.fillRect(0, 0, S, S);
    const bh = S / 8, bw = S / 4;
    for (let r = 0; r < 8; r++) for (let i = -1; i < 5; i++) {
      const col = new THREE.Color(base).offsetHSL(0, rnd(-0.05, 0.05), rnd(-0.08, 0.05));
      g.fillStyle = `#${col.getHexString()}`;
      g.fillRect(i * bw + (r % 2) * (bw / 2) + 2, r * bh + 2, bw - 4, bh - 4);
    }
    speckle(g, S, S, 1200, ['#000', '#fff'], 0.03, 0.12);
    // grime from the ground up
    const gr = g.createLinearGradient(0, S, 0, S * 0.6);
    gr.addColorStop(0, 'rgba(20,15,10,0.35)');
    gr.addColorStop(1, 'rgba(20,15,10,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    return tex(c);
  });
}

export function plasterTex(base: string) {
  return cached(`plaster${base}`, () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    speckle(g, S, S, 900, ['#000', '#fff'], 0.02, 0.1, 1, 4);
    for (let i = 0; i < 5; i++) {
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.beginPath();
      let x = rnd(0, S), y = rnd(0, S);
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) g.lineTo((x += rnd(-12, 12)), (y += rnd(4, 14)));
      g.stroke();
    }
    return tex(c);
  });
}

export function leafTex(base: string, hi: string) {
  return cached(`leaf${base}${hi}`, () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = Math.random() < 0.5 ? hi : 'rgba(0,0,0,0.35)';
      g.save();
      g.translate(rnd(0, S), rnd(0, S));
      g.rotate(rnd(0, Math.PI));
      g.beginPath();
      g.ellipse(0, 0, rnd(3, 7), rnd(1.2, 2.5), 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    return tex(c);
  });
}

export function rockTex(base: string) {
  return cached(`rock${base}`, () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) {
      const col = new THREE.Color(base).offsetHSL(0, 0, rnd(-0.12, 0.08));
      g.fillStyle = `#${col.getHexString()}`;
      g.beginPath();
      g.ellipse(rnd(0, S), rnd(0, S), rnd(6, 20), rnd(4, 12), rnd(0, 3), 0, Math.PI * 2);
      g.fill();
    }
    speckle(g, S, S, 700, ['#000', '#fff'], 0.05, 0.15);
    return tex(c);
  });
}

export function metalTex(base: string) {
  return cached(`metal${base}`, () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 200; i++) {
      g.strokeStyle = `rgba(255,255,255,${rnd(0.02, 0.08)})`;
      g.beginPath();
      const y = rnd(0, S);
      g.moveTo(0, y);
      g.lineTo(S, y + rnd(-2, 2));
      g.stroke();
    }
    // rivets + rust
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let x = 8; x < S; x += 32) for (const y of [6, S - 6]) {
      g.beginPath();
      g.arc(x, y, 2.2, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 6; i++) {
      const gr = g.createRadialGradient(rnd(0, S), rnd(0, S), 1, rnd(0, S), rnd(0, S), rnd(6, 20));
      gr.addColorStop(0, 'rgba(140,60,20,0.35)');
      gr.addColorStop(1, 'rgba(140,60,20,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }
    return tex(c);
  });
}

/** Iron park fence: alpha-tested vertical bars with two rails. */
export function fenceTex(col = '#1d1f26') {
  return cached(`fence${col}`, () => {
    const W = 128, H = 128;
    const [c, g] = canvas(W, H);
    g.clearRect(0, 0, W, H);
    g.fillStyle = col;
    for (let x = 4; x < W; x += 16) {
      g.fillRect(x, 10, 4, H - 10);
      g.beginPath();
      g.moveTo(x - 2, 12);
      g.lineTo(x + 2, 0);
      g.lineTo(x + 6, 12);
      g.fill();
    }
    g.fillRect(0, 20, W, 5);
    g.fillRect(0, H - 22, W, 5);
    return tex(c);
  });
}

/** Railing: top bar + thin posts + a mid cable. */
export function railTex(col = '#c9ccd3') {
  return cached(`rail${col}`, () => {
    const W = 128, H = 64;
    const [c, g] = canvas(W, H);
    g.clearRect(0, 0, W, H);
    g.fillStyle = col;
    g.fillRect(0, 0, W, 7);
    g.fillRect(0, 30, W, 2);
    for (let x = 2; x < W; x += 32) g.fillRect(x, 0, 4, H);
    return tex(c);
  });
}

export function grateTex() {
  return cached('grate', () => {
    const S = 64;
    const [c, g] = canvas(S);
    g.clearRect(0, 0, S, S);
    g.fillStyle = '#4b5560';
    for (let i = 0; i < S; i += 8) {
      g.fillRect(i, 0, 3, S);
      g.fillRect(0, i, S, 3);
    }
    return tex(c);
  });
}

/** Aquarium/greenhouse glass: faint tint, scratches, grime at the base, bright fresnel-ish rim. */
export function glassTex(tint: string) {
  return cached(`glass${tint}`, () => {
    const S = 256;
    const [c, g] = canvas(S);
    g.fillStyle = tint;
    g.fillRect(0, 0, S, S);
    // scratches
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = `rgba(255,255,255,${rnd(0.15, 0.55)})`;
      g.lineWidth = rnd(0.5, 1.3);
      g.beginPath();
      const x = rnd(0, S), y = rnd(0, S), l = rnd(6, 40), a = rnd(-0.6, 0.6);
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    // smudges + hand prints of very undead visitors
    for (let i = 0; i < 8; i++) {
      const gr = g.createRadialGradient(rnd(0, S), rnd(0, S), 1, rnd(0, S), rnd(0, S), rnd(10, 30));
      gr.addColorStop(0, 'rgba(255,255,255,0.22)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }
    // frame mullions
    g.fillStyle = 'rgba(30,40,50,0.9)';
    g.fillRect(0, 0, S, 6);
    g.fillRect(0, 0, 6, S);
    return tex(c);
  });
}

/** Painted zoo sign with sun-faded paint, peeling corners and rust drips. */
export function fadedSignTex(text: string, bg: string, fg: string, emoji = '', w = 512, h = 160) {
  return cached(`fsign${text}${bg}${fg}${emoji}${w}${h}`, () => {
    const [c, g] = canvas(w, h);
    g.fillStyle = '#2b2118';
    g.fillRect(0, 0, w, h);
    const r = 16;
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(6, 6, w - 12, h - 12, r);
    g.fill();
    // fading: lighter patches
    for (let i = 0; i < 14; i++) {
      const gr = g.createRadialGradient(rnd(0, w), rnd(0, h), 2, rnd(0, w), rnd(0, h), rnd(20, 90));
      gr.addColorStop(0, 'rgba(255,245,220,0.25)');
      gr.addColorStop(1, 'rgba(255,245,220,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
    }
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const fs = Math.min(h * 0.5, (w * 1.55) / Math.max(6, text.length + (emoji ? 2 : 0)));
    g.font = `900 ${fs}px system-ui, "Arial Black", sans-serif`;
    g.fillText(emoji ? `${emoji} ${text}` : text, w / 2, h / 2 + 2);
    // peeled paint chips
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(60,45,30,${rnd(0.3, 0.8)})`;
      g.beginPath();
      g.ellipse(rnd(0, w), rnd(0, h), rnd(1, 5), rnd(1, 3), rnd(0, 3), 0, 7);
      g.fill();
    }
    // rust drips
    for (let i = 0; i < 6; i++) {
      const x = rnd(10, w - 10);
      const gr = g.createLinearGradient(0, 8, 0, rnd(30, h));
      gr.addColorStop(0, 'rgba(120,60,20,0.55)');
      gr.addColorStop(1, 'rgba(120,60,20,0)');
      g.fillStyle = gr;
      g.fillRect(x, 8, rnd(2, 5), h);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
}

/** Kiosk wall-buy board: chalk outline of the weapon, its name and price. */
export function kioskTex(name: string, icon: string, price: string, role: string, color: string) {
  return cached(`kiosk${name}${price}`, () => {
    const w = 256, h = 320;
    const [c, g] = canvas(w, h);
    g.fillStyle = '#1e2a22';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = color;
    g.lineWidth = 8;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '110px system-ui, "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    g.fillText(icon, w / 2, 110);
    g.fillStyle = '#f5f1e6';
    g.font = `900 ${name.length > 14 ? 24 : 30}px system-ui, sans-serif`;
    g.fillText(name.toUpperCase(), w / 2, 200);
    g.fillStyle = 'rgba(245,241,230,0.75)';
    g.font = '600 18px system-ui, sans-serif';
    g.fillText(role, w / 2, 232);
    g.fillStyle = color;
    g.font = '900 38px system-ui, sans-serif';
    g.fillText(price, w / 2, 280);
    speckle(g, w, h, 500, ['#fff'], 0.02, 0.08);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Paper notice (secret clue) with handwriting-ish text wrap. */
export function noteTex(text: string) {
  return cached(`note${text}`, () => {
    const w = 384, h = 384;
    const [c, g] = canvas(w, h);
    g.fillStyle = '#efe6c8';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 600, ['#8a7a50'], 0.05, 0.2);
    g.fillStyle = '#c0392b';
    g.beginPath();
    g.arc(w / 2, 14, 8, 0, 7);
    g.fill();
    g.fillStyle = '#2d2a26';
    g.font = 'italic 600 21px Georgia, serif';
    const words = text.split(' ');
    let line = '';
    let y = 46;
    for (const wd of words) {
      const test = line ? `${line} ${wd}` : wd;
      if (g.measureText(test).width > w - 40) {
        g.fillText(line, 20, y);
        line = wd;
        y += 27;
      } else line = test;
    }
    g.fillText(line, 20, y);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Fur with species markings for enemy skins. */
export function markingTex(base: string, mark: string, kind: 'spots' | 'stripes' | 'patches' | 'scales' | 'plates' | 'none') {
  return cached(`mark${base}${mark}${kind}`, () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    // short fur strokes everywhere
    for (let i = 0; i < 700; i++) {
      g.strokeStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${rnd(0.04, 0.12)})`;
      const x = rnd(0, S), y = rnd(0, S);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + rnd(-1, 1), y + rnd(3, 7));
      g.stroke();
    }
    g.fillStyle = mark;
    if (kind === 'spots') for (let i = 0; i < 22; i++) {
      g.beginPath();
      g.ellipse(rnd(0, S), rnd(0, S), rnd(4, 9), rnd(3, 7), rnd(0, 3), 0, 7);
      g.fill();
    } else if (kind === 'stripes') for (let i = 0; i < 9; i++) {
      g.beginPath();
      const x = (i / 9) * S + rnd(-3, 3);
      g.moveTo(x, 0);
      g.bezierCurveTo(x + 10, S * 0.3, x - 10, S * 0.6, x + 4, S);
      g.lineTo(x + 8, S);
      g.bezierCurveTo(x - 4, S * 0.6, x + 16, S * 0.3, x + 6, 0);
      g.fill();
    } else if (kind === 'patches') for (let i = 0; i < 7; i++) {
      g.globalAlpha = rnd(0.5, 0.9);
      g.beginPath();
      g.ellipse(rnd(0, S), rnd(0, S), rnd(10, 22), rnd(8, 16), rnd(0, 3), 0, 7);
      g.fill();
      g.globalAlpha = 1;
    } else if (kind === 'scales') {
      for (let y = 0; y < S; y += 10) for (let x = (y / 10) % 2 ? 5 : 0; x < S; x += 10) {
        g.strokeStyle = mark;
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(x, y, 5.5, 0, Math.PI);
        g.stroke();
      }
    } else if (kind === 'plates') {
      g.strokeStyle = mark;
      g.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        const cx = (i % 3) * 43 + 21, cy = Math.floor(i / 3) * 64 + 32;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const px = cx + Math.cos(a) * 20, py = cy + Math.sin(a) * 26;
          k ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.closePath();
        g.stroke();
      }
    }
    // zombie rot blotches
    for (let i = 0; i < 4; i++) {
      const gr = g.createRadialGradient(rnd(0, S), rnd(0, S), 1, rnd(0, S), rnd(0, S), rnd(8, 18));
      gr.addColorStop(0, 'rgba(120,170,60,0.55)');
      gr.addColorStop(1, 'rgba(120,170,60,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }
    return tex(c);
  });
}

export function waterTex(a: string, b: string) {
  return cached(`water${a}${b}`, () => {
    const S = 128;
    const [c, g] = canvas(S);
    g.fillStyle = a;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = b;
      g.globalAlpha = rnd(0.1, 0.4);
      g.lineWidth = rnd(1, 2.5);
      g.beginPath();
      const x = rnd(0, S), y = rnd(0, S);
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 8, y - 4, x + 16, y);
      g.stroke();
    }
    g.globalAlpha = 1;
    return tex(c);
  });
}

export function glowTex(col: string) {
  return cached(`glow${col}`, () => {
    const [c, g] = canvas(64);
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, col);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Big painted ground image for a whole map (paths, grass, floors); painter draws in metres. */
export function paintedGround(half: number, px: number, paint: (g: CanvasRenderingContext2D, X: (x: number) => number, Z: (z: number) => number, s: number) => void) {
  const [c, g] = canvas(px);
  const s = px / (half * 2);
  paint(g, (x) => (x + half) * s, (z) => (z + half) * s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
