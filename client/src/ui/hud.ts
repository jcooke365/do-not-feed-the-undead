// In-match HUD (plain DOM, cheap to update on phones).
import { BANDANAS, PLAYER_HP } from '../../../shared/constants';
import { ARENAS, GENERATORS, TRAM_ZONE } from '../../../shared/map';
import { landmarkName } from '../../../shared/maps/build';
import { ammoPrice, armorCap, classicPrice } from '../../../shared/sim/economy';
import { CART_ITEMS, PERKS, PRICES, WEAPON_IDS, WEAPONS, weaponName, type WeaponId } from '../../../shared/weapons';
import { sfx } from '../audio/sfx';
import type { Game } from '../game';
import { settings } from '../settings';
import { drawMap } from './mapdraw';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export class Hud {
  shopOpen = false;
  private textT = 0;
  private hitT = 0;
  private feedEl = $('feed');
  private toastT: ReturnType<typeof setTimeout> | null = null;
  private bannerT: ReturnType<typeof setTimeout> | null = null;
  private mm = $<HTMLCanvasElement>('minimap');
  private mmBg: HTMLCanvasElement | null = null;
  private mmKey = '';
  private lastShopKey = '';
  private lastSlotsKey = '';
  send: (type: 'buy' | 'ready', data: any) => void = () => {};
  game: Game | null = null;

  constructor() {
    $('btn-mute').addEventListener('click', () => {
      sfx.unlock();
      sfx.setMuted(!sfx.muted);
      this.syncMute();
    });
    this.syncMute();
    $('shop-close').addEventListener('click', () => this.closeShop());
    $('btn-shop-top').addEventListener('click', () => this.game && this.toggleShop(this.game));
    $('btn-ready').addEventListener('click', () => {
      this.send('ready', {});
      $('btn-ready').classList.add('done');
      $('btn-ready').textContent = '✓ Ready';
    });
    $('shop-items').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-item]') as HTMLButtonElement | null;
      if (!b) return;
      if (b.disabled) {
        sfx.denied();
        return;
      }
      this.send('buy', { item: b.dataset.item });
    });
  }

  syncMute() {
    $('btn-mute').textContent = sfx.muted ? '🔇' : '🔊';
    $('btn-mute').setAttribute('aria-label', sfx.muted ? 'Unmute' : 'Mute');
  }

  toast(text: string, ms = 2600) {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('show');
    if (this.toastT) clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('show'), ms);
  }

  banner(text: string, sub?: string, cls = '') {
    const b = $('banner');
    b.className = cls;
    b.innerHTML = `<div class="big">${esc(text)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`;
    void b.offsetWidth;
    b.classList.add('show');
    if (this.bannerT) clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => b.classList.remove('show'), 3000);
  }

  /** Round start: the big hand-painted round number. */
  round(n: number, text: string, kind: 'normal' | 'elite' | 'boss', survival: boolean) {
    if (!survival) {
      this.banner(text);
      return;
    }
    const t = /^round \d+$/i.test(text.trim()) ? '' : text;
    const sub = kind === 'boss' ? `BOSS ROUND${t ? ` · ${t}` : ''}` : kind === 'elite' ? `ELITE ROUND${t ? ` · ${t}` : ''}` : t;
    this.banner(`ROUND ${n}`, sub || undefined, `round ${kind}`);
    const r = $('round');
    r.textContent = String(n);
    r.classList.remove('pop');
    void r.offsetWidth;
    r.classList.add('pop');
  }

  feed(text: string, cls = '') {
    const d = document.createElement('div');
    d.className = `feed-item ${cls}`;
    d.textContent = text;
    this.feedEl.prepend(d);
    while (this.feedEl.children.length > 5) this.feedEl.lastChild!.remove();
    setTimeout(() => d.classList.add('fade'), 3500);
    setTimeout(() => d.remove(), 4200);
  }

  hitmarker(weak: boolean, kill = false) {
    const x = $('xhair');
    x.classList.remove('hit', 'weak', 'kill');
    void x.offsetWidth;
    x.classList.add(kill ? 'kill' : 'hit');
    if (weak) x.classList.add('weak');
    this.hitT = kill ? 0.3 : 0.12;
  }

  damageFrom(angWorld: number, yaw: number, d: number) {
    const rel = -(angWorld - (yaw + Math.PI));
    const el = document.createElement('div');
    el.className = 'dmg-arc';
    el.style.transform = `rotate(${rel}rad)`;
    el.style.setProperty('--w', `${Math.min(1, 0.4 + d / 30)}`);
    $('dmg-ind').appendChild(el);
    setTimeout(() => el.remove(), 1100);
    const v = $('vignette');
    v.classList.remove('show');
    void v.offsetWidth;
    v.classList.add('show');
  }

  bucksPop(_amt: number) {
    const b = $('bucks');
    b.classList.remove('pop');
    void b.offsetWidth;
    b.classList.add('pop');
  }

  onBought(item: string) {
    if (item === 'heal') this.toast('🥗 Fruit Salad! Full health.');
    else if (item === 'armor') this.toast('🥥 Coconut armor +50');
    else if (item === 'ammo') this.toast('📦 Ammo refilled');
    else if (item === 'ripe') this.toast('✨ Ripened!');
    else if ((WEAPON_IDS as string[]).includes(item)) this.toast(`🛒 ${WEAPONS[item as WeaponId].name}: ${WEAPONS[item as WeaponId].desc}`, 3200);
    this.lastShopKey = '';
  }

  toggleShop(g: Game) {
    if (this.shopOpen) this.closeShop();
    else if (g.canShop) this.openShop();
    else if (g.latest?.md.surv) this.toast('Walk up to the 🛒 Fruit Cart and press USE');
    else this.toast('The fruit cart opens between waves, or visit it at the Banana Fountain 🍌');
  }
  openShop() {
    this.shopOpen = true;
    $('modal-shop').classList.add('show');
    this.game?.input.releaseLock();
    this.lastShopKey = '';
  }
  closeShop() {
    this.shopOpen = false;
    $('modal-shop').classList.remove('show');
  }

  private renderShop(g: Game) {
    const md = g.latest?.md;
    const surv = !!md?.surv;
    const mul = md?.priceMul ?? 1;
    const w = g.weapon;
    const key = `${g.bucks}|${g.hp}|${g.armor}|${w.id}|${w.ripe}|${w.ammo}|${w.reserve}|${mul}|${g.slots.map((s) => s?.id).join()}`;
    if (key === this.lastShopKey) return;
    this.lastShopKey = key;
    $('shop-bucks').textContent = `🍌 ${g.bucks} Banana Bucks`;
    $('shop-sale').style.display = !surv && mul < 1 ? 'block' : 'none';
    type Row = { item: string; icon: string; kind: string; title: string; effect: string; price: number; block?: string };
    const rows: Row[] = [];
    const cap = g.perks.includes('thick') ? 200 : 100;
    if (surv) {
      const full = w.infinite || (w.ammo >= w.stats.mag && w.reserve >= w.stats.reserve);
      rows.push({ item: 'ammo', icon: CART_ITEMS.ammo.icon, kind: 'Ammo', title: `${CART_ITEMS.ammo.name}: ${weaponName(w.id, w.ripe)}`, effect: CART_ITEMS.ammo.effect, price: ammoPrice(w.id, w.ripe), block: w.infinite ? 'NEVER DRY' : full ? 'FULL' : undefined });
      rows.push({ item: 'armor', icon: CART_ITEMS.armor.icon, kind: 'Armor', title: `${CART_ITEMS.armor.name} (${g.armor}/${armorCap({ has: (k) => g.perks.includes(k) })})`, effect: CART_ITEMS.armor.effect, price: PRICES.armor, block: g.armor >= cap ? 'FULL' : undefined });
      rows.push({ item: 'heal', icon: CART_ITEMS.heal.icon, kind: 'Snack', title: CART_ITEMS.heal.name, effect: CART_ITEMS.heal.effect, price: PRICES.heal, block: g.hp >= PLAYER_HP ? 'FULL HP' : undefined });
    } else {
      for (const id of WEAPON_IDS) {
        const d = WEAPONS[id];
        if (d.source !== 'kiosk') continue;
        const own = g.slots.some((s) => s?.id === id);
        rows.push({ item: id, icon: d.icon, kind: d.role, title: d.name, effect: d.desc + (g.slots[0] && g.slots[1] && !own ? ` Replaces your ${w.def.name}.` : ''), price: classicPrice(id, mul), block: own ? 'OWNED' : undefined });
      }
      rows.push({ item: 'ripe', icon: '✨', kind: 'Ripen what you hold', title: weaponName(w.id, true), effect: w.def.ripe.effect, price: classicPrice('ripe', mul), block: w.ripe ? 'RIPE' : undefined });
      rows.push({ item: 'armor', icon: CART_ITEMS.armor.icon, kind: 'Armor', title: `${CART_ITEMS.armor.name} (${g.armor}/100)`, effect: CART_ITEMS.armor.effect, price: classicPrice('armor', mul), block: g.armor >= 100 ? 'FULL' : undefined });
      rows.push({ item: 'heal', icon: CART_ITEMS.heal.icon, kind: 'Snack', title: CART_ITEMS.heal.name, effect: CART_ITEMS.heal.effect, price: classicPrice('heal', mul), block: g.hp >= PLAYER_HP ? 'FULL HP' : undefined });
    }
    $('shop-items').innerHTML = rows
      .map((o) => {
        const afford = g.bucks >= o.price;
        const disabled = !!o.block || !afford;
        return `<div class="shop-item ${o.block ? 'maxed' : ''}">
          <div class="si-icon">${o.icon}</div>
          <div class="si-body">
            <div class="si-kind">${esc(o.kind)}</div>
            <div class="si-title">${esc(o.title)}</div>
            <div class="si-effect">${esc(o.effect)}</div>
          </div>
          <button class="si-buy ${afford ? '' : 'poor'}" data-item="${o.item}" ${disabled ? 'disabled' : ''}>${o.block ?? `${o.price} 🍌`}</button>
        </div>`;
      })
      .join('');
  }

  private renderSlots(g: Game) {
    const parts = g.slots.map((w, i) => {
      if (!w) return `<div class="slot empty" data-slot="${i}"><span class="ic">＋</span><div><b>Empty hand</b><small>Kiosk or crate</small></div></div>`;
      const sel = i === g.slot;
      const res = w.infinite ? '∞' : String(w.reserve);
      const ammo = w.reloading ? '<span class="reloading">RELOADING…</span>' : `<b class="am ${w.ammo === 0 ? 'zero' : ''}">${w.ammo}</b><small>/ ${res}</small>`;
      const heat = w.def.fire === 'spin' ? `<div class="heat"><i style="width:${Math.round(w.heat * 100)}%" class="${w.lockT > 0 ? 'lock' : ''}"></i></div>` : '';
      return `<div class="slot ${sel ? 'sel' : ''} ${w.ripe ? 'ripe' : ''}" data-slot="${i}"><span class="ic">${w.def.icon}</span><div><div class="nm">${esc(weaponName(w.id, w.ripe))}</div><div class="ammo">${ammo}</div>${heat}</div></div>`;
    });
    const key = parts.join('');
    if (key !== this.lastSlotsKey) {
      this.lastSlotsKey = key;
      $('slots').innerHTML = key;
    }
  }

  update(g: Game, dt: number) {
    this.game = g;
    this.hitT -= dt;
    const x = $('xhair');
    if (this.hitT <= 0) x.classList.remove('hit', 'weak', 'kill');
    x.classList.toggle('on-target', !!g.aim);
    const ch = $('charge');
    ch.style.display = g.charge > 0 || g.spin > 0 ? 'block' : 'none';
    if (g.charge > 0 || g.spin > 0) (ch.firstElementChild as HTMLElement).style.width = `${Math.round(Math.max(g.charge, g.spin) * 100)}%`;
    this.textT -= dt;
    if (this.textT > 0) return;
    this.textT = 0.1;
    const s = g.latest;
    if (!s) return;
    const md = s.md;
    const sv = md.surv;
    const me = s.pl.find((p) => p.id === g.me);

    // health, armor, bucks, perks
    const hp = Math.max(0, g.hp);
    $('hp-fill').style.width = `${hp}%`;
    $('hp-fill').className = hp < 30 ? 'low' : hp < 60 ? 'mid' : '';
    $('hp-text').textContent = `${hp}`;
    const cap = g.perks.includes('thick') ? 200 : 100;
    $('armor').style.display = g.armor > 0 ? 'block' : 'none';
    (($('armor').firstElementChild as HTMLElement).style.width = `${Math.min(100, (g.armor / cap) * 100)}%`);
    $('bucks').textContent = `🍌 ${g.bucks}`;
    $('perks').innerHTML = g.perks.map((k) => `<i style="background:${PERKS[k].color}" title="${esc(PERKS[k].name)}">${PERKS[k].icon}</i>`).join('');
    $('area').textContent = `📍 ${g.place}`;
    $('round').style.display = sv ? 'block' : 'none';
    if (sv && $('round').textContent !== String(sv.round)) $('round').textContent = String(sv.round);

    // objective + boss
    $('obj').textContent = md.obj;
    $('obj-sub').textContent = md.sub ?? '';
    const boss = md.boss;
    $('boss').style.display = boss ? 'block' : 'none';
    if (boss) {
      $('boss-name').textContent = `${boss.name}${boss.armor ? `  🛡️×${boss.armor}` : ''}`;
      $('boss-fill').style.width = `${(boss.hp / boss.max) * 100}%`;
    }

    // weapon slots + swap button
    this.renderSlots(g);
    const other = g.slots[1 - g.slot];
    $('btn-swap').innerHTML = `<span>${other ? other.def.icon : '✋'}</span><small>SWAP</small>`;
    $('btn-swap').classList.toggle('dim', !other);

    // USE prompt
    const p = g.promptNow;
    const pr = $('prompt');
    const useBtn = $('btn-use');
    if (p && g.st === 'alive' && !this.shopOpen) {
      pr.style.display = 'block';
      pr.className = p.can ? '' : 'cant';
      const price = p.price > 0 ? `<span class="pp ${g.bucks >= p.price ? '' : 'poor'}">${p.price} 🍌</span>` : '';
      let bar = '';
      if ((p.kind === 'gate' || p.kind === 'route') && sv) {
        const gd = g.world.def.gates.find((q) => q.id === p.id);
        if (gd) {
          const paid = sv.paid[gd.id] ?? 0;
          bar = `<div class="pool"><i style="width:${Math.round((paid / gd.price) * 100)}%"></i><span>${paid} / ${gd.price} pooled · ${gd.price - paid} to go</span></div>`;
        }
      }
      const key = g.input.touchMode ? 'USE' : 'E';
      pr.innerHTML = `<div class="pt">${esc(p.title)}</div><div class="pa"><kbd>${key}</kbd> ${esc(p.action)}${p.hold ? ' (hold)' : ''} ${price}</div><div class="pe">${esc(p.effect)}</div>${bar}`;
      useBtn.style.display = sv ? 'flex' : 'none';
      useBtn.classList.toggle('dim', !p.can);
    } else {
      pr.style.display = 'none';
      useBtn.style.display = 'none';
    }

    // shop
    const canShop = g.canShop;
    $('btn-shop').style.display = canShop && !sv ? 'flex' : 'none';
    $('btn-shop-top').classList.toggle('glow', canShop);
    if (this.shopOpen) {
      if (!canShop) this.closeShop();
      else this.renderShop(g);
    }

    // trader break: ready up
    const inter = s.ph === 'intermission';
    $('btn-ready').style.display = inter ? 'block' : 'none';
    if (inter && !md.ready.includes(g.me)) {
      $('btn-ready').classList.remove('done');
      $('btn-ready').textContent = `Ready (${md.ready.length}/${s.pl.filter((q) => q.c).length}) ▶`;
    }

    // tram boarding panel
    const tram = md.tram;
    const tp = $('tram-panel');
    if (tram && (tram.st === 'open' || tram.st === 'arriving') && s.ph === 'tram') {
      tp.style.display = 'block';
      tp.innerHTML =
        `<div class="tp-title">🚋 LAST TRAM ${tram.st === 'open' ? `· leaves in ${tram.countdown}s` : '· arriving'}</div>` +
        s.pl
          .map((q) => {
            const aboard = tram.aboard.includes(q.id);
            const cx = (TRAM_ZONE.minX + TRAM_ZONE.maxX) / 2,
              cz = (TRAM_ZONE.minZ + TRAM_ZONE.maxZ) / 2;
            const dist = Math.round(Math.hypot(q.x - cx, q.z - cz));
            const status = aboard
              ? '<span class="ok">✅ Aboard</span>'
              : q.st === 'down'
                ? `<span class="bad">🆘 Downed at ${esc(landmarkName(g.world.def, q.x, q.z, q.y))}: revive!</span>`
                : q.st === 'dead'
                  ? '<span class="dead">💀 Eliminated</span>'
                  : `<span class="warn">🏃 Needs to board · ${dist}m</span>`;
            return `<div class="tp-row"><i style="background:${BANDANAS[q.b]?.color}"></i>${esc(q.n)}${q.id === g.me ? ' (you)' : ''} ${status}</div>`;
          })
          .join('');
    } else tp.style.display = 'none';

    // teammates
    const mates = s.pl.filter((q) => q.id !== g.me);
    $('team').innerHTML = mates
      .map((q) => {
        const st = !q.c ? '📵 reconnecting' : q.st === 'down' ? `🆘 DOWN ${q.dt}s` : q.st === 'dead' ? '💀' : `${q.hp}♥${q.ar ? ` 🥥${q.ar}` : ''}`;
        const wq = q.w[q.s];
        const wi = wq ? WEAPONS[WEAPON_IDS[wq[0]]].icon : '';
        return `<div class="mate ${q.st} ${q.c ? '' : 'away'}"><i style="background:${BANDANAS[q.b]?.color}"></i><div><b>${esc(q.n)}</b> <span>${st}</span> ${wi}${sv ? ` <em>🍌${q.bk}</em>` : ''}<small>${esc(landmarkName(g.world.def, q.x, q.z, q.y))}</small></div></div>`;
      })
      .join('');

    // downed overlay + revive hints
    const down = $('down-ov');
    if (g.st === 'down' && me) {
      down.style.display = 'flex';
      const solo = s.pl.length === 1;
      down.innerHTML = `<div class="big">YOU'RE DOWN</div><div>${me.rv > 0 ? (solo ? 'Getting back up…' : 'A teammate is reviving you!') : solo && me.sr > 0 ? 'Second banana incoming…' : `Crawl to a teammate · ${me.dt}s`}</div><div class="rv"><i style="width:${Math.round(me.rv * 100)}%"></i></div>`;
    } else if (g.st === 'dead') {
      down.style.display = 'flex';
      down.innerHTML = `<div class="big">ELIMINATED</div><div>${md.mode === 'blackout' ? 'Back in 15 seconds…' : 'You return at the next break. Cheer them on!'}</div>`;
    } else down.style.display = 'none';
    const near = g.nearDowned();
    $('revive-hint').style.display = near && g.st === 'alive' ? 'block' : 'none';
    if (near) $('revive-hint').innerHTML = `💪 Reviving ${esc(near.n)}… stay close <div class="rv"><i style="width:${Math.round(near.rv * 100)}%"></i></div>`;
    $('carry').style.display = g.carrying >= 0 ? 'block' : 'none';
    $('double').style.display = sv && sv.doubleT > 0 ? 'block' : 'none';
    if (sv && sv.doubleT > 0) $('double').textContent = `🍨 Banana Split: double Bucks ${Math.ceil(sv.doubleT)}s`;

    $('fps').style.display = settings.showFps ? 'block' : 'none';
    if (settings.showFps) $('fps').textContent = `${Math.round(g.fps)} fps · ${g.renderer.info.render.calls} draws`;
    this.drawMinimap(g);
  }

  private drawMinimap(g: Game) {
    const c = this.mm;
    const s = g.latest!;
    const ctx = c.getContext('2d')!;
    const W = c.width;
    const md = s.md;
    const def = g.world.def;
    let cx = 0,
      cz = 0,
      half = def.half,
      region = 'main';
    if (!md.surv) {
      half = 70;
      for (const [k, a] of Object.entries(ARENAS)) {
        if (Math.hypot(g.x - a.x, g.z - a.z) < 60) {
          cx = a.x;
          cz = a.z;
          half = a.r + 4;
          region = k;
        }
      }
    }
    const sc = W / (half * 2);
    const X = (x: number) => (x - cx + half) * sc;
    const Z = (z: number) => (z - cz + half) * sc;
    const key = `${def.id}|${g.rules}|${region}|${md.open.join(',')}`;
    if (key !== this.mmKey || !this.mmBg) {
      this.mmKey = key;
      const bg = document.createElement('canvas');
      bg.width = bg.height = W;
      drawMap(bg.getContext('2d')!, def, g.rules, { size: W, cx, cz, half, open: new Set(md.open) });
      this.mmBg = bg;
    }
    ctx.clearRect(0, 0, W, W);
    ctx.drawImage(this.mmBg, 0, 0);
    const sv = md.surv;
    if (sv) {
      // crate
      const cr = def.interact.find((i) => i.id === sv.crate.spot);
      if (cr) {
        ctx.font = 'bold 11px system-ui';
        ctx.fillText('❓', X(cr.x) - 6, Z(cr.z) + 4);
      }
      // active entrances pulse
      ctx.fillStyle = `rgba(255,60,60,${0.5 + Math.sin(performance.now() / 200) * 0.4})`;
      for (const e of def.entrances) if (sv.zones.includes(e.zone) && s.ph === 'wave') ctx.fillRect(X(e.x) - 2.5, Z(e.z) - 2.5, 5, 5);
    }
    if (md.blackout) {
      GENERATORS.forEach((gn, i) => {
        ctx.fillStyle = md.blackout!.gens[i] ? '#39ff14' : '#ff3b30';
        ctx.font = 'bold 11px system-ui';
        ctx.fillText('⚡', X(gn.x) - 5, Z(gn.z) + 4);
      });
      for (const b of md.blackout.batteries) {
        if (b.carrier) continue;
        ctx.fillStyle = '#39ff14';
        ctx.fillRect(X(b.x) - 3, Z(b.z) - 3, 6, 6);
      }
    }
    if (md.tram && md.tram.st !== 'away') {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2;
      ctx.strokeRect(X(TRAM_ZONE.minX), Z(TRAM_ZONE.minZ), (TRAM_ZONE.maxX - TRAM_ZONE.minX) * sc, (TRAM_ZONE.maxZ - TRAM_ZONE.minZ) * sc);
    }
    ctx.fillStyle = '#ff3b30';
    for (const e of s.en) {
      const big = (e[10] & 16) !== 0 || e[6] > 0 && e[1] >= 3;
      const r = big ? 3.5 : 2;
      ctx.fillRect(X(e[2] / 10) - r, Z(e[3] / 10) - r, r * 2, r * 2);
    }
    for (const p of s.pl) {
      if (p.id === g.me) continue;
      ctx.fillStyle = BANDANAS[p.b]?.color ?? '#fff';
      ctx.beginPath();
      ctx.arc(X(p.x), Z(p.z), p.st === 'down' ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (p.st === 'down') {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(X(g.x), Z(g.z));
    ctx.rotate(-g.yaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4, 4);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
