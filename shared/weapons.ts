// The fruit arsenal: 13 weapons, each with a base form and a Ripened (Ripening Press) form that
// changes what the weapon does, plus perks and Fruit Cart items. Shared by client and server.

export type WeaponId =
  | 'blaster' | 'rang' | 'popper' | 'twin' | 'breaker' | 'cavendish' | 'pike' | 'belt'
  | 'frost' | 'static' | 'toffee' | 'smoothie' | 'lunar';

export const WEAPON_IDS: WeaponId[] = [
  'blaster', 'rang', 'popper', 'twin', 'breaker', 'cavendish', 'pike', 'belt', 'frost', 'static', 'toffee', 'smoothie', 'lunar',
];

export type FireMode = 'semi' | 'auto' | 'alt' | 'burst' | 'charge' | 'spin' | 'spray';

export type ProjKindW = 'banana' | 'rang' | 'peel' | 'pellet' | 'slug' | 'pike' | 'belt' | 'frost' | 'bolt' | 'pod' | 'lunar';

export interface WeaponStats {
  dmg: number;
  interval: number; // seconds between trigger pulls (burst: between bursts)
  mag: number;
  reserve: number; // -1 = infinite
  reload: number;
  speed: number;
  count: number; // projectiles per shot
  spread: number; // degrees (fan width for count > 1, random cone otherwise)
  pierce: number;
  radius: number; // projectile hit radius
  gravity: number; // 0..1 of world gravity
  life: number; // projectile lifetime (s)
  stagger: number; // 0..1 chance-ish strength (crowd stagger)
  range: number; // spray range / chain range / blast radius
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  short: string;
  icon: string;
  source: 'start' | 'kiosk' | 'crate';
  price: number; // kiosk price (survival Bucks)
  fire: FireMode;
  proj: ProjKindW | 'spray';
  role: string; // one-line role shown in shops
  desc: string; // what the base weapon does
  base: WeaponStats;
  ripe: { name: string; effect: string } & Partial<WeaponStats>;
  /** crate roll weight (0 = never from the crate) */
  weight: number;
}

