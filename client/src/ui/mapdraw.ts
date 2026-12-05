// Top-down drawing of a MapDef: used for the in-match minimap background and the lobby map preview.
import type { MapDef, Only } from '../../../shared/world/types';

const BOX_COL: Record<string, string> = {
  hedge: '#2e7d32', plant: '#2e7d32', water: '#4fc3f7', tram: '#e53935', glass: '#9fd8e8', ice: '#d6f2ff', rock: '#8d8076',
  fence: '#a1887f', rail: '#a1887f', tank: '#4aa3c8', barricade: '#c8a27a', counter: '#bcaaa4', crate: '#a1774f', machine: '#90a4ae',
  pipe: '#78909c', pillar: '#cfd8dc', arena: '#d7ccc8', building: '#d7ccc8', wall: '#d7ccc8', prop: '#bcaaa4',
};
const FLOOR_COL: Record<string, string> = {
  bridge: '#c49a6c', stairs: '#e0c090', ramp: '#e0c090', tunnel: '#5c6bc0', dock: '#8d6e63', ice: '#e1f5fe', platform: '#f0d58c', grate: '#90a4ae', deck: '#a1887f', tile: '#9e9e9e',
};
const GROUND: Record<string, string> = { promenade: '#2f4a33', glasshouse: '#1f4a2a', polar: '#2a4d5e' };

export interface DrawOpts {
  size: number;
  cx?: number;
  cz?: number;
  half?: number;
  open?: Set<string>;
  zones?: boolean;
  labels?: boolean;
}

export function drawMap(ctx: CanvasRenderingContext2D, def: MapDef, rules: Only, o: DrawOpts) {
  const W = o.size;
  const half = o.half ?? def.half;
  const cx = o.cx ?? 0,
    cz = o.cz ?? 0;
  const sc = W / (half * 2);
  const X = (x: number) => (x - cx + half) * sc;
  const Z = (z: number) => (z - cz + half) * sc;
  const ok = (it: { only?: Only }) => !it.only || it.only === rules;
  ctx.fillStyle = GROUND[def.id] ?? '#2f4a33';
  ctx.fillRect(0, 0, W, W);
  if (o.zones) {
    def.zones.forEach((zn, i) => {
      ctx.fillStyle = `hsla(${(i * 67) % 360},45%,55%,0.16)`;
      for (const r of zn.rects) ctx.fillRect(X(r.minX), Z(r.minZ), (r.maxX - r.minX) * sc, (r.maxZ - r.minZ) * sc);
    });
  }
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  for (const h of def.holes) if (ok(h)) ctx.fillRect(X(h.minX), Z(h.minZ), (h.maxX - h.minX) * sc, (h.maxZ - h.minZ) * sc);
  for (const f of def.floors) {
    if (!ok(f)) continue;
    ctx.fillStyle = FLOOR_COL[f.kind] ?? '#9e9e9e';
    ctx.globalAlpha = f.kind === 'tunnel' ? 0.5 : 0.85;
    ctx.fillRect(X(f.minX), Z(f.minZ), Math.max(1, (f.maxX - f.minX) * sc), Math.max(1, (f.maxZ - f.minZ) * sc));
  }
  ctx.globalAlpha = 1;
  for (const b of def.boxes) {
    if (!ok(b)) continue;
    if (Math.abs(b.minX - cx) > half * 1.5 && Math.abs(b.maxX - cx) > half * 1.5) continue;
    if (b.gate) {
      if (o.open?.has(b.gate)) continue;
      ctx.fillStyle = '#ffb300';
    } else ctx.fillStyle = BOX_COL[b.kind] ?? '#d7ccc8';
    ctx.fillRect(X(b.minX), Z(b.minZ), Math.max(1, (b.maxX - b.minX) * sc), Math.max(1, (b.maxZ - b.minZ) * sc));
  }
  for (const c of def.circles) {
    if (!ok(c)) continue;
    ctx.fillStyle = c.kind === 'tree' || c.kind === 'palm' || c.kind === 'plant' ? '#1b5e20' : c.kind === 'water' || c.kind === 'fountain' ? '#4fc3f7' : '#cfd8dc';
    ctx.beginPath();
    ctx.arc(X(c.x), Z(c.z), Math.max(1, c.r * sc), 0, Math.PI * 2);
    ctx.fill();
  }
  if (rules !== 'survival') return;
  // entrances, interactables
  for (const e of def.entrances) {
    ctx.fillStyle = '#ff5252';
    ctx.fillRect(X(e.x) - 1.5, Z(e.z) - 1.5, 3, 3);
  }
  const icon: Record<string, string> = { kiosk: '🍌', cart: '🛒', press: '✨', perk: '🥤', power: '⚡' };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.max(8, Math.round(W / 26))}px system-ui`;
  for (const it of def.interact) {
    const ic = icon[it.kind];
    if (ic) ctx.fillText(ic, X(it.x), Z(it.z));
  }
  if (o.labels) {
    ctx.font = `bold ${Math.max(9, Math.round(W / 30))}px system-ui`;
    for (const l of def.landmarks) {
      if (l.r < 5) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(l.name, X(l.x) + 1, Z(l.z) + 1);
      ctx.fillStyle = '#fff';
      ctx.fillText(l.name, X(l.x), Z(l.z));
    }
    const s = def.starts[0];
    ctx.fillStyle = '#9dff3b';
    ctx.beginPath();
    ctx.arc(X(s.x), Z(s.z), Math.max(3, W / 60), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}
