// Survival economy and interactions: pooled gates, wall kiosks, the Fruit Cart, the Mystery Produce Crate,
// the Ripening Press, perk stands, the power switch, secrets and power-up drops.
// Classic modes (Tram / Blackout / Rush) use the between-wave cart: buy() with team Bucks at CLASSIC_SCALE.
import { PLAYER_HP, SHOP_RANGE } from '../constants';
import { CART_ITEMS, CRATE_IDS, PERKS, PRICES, WEAPON_IDS, WEAPONS, WeaponState, type PerkId, type WeaponId } from '../weapons';
import type { InteractDef } from '../world/types';
import type { Sim } from './Sim';
import type { Player } from './types';

/** Classic modes earn far fewer Bucks per kill, so their cart prices are scaled down. */
export const CLASSIC_SCALE = 0.15;
export const GATE_CHUNK = 250;
export const USE_RANGE = 2.8;
export const MAX_PERKS = 4;

export type CrateState = 'idle' | 'roll' | 'offer' | 'moving';

/** Survival price list (also used by the client to show prices before you buy). */
export function ammoPrice(w: WeaponId, ripe: boolean) {
  const base = Math.max(250, Math.round((WEAPONS[w].price || 1000) * PRICES.ammoFrac));
  return ripe ? base * 2 : base;
}
export function armorCap(perks: { has(k: PerkId): boolean }) {
  return perks.has('thick') ? 200 : 100;
}
/** Classic cart items: weapon ids, 'ripe' (Ripen what you hold), 'heal', 'armor'. */
export function classicPrice(item: string, priceMul = 1) {
  let base = 0;
  if (item === 'ripe') base = PRICES.press;
  else if (item === 'heal') base = PRICES.heal;
  else if (item === 'armor') base = PRICES.armor;
  else if ((WEAPON_IDS as string[]).includes(item)) base = WEAPONS[item as WeaponId].price || 2500;
  return Math.max(10, Math.round((base * CLASSIC_SCALE * priceMul) / 5) * 5);
}

export function rollCrate(rand: () => number, exclude: WeaponId[]): WeaponId {
  const pool = CRATE_IDS.filter((w) => !exclude.includes(w));
  const list = pool.length ? pool : CRATE_IDS;
  let total = 0;
  for (const w of list) total += WEAPONS[w].weight;
  let r = rand() * total;
  for (const w of list) {
    r -= WEAPONS[w].weight;
    if (r <= 0) return w;
  }
  return list[list.length - 1];
}

export class Economy {
  paid: Record<string, number> = {};
  power = false;
  crate = { spot: '', st: 'idle' as CrateState, w: null as WeaponId | null, who: null as string | null, t: 0, uses: 0, moveAfter: 5 };
  press = { busy: null as string | null, t: 0 };
  secret: number[] = [];
  secretDone = false;
  doubleT = 0;
  drops = 0;

  constructor(private s: Sim) {
    const spots = this.crateSpots();
    if (spots.length) this.crate.spot = spots[Math.floor(s.rand() * spots.length)].id;
    this.crate.moveAfter = 4 + Math.floor(s.rand() * 4);
  }

  crateSpots() {
    return this.s.world.def.interact.filter((i) => i.kind === 'crate');
  }

  doubleMul() {
    return this.doubleT > 0 ? 2 : 1;
  }

  private near(p: Player, x: number, y: number, z: number, r = USE_RANGE) {
    return Math.hypot(p.x - x, p.z - z) < r && Math.abs(p.y - y) < 2;
  }

  private pay(p: Player, price: number) {
    if (p.bucks < price) return false;
    p.bucks -= price;
    return true;
  }

  // ------------------------------------------------------------------ weapons

  has(p: Player, w: WeaponId) {
    return p.slots.findIndex((x) => x?.id === w);
  }

  /** Put a weapon in the chimp's hands: an empty slot first, otherwise it replaces the held weapon. */
  give(p: Player, w: WeaponId, ripe = false) {
    const i = this.has(p, w);
    if (i >= 0) {
      const ws = p.slots[i]!;
      if (ripe && !ws.ripe) ws.setRipe(true);
      else ws.refill();
      p.slot = i;
      return;
    }
    const ws = new WeaponState(w, ripe);
    ws.bottomless = !this.s.survival;
    const empty = p.slots.findIndex((x) => !x);
    const slot = empty >= 0 ? empty : p.slot;
    p.slots[slot] = ws;
    p.slot = slot;
  }

  // ------------------------------------------------------------------ gates & power

  openGate(id: string, by: string) {
    const g = this.s.world.def.gates.find((q) => q.id === id);
    if (!g || this.s.world.isOpen(id)) return;
    this.paid[id] = g.price;
    this.s.world.setOpen(id, true);
    this.s.events.push({ e: 'gate', gate: id, paid: g.price, by, open: true });
    this.s.mode.onGate?.(id);
  }