const S = (o: Partial<WeaponStats>): WeaponStats => ({
  dmg: 20, interval: 0.3, mag: 8, reserve: 80, reload: 1.2, speed: 50, count: 1, spread: 0, pierce: 1,
  radius: 0.3, gravity: 0, life: 1.1, stagger: 0, range: 0, ...o,
});

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  blaster: {
    id: 'blaster', name: 'Banana Blaster', short: 'Blaster', icon: '🍌', source: 'start', price: 500, fire: 'semi', proj: 'banana',
    role: 'Reliable sidearm', desc: 'Single bananas, quick peel-and-load reload.',
    base: S({ dmg: 20, interval: 0.28, mag: 8, reserve: 80, reload: 1.15, speed: 52 }),
    ripe: { name: 'Split Peel Blaster', effect: 'Every hit forks into two half-damage bananas that keep flying.', dmg: 34, mag: 12, reserve: 120, interval: 0.24 },
    weight: 0,
  },
  rang: {
    id: 'rang', name: 'Bananarang', short: 'Rang', icon: '🪃', source: 'kiosk', price: 1100, fire: 'semi', proj: 'rang',
    role: 'Line clearer', desc: 'Hits going out AND coming back. The return homes on you, so strafe to steer it. Pierces 4.',
    base: S({ dmg: 34, interval: 0.55, mag: 1, reserve: -1, reload: 0.9, speed: 25, pierce: 4, radius: 0.75, life: 4 }),
    ripe: { name: 'Split-Return Rang', effect: 'Splits into three on the way back: sidestep to sweep two extra lines. Pierces 8.', dmg: 70, pierce: 8, radius: 0.95 },
    weight: 6,
  },
  popper: {
    id: 'popper', name: 'Peel Popper', short: 'Popper', icon: '🥧', source: 'kiosk', price: 800, fire: 'semi', proj: 'peel',
    role: 'Trap layer', desc: 'Lobs peels that trip sliding penguins and stun charging rhinos.',
    base: S({ dmg: 14, interval: 0.5, mag: 4, reserve: 32, reload: 1.4, speed: 17, radius: 0.5, gravity: 0.7, life: 3 }),
    ripe: { name: 'Slick Popper', effect: 'Peels burst into slick puddles: −60% speed and anything charging through slips.', dmg: 30, mag: 6, reserve: 48, range: 3.6 },
    weight: 6,
  },
  twin: {
    id: 'twin', name: 'Twin Nanners', short: 'Twins', icon: '✌️', source: 'kiosk', price: 900, fire: 'alt', proj: 'banana',
    role: 'Run-and-gun', desc: 'Fast alternating shots that stay accurate while you move. Long dual reload.',
    base: S({ dmg: 16, interval: 0.1, mag: 24, reserve: 168, reload: 2.6, speed: 55 }),
    ripe: { name: 'Akimbo Frenzy', effect: 'Both nanners fire together, and the reload tosses both empty peels as trip traps.', dmg: 28, mag: 32, reserve: 224, count: 2, spread: 3 },
    weight: 8,
  },
  breaker: {
    id: 'breaker', name: 'Bunch Breaker', short: 'Breaker', icon: '💥', source: 'kiosk', price: 1000, fire: 'semi', proj: 'pellet',
    role: 'Crowd stopper', desc: 'A wide fan of fruit at close range. Three pellets on one animal staggers it.',
    base: S({ dmg: 15, interval: 0.75, mag: 6, reserve: 48, reload: 2.2, speed: 42, count: 7, spread: 28, radius: 0.35, life: 0.3, stagger: 1 }),
    ripe: { name: 'Bunch Quake', effect: 'Each blast is followed by a shockwave that knocks the front row back and flips tortoises.', dmg: 30, count: 9, mag: 8, reserve: 64, range: 6 },
    weight: 8,
  },
  cavendish: {
    id: 'cavendish', name: 'Cavendish Repeater', short: 'Repeater', icon: '🎯', source: 'kiosk', price: 1200, fire: 'burst', proj: 'slug',
    role: 'Marksman', desc: 'Accurate three-shot bursts. Head hits on specials deal ×1.6.',
    base: S({ dmg: 32, interval: 0.42, mag: 24, reserve: 144, reload: 1.8, speed: 110, count: 3, radius: 0.18, life: 1.2 }),
    ripe: { name: 'Spotter Repeater', effect: 'Bursts mark targets: the whole team deals +25% damage to them for 5 s.', dmg: 60, mag: 30, reserve: 180 },
    weight: 7,
  },
  pike: {
    id: 'pike', name: 'Plantain Pike', short: 'Pike', icon: '🗡️', source: 'kiosk', price: 1400, fire: 'charge', proj: 'pike',
    role: 'Line piercer', desc: 'Hold to charge (1 s), release to skewer a whole line. Full charge pierces 10.',
    base: S({ dmg: 140, interval: 0.35, mag: 5, reserve: 30, reload: 2.0, speed: 75, pierce: 10, radius: 0.45, life: 1 }),
    ripe: { name: 'Skewer Pike', effect: 'A full charge leaves a skewer line on the ground that hurts anything crossing it.', dmg: 260, mag: 6, reserve: 42 },
    weight: 6,
  },
  belt: {
    id: 'belt', name: 'Banana Belt', short: 'Belt', icon: '⚙️', source: 'kiosk', price: 1800, fire: 'spin', proj: 'belt',
    role: 'Sustained fire', desc: 'Spins up (0.5 s) into a stream of bananas. Watch the heat gauge or it locks up.',
    base: S({ dmg: 11, interval: 0.07, mag: 120, reserve: 360, reload: 3.2, speed: 60, spread: 2.5, radius: 0.25 }),
    ripe: { name: 'Hot Belt', effect: 'Overheating vents a ring of burning syrup instead of locking you out.', dmg: 20, mag: 160, reserve: 480 },
    weight: 6,
  },
  frost: {
    id: 'frost', name: 'Frost Splitter', short: 'Frost', icon: '❄️', source: 'kiosk', price: 1600, fire: 'semi', proj: 'frost',
    role: 'Setup support', desc: 'Freezes a target solid for 3 s. A teammate’s heavy hit shatters it for big splash damage (both earn Bucks).',
    base: S({ dmg: 18, interval: 0.6, mag: 8, reserve: 48, reload: 1.6, speed: 60, radius: 0.35, range: 3 }),
    ripe: { name: 'Cold Snap', effect: 'Frost spreads to every animal within 3 m of the target.', dmg: 40, mag: 10, reserve: 60 },
    weight: 7,
  },
  static: {
    id: 'static', name: 'Static Bunch', short: 'Static', icon: '⚡', source: 'kiosk', price: 1700, fire: 'auto', proj: 'bolt',
    role: 'Pack shocker', desc: 'Electric bananas that chain to 3 more animals packed within 3 m.',
    base: S({ dmg: 26, interval: 0.32, mag: 12, reserve: 84, reload: 1.9, speed: 95, radius: 0.3, range: 3, pierce: 4 }),
    ripe: { name: 'Thunder Bunch', effect: 'Chains to 7 animals and stuns each one for a moment.', dmg: 44, pierce: 8, range: 4 },
    weight: 7,
  },
  toffee: {
    id: 'toffee', name: 'Toffee Pods', short: 'Toffee', icon: '🍯', source: 'kiosk', price: 1500, fire: 'semi', proj: 'pod',
    role: 'Chain demolition', desc: 'Sticky pods cling to animals or the floor. Shoot one (or wait 4 s) to pop it; pods set each other off.',
    base: S({ dmg: 70, interval: 0.45, mag: 4, reserve: 24, reload: 1.8, speed: 24, radius: 0.35, gravity: 0.55, life: 4, range: 3 }),
    ripe: { name: 'Taffy Pods', effect: 'Pods pull nearby animals in for half a second before they pop. Bigger blast.', dmg: 140, range: 3.8, mag: 6, reserve: 36 },
    weight: 7,
  },
  smoothie: {
    id: 'smoothie', name: 'Smoothie Sprayer', short: 'Smoothie', icon: '🥤', source: 'kiosk', price: 1300, fire: 'spray', proj: 'spray',
    role: 'Medic', desc: 'Short blender spray: hurts animals in the cone and heals teammates in it or within 3 m. Solo hits heal you a little.',
    base: S({ dmg: 9, interval: 0.12, mag: 40, reserve: 200, reload: 2.1, range: 6, spread: 34 }),
    ripe: { name: 'Super Smoothie', effect: 'Leaves a healing aura on teammates and makes revives near you 50% faster.', dmg: 18, range: 7.5, mag: 60, reserve: 300 },
    weight: 6,
  },
  lunar: {
    id: 'lunar', name: 'Lunar Bunch', short: 'Lunar', icon: '🌙', source: 'crate', price: 0, fire: 'semi', proj: 'lunar',
    role: 'Wonder weapon', desc: 'Fires a moon-banana that pulls a swarm together for 1.2 s, then flings it apart.',
    base: S({ dmg: 160, interval: 1.0, mag: 2, reserve: 8, reload: 2.4, speed: 24, radius: 0.5, life: 2.5, range: 7 }),
    ripe: { name: 'Twin Moons', effect: 'Splits into two gravity wells and the fling hits much harder.', dmg: 300, mag: 3, reserve: 12 },
    weight: 2,
  },
};

