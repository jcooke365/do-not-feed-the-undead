// Tiny WebAudio synth: every sound is generated in code (no audio files).
// iOS needs the AudioContext to be created/resumed inside a user gesture, see unlock().
import { settings, saveSettings } from '../settings';

type Ctx = AudioContext;

class Sfx {
  ctx: Ctx | null = null;
  master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private last = new Map<string, number>();

  unlock() {
    try {
      if (!this.ctx) {
        const AC = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext | undefined;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = settings.muted ? 0 : 0.55;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 0.5;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        // play a silent blip to fully unlock on iOS
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        g.gain.value = 0;
        o.connect(g).connect(this.master);
        o.start();
        o.stop(this.ctx.currentTime + 0.01);
      }
      if (this.ctx.state !== 'running') void this.ctx.resume();
    } catch {
      /* audio unsupported */
    }
  }

  get muted() {
    return settings.muted;
  }
  setMuted(m: boolean) {
    settings.muted = m;
    saveSettings();
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  private ok(name: string, minGap = 0.03) {
    if (!this.ctx || !this.master || settings.muted || this.ctx.state !== 'running') return false;
    const t = this.ctx.currentTime;
    if ((this.last.get(name) ?? -1) > t - minGap) return false;
    this.last.set(name, t);
    return true;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0, pan = 0) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      node = p;
    }
    o.connect(g);
    node.connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, q = 1, delay = 0, type: BiquadFilterType = 'bandpass', pan = 0) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g);
    let node: AudioNode = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      node = p;
    }
    node.connect(this.master!);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  // ---- weapons: every fruit weapon has its own voice
  fire(w: string, ripe = false) {
    if (!this.ok(`fire-${w}`, w === 'belt' || w === 'smoothie' ? 0.05 : 0.04)) return;
    const up = ripe ? 1.15 : 1;
    switch (w) {
      case 'blaster':
        this.tone('square', 520 * up, 140, 0.09, 0.18);
        this.noise(0.06, 0.12, 2500, 2);
        break;
      case 'rang':
        this.tone('sawtooth', 300, 900, 0.18, 0.08);
        this.noise(0.25, 0.08, 1200, 4);
        break;
      case 'popper':
        this.tone('sine', 180, 90, 0.16, 0.3); // hollow "thoonk"
        this.noise(0.08, 0.15, 600, 1);
        break;
      case 'twin':
        this.tone('square', 760 * up, 260, 0.06, 0.13);
        this.noise(0.04, 0.1, 3200, 2);
        break;
      case 'breaker':
        this.noise(0.28, 0.42, 700, 0.6, 0, 'lowpass'); // big wet blast
        this.tone('sine', 120, 45, 0.25, 0.32);
        if (ripe) this.tone('sine', 60, 30, 0.5, 0.3, 0.08);
        break;
      case 'cavendish':
        for (let i = 0; i < 3; i++) {
          this.tone('square', 980 * up, 300, 0.05, 0.12, i * 0.07);
          this.noise(0.04, 0.1, 4200, 3, i * 0.07);
        }
        break;
      case 'pike':
        this.noise(0.3, 0.25, 900, 2, 0, 'bandpass');
        this.tone('sawtooth', 220, 1200, 0.12, 0.12);
        this.tone('triangle', 90, 60, 0.3, 0.2, 0.02);
        break;
      case 'belt':
        this.tone('square', 300 * up, 180, 0.04, 0.09);
        this.noise(0.03, 0.08, 2000, 1.5);
        break;
      case 'frost':
        this.tone('triangle', 1800, 600, 0.2, 0.12);
        this.tone('sine', 2600, 2400, 0.25, 0.05, 0.03);
        this.noise(0.15, 0.08, 6000, 4, 0, 'highpass');
        break;
      case 'static':
        this.noise(0.12, 0.2, 5000, 0.8, 0, 'highpass');
        this.tone('sawtooth', 70, 140, 0.12, 0.12);
        this.tone('square', 1400, 300, 0.06, 0.06, 0.02);
        break;
      case 'toffee':
        this.tone('sine', 260, 120, 0.14, 0.22); // gloopy pop
        this.tone('sine', 520, 300, 0.07, 0.08, 0.05);
        break;
      case 'smoothie':
        this.noise(0.1, 0.12, 900, 1.5, 0, 'bandpass'); // blender whirr + spray
        this.tone('sawtooth', 160, 170, 0.1, 0.04);
        break;
      case 'lunar':
        this.tone('sine', 220, 880, 0.5, 0.18);
        this.tone('triangle', 330, 1320, 0.5, 0.1, 0.05);
        this.noise(0.4, 0.06, 3000, 6);
        break;
      default:
        this.tone('square', 520, 140, 0.09, 0.15);
    }
  }
  spinUp() {
    if (!this.ok('spin', 0.4)) return;
    this.tone('sawtooth', 60, 300, 0.5, 0.08);
  }
  overheat() {
    if (!this.ok('overheat', 0.5)) return;
    this.noise(0.6, 0.2, 2500, 1, 0, 'highpass');
    this.tone('square', 900, 400, 0.4, 0.07);
  }
  chargeTick(k: number) {
    if (!this.ok('charge', 0.12)) return;
    this.tone('sine', 300 + k * 700, 320 + k * 700, 0.08, 0.05);
  }
  click() {
    if (!this.ok('click', 0.15)) return;
    this.tone('square', 1200, 1100, 0.02, 0.06);
  }
  zap(dist: number) {
    if (!this.ok('zap', 0.06)) return;
    const v = Math.max(0.04, 0.22 - dist / 80);
    this.noise(0.12, v, 4500, 1, 0, 'highpass');
  }
  freeze() {
    if (!this.ok('freeze', 0.1)) return;
    this.tone('triangle', 2400, 1600, 0.25, 0.08);
  }
  shatter() {
    if (!this.ok('shatter', 0.08)) return;
    this.noise(0.35, 0.3, 5000, 0.7, 0, 'highpass');
    this.tone('triangle', 3000, 900, 0.3, 0.08);
  }
  splash() {
    if (!this.ok('splash', 0.1)) return;
    this.noise(0.25, 0.15, 1200, 0.8, 0, 'lowpass');
  }
  // ---- round + economy
  roundStart(kind: string) {
    if (!this.ok('round', 1)) return;
    // zoo-keeper hand bell + a tom drum; elites add a brass stab, bosses a low horn
    for (let i = 0; i < 3; i++) {
      this.tone('triangle', 1568, 1540, 0.35, 0.12, i * 0.18);
      this.tone('sine', 2350, 2300, 0.25, 0.05, i * 0.18);
    }
    this.tone('sine', 110, 55, 0.4, 0.35, 0.6);
    this.noise(0.2, 0.25, 160, 0.8, 0.6, 'lowpass');
    this.tone('sine', 98, 50, 0.4, 0.3, 0.85);
    if (kind === 'elite') [392, 466, 587].forEach((f) => this.tone('sawtooth', f, f, 0.6, 0.06, 1.0));
    if (kind === 'boss') {
      this.tone('sawtooth', 73, 70, 1.6, 0.14, 1.0);
      this.tone('sawtooth', 110, 104, 1.6, 0.1, 1.0);
    }
  }
  roundEnd() {
    if (!this.ok('roundEnd', 1)) return;
    [784, 659, 523].forEach((f, i) => this.tone('triangle', f, f, 0.3, 0.1, i * 0.15));
  }
  chip() {
    if (!this.ok('chip', 0.08)) return;
    this.tone('square', 660, 660, 0.05, 0.08);
    this.noise(0.08, 0.1, 900, 2, 0.02);
  }
  gateOpen() {
    if (!this.ok('gate', 0.5)) return;
    this.noise(0.6, 0.25, 300, 0.8, 0, 'lowpass');
    this.tone('sawtooth', 90, 60, 0.6, 0.12);
    [523, 784].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.1, 0.4 + i * 0.1));
  }
  crateRoll() {
    if (!this.ok('crate', 0.5)) return;
    for (let i = 0; i < 14; i++) this.tone('triangle', 500 + ((i * 7) % 5) * 120, 500 + ((i * 7) % 5) * 120, 0.08, 0.07, i * 0.17);
  }
  crateReveal() {
    if (!this.ok('reveal', 0.5)) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone('square', f, f, 0.12, 0.08, i * 0.05));
  }
  press() {
    if (!this.ok('press', 1)) return;
    this.noise(1.2, 0.18, 200, 0.6, 0, 'lowpass');
    this.tone('sawtooth', 50, 120, 1.2, 0.12);
    [659, 880, 1175].forEach((f, i) => this.tone('triangle', f, f, 0.3, 0.12, 1.2 + i * 0.12));
  }
  perk() {
    if (!this.ok('perk', 0.5)) return;
    this.tone('sine', 300, 600, 0.15, 0.15);
    this.noise(0.2, 0.1, 3000, 2, 0.1); // fizzy soda
    [880, 1109].forEach((f, i) => this.tone('triangle', f, f, 0.15, 0.1, 0.3 + i * 0.1));
  }
  emerge(dist: number, pan: number) {
    if (dist > 30 || !this.ok('emerge', 0.25)) return;
    const v = Math.max(0.03, 0.18 * (1 - dist / 30));
    this.noise(0.4, v, 250, 0.6, 0, 'lowpass', pan);
    this.tone('sawtooth', 80, 60, 0.3, v * 0.5, 0.05, pan);
  }
  peel() {
    if (!this.ok('peel', 0.2)) return;
    this.noise(0.18, 0.12, 3000, 3, 0, 'highpass');
    this.tone('triangle', 900, 1800, 0.12, 0.05, 0.05);
  }
  load() {
    if (!this.ok('load', 0.1)) return;
    this.tone('square', 220, 300, 0.05, 0.1);
    this.tone('square', 330, 440, 0.05, 0.1, 0.06);
  }
  swap() {
    if (!this.ok('swap', 0.1)) return;
    this.tone('triangle', 400, 600, 0.06, 0.1);
  }
  hit(weak: boolean) {
    if (!this.ok('hit', 0.03)) return;
    this.tone('square', weak ? 1300 : 950, weak ? 1600 : 1100, 0.05, 0.12);
    this.noise(0.05, 0.1, 1800, 3);
  }
  kill() {
    if (!this.ok('kill', 0.05)) return;
    this.noise(0.25, 0.25, 500, 0.8, 0, 'lowpass');
    this.tone('sine', 300, 60, 0.25, 0.25);
    this.tone('triangle', 1200, 1600, 0.08, 0.08, 0.03);
  }
  hurt(pan = 0) {
    if (!this.ok('hurt', 0.12)) return;
    this.tone('sawtooth', 220, 90, 0.2, 0.18, 0, pan);
    this.noise(0.15, 0.15, 400, 1, 0, 'lowpass', pan);
  }
  coin() {
    if (!this.ok('coin', 0.08)) return;
    this.tone('square', 988, 988, 0.06, 0.07);
    this.tone('square', 1319, 1319, 0.12, 0.07, 0.06);
  }
  buy() {
    if (!this.ok('buy', 0.1)) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.12, i * 0.06));
  }
  denied() {
    if (!this.ok('denied', 0.2)) return;
    this.tone('square', 180, 140, 0.18, 0.12);
  }
  jump() {
    if (!this.ok('jump', 0.2)) return;
    this.tone('sine', 300, 600, 0.12, 0.08);
  }
  wave() {
    if (!this.ok('wave', 0.5)) return;
    this.tone('sawtooth', 220, 220, 0.5, 0.12);
    this.tone('sawtooth', 330, 330, 0.5, 0.1, 0.05);
    this.tone('sawtooth', 165, 165, 0.7, 0.12, 0.45);
  }
  win() {
    if (!this.ok('win', 0.5)) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone('triangle', f, f, 0.25, 0.15, i * 0.12));
  }
  lose() {
    if (!this.ctx || settings.muted) return;
    [392, 349, 311, 262].forEach((f, i) => this.tone('sawtooth', f, f * 0.98, 0.35, 0.1, i * 0.25));
  }
  down() {
    if (!this.ok('down', 0.5)) return;
    this.tone('sine', 500, 120, 0.6, 0.2);
  }
  revive() {
    if (!this.ok('revive', 0.3)) return;
    [392, 523, 659].forEach((f, i) => this.tone('sine', f, f, 0.15, 0.15, i * 0.08));
  }
  boom(dist: number) {
    if (!this.ok('boom', 0.15)) return;
    const v = Math.max(0.05, 0.5 - dist / 60);
    this.noise(0.6, v, 120, 0.7, 0, 'lowpass');
    this.tone('sine', 90, 35, 0.5, v);
  }
  gen() {
    if (!this.ok('gen', 0.5)) return;
    this.tone('sawtooth', 60, 240, 1.2, 0.15);
    this.tone('square', 880, 880, 0.15, 0.08, 1.1);
  }
  pickup() {
    if (!this.ok('pickup', 0.2)) return;
    this.tone('triangle', 660, 990, 0.15, 0.12);
  }
  horn() {
    if (!this.ok('horn', 1)) return;
    this.tone('square', 311, 311, 0.6, 0.1);
    this.tone('square', 392, 392, 0.6, 0.08);
    this.tone('square', 311, 311, 0.8, 0.1, 0.7);
    this.tone('square', 392, 392, 0.8, 0.08, 0.7);
  }
  // ---- enemy telegraph cues (learn the attacks by ear)
  cue(kind: string, dist: number, pan: number) {
    const far = kind === 'boss' || kind === 'elite' || kind === 'trumpet' || kind === 'howl' || kind === 'summon' ? 90 : 40;
    if (dist > far || !this.ok(`cue-${kind}`, 0.25)) return;
    const v = Math.max(0.03, 0.3 * (1 - dist / far));
    switch (kind) {
      case 'penguin':
        this.tone('square', 1400, 2200, 0.12, v * 0.5, 0, pan);
        break;
      case 'king':
      case 'summon':
        this.tone('square', 700, 1400, 0.3, v * 0.6, 0, pan);
        this.tone('square', 700, 1400, 0.3, v * 0.6, 0.35, pan);
        break;
      case 'flamingo':
        this.noise(0.5, v * 0.6, 4000, 2, 0, 'highpass', pan);
        break;
      case 'rhino':
      case 'scrape':
        for (let i = 0; i < 3; i++) this.noise(0.15, v, 300, 1, i * 0.3, 'lowpass', pan);
        break;
      case 'laugh': // hyena cackle
        for (let i = 0; i < 6; i++) this.tone('square', 900 + (i % 2) * 300, 700 + (i % 2) * 300, 0.07, v * 0.5, i * 0.09, pan);
        break;
      case 'howl': // rising howl: interrupt it!
        this.tone('sawtooth', 200, 520, 1.6, v, 0, pan);
        this.tone('sawtooth', 300, 780, 1.6, v * 0.5, 0.1, pan);
        break;
      case 'rally':
        this.tone('sawtooth', 150, 400, 1.2, v, 0, pan);
        this.noise(1.2, v * 0.4, 600, 1, 0, 'bandpass', pan);
        break;
      case 'hiss': // python before a lunge
        this.noise(0.8, v, 5500, 1.5, 0, 'highpass', pan);
        break;
      case 'rattle':
        for (let i = 0; i < 8; i++) this.noise(0.04, v * 0.8, 3500, 3, i * 0.05, 'bandpass', pan);
        break;
      case 'bark': // walrus before a slide
        this.tone('sawtooth', 140, 90, 0.22, v, 0, pan);
        this.tone('sawtooth', 150, 95, 0.22, v, 0.3, pan);
        break;
      case 'tusks':
        this.tone('square', 220, 110, 0.3, v, 0, pan);
        this.noise(0.3, v, 900, 1, 0.1, 'lowpass', pan);
        break;
      case 'dive':
        this.noise(0.6, v, 700, 0.6, 0, 'lowpass', pan);
        break;
      case 'trumpet':
      case 'elephant':
      case 'rear':
        this.tone('sawtooth', 300, 700, 0.5, v, 0, pan);
        this.tone('sawtooth', 700, 400, 0.6, v, 0.5, pan);
        break;
      case 'sweep':
        this.noise(0.5, v, 500, 1, 0, 'bandpass', pan);
        break;
      case 'boss':
        this.tone('sawtooth', 55, 52, 2.2, v * 1.2, 0, 0);
        this.tone('sawtooth', 82, 78, 2.2, v, 0, 0);
        this.noise(2, v * 0.5, 120, 0.5, 0, 'lowpass');
        break;
      case 'elite':
        [330, 392, 494].forEach((f, i) => this.tone('sawtooth', f, f, 0.5, v * 0.6, i * 0.12));
        break;
      default:
        this.tone('square', 600, 900, 0.12, v * 0.5, 0, pan);
    }
  }
}

export const sfx = new Sfx();
