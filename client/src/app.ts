// App shell: title → lobby → match → results, plus invites, settings and reconnects.
import { BANDANAS, MODES, type ModeId } from '../../shared/constants';
import type { C2S, GameResult, RoomInfo } from '../../shared/protocol';
import { sfx } from './audio/sfx';
import { Game, type Quality } from './game';
import { Input } from './input/input';
import { LocalTransport, SocketTransport, type Transport } from './net/transport';
import { loadSession, saveSession, saveSettings, settings } from './settings';
import { Hud } from './ui/hud';
import { MAPS } from '../../shared/maps';
import { MAP_IDS, type MapId } from '../../shared/world/types';
import { drawMap } from './ui/mapdraw';
import { WEAPONS } from '../../shared/weapons';

const BEST_KEY = 'dnftu.best.v1';
function bests(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || '{}');
  } catch {
    return {};
  }
}
function saveBest(map: MapId, round: number) {
  const b = bests();
  if ((b[map] ?? 0) >= round) return false;
  b[map] = round;
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(b));
  } catch {
    /* ignore */
  }
  return true;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const FUN_NAMES = ['Bongo', 'Koko', 'Mango', 'Banjo', 'Peaches', 'Ziggy', 'Coco', 'Rambo', 'Nana', 'Pip'];

export class App {
  transport: Transport | null = null;
  game: Game;
  hud: Hud;
  input: Input;
  me = '';
  code = '';
  token = '';
  room: RoomInfo | null = null;
  result: GameResult | null = null;
  debug = new URLSearchParams(location.search).has('debug');
  private inviteCode = '';
  private connecting = false;

  constructor(quality: Quality) {
    const canvas = $<HTMLCanvasElement>('c');
    this.hud = new Hud();
    this.input = new Input(canvas, $('touch'), (on) => document.body.classList.toggle('touch', on));
    this.game = new Game(canvas, quality, this.input, this.hud, () => this.transport);
    this.hud.send = (type, data) => this.transport?.send(type, data);
    this.hud.game = this.game;
    this.bindTitle();
    this.bindLobby();
    this.bindSettings();
    this.bindLifecycle();
    (window as any).__dnftu = {
      app: this,
      game: this.game,
      state: () => this.game.debugState(),
      room: () => this.room,
      result: () => this.result,
      send: <K extends keyof C2S>(t: K, d: C2S[K]) => this.transport?.send(t, d),
    };

    const params = new URLSearchParams(location.search);
    this.inviteCode = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    const saved = loadSession();
    if (saved && (!this.inviteCode || this.inviteCode === saved.code)) {
      this.showTitle();
      void this.resume(saved.code, saved.token);
    } else this.showTitle();
    $('loading').remove();
  }

  // ------------------------------------------------------------------ title

  private bindTitle() {
    const name = $<HTMLInputElement>('in-name');
    name.value = settings.name;
    name.addEventListener('input', () => {
      settings.name = name.value.trim().slice(0, 14);
      saveSettings();
    });
    this.renderBandanas('bandanas');
    this.renderBandanas('bandanas2');
    $('b-solo').addEventListener('click', () => this.playSolo());
    $('b-create').addEventListener('click', () => void this.createRoom());
    $('b-join').addEventListener('click', () => void this.joinRoom($<HTMLInputElement>('in-code').value));
    $<HTMLInputElement>('in-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void this.joinRoom($<HTMLInputElement>('in-code').value);
    });
    $('b-howto').addEventListener('click', () => $('modal-howto').classList.add('show'));
    $('howto-close').addEventListener('click', () => $('modal-howto').classList.remove('show'));
    // first touch anywhere unlocks audio (iOS requirement)
    const unlock = () => sfx.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchend', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }

  private renderBandanas(id: string) {
    const el = $(id);
    el.innerHTML = BANDANAS.map(
      (b, i) => `<button data-b="${i}" title="${b.name}" aria-label="${b.name}" class="${i === settings.bandana ? 'sel' : ''}" style="background:${b.color};background-image:radial-gradient(${b.accent} 2px, transparent 3px);background-size:9px 9px"></button>`,
    ).join('');
    el.onclick = (e) => {
      const b = (e.target as HTMLElement).closest('[data-b]') as HTMLElement | null;
      if (!b) return;
      settings.bandana = Number(b.dataset.b);
      saveSettings();
      document.querySelectorAll('.bandanas button').forEach((x) => x.classList.toggle('sel', Number((x as HTMLElement).dataset.b) === settings.bandana));
      if (this.room) this.transport?.send('profile', { name: this.myName(), bandana: settings.bandana });
    };
  }

  private myName() {
    if (!settings.name) {
      settings.name = FUN_NAMES[Math.floor(Math.random() * FUN_NAMES.length)];
      $<HTMLInputElement>('in-name').value = settings.name;
      saveSettings();
    }
    return settings.name;
  }

  showTitle() {
    this.game.stopMatch();
    $('screen-title').classList.remove('hidden');
    $('screen-lobby').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('touch').classList.add('hidden');
    $('results').classList.remove('show');
    document.body.classList.remove('ingame');
    const ib = $('invite-box');
    if (this.inviteCode) {
      ib.classList.remove('hidden');
      ib.innerHTML = `🎉 You're invited to room <b>${esc(this.inviteCode)}</b>! Pick a name & bandana, then tap <b>Join Room</b>.`;
      $<HTMLInputElement>('in-code').value = this.inviteCode;
      $('b-join').classList.add('big');
    } else ib.classList.add('hidden');
  }

  // ------------------------------------------------------------------ connections

  private wire(t: Transport) {
    t.on('joined', (d) => {
      this.me = d.you;
      this.code = d.code;
      this.token = d.token;
      this.game.me = d.you;
      if (!t.local) saveSession({ code: d.code, token: d.token, at: Date.now() });
    });
    t.on('room', (r) => this.onRoom(r));
    t.on('snap', (s) => {
      if (this.game.active) this.game.onSnap(s);
      if (!t.local && this.token) saveSession({ code: this.code, token: this.token, at: Date.now() });
    });
    t.on('ev', (e) => this.game.active && this.game.onEvents(e));
    t.on('ended', (r) => this.showResults(r));
    t.on('err', (e: any) => {
      if (e.code === 'noroom' || e.code === 'noresume') {
        saveSession(null);
        if (e.code === 'noresume' && !this.room) {
          this.drop();
          return;
        }
        if (!this.room) this.drop();
      }
      this.hud.toast(e.msg, 3500);
      if (/Not enough|closed|full health|down/i.test(e.msg)) sfx.denied();
    });
    t.onStatus((s) => {
      $('net').classList.toggle('show', s === 'reconnecting' && !!this.room);
    });
    t.onReconnect(() => {
      if (this.token && this.code) t.send('resume', { token: this.token, code: this.code });
    });
  }

  private drop() {
    this.transport?.close();
    this.transport = null;
    this.room = null;
    this.showTitle();
  }

  private async online(): Promise<SocketTransport | null> {
    if (this.connecting) return null;
    this.connecting = true;
    this.transport?.close();
    const t = new SocketTransport();
    this.transport = t;
    this.wire(t);
    const ok = await t.waitConnected();
    this.connecting = false;
    if (!ok) {
      this.hud.toast("Can't reach the game server. Check your connection and try again.", 4000);
      t.close();
      this.transport = null;
      return null;
    }
    return t;
  }

  playSolo() {
    sfx.unlock();
    this.transport?.close();
    const t = new LocalTransport(this.debug);
    this.transport = t;
    this.wire(t);
    t.send('create', { name: this.myName(), bandana: settings.bandana });
  }

  async createRoom() {
    sfx.unlock();
    const t = await this.online();
    t?.send('create', { name: this.myName(), bandana: settings.bandana });
  }