export const KIOSK_IDS = WEAPON_IDS.filter((w) => WEAPONS[w].source === 'kiosk');
export const CRATE_IDS = WEAPON_IDS.filter((w) => WEAPONS[w].weight > 0);

export function stats(id: WeaponId, ripe: boolean): WeaponStats {
  const d = WEAPONS[id];
  if (!ripe) return d.base;
  const { name: _n, effect: _e, ...o } = d.ripe;
  return { ...d.base, ...o };
}

export function weaponName(id: WeaponId, ripe: boolean) {
  return ripe ? WEAPONS[id].ripe.name : WEAPONS[id].name;
}

// ------------------------------------------------------------------ economy constants

export const PRICES = {
  crate: 950,
  press: 3000,
  ammoFrac: 0.5, // ammo refill = half the kiosk price (blaster: 250)
  armor: 400,
  heal: 250,
};

export type PerkId = 'quick' | 'thick' | 'paw' | 'legs';
export const PERK_IDS: PerkId[] = ['quick', 'thick', 'paw', 'legs'];
export const PERKS: Record<PerkId, { name: string; icon: string; price: number; effect: string; color: string }> = {
  quick: { name: 'Quick Peel', icon: '🧤', price: 2000, effect: 'Reload 40% faster.', color: '#3ad17a' },
  thick: { name: 'Thick Hide', icon: '🛡️', price: 2500, effect: 'Armor cap 100 → 200 and you start each round with +50 armor.', color: '#e0a040' },
  paw: { name: 'Helping Paw', icon: '🤝', price: 1500, effect: 'Revive teammates in 1.5 s instead of 3.', color: '#ff6fa8' },
  legs: { name: 'Jungle Legs', icon: '🦵', price: 2000, effect: 'Move 15% faster.', color: '#46a3ff' },
};

