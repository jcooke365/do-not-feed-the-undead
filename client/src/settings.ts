// Persisted player settings (localStorage).
export type Quality = 'auto' | 'low' | 'medium' | 'high';

export interface Settings {
  name: string;
  bandana: number;
  sensitivity: number;
  invertY: boolean;
  autoFire: boolean;
  aimAssist: boolean;
  quality: Quality;
  muted: boolean;
  showFps: boolean;
}

const KEY = 'dnftu.settings.v1';
const defaults: Settings = {
  name: '',
  bandana: Math.floor(Math.random() * 6),
  sensitivity: 1,
  invertY: false,
  autoFire: false,
  aimAssist: true,
  quality: 'auto',
  muted: false,
  showFps: false,
};

function load(): Settings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
}

export const settings: Settings = load();
export function saveSettings() {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* private mode */
  }
}

// Reconnect session (survives the browser killing the tab while the player is in another app).
const SKEY = 'dnftu.session.v1';
export interface SavedSession {
  code: string;
  token: string;
  at: number;
}
export function saveSession(s: SavedSession | null) {
  try {
    if (s) localStorage.setItem(SKEY, JSON.stringify(s));
    else localStorage.removeItem(SKEY);
  } catch {
    /* ignore */
  }
}
export function loadSession(): SavedSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(SKEY) || 'null') as SavedSession | null;
    if (s && Date.now() - s.at < 85_000) return s;
  } catch {
    /* ignore */
  }
  return null;
}