  async joinRoom(code: string) {
    sfx.unlock();
    const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (c.length !== 4) {
      this.hud.toast('Enter the 4-letter room code from your friend');
      return;
    }
    const t = await this.online();
    t?.send('join', { code: c, name: this.myName(), bandana: settings.bandana });
  }

  async resume(code: string, token: string) {
    const t = await this.online();
    if (!t) return;
    this.code = code;
    this.token = token;
    t.send('resume', { code, token });
  }

  leave() {
    this.transport?.send('leave', {});
    saveSession(null);
    this.result = null;
    setTimeout(() => this.drop(), 50);
    $('modal-settings').classList.remove('show');
  }

  // ------------------------------------------------------------------ room

  private onRoom(r: RoomInfo) {
    const prevResult = this.room?.result;
    this.room = r;
    if (r.phase === 'lobby') {
      this.result = null;
      this.game.stopMatch();
      $('results').classList.remove('show');
      $('hud').classList.add('hidden');
      $('touch').classList.add('hidden');
      $('screen-title').classList.add('hidden');
      $('screen-lobby').classList.remove('hidden');
      document.body.classList.remove('ingame');
      this.renderLobby();
      return;
    }
    // in game
    $('screen-title').classList.add('hidden');
    $('screen-lobby').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('touch').classList.remove('hidden');
    document.body.classList.add('ingame');
    if (!this.game.active || (prevResult && !r.result)) {
      this.result = null;
      $('results').classList.remove('show');
      this.game.startMatch(r.mode, r.map);
      $('touch-hint').style.display = 'block';
      setTimeout(() => ($('touch-hint').style.display = 'none'), 7000);
    }
    if (r.result) this.showResults(r.result);
    else if (this.result) this.renderResults();
  }