export const CART_ITEMS = {
  ammo: { name: 'Ammo refill', icon: '📦', effect: 'Fill the magazine and reserve of the weapon in your hands.' },
  armor: { name: 'Coconut armor', icon: '🥥', effect: '+50 armor (soaks damage before health). Cap 100, 200 with Thick Hide.' },
  heal: { name: 'Fruit Salad', icon: '🥗', effect: 'Restore full health.' },
};

// ------------------------------------------------------------------ weapon state

/** Ammo / cooldown / reload / heat bookkeeping. Runs identically on the client (feel) and server (validation). */
export class WeaponState {
  ammo: number;
  reserve: number;
  cd = 0;
  reloadT = 0;
  heat = 0;
  lockT = 0;
  reloadMul = 1;
  /** classic modes: reserve never runs out */
  bottomless = false;
  constructor(public id: WeaponId, public ripe = false) {
    const s = this.stats;
    this.ammo = s.mag;
    this.reserve = s.reserve;
  }
  get def() {
    return WEAPONS[this.id];
  }
  get stats() {
    return stats(this.id, this.ripe);
  }
  get reloading() {
    return this.reloadT > 0;
  }
  get infinite() {
    return this.bottomless || this.stats.reserve < 0;
  }
  setRipe(r: boolean) {
    this.ripe = r;
    this.refill();
  }
  refill() {
    const s = this.stats;
    this.ammo = s.mag;
    this.reserve = s.reserve;
    this.reloadT = 0;
    this.heat = 0;
    this.lockT = 0;
  }
  tick(dt: number) {
    if (this.cd > 0) this.cd -= dt;
    if (this.lockT > 0) this.lockT -= dt;
    if (this.heat > 0) this.heat = Math.max(0, this.heat - dt * (this.lockT > 0 ? 0.45 : 0.5));
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.reloadT = 0;
        const s = this.stats;
        const need = s.mag - this.ammo;
        const take = this.infinite ? need : Math.min(need, this.reserve);
        this.ammo += take;
        if (!this.infinite) this.reserve -= take;
      }
    }
  }
  /** leeway < 1 makes the server forgiving of client timing jitter */
  canFire(leeway = 1) {
    return this.reloadT <= 0 && this.lockT <= 0 && this.ammo > 0 && this.cd <= this.stats.interval * (1 - leeway);
  }
  /** spend one trigger pull. `interval` overrides (charge weapons) */
  fire(interval = this.stats.interval) {
    this.ammo--;
    this.cd = interval;
    if (this.id === 'belt') {
      this.heat += 0.03;
      if (this.heat >= 1) {
        this.heat = this.ripe ? 0.45 : 1;
        if (!this.ripe) this.lockT = 2.4;
        return 'overheat' as const;
      }
    }
    if (this.ammo <= 0) this.startReload();
    return null;
  }
  startReload() {
    if (this.reloadT > 0 || this.ammo >= this.stats.mag) return false;
    if (!this.infinite && this.reserve <= 0) return false;
    this.reloadT = this.stats.reload * this.reloadMul;
    return true;
  }
  get empty() {
    return this.ammo <= 0 && !this.infinite && this.reserve <= 0;
  }
}

/** Compact wire form of a carried weapon: [idIndex, ripe, ammo, reserve(-1 inf), reload*10, heat*100] */
export type WeaponSnap = [number, number, number, number, number, number];
export function packWeapon(w: WeaponState): WeaponSnap {
  return [WEAPON_IDS.indexOf(w.id), w.ripe ? 1 : 0, w.ammo, w.infinite ? -1 : w.reserve, Math.round(w.reloadT * 10), Math.round(w.heat * 100)];
}
