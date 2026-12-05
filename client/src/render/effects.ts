// Cheap pooled particle system (one draw call) for banana splats, dust, sparks and goo.
import * as THREE from 'three';

export class Particles {
  points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private max: number;
  private next = 0;

  constructor(max = 500) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.8)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    const mat = new THREE.PointsMaterial({
      size: 0.28,
      vertexColors: true,
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
  }

  burst(x: number, y: number, z: number, color: THREE.ColorRepresentation, n: number, speed = 4, up = 3) {
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.vel[i * 3] = Math.cos(a) * s;
      this.vel[i * 3 + 1] = up * (0.4 + Math.random());
      this.vel[i * 3 + 2] = Math.sin(a) * s;
      const v = 0.8 + Math.random() * 0.4;
      this.col[i * 3] = c.r * v;
      this.col[i * 3 + 1] = c.g * v;
      this.col[i * 3 + 2] = c.b * v;
      this.life[i] = 0.5 + Math.random() * 0.5;
    }
  }

  update(dt: number) {
    const p = this.pos,
      v = this.vel,
      l = this.life;
    for (let i = 0; i < this.max; i++) {
      if (l[i] <= 0) continue;
      l[i] -= dt;
      if (l[i] <= 0) {
        p[i * 3 + 1] = -999;
        continue;
      }
      v[i * 3 + 1] -= 12 * dt;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] = Math.max(0.03, p[i * 3 + 1] + v[i * 3 + 1] * dt);
      p[i * 3 + 2] += v[i * 3 + 2] * dt;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Floating damage numbers / callouts projected from world space into the DOM. */
export class FloatTexts {
  private pool: { el: HTMLDivElement; pos: THREE.Vector3; t: number; dur: number }[] = [];
  private v = new THREE.Vector3();
  constructor(private parent: HTMLElement, n = 18) {
    for (let i = 0; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'float-text';
      el.style.display = 'none';
      parent.appendChild(el);
      this.pool.push({ el, pos: new THREE.Vector3(), t: 0, dur: 0 });
    }
  }
  spawn(text: string, x: number, y: number, z: number, cls = '', dur = 0.8) {
    let best = this.pool[0];
    for (const p of this.pool) if (p.t <= 0 || p.t < best.t) best = p;
    best.el.textContent = text;
    best.el.className = `float-text ${cls}`;
    best.pos.set(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4);
    best.t = dur;
    best.dur = dur;
    best.el.style.display = 'block';
  }
  update(dt: number, cam: THREE.Camera, w: number, h: number) {
    for (const p of this.pool) {
      if (p.t <= 0) continue;
      p.t -= dt;
      if (p.t <= 0) {
        p.el.style.display = 'none';
        continue;
      }
      p.pos.y += dt * 1.2;
      this.v.copy(p.pos).project(cam);
      if (this.v.z > 1) {
        p.el.style.display = 'none';
        continue;
      }
      p.el.style.display = 'block';
      const k = p.t / p.dur;
      p.el.style.transform = `translate(${((this.v.x + 1) / 2) * w}px, ${((1 - this.v.y) / 2) * h}px) translate(-50%,-50%) scale(${0.8 + (1 - k) * 0.4})`;
      p.el.style.opacity = String(Math.min(1, k * 2));
    }
  }
}
