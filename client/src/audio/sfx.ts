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

  // ---- weapons
  fire(w: string, level: number) {
    if (!this.ok('fire', 0.04)) return;
    if (w === 'blaster') {
      this.tone('square', 520 + level * 40, 140, 0.09, 0.18);
      this.noise(0.06, 0.12, 2500, 2);
    } else if (w === 'rang') {
      this.tone('sawtooth', 300, 900, 0.18, 0.08);
      this.noise(0.25, 0.08, 1200, 4);
    } else {
      this.tone('sine', 180, 90, 0.16, 0.3);
      this.noise(0.08, 0.15, 600, 1);
    }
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
  cue(kind: 'penguin' | 'flamingo' | 'rhino' | 'elephant' | 'king', dist: number, pan: number) {
    if (dist > 40 || !this.ok(`cue-${kind}`, 0.25)) return;
    const v = Math.max(0.03, 0.3 * (1 - dist / 40));
    if (kind === 'penguin') this.tone('square', 1400, 2200, 0.12, v * 0.5, 0, pan);
    else if (kind === 'king') {
      this.tone('square', 700, 1400, 0.3, v * 0.6, 0, pan);
    } else if (kind === 'flamingo') this.noise(0.5, v * 0.6, 4000, 2, 0, 'highpass', pan);
    else if (kind === 'rhino') {
      this.noise(0.15, v, 300, 1, 0, 'lowpass', pan);
      this.noise(0.15, v, 300, 1, 0.3, 'lowpass', pan);
      this.noise(0.15, v, 300, 1, 0.6, 'lowpass', pan);
    } else {
      this.tone('sawtooth', 300, 700, 0.5, v, 0, pan);
      this.tone('sawtooth', 700, 400, 0.6, v, 0.5, pan);
    }
  }
}

export const sfx = new Sfx();
