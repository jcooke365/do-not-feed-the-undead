// Phone + desktop controls.
// Touch: left-thumb floating stick, right-side swipe to look, and the FIRE button keeps steering the
// camera while held (drag from fire to track a circling rhino with two thumbs).
// Desktop: pointer-lock mouse look + WASD.
import { settings } from '../settings';

type Role = 'stick' | 'look' | 'fire' | 'btn' | 'use';

export class Input {
  moveX = 0; // strafe -1..1
  moveY = 0; // forward -1..1
  lookDX = 0; // accumulated radians since last consume
  lookDY = 0;
  lastLookPx = 0;
  fireHeld = false;
  touchFire = false;
  mouseFire = false;
  jump = false;
  reload = false;
  swapNext = false;
  selectWeapon = -1;
  shop = false;
  use = false;
  useHeld = false;
  private touchUse = false;
  private keyUse = false;
  touchMode = false;
  enabled = false;
  private keys = new Set<string>();
  private roles = new Map<number, { role: Role; x: number; y: number; sx: number; sy: number }>();
  private stickBase: HTMLElement;
  private stickKnob: HTMLElement;
  private locked = false;

  constructor(private canvas: HTMLCanvasElement, private touchLayer: HTMLElement, private onTouchMode: (on: boolean) => void) {
    this.stickBase = touchLayer.querySelector('#stick-base') as HTMLElement;
    this.stickKnob = touchLayer.querySelector('#stick-knob') as HTMLElement;
    this.touchMode = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    onTouchMode(this.touchMode);
    this.bindTouch();
    this.bindDesktop();
  }

  /** Radians per pixel for touch swipes. */
  private get touchSens() {
    return 0.0055 * settings.sensitivity;
  }

  private addLook(dxPx: number, dyPx: number, sens: number) {
    this.lookDX += dxPx * sens;
    this.lookDY += dyPx * sens * (settings.invertY ? -1 : 1);
    this.lastLookPx += Math.abs(dxPx) + Math.abs(dyPx);
  }