  powerOn(by: string) {
    if (this.power) return;
    this.power = true;
    for (const g of this.s.world.def.powerOpens) this.openGate(g, by);
    this.s.events.push({ e: 'power', by });
    const name = this.s.players.get(by)?.name ?? 'Someone';
    this.s.events.push({ e: 'banner', text: 'POWER RESTORED', sub: `${name} threw the breaker: the Ripening Press and perk stands are live.` });
    if (this.s.survival) this.s.award(100, 'Power restored', by);
  }

  // ------------------------------------------------------------------ the generic USE action

  use(id: string, what: string): string | null {
    const s = this.s;
    const p = s.players.get(id);
    if (!p) return 'no player';
    if (!s.survival) return 'Nothing to use here.';
    if (p.st !== 'alive') return 'You are down!';
    if (p.useT > 0) return null;
    p.useT = 0.2;
    if (s.phase === 'ended' || s.phase === 'countdown') return 'Not yet!';

    const g = s.world.def.gates.find((q) => q.id === what);
    if (g) {
      if (s.world.isOpen(g.id)) return 'Already open.';
      if (g.kind === 'objective' || g.price <= 0) return g.effect;
      if (!this.near(p, g.x, g.y, g.z, 3.6)) return 'Get closer to the gate.';
      const left = g.price - (this.paid[g.id] ?? 0);
      const chunk = Math.min(GATE_CHUNK, left);
      if (!this.pay(p, chunk)) return `Need ${chunk} Bucks to chip in.`;
      this.paid[g.id] = (this.paid[g.id] ?? 0) + chunk;
      if (this.paid[g.id] >= g.price) this.openGate(g.id, id);
      else s.events.push({ e: 'gate', gate: g.id, paid: this.paid[g.id], by: id, open: false });
      return null;
    }

    const it = s.world.def.interact.find((q) => q.id === what);
    if (!it) return 'Nothing there.';
    if (!this.near(p, it.x, it.y, it.z)) return 'Get closer.';
    switch (it.kind) {
      case 'kiosk':
        return this.useKiosk(p, it);
      case 'cart':
        return null; // the client opens the cart sheet; purchases arrive through buy()
      case 'crate':
        return this.useCrate(p, it);
      case 'press':
        return this.usePress(p);
      case 'perk':
        return this.usePerk(p, it.item as PerkId);
      case 'power':
        if (this.power) return 'The power is already on.';
        this.powerOn(id);
        return null;
      case 'secret':
        return this.useSecret(p, it);
    }
    return 'Nothing there.';
  }

  private useKiosk(p: Player, it: InteractDef) {
    const w = it.item as WeaponId;
    const i = this.has(p, w);
    if (i >= 0) {
      const ws = p.slots[i]!;
      if (ws.ammo >= ws.stats.mag && ws.reserve >= ws.stats.reserve) return 'Your ammo is full.';
      const price = ammoPrice(w, ws.ripe);
      if (!this.pay(p, price)) return `Ammo costs ${price} Bucks.`;
      ws.refill();
      p.slot = i;
      this.s.events.push({ e: 'buy', id: p.id, item: `ammo:${w}` });
      return null;
    }
    const price = WEAPONS[w].price;
    if (!this.pay(p, price)) return `${WEAPONS[w].name} costs ${price} Bucks.`;
    this.give(p, w);
    this.s.events.push({ e: 'buy', id: p.id, item: w });
    return null;
  }

  private useCrate(p: Player, it: InteractDef) {
    const c = this.crate;
    if (it.id !== c.spot) return 'The crate is somewhere else: follow the glow.';
    if (c.st === 'offer') {
      if (c.who !== p.id) return 'That one belongs to someone else.';
      if (c.w) this.give(p, c.w);
      this.s.events.push({ e: 'crate', st: 'taken', w: c.w ?? undefined, who: p.id, spot: c.spot });
      c.st = 'idle';
      c.w = null;
      c.who = null;
      return null;
    }
    if (c.st !== 'idle') return 'The crate is busy.';
    if (!this.pay(p, PRICES.crate)) return `The crate costs ${PRICES.crate} Bucks.`;
    c.st = 'roll';
    c.t = 3;
    c.who = p.id;
    c.uses++;
    c.w = c.uses > c.moveAfter ? null : rollCrate(() => this.s.rand(), p.slots.filter(Boolean).map((w) => w!.id));
    this.s.events.push({ e: 'crate', st: 'roll', who: p.id, spot: c.spot });
    return null;
  }

