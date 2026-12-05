// Gameplay tuning shared by the client and the authoritative simulation.

export const TICK_HZ = 20; // network ticks per second (snapshots)
export const SUBSTEPS = 2; // sim substeps per tick
export const SIM_DT = 1 / (TICK_HZ * SUBSTEPS);

export const PLAYER_RADIUS = 0.45;
export const PLAYER_SPEED = 6.2;
export const PLAYER_EYE = 1.35; // chimp eye height (m)
export const GRAVITY = 22;
export const JUMP_VEL = 8.2;
export const MAX_PLAYERS = 4;
export const PLAYER_HP = 100;

export const DOWN_BLEED = 30; // seconds a downed chimp lasts
export const REVIVE_TIME = 3;
export const REVIVE_RANGE = 2.2;
export const SHOP_RANGE = 4; // distance to fruit cart to shop outside intermissions

export const BANDANAS = [
  { name: 'Banana Yellow', color: '#ffd23f', accent: '#ff7b00', pattern: 'dots' },
  { name: 'Jungle Green', color: '#2ec27e', accent: '#0b5d3b', pattern: 'stripes' },
  { name: 'Lagoon Pink', color: '#ff5fa2', accent: '#ffffff', pattern: 'dots' },
  { name: 'Penguin Blue', color: '#3a86ff', accent: '#ffffff', pattern: 'stripes' },
  { name: 'Rhino Red', color: '#e63946', accent: '#ffd6d6', pattern: 'zigzag' },
  { name: 'Grape Purple', color: '#8e44ff', accent: '#ffd23f', pattern: 'zigzag' },
] as const;

export type ModeId = 'tram' | 'frenzy' | 'blackout' | 'rush';

export const MODES: Record<ModeId, { name: string; blurb: string; icon: string }> = {
  tram: {
    name: 'Last Tram Out',
    icon: '🚋',
    blurb: 'Survive five waves, defeat the zombie elephant, then get every surviving chimp aboard the last tram.',
  },
  frenzy: {
    name: 'Feeding Frenzy',
    icon: '🍌',
    blurb: 'Endless round-based survival. Earn Bucks, chip in to open gates, buy fruit weapons, turn on the power and ripen them. How many rounds can you last?',
  },
  blackout: {
    name: 'Zoo Blackout',
    icon: '🔋',
    blurb: 'Power is out! Carry batteries to three generators before the emergency lights die. Each one lights the zoo and opens a shortcut.',
  },
  rush: {
    name: 'Boss Rush',
    icon: '👑',
    blurb: 'Penguin King, armored rhino, zombie elephant: back to back in their own arenas. Beat your fastest clear time.',
  },
};

/** Difficulty scaling with group size. */
export function scaleCount(n: number) {
  return 1 + 0.6 * (Math.max(1, n) - 1);
}
export function scaleHp(n: number) {
  return 1 + 0.25 * (Math.max(1, n) - 1);
}
export function scaleBossHp(n: number) {
  return 1 + 0.5 * (Math.max(1, n) - 1);
}