  private bindLobby() {
    $('b-start').addEventListener('click', () => this.transport?.send('start', {}));
    $('b-leave').addEventListener('click', () => this.leave());
    $('b-share').addEventListener('click', () => void this.share());
    $('b-copy').addEventListener('click', () => void this.copyLink());
    $('modes').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-mode]') as HTMLElement | null;
      if (b && this.isHost) this.transport?.send('mode', { mode: b.dataset.mode as ModeId });
    });
    $('maps').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-map]') as HTMLElement | null;
      if (b && this.isHost) this.transport?.send('map', { map: b.dataset.map as MapId });
    });
  }

  get isHost() {
    return !!this.room && this.room.host === this.me;
  }

  inviteUrl() {
    return `${location.origin}/?room=${this.code}`;
  }

  private async share() {
    const url = this.inviteUrl();
    const text = `🐒 Join my zoo squad in Do Not Feed the Undead! Room ${this.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Do Not Feed the Undead', text, url });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    if (document.body.classList.contains('touch')) {
      // SMS fallback (works on http:// too, where the share sheet is unavailable)
      const sep = /iPhone|iPad|iPod/.test(navigator.userAgent) ? '&' : '?';
      location.href = `sms:${sep}body=${encodeURIComponent(`${text} ${url}`)}`;
      return;
    }
    void this.copyLink();
  }

  private async copyLink() {
    const url = this.inviteUrl();
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    this.hud.toast(ok ? '🔗 Invite link copied! Paste it to your friends.' : `Share this link: ${url}`, 4000);
  }

  private renderLobby() {
    const r = this.room!;
    const solo = r.solo;
    $('lobby-label').textContent = solo ? 'PLAY SOLO' : 'ROOM CODE';
    $('room-code').textContent = solo ? '🐒' : r.code;
    document.querySelector('.share')!.classList.toggle('hidden', solo);
    $('invite-url').textContent = solo ? 'Pick a mode and go. Every mode works solo.' : this.inviteUrl();
    const slots = [0, 1, 2, 3].map((i) => {
      const p = r.players[i];
      if (!p) return solo ? '' : '<div class="pl empty">waiting for a chimp…</div>';
      return `<div class="pl"><i style="background:${BANDANAS[p.bandana]?.color}"></i><span>${esc(p.name)}${p.id === this.me ? ' (you)' : ''}${p.id === r.host ? ' 👑' : ''}${p.connected ? '' : ' <small>away</small>'}</span></div>`;
    });
    $('players').innerHTML = slots.join('');
    $('modes').innerHTML = (Object.keys(MODES) as ModeId[])
      .map((m) => `<button class="mode ${r.mode === m ? 'sel' : ''}" data-mode="${m}" ${this.isHost ? '' : 'disabled'}><b>${MODES[m].icon} ${MODES[m].name}</b><span>${MODES[m].blurb}</span></button>`)
      .join('');
    $('mode-note').textContent = this.isHost ? '(you pick)' : '(host picks)';
    this.renderMaps(r.mode, r.map);
    $('b-start').style.display = this.isHost ? '' : 'none';
    $('b-start').textContent = r.mode === 'frenzy' ? `▶ Start: ${MAPS[r.map].name}` : `▶ Start ${MODES[r.mode].name}`;
    if (!this.isHost) {
      $('b-leave').textContent = 'Leave';
    }
    let wait = document.getElementById('wait-host');
    if (!this.isHost) {
      if (!wait) {
        wait = document.createElement('div');
        wait.id = 'wait-host';
        wait.className = 'hint';
        $('b-start').parentElement!.before(wait);
      }
      wait.textContent = 'Waiting for the host to start…';
    } else wait?.remove();
  }

  private previews = new Map<MapId, string>();
  private preview(m: MapId) {
    let url = this.previews.get(m);
    if (!url) {
      const c = document.createElement('canvas');
      c.width = c.height = 240;
      drawMap(c.getContext('2d')!, MAPS[m], 'survival', { size: 240, zones: true, labels: true });
      url = c.toDataURL();
      this.previews.set(m, url);
    }
    return url;
  }

  private renderMaps(mode: ModeId, map: MapId) {
    const box = $('map-pick');
    box.style.display = mode === 'frenzy' ? '' : 'none';
    if (mode !== 'frenzy') return;
    const best = bests();
    $('maps').innerHTML = MAP_IDS.map((m) => {
      const d = MAPS[m];
      return `<button class="mapc ${m === map ? 'sel' : ''}" data-map="${m}" ${this.isHost ? '' : 'disabled'}><img alt="" src="${this.preview(m)}"/><b>${esc(d.name)}</b><span>${esc(d.tagline)}</span><em>${best[m] ? `🏆 Your best: round ${best[m]}` : 'Not played yet'}</em></button>`;
    }).join('');
    const d = MAPS[map];
    $('map-info').innerHTML = `<p>${esc(d.blurb)}</p><ul>${d.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><p class="hint">🔍 Secret: “${esc(d.secret.name)}”. Look for the clue somewhere on the map.</p>`;
  }

  // ------------------------------------------------------------------ results

  private showResults(r: GameResult) {
    const first = !this.result;
    this.result = r;
    this.input.releaseLock();
    this.hud.closeShop();
    if (first) (r.win ? sfx.win() : sfx.lose());
    if (first && r.map && r.round) this.newBest = saveBest(r.map, r.round);
    this.renderResults();
    $('results').classList.add('show');
  }

  private newBest = false;
  private renderResults() {
    const r = this.result!;
    const sheet = document.querySelector('#results .sheet')!;
    sheet.classList.toggle('lose', !r.win);
    $('r-title').textContent = r.title;
    const mapLine = r.map && r.mode === 'frenzy' ? `<div class="r-map"><img alt="" src="${this.preview(r.map)}"/><div><b>${esc(MAPS[r.map].name)}</b><span>${this.newBest ? '🏆 Your new personal best!' : bests()[r.map] ? `Your best here: round ${bests()[r.map]}` : ''}</span></div></div>` : '';
    $('r-lines').innerHTML = mapLine + r.lines.map((l) => `<div>${esc(l)}</div>`).join('');
    $('r-record').textContent = r.record ? `${r.record.isBest ? '🏆 NEW RECORD! ' : ''}${r.record.label}: ${r.record.value}` : '';
    const showEsc = r.stats.some((s) => s.escaped !== undefined);
    const ext = r.stats.some((s) => s.earned !== undefined);
    const stats = $('r-stats');
    stats.classList.toggle('ext', ext);
    stats.innerHTML =
      `<span class="h">CHIMP</span><span class="h">ELIMS</span>${ext ? '<span class="h">ASSISTS</span>' : ''}<span class="h">REVIVES</span><span class="h">${showEsc ? 'TRAM' : 'DOWNS'}</span>${ext ? '<span class="h">EARNED</span><span class="h">HEALED</span><span class="h">FAVOURITE</span>' : ''}` +
      r.stats
        .map(
          (s) =>
            `<span class="nm"><i style="background:${BANDANAS[s.bandana]?.color}"></i>${esc(s.name)}</span><span>${s.kills}</span>${ext ? `<span>${s.assists ?? 0}</span>` : ''}<span>${s.revives}</span><span>${showEsc ? (s.escaped ? '✅' : '❌') : s.downs}</span>` +
            (ext ? `<span>${s.earned ?? 0}🍌</span><span>${s.healed ?? 0}</span><span>${s.fav && s.fav in WEAPONS ? `${WEAPONS[s.fav as keyof typeof WEAPONS].icon} ${esc(WEAPONS[s.fav as keyof typeof WEAPONS].short)}` : '-'}</span>` : ''),
        )
        .join('');
    const host = this.isHost;
    const mode = this.room?.mode ?? r.mode;
    $('r-btns').innerHTML = host
      ? `<button class="big" id="r-replay">🔁 Replay ${esc(MODES[mode].name)}</button><button class="ghost" id="r-lobby">🏠 Lobby</button><button class="ghost" id="r-leave">Leave</button>`
      : `<div class="hint" style="flex:2">Waiting for the host to replay or switch modes…</div><button class="ghost" id="r-leave">Leave</button>`;
    $('r-modes-lbl').style.display = host ? '' : 'none';
    const curMap = this.room?.map ?? r.map ?? 'promenade';
    $('r-modes').innerHTML = host
      ? (mode === 'frenzy'
          ? MAP_IDS.filter((m) => m !== curMap)
              .map((m) => `<button class="mode" data-map="${m}"><b>🗺️ Feeding Frenzy: ${esc(MAPS[m].name)}</b><span>${esc(MAPS[m].tagline)}</span></button>`)
              .join('')
          : '') +
        (Object.keys(MODES) as ModeId[])
          .filter((m) => m !== mode)
          .map((m) => `<button class="mode" data-mode="${m}"><b>${MODES[m].icon} Play ${MODES[m].name}</b><span>${MODES[m].blurb}</span></button>`)
          .join('')
      : '';
    $('r-modes-lbl').textContent = mode === 'frenzy' ? 'OR SWITCH MAP / MODE' : 'OR SWITCH MODE';
    document.getElementById('r-replay')?.addEventListener('click', () => this.transport?.send('replay', {}));
    document.getElementById('r-lobby')?.addEventListener('click', () => this.transport?.send('lobby', {}));
    document.getElementById('r-leave')?.addEventListener('click', () => this.leave());
    $('r-modes').onclick = (e) => {
      const b = (e.target as HTMLElement).closest('[data-mode],[data-map]') as HTMLElement | null;
      if (!b) return;
      if (b.dataset.map) this.transport?.send('map', { map: b.dataset.map as MapId });
      else this.transport?.send('mode', { mode: b.dataset.mode as ModeId });
      this.transport?.send('replay', {});
    };
  }

  // ------------------------------------------------------------------ settings

  private bindSettings() {
    const open = () => {
      this.input.releaseLock();
      sync();
      $('modal-settings').classList.add('show');
      $('s-quit').style.display = this.room ? '' : 'none';
    };
    const sens = $<HTMLInputElement>('s-sens');
    const sync = () => {
      sens.value = String(settings.sensitivity);
      $('s-sens-v').textContent = settings.sensitivity.toFixed(2);
      $<HTMLInputElement>('s-auto').checked = settings.autoFire;
      $<HTMLInputElement>('s-assist').checked = settings.aimAssist;
      $<HTMLInputElement>('s-invert').checked = settings.invertY;
      $<HTMLInputElement>('s-mute').checked = settings.muted;
      $<HTMLInputElement>('s-fps').checked = settings.showFps;
      $<HTMLSelectElement>('s-quality').value = settings.quality;
      const canFs = !!(document.documentElement.requestFullscreen || (document.documentElement as any).webkitRequestFullscreen);
      $('s-fullscreen').style.display = canFs ? '' : 'none';
      $('s-hint').textContent = canFs ? '' : 'Tip: on iPhone, tap Share → "Add to Home Screen" to play full screen.';
    };
    $('btn-settings').addEventListener('click', open);
    $('b-settings2').addEventListener('click', open);
    $('settings-close').addEventListener('click', () => $('modal-settings').classList.remove('show'));
    sens.addEventListener('input', () => {
      settings.sensitivity = Number(sens.value);
      $('s-sens-v').textContent = settings.sensitivity.toFixed(2);
      saveSettings();
    });
    const bindCheck = (id: string, key: 'autoFire' | 'aimAssist' | 'invertY' | 'showFps') =>
      $<HTMLInputElement>(id).addEventListener('change', (e) => {
        settings[key] = (e.target as HTMLInputElement).checked;
        saveSettings();
      });
    bindCheck('s-auto', 'autoFire');
    bindCheck('s-assist', 'aimAssist');
    bindCheck('s-invert', 'invertY');
    bindCheck('s-fps', 'showFps');
    $<HTMLInputElement>('s-mute').addEventListener('change', (e) => {
      sfx.unlock();
      sfx.setMuted((e.target as HTMLInputElement).checked);
      this.hud.syncMute();
    });
    $<HTMLSelectElement>('s-quality').addEventListener('change', (e) => {
      settings.quality = (e.target as HTMLSelectElement).value as any;
      saveSettings();
      this.hud.toast('Graphics setting saved: it applies the next time the game loads.', 3500);
    });
    $('s-fullscreen').addEventListener('click', () => {
      const d = document.documentElement as any;
      if (document.fullscreenElement) void document.exitFullscreen();
      else (d.requestFullscreen || d.webkitRequestFullscreen)?.call(d, { navigationUI: 'hide' });
      try {
        (screen.orientation as any)?.lock?.('landscape').catch(() => {});
      } catch {
        /* not supported */
      }
    });
    $('s-quit').addEventListener('click', () => this.leave());
  }

  // ------------------------------------------------------------------ lifecycle

  private bindLifecycle() {
    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      this.transport?.setHidden(hidden);
      if (!hidden) {
        sfx.unlock();
        if (this.token && this.code && this.transport && !this.transport.local && !(this.transport as SocketTransport).connected) {
          // back from another app: the socket reconnects and onReconnect resumes the seat
        }
      } else this.input.reset();
    });
    window.addEventListener('pagehide', () => this.transport?.setHidden(true));
    const orient = () => document.body.classList.toggle('portrait', window.innerHeight > window.innerWidth);
    orient();
    window.addEventListener('resize', orient);
    $('rotate-hint').classList.add('on');
    // the hint is advisory: fade it out by itself after a few seconds in-game
    let hintT = 0;
    const hintTimer = setInterval(() => {
      if (document.body.classList.contains('ingame') && document.body.classList.contains('portrait') && ++hintT > 6) {
        $('rotate-hint').classList.remove('on');
        clearInterval(hintTimer);
      }
    }, 1000);
    $('rotate-ok').addEventListener('click', () => $('rotate-hint').classList.remove('on'));
  }
}