  private bindTouch() {
    const L = this.touchLayer;
    const down = (id: number, x: number, y: number, target: EventTarget | null) => {
      if (!this.enabled) return;
      if (!this.touchMode) {
        this.touchMode = true;
        this.onTouchMode(true);
      }
      const el = (target as HTMLElement | null)?.closest?.('[data-btn]') as HTMLElement | null;
      if (el) {
        const b = el.dataset.btn!;
        el.classList.add('pressed');
        if (b === 'fire') {
          this.touchFire = true;
          this.roles.set(id, { role: 'fire', x, y, sx: x, sy: y });
        } else {
          if (b === 'jump') this.jump = true;
          else if (b === 'reload') this.reload = true;
          else if (b === 'swap') this.swapNext = true;
          else if (b === 'shop') this.shop = true;
          else if (b === 'use') {
            this.use = true;
            this.touchUse = true;
          }
          this.roles.set(id, { role: b === 'use' ? 'use' : 'btn', x, y, sx: x, sy: y });
          setTimeout(() => el.classList.remove('pressed'), 120);
        }
        return;
      }
      if (x < window.innerWidth * 0.42) {
        this.roles.set(id, { role: 'stick', x, y, sx: x, sy: y });
        this.stickBase.style.display = 'block';
        this.stickBase.style.transform = `translate(${x}px, ${y}px)`;
        this.stickKnob.style.transform = 'translate(-50%,-50%)';
      } else {
        this.roles.set(id, { role: 'look', x, y, sx: x, sy: y });
      }
    };
    const move = (id: number, x: number, y: number) => {
      const r = this.roles.get(id);
      if (!r) return;
      if (r.role === 'look' || r.role === 'fire') {
        this.addLook(x - r.x, y - r.y, this.touchSens);
      } else if (r.role === 'stick') {
        const R = 56;
        let dx = x - r.sx,
          dy = y - r.sy;
        const d = Math.hypot(dx, dy);
        if (d > R) {
          // drag the base along so the thumb never "loses" the stick
          r.sx += (dx / d) * (d - R);
          r.sy += (dy / d) * (d - R);
          dx = x - r.sx;
          dy = y - r.sy;
          this.stickBase.style.transform = `translate(${r.sx}px, ${r.sy}px)`;
        }
        this.moveX = dx / R;
        this.moveY = -dy / R;
        const dz = Math.hypot(this.moveX, this.moveY);
        if (dz < 0.12) {
          this.moveX = this.moveY = 0;
        }
        this.stickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      }
      r.x = x;
      r.y = y;
    };
    const up = (id: number) => {
      const r = this.roles.get(id);
      if (!r) return;
      this.roles.delete(id);
      if (r.role === 'stick') {
        this.moveX = this.moveY = 0;
        this.stickBase.style.display = 'none';
      } else if (r.role === 'use') {
        if (![...this.roles.values()].some((q) => q.role === 'use')) this.touchUse = false;
        L.querySelector('[data-btn="use"]')?.classList.remove('pressed');
      } else if (r.role === 'fire') {
        if (![...this.roles.values()].some((q) => q.role === 'fire')) this.touchFire = false;
        L.querySelector('[data-btn="fire"]')?.classList.remove('pressed');
      }
    };

    if (window.PointerEvent) {
      L.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse') return;
        e.preventDefault();
        try {
          L.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        down(e.pointerId, e.clientX, e.clientY, e.target);
      });
      L.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse') return;
        e.preventDefault();
        move(e.pointerId, e.clientX, e.clientY);
      });
      const end = (e: PointerEvent) => {
        if (e.pointerType === 'mouse') return;
        up(e.pointerId);
      };
      L.addEventListener('pointerup', end);
      L.addEventListener('pointercancel', end);
      L.addEventListener('lostpointercapture', end);
    } else {
      // very old browsers: Touch Events
      L.addEventListener('touchstart', (e) => {
        e.preventDefault();
        for (const t of Array.from(e.changedTouches)) down(t.identifier, t.clientX, t.clientY, t.target);
      }, { passive: false });
      L.addEventListener('touchmove', (e) => {
        e.preventDefault();
        for (const t of Array.from(e.changedTouches)) move(t.identifier, t.clientX, t.clientY);
      }, { passive: false });
      const end = (e: TouchEvent) => {
        for (const t of Array.from(e.changedTouches)) up(t.identifier);
      };
      L.addEventListener('touchend', end);
      L.addEventListener('touchcancel', end);
    }
    // block pinch-zoom / double-tap zoom / pull-to-refresh while playing
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => {
      if (this.enabled && (e.target as HTMLElement)?.closest?.('#touch, canvas')) e.preventDefault();
    }, { passive: false });
  }

  private bindDesktop() {
    const c = this.canvas;
    const requestLock = () => {
      if (!this.enabled || this.touchMode) return;
      c.requestPointerLock?.();
    };
    this.touchLayer.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (this.touchMode && e.button === 0) {
        // a mouse appeared on a touch device: switch to desktop controls
        this.touchMode = false;
        this.onTouchMode(false);
      }
      if (!this.locked) requestLock();
      else if (e.button === 0) this.mouseFire = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseFire = false;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === c;
      if (!this.locked) this.mouseFire = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      this.addLook(e.movementX, e.movementY, 0.0022 * settings.sensitivity);
    });
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (!this.enabled) return;
      if (k === ' ') {
        this.jump = true;
        e.preventDefault();
      } else if (k === 'r') this.reload = true;
      else if (k === 'q') this.swapNext = true;
      else if (k === 'e' || k === 'f') {
        if (!e.repeat) this.use = true;
        this.keyUse = true;
      } else if (k === '1' || k === '2') this.selectWeapon = Number(k) - 1;
      else if (k === 'b' || k === 'tab') {
        this.shop = true;
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === 'e' || k === 'f') this.keyUse = false;
    });
    window.addEventListener('wheel', (e) => {
      if (this.enabled && this.locked && Math.abs(e.deltaY) > 10) this.swapNext = true;
    }, { passive: true });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseFire = false;
      this.keyUse = false;
    });
  }

  get pointerLocked() {
    return this.locked;
  }
  releaseLock() {
    if (this.locked) document.exitPointerLock?.();
  }

  /** Call once per frame. */
  poll() {
    if (!this.touchMode || this.keys.size) {
      const k = this.keys;
      const f = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
      const s = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
      if (f || s || !this.roles.size) {
        this.moveY = f;
        this.moveX = s;
      }
    }
    this.fireHeld = this.touchFire || this.mouseFire;
    this.useHeld = this.touchUse || this.keyUse;
  }

  consumeLook() {
    const r = { dx: this.lookDX, dy: this.lookDY, px: this.lastLookPx };
    this.lookDX = this.lookDY = 0;
    this.lastLookPx = 0;
    return r;
  }

  consumeEdges() {
    const r = { jump: this.jump, reload: this.reload, swap: this.swapNext, select: this.selectWeapon, shop: this.shop, use: this.use };
    this.jump = this.reload = this.swapNext = this.shop = this.use = false;
    this.selectWeapon = -1;
    return r;
  }

  reset() {
    this.roles.clear();
    this.moveX = this.moveY = 0;
    this.touchFire = this.mouseFire = false;
    this.touchUse = this.keyUse = false;
    this.stickBase.style.display = 'none';
    this.touchLayer.querySelectorAll('.pressed').forEach((e) => e.classList.remove('pressed'));
  }
}