  private usePress(p: Player) {
    if (!this.power) return 'The Ripening Press needs power.';
    const w = this.s.held(p);
    if (!w) return 'Hold the weapon you want to ripen.';
    if (w.ripe) return 'Already ripe!';
    if (this.press.busy) return 'The Press is busy.';
    if (p.tokens > 0) p.tokens--;
    else if (!this.pay(p, PRICES.press)) return `Ripening costs ${PRICES.press} Bucks.`;
    w.setRipe(true);
    this.press.busy = p.id;
    this.press.t = 2.5;
    this.s.events.push({ e: 'press', id: p.id, w: w.id });
    return null;
  }

  private usePerk(p: Player, k: PerkId) {
    if (!this.power) return 'Perk stands need power.';
    const perk = PERKS[k];
    if (!perk) return 'Unknown perk.';
    if (p.perks.has(k)) return `You already have ${perk.name}.`;
    if (p.perks.size >= MAX_PERKS) return 'You can only hold four perks.';
    if (!this.pay(p, perk.price)) return `${perk.name} costs ${perk.price} Bucks.`;
    p.perks.add(k);
    if (k === 'thick') p.armor = Math.min(200, p.armor + 50);
    this.s.events.push({ e: 'perk', id: p.id, perk: k });
    return null;
  }

  private useSecret(p: Player, it: InteractDef) {
    if (this.secretDone) return 'Already solved.';
    const i = Number(it.item);
    if (this.secret.includes(i)) return 'Already found.';
    const map = this.s.mapId;
    if (map === 'glasshouse') {
      // the carnivorous plants want toffee
      const w = this.s.held(p);
      if (!w || w.id !== 'toffee') return 'It snaps at you. Maybe it wants something sticky…';
    }
    if (map === 'polar') {
      // the bells ring in tide order: 2, 1, 0
      const order = [2, 1, 0];
      if (order[this.secret.length] !== i) {
        const had = this.secret.length;
        this.secret = [];
        this.s.events.push({ e: 'secret', i: -1, by: p.id, done: false });
        return had ? 'Wrong bell: the sequence resets. Check the tide chart.' : 'Clang. Nothing happens. Check the tide chart.';
      }
    }
    this.secret.push(i);
    const done = this.secret.length >= 3;
    this.s.events.push({ e: 'secret', i, by: p.id, done });
    if (done) {
      this.secretDone = true;
      for (const q of this.s.players.values()) q.tokens++;
      this.s.award(500, 'Secret solved!');
      this.s.events.push({ e: 'banner', text: 'SECRET SOLVED!', sub: this.s.world.def.secret.reward });
    }
    return null;
  }

  // ------------------------------------------------------------------ the Fruit Cart (and the classic shop)

  canShop(p: Player) {
    if (this.s.shopOpen) return true;
    const cart = this.s.world.def.interact.find((i) => i.kind === 'cart');
    return !!cart && this.near(p, cart.x, cart.y, cart.z, this.s.survival ? USE_RANGE + 0.5 : SHOP_RANGE);
  }

  buy(id: string, item: string): string | null {
    const s = this.s;
    const p = s.players.get(id);
    if (!p) return 'no player';
    if (!this.canShop(p)) return s.survival ? 'Walk up to the Fruit Cart.' : 'The fruit cart is closed. Visit it at the fountain or wait for the break.';
    if (p.st !== 'alive') return 'You are down!';
    const done = () => {
      s.events.push({ e: 'buy', id, item });
      return null;
    };
    if (s.survival) {
      if (item === 'ammo') {
        const w = s.held(p);
        if (!w || w.infinite) return 'That weapon never runs dry.';
        if (w.ammo >= w.stats.mag && w.reserve >= w.stats.reserve) return 'Your ammo is full.';
        const price = ammoPrice(w.id, w.ripe);
        if (!this.pay(p, price)) return `Ammo costs ${price} Bucks.`;
        w.refill();
        return done();
      }
      if (item === 'armor') {
        const cap = armorCap(p.perks);
        if (p.armor >= cap) return 'Your coconut armor is full.';
        if (!this.pay(p, PRICES.armor)) return `Armor costs ${PRICES.armor} Bucks.`;
        p.armor = Math.min(cap, p.armor + 50);
        return done();
      }
      if (item === 'heal') {
        if (p.hp >= PLAYER_HP) return 'Already at full health.';
        if (!this.pay(p, PRICES.heal)) return `${CART_ITEMS.heal.name} costs ${PRICES.heal} Bucks.`;
        p.hp = PLAYER_HP;
        return done();
      }
      return 'The cart does not sell that.';
    }
    // classic modes: weapons, ripening, heal, armor
    const price = classicPrice(item, s.priceMul);
    if (item === 'heal') {
      if (p.hp >= PLAYER_HP) return 'Already at full health.';
      if (!this.pay(p, price)) return 'Not enough Banana Bucks.';
      p.hp = PLAYER_HP;
      return done();
    }
    if (item === 'armor') {
      if (p.armor >= 100) return 'Your coconut armor is full.';
      if (!this.pay(p, price)) return 'Not enough Banana Bucks.';
      p.armor = Math.min(100, p.armor + 50);
      return done();
    }
    if (item === 'ripe') {
      const w = s.held(p);
      if (!w) return 'Hold a weapon to ripen it.';
      if (w.ripe) return 'Already ripe!';
      if (!this.pay(p, price)) return 'Not enough Banana Bucks.';
      w.setRipe(true);
      w.bottomless = true;
      return done();
    }
    if ((WEAPON_IDS as string[]).includes(item) && WEAPONS[item as WeaponId].source === 'kiosk') {
      if (this.has(p, item as WeaponId) >= 0) return 'Already in your hands.';
      if (!this.pay(p, price)) return 'Not enough Banana Bucks.';
      this.give(p, item as WeaponId);
      return done();
    }
    return 'Unknown item';
  }

