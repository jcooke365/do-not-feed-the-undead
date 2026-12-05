// In-match HUD (plain DOM, cheap to update on phones).
import { BANDANAS } from '../../../shared/constants';
import { ARENAS, BOXES, CIRCLES, ENCLOSURES, FRUIT_CART, GENERATORS, LAGOON, TRAM_ZONE, areaName } from '../../../shared/map';
import { shopOffers, WEAPONS, type WeaponId } from '../../../shared/weapons';
import { sfx } from '../audio/sfx';
import type { Game } from '../game';
import { settings } from '../settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const WEAPON_ICON: Record<WeaponId, string> = { blaster: '🍌', rang: '🪃', popper: '🥧' };

export class Hud {
  shopOpen = false;
  private textT = 0;
  private hitT = 0;
  private feedEl = $('feed');
  private toastT: ReturnType<typeof setTimeout> | null = null;
  private bannerT: ReturnType<typeof setTimeout> | null = null;
  private mm = $<HTMLCanvasElement>('minimap');
  private mmBg: HTMLCanvasElement | null = null;
  private mmRegion = '';
  private lastShopKey = '';
  send: (type: 'buy' | 'vote' | 'ready', data: any) => void = () => {};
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
    $('vote-panel').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-enc]') as HTMLElement | null;
      if (b) this.send('vote', { enc: Number(b.dataset.enc) });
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

  banner(text: string, sub?: string) {
    const b = $('banner');
    b.innerHTML = `<div class="big">${esc(text)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    if (this.bannerT) clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => b.classList.remove('show'), 2800);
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
    // angle of the source relative to where the chimp is facing (0 = straight ahead)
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

  bucksPop(amt: number) {
    const b = $('bucks');
    b.classList.remove('pop');
    void b.offsetWidth;
    b.classList.add('pop');
    void amt;
  }

  onBought(item: string) {
    if (item === 'heal') this.toast('🥤 Banana Smoothie! Full health.');
    else {
      const [w, l] = item.split(':') as [WeaponId, string];
      const lv = WEAPONS[w].levels[Number(l) - 1];
      this.toast(`✨ ${lv.title}: ${lv.effect}`, 3200);
    }
    this.lastShopKey = '';
  }

  toggleShop(g: Game) {
    if (this.shopOpen) this.closeShop();
    else if (g.canShop) this.openShop();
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
    const mul = md?.priceMul ?? 1;
    const key = `${g.bucks}|${JSON.stringify(g.levels)}|${mul}|${g.hp}`;
    if (key === this.lastShopKey) return;
    this.lastShopKey = key;
    $('shop-bucks').textContent = `🍌 ${g.bucks} Banana Bucks`;
    $('shop-sale').style.display = mul < 1 ? 'block' : 'none';
    const offers = shopOffers(g.levels, mul);
    $('shop-items').innerHTML = offers
      .map((o) => {
        const icon = o.weapon ? WEAPON_ICON[o.weapon] : '🥤';
        const cur = o.weapon ? g.levels[o.weapon] : 0;
        const max = o.weapon ? WEAPONS[o.weapon].levels.length : 0;
        const pips = o.weapon ? Array.from({ length: max }, (_, i) => `<i class="${i < cur ? 'on' : ''}"></i>`).join('') : '';
        const afford = g.bucks >= o.price;
        const label = o.maxed ? 'MAXED' : o.item === 'heal' ? (g.hp >= 100 ? 'FULL HP' : `${o.price} 🍌`) : `${o.price} 🍌`;
        const disabled = o.maxed || !afford || (o.item === 'heal' && g.hp >= 100);
        const kind = o.weapon ? (o.owned ? 'UPGRADE' : 'UNLOCK') : 'HEAL';
        return `<div class="shop-item ${o.maxed ? 'maxed' : ''}">
          <div class="si-icon">${icon}</div>
          <div class="si-body">
            <div class="si-kind">${o.weapon ? esc(WEAPONS[o.weapon].name) : 'Snack'} ${pips ? `<span class="pips">${pips}</span>` : ''}</div>
            <div class="si-title">${o.maxed ? '' : `<span class="tag">${kind}</span>`} ${esc(o.title)}</div>
            <div class="si-effect">${esc(o.effect)}</div>
          </div>
          <button class="si-buy ${afford ? '' : 'poor'}" data-item="${o.item}" ${disabled ? 'disabled' : ''}>${label}</button>
        </div>`;
      })
      .join('');
  }

  update(g: Game, dt: number) {
    this.game = g;
    // crosshair
    this.hitT -= dt;
    const x = $('xhair');
    if (this.hitT <= 0) x.classList.remove('hit', 'weak', 'kill');
    x.classList.toggle('on-target', !!g.aim);
    this.textT -= dt;
    if (this.textT > 0) return;
    this.textT = 0.1;
    const s = g.latest;
    if (!s) return;
    const md = s.md;
    const me = s.pl.find((p) => p.id === g.me);

    // health + bucks
    const hp = Math.max(0, g.hp);
    $('hp-fill').style.width = `${hp}%`;
    $('hp-fill').className = hp < 30 ? 'low' : hp < 60 ? 'mid' : '';
    $('hp-text').textContent = `${hp}`;
    $('bucks').textContent = `🍌 ${g.bucks}`;
    const area = areaName(g.x, g.z);
    $('area').textContent = `📍 ${area}`;

    // objective
    $('obj').textContent = md.obj;
    $('obj-sub').textContent = md.sub ?? '';
    const boss = md.boss;
    $('boss').style.display = boss ? 'block' : 'none';
    if (boss) {
      $('boss-name').textContent = `${boss.name}${boss.armor ? `  🛡️×${boss.armor}` : ''}`;
      $('boss-fill').style.width = `${(boss.hp / boss.max) * 100}%`;
    }

    // weapon panel
    const w = g.weaponInfo();
    $('w-name').textContent = `${WEAPON_ICON[w.id]} ${w.title}`;
    $('w-ammo').innerHTML = w.reloading
      ? '<span class="reloading">PEELING…</span>'
      : Array.from({ length: w.mag }, (_, i) => `<i class="${i < w.ammo ? 'on' : ''}"></i>`).join('');
    $('w-lv').textContent = `Lv ${w.level}`;
    const owned = (['blaster', 'rang', 'popper'] as WeaponId[]).filter((q) => g.levels[q] > 0);
    $('btn-swap').innerHTML = `<span>${WEAPON_ICON[owned[(owned.indexOf(w.id) + 1) % owned.length] ?? 'blaster']}</span><small>SWAP</small>`;
    $('btn-swap').classList.toggle('dim', owned.length < 2);

    // shop
    const canShop = g.canShop;
    $('btn-shop').style.display = canShop ? 'flex' : 'none';
    $('btn-shop-top').classList.toggle('glow', canShop);
    if (this.shopOpen) {
      if (!canShop) this.closeShop();
      else this.renderShop(g);
    }

    // intermission: ready + votes
    const inter = s.ph === 'intermission';
    $('btn-ready').style.display = inter ? 'block' : 'none';
    if (inter && !md.ready.includes(g.me)) {
      $('btn-ready').classList.remove('done');
      $('btn-ready').textContent = `Ready (${md.ready.length}/${s.pl.filter((p) => p.c).length}) ▶`;
    }
    const fr = md.frenzy;
    $('vote-panel').style.display = fr && inter ? 'flex' : 'none';
    if (fr && inter) {
      const counts = [0, 0, 0, 0];
      Object.values(fr.votes).forEach((v) => counts[v]++);
      const mine = fr.votes[g.me];
      $('vote-panel').innerHTML =
        `<div class="vp-title">Vote: where do we defend?</div>` +
        ENCLOSURES.map((e) => `<button data-enc="${e.id}" class="${mine === e.id ? 'mine' : ''} ${fr.enc === e.id ? 'current' : ''}">${esc(e.name)}<b>${counts[e.id] || ''}</b></button>`).join('');
    }

    // tram boarding panel
    const tram = md.tram;
    const tp = $('tram-panel');
    if (tram && (tram.st === 'open' || tram.st === 'arriving') && s.ph === 'tram') {
      tp.style.display = 'block';
      tp.innerHTML =
        `<div class="tp-title">🚋 LAST TRAM ${tram.st === 'open' ? `· leaves in ${tram.countdown}s` : '· arriving'}</div>` +
        s.pl
          .map((p) => {
            const aboard = tram.aboard.includes(p.id);
            const cx = (TRAM_ZONE.minX + TRAM_ZONE.maxX) / 2,
              cz = (TRAM_ZONE.minZ + TRAM_ZONE.maxZ) / 2;
            const dist = Math.round(Math.hypot(p.x - cx, p.z - cz));
            const status = aboard
              ? '<span class="ok">✅ Aboard</span>'
              : p.st === 'down'
                ? `<span class="bad">🆘 Downed at ${esc(areaName(p.x, p.z))}: revive!</span>`
                : p.st === 'dead'
                  ? '<span class="dead">💀 Eliminated</span>'
                  : `<span class="warn">🏃 Needs to board · ${dist}m</span>`;
            return `<div class="tp-row"><i style="background:${BANDANAS[p.b]?.color}"></i>${esc(p.n)}${p.id === g.me ? ' (you)' : ''} ${status}</div>`;
          })
          .join('');
    } else tp.style.display = 'none';

    // teammates
    const mates = s.pl.filter((p) => p.id !== g.me);
    $('team').innerHTML = mates
      .map((p) => {
        const st = !p.c ? '📵 reconnecting' : p.st === 'down' ? `🆘 DOWN ${p.dt}s` : p.st === 'dead' ? '💀' : `${p.hp}♥`;
        return `<div class="mate ${p.st} ${p.c ? '' : 'away'}"><i style="background:${BANDANAS[p.b]?.color}"></i><div><b>${esc(p.n)}</b> <span>${st}</span><small>${esc(areaName(p.x, p.z))}</small></div></div>`;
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

    $('fps').style.display = settings.showFps ? 'block' : 'none';
    if (settings.showFps) $('fps').textContent = `${Math.round(g.fps)} fps · ${g.renderer.info.render.calls} draws`;
    this.drawMinimap(g);
  }

  private drawMinimap(g: Game) {
    const c = this.mm;
    const s = g.latest!;
    const ctx = c.getContext('2d')!;
    const W = c.width;
    // which region are we in?
    let cx = 0,
      cz = 0,
      half = 70,
      region = 'zoo';
    for (const [k, a] of Object.entries(ARENAS)) {
      if (Math.hypot(g.x - a.x, g.z - a.z) < 60) {
        cx = a.x;
        cz = a.z;
        half = a.r + 4;
        region = k;
      }
    }
    const sc = W / (half * 2);
    const X = (x: number) => (x - cx + half) * sc;
    const Z = (z: number) => (z - cz + half) * sc;
    if (region !== this.mmRegion || !this.mmBg) {
      this.mmRegion = region;
      const bg = document.createElement('canvas');
      bg.width = bg.height = W;
      const b = bg.getContext('2d')!;
      b.fillStyle = 'rgba(30,60,35,0.85)';
      b.fillRect(0, 0, W, W);
      if (region === 'zoo') {
        b.fillStyle = 'rgba(255,140,200,0.8)';
        b.beginPath();
        b.arc(X(LAGOON.x), Z(LAGOON.z), LAGOON.r * sc, 0, Math.PI * 2);
        b.fill();
        for (const bx of BOXES) {
          if (Math.abs(bx.minX) > 100) continue;
          b.fillStyle = bx.kind === 'hedge' ? '#2e7d32' : bx.kind === 'water' ? '#4fc3f7' : bx.kind === 'tram' ? '#e53935' : '#d7ccc8';
          b.fillRect(X(bx.minX), Z(bx.minZ), Math.max(1, (bx.maxX - bx.minX) * sc), Math.max(1, (bx.maxZ - bx.minZ) * sc));
        }
        b.fillStyle = '#90caf9';
        b.beginPath();
        b.arc(X(0), Z(0), 4.6 * sc, 0, Math.PI * 2);
        b.fill();
        for (const ci of CIRCLES) if (ci.kind === 'tree') {
          b.fillStyle = '#1b5e20';
          b.fillRect(X(ci.x) - 1, Z(ci.z) - 1, 2, 2);
        }
        b.font = 'bold 9px system-ui';
        b.fillStyle = '#ffd23f';
        b.fillText('🍌', X(FRUIT_CART.x) - 5, Z(FRUIT_CART.z) + 4);
      } else {
        b.strokeStyle = '#d7ccc8';
        b.lineWidth = 3;
        b.beginPath();
        if (region === 'rhino') b.rect(X(cx - half + 4), Z(cz - half + 4), (half - 4) * 2 * sc, (half - 4) * 2 * sc);
        else b.arc(W / 2, W / 2, (half - 4) * sc, 0, Math.PI * 2);
        b.stroke();
      }
      this.mmBg = bg;
    }
    ctx.clearRect(0, 0, W, W);
    ctx.drawImage(this.mmBg, 0, 0);
    const md = s.md;
    if (md.frenzy && region === 'zoo') {
      const e = ENCLOSURES[md.frenzy.enc];
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(X(e.x), Z(e.z), e.r * sc, 0, Math.PI * 2);
      ctx.stroke();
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
      const big = e[1] >= 3;
      const r = big ? 4 : 2;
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
    // me: arrow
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
