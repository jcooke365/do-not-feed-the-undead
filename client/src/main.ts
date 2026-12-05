import './style.css';
import { App } from './app';
import type { Quality } from './game';
import { settings } from './settings';

function webgl2Supported() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

/** Pick a starting graphics tier from what the device tells us (auto mode also adapts at runtime). */
function pickQuality(): Quality {
  if (settings.quality !== 'auto') return settings.quality;
  const touch = matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as any).deviceMemory || 4;
  const small = Math.min(screen.width, screen.height) < 380;
  if (cores <= 4 || mem <= 3 || small) return 'low';
  if (touch) return 'medium';
  return 'high';
}

if (!webgl2Supported()) {
  document.getElementById('loading')?.remove();
  const el = document.getElementById('nogl')!;
  el.classList.remove('hidden');
  el.innerHTML =
    '🙈 This browser can\'t run 3D graphics (WebGL 2).<br/><br/>Update your browser (iOS 15+, a recent Chrome, Firefox, Samsung Internet or Edge), or turn on hardware acceleration, then reload.';
} else {
  new App(pickQuality());
}
