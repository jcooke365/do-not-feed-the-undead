// Banana weapons, upgrade levels and the fruit cart.

export type WeaponId = 'blaster' | 'rang' | 'popper';
export const WEAPON_IDS: WeaponId[] = ['blaster', 'rang', 'popper'];

export interface WeaponLevel {
  title: string;
  effect: string; // shown in the shop before purchase
  price: number; // price to reach this level (level 1 of rang/popper = unlock)
  dmg: number;
  interval: number; // seconds between shots
  mag: number;
  reload: number;
  speed: number;
  count: number; // projectiles per shot
  spreadDeg: number;
  pierce: number;
  radius: number; // projectile hit radius
  puddleR: number;
  puddleT: number;
  puddleSlow: number;
}

const base = { count: 1, spreadDeg: 0, pierce: 1, radius: 0.35, puddleR: 0, puddleT: 0, puddleSlow: 0 };

export const WEAPONS: Record<WeaponId, { name: string; short: string; levels: WeaponLevel[] }> = {
  blaster: {
    name: 'Banana Blaster',
    short: 'Blaster',
    levels: [
      { ...base, title: 'Banana Blaster', effect: 'Single bananas. 6 per hopper.', price: 0, dmg: 20, interval: 0.3, mag: 6, reload: 1.15, speed: 48 },
      { ...base, title: 'Twin Peel Hopper', effect: '+35% fire rate and 8-banana hopper.', price: 100, dmg: 20, interval: 0.21, mag: 8, reload: 1.05, speed: 52 },
      { ...base, title: 'Bunch Spreader', effect: 'Fires a 3-banana spread each shot (adds two barrels).', price: 250, dmg: 18, interval: 0.24, mag: 8, reload: 1.05, speed: 52, count: 3, spreadDeg: 6 },
    ],
  },
  rang: {
    name: 'Bananarang',
    short: 'Rang',
    levels: [
      { ...base, title: 'Bananarang', effect: 'Hits going out AND coming back. Strafe to steer the return. Pierces 3.', price: 150, dmg: 32, interval: 0.55, mag: 1, reload: 1.3, speed: 24, pierce: 3, radius: 0.7 },
      { ...base, title: 'Golden Rang', effect: 'Pierces 6 enemies per throw, golden trail.', price: 200, dmg: 36, interval: 0.55, mag: 1, reload: 1.15, speed: 26, pierce: 6, radius: 0.8 },
      { ...base, title: 'Mega Rang', effect: 'Huge glowing rang that pierces everything.', price: 300, dmg: 42, interval: 0.5, mag: 1, reload: 1.0, speed: 27, pierce: 999, radius: 1.15 },
    ],
  },
  popper: {
    name: 'Peel Popper',
    short: 'Popper',
    levels: [
      { ...base, title: 'Peel Popper', effect: 'Lobs peels that trip charging & sliding animals (stun).', price: 150, dmg: 12, interval: 0.5, mag: 4, reload: 1.4, speed: 17, radius: 0.5 },
      { ...base, title: 'Goo Peels', effect: 'Peels burst into slippery puddles that slow a crowd 50%.', price: 200, dmg: 14, interval: 0.45, mag: 5, reload: 1.3, speed: 18, radius: 0.5, puddleR: 2.8, puddleT: 7, puddleSlow: 0.5 },
      { ...base, title: 'Mega Goo', effect: 'Bigger, longer puddles that slow 65%.', price: 300, dmg: 16, interval: 0.42, mag: 6, reload: 1.2, speed: 18, radius: 0.55, puddleR: 4.2, puddleT: 10, puddleSlow: 0.65 },
    ],
  },
};

export const HEAL_ITEM = { id: 'heal', title: 'Banana Smoothie', effect: 'Restore full health.', price: 40 };

/** Returns the level stats (1-based level). */
export function lvl(w: WeaponId, level: number): WeaponLevel {
  const ls = WEAPONS[w].levels;
  return ls[Math.max(0, Math.min(ls.length, level) - 1)];
}

export interface ShopOffer {
  item: string;
  weapon?: WeaponId;
  level?: number;
  title: string;
  effect: string;
  price: number;
  owned: boolean;
  maxed: boolean;
}

export function shopOffers(levels: Record<WeaponId, number>, priceMul = 1): ShopOffer[] {
  const out: ShopOffer[] = [];
  for (const w of WEAPON_IDS) {
    const cur = levels[w];
    const max = WEAPONS[w].levels.length;
    if (cur >= max) {
      const l = lvl(w, cur);
      out.push({ item: `${w}:${cur}`, weapon: w, level: cur, title: l.title, effect: 'Fully upgraded!', price: 0, owned: true, maxed: true });
    } else {
      const l = WEAPONS[w].levels[cur];
      out.push({ item: `${w}:${cur + 1}`, weapon: w, level: cur + 1, title: l.title, effect: l.effect, price: Math.round(l.price * priceMul), owned: cur > 0, maxed: false });
    }
  }
  out.push({ item: 'heal', title: HEAL_ITEM.title, effect: HEAL_ITEM.effect, price: Math.round(HEAL_ITEM.price * priceMul), owned: false, maxed: false });
  return out;
}

/** Ammo / cooldown / reload bookkeeping. Run identically on client (for feel) and server (for validation). */
export class WeaponState {
  ammo: number;
  cd = 0;
  reloadT = 0;
  constructor(public id: WeaponId, public level: number) {
    this.ammo = level > 0 ? lvl(id, level).mag : 0;
  }
  get stats() {
    return lvl(this.id, this.level);
  }
  get reloading() {
    return this.reloadT > 0;
  }
  setLevel(level: number) {
    this.level = level;
    if (level > 0) this.ammo = this.stats.mag;
    this.reloadT = 0;
  }
  tick(dt: number) {
    if (this.cd > 0) this.cd -= dt;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.reloadT = 0;
        this.ammo = this.stats.mag;
      }
    }
  }
  /** leeway < 1 makes the server forgiving of client timing jitter */
  canFire(leeway = 1) {
    return this.level > 0 && this.reloadT <= 0 && this.ammo > 0 && this.cd <= this.stats.interval * (1 - leeway);
  }
  fire() {
    this.ammo--;
    this.cd = this.stats.interval;
    if (this.ammo <= 0) this.startReload();
  }
  startReload() {
    if (this.level <= 0 || this.reloadT > 0 || this.ammo >= this.stats.mag) return false;
    this.reloadT = this.stats.reload;
    return true;
  }
}