  // ------------------------------------------------------------------ drops

  maybeDrop(x: number, y: number, z: number) {
    if (!this.s.survival || this.drops > 0 || this.s.rand() > 0.025) return;
    const level = this.s.rand() < 0.5 ? 1 : 2; // 1 basket (max ammo), 2 split (double Bucks)
    this.s.addHazard('drop', x, z, { y, r: 1.3, life: 20, level });
    this.drops++;
  }

  // ------------------------------------------------------------------ per-step

  tick(dt: number) {
    const s = this.s;
    if (this.doubleT > 0) this.doubleT -= dt;
    if (this.press.busy) {
      this.press.t -= dt;
      if (this.press.t <= 0) this.press.busy = null;
    }
    const c = this.crate;
    if (c.st !== 'idle') {
      c.t -= dt;
      if (c.t <= 0) {
        if (c.st === 'roll') {
          if (c.w) {
            c.st = 'offer';
            c.t = 8;
            s.events.push({ e: 'crate', st: 'offer', w: c.w, who: c.who ?? undefined, spot: c.spot });
          } else {
            // the rotten banana: refund, and the crate wanders off
            const p = c.who ? s.players.get(c.who) : undefined;
            if (p) p.bucks += PRICES.crate;
            c.st = 'moving';
            c.t = 6;
            s.events.push({ e: 'crate', st: 'moving', who: c.who ?? undefined, spot: c.spot });
            s.events.push({ e: 'banner', text: 'ROTTEN BANANA!', sub: 'Refunded. The Mystery Produce Crate is moving somewhere else…' });
          }
        } else if (c.st === 'offer') {
          s.events.push({ e: 'crate', st: 'expired', spot: c.spot });
          c.st = 'idle';
          c.w = null;
          c.who = null;
        } else if (c.st === 'moving') {
          const spots = this.crateSpots().filter((q) => q.id !== c.spot);
          if (spots.length) c.spot = spots[Math.floor(s.rand() * spots.length)].id;
          c.st = 'idle';
          c.uses = 0;
          c.who = null;
          c.moveAfter = 4 + Math.floor(s.rand() * 4);
          const spot = this.crateSpots().find((q) => q.id === c.spot);
          s.events.push({ e: 'crate', st: 'moved', spot: c.spot });
          if (spot) s.events.push({ e: 'msg', text: `The Mystery Produce Crate turned up near ${zoneName(s, spot.zone)}.` });
        }
      }
    }
    // power-up pickups
    for (let i = s.hazards.length - 1; i >= 0; i--) {
      const h = s.hazards[i];
      if (h.kind !== 'drop') continue;
      h.life -= dt;
      let took: Player | null = null;
      for (const p of s.players.values()) {
        if (p.st === 'alive' && Math.hypot(p.x - h.x, p.z - h.z) < h.r && Math.abs(p.y - h.y) < 1.8) {
          took = p;
          break;
        }
      }
      if (took) {
        if (h.level === 1) {
          for (const p of s.players.values()) for (const w of p.slots) w?.refill();
          s.events.push({ e: 'drop', kind: 'basket', by: took.id });
          s.events.push({ e: 'banner', text: 'FRUIT BASKET!', sub: 'Everyone’s ammo is full.' });
        } else {
          this.doubleT = 20;
          s.events.push({ e: 'drop', kind: 'split', by: took.id });
          s.events.push({ e: 'banner', text: 'BANANA SPLIT!', sub: 'Double Bucks for 20 seconds.' });
        }
        h.life = 0;
      }
      if (h.life <= 0) {
        s.hazards.splice(i, 1);
        this.drops = Math.max(0, this.drops - 1);
      }
    }
  }
}

export function zoneName(s: Sim, id: string) {
  return s.world.def.zones.find((z) => z.id === id)?.name ?? id;
}
