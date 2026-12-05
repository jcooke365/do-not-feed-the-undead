// Simulation entity types and enemy definitions.
import type { EnemyType, HazKind, ProjKind, PState } from '../protocol';
import type { PerkId, WeaponId, WeaponState } from '../weapons';

export interface EnemyDef {
  hp: number;
  r: number;
  speed: number;
  height: number;
  boss: boolean;
  elite: boolean;
  melee: number;
  /** head zone (fraction of height above which hits count as weak-spot hits) */
  head: number;
  /** HP grows with rounds (penguins are capped so fodder stays satisfying) */
  roundHp: boolean;
}

export const ENEMY_DEF: Record<EnemyType, EnemyDef> = {
  penguin: { hp: 40, r: 0.5, speed: 3.5, height: 1.05, boss: false, elite: false, melee: 8, head: 0.75, roundHp: false },
  flamingo: { hp: 50, r: 0.55, speed: 3.0, height: 2.1, boss: false, elite: false, melee: 8, head: 0.8, roundHp: true },
  hyena: { hp: 55, r: 0.5, speed: 6.0, height: 1.1, boss: false, elite: false, melee: 10, head: 0.65, roundHp: true },
  tortoise: { hp: 260, r: 1.0, speed: 1.6, height: 1.25, boss: false, elite: false, melee: 12, head: 0.7, roundHp: true },
  howler: { hp: 90, r: 0.55, speed: 4.2, height: 1.45, boss: false, elite: false, melee: 9, head: 0.75, roundHp: true },
  rhino: { hp: 170, r: 1.1, speed: 2.7, height: 1.9, boss: false, elite: false, melee: 15, head: 0.7, roundHp: true },
  king: { hp: 1300, r: 1.3, speed: 2.9, height: 2.6, boss: true, elite: true, melee: 15, head: 0.8, roundHp: true },
  armorRhino: { hp: 1500, r: 1.5, speed: 2.9, height: 2.3, boss: true, elite: true, melee: 20, head: 0.75, roundHp: true },
  alpha: { hp: 1100, r: 0.95, speed: 4.4, height: 2.3, boss: true, elite: true, melee: 18, head: 0.8, roundHp: true },
  elephant: { hp: 2000, r: 2.4, speed: 2.0, height: 4.4, boss: true, elite: false, melee: 20, head: 0.8, roundHp: true },
  python: { hp: 2600, r: 1.2, speed: 3.4, height: 1.5, boss: true, elite: false, melee: 16, head: 0.6, roundHp: true },
  walrus: { hp: 3000, r: 2.0, speed: 2.4, height: 2.4, boss: true, elite: false, melee: 20, head: 0.75, roundHp: true },
};

export interface Player {
  id: string;
  name: string;
  bandana: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pit: number;
  hp: number;
  armor: number;
  st: PState;
  downT: number;
  reviveP: number;
  bucks: number;
  slots: (WeaponState | null)[];
  slot: number;
  perks: Set<PerkId>;
  connected: boolean;
  carrying: number;
  aboard: boolean;
  kills: number;
  assists: number;
  downs: number;
  revives: number;
  earned: number;
  healed: number;
  shots: Map<WeaponId, number>;
  selfRevives: number;
  protect: number;
  lastInput: number;
  tpGrace: number;
  tpX: number;
  tpZ: number;
  god: boolean;
  useT: number;
  heldBy: number;
  tokens: number;
  chargeT: number;
}

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  z: number;
  y: number;
  vy: number;
  yaw: number;
  hp: number;
  maxHp: number;
  st: number;
  t: number;
  dx: number;
  dz: number;
  slideT: number;
  atkCd: number;
  meleeCd: number;
  summonT: number;
  flopT: number;
  flash: number;
  slow: number;
  armor: number;
  r: number;
  hitSet: Set<string>;
  strafe: number;
  charges: number;
  // survival additions
  dmgBy: Map<string, number>;
  frozenT: number;
  frozenBy: string;
  markT: number;
  markBy: string;
  rallyT: number;
  callDmg: number;
  callCd: number;
  heldPlayer: string;
  heldDmg: number;
  elite: boolean;
  hitBucks: number;
  pullX: number;
  pullZ: number;
  pullT: number;
  ent: string;
}

export interface Proj {
  id: number;
  kind: ProjKind;
  owner: string; // player id ('' for enemies)
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  dmg: number;
  pierce: number;
  radius: number;
  ripe: boolean;
  phase: number; // rang: 0 out, 1 back
  hit: Set<number>;
  sid: number;
  grav: number;
  weapon: string;
  charge: number;
  delay: number;
  split: boolean; // rang child / blaster fork (no further splitting)
  /** breaker: pellets of one blast share a hit counter per enemy (3 = stagger) */
  group?: Map<number, number>;
}

export interface Hazard {
  id: number;
  kind: HazKind;
  x: number;
  y: number;
  z: number;
  r: number;
  maxR: number;
  speed: number;
  life: number;
  level: number;
  slow: number;
  dmg: number;
  hitSet: Set<string>;
  owner: string;
  angle: number;
  /** pod stuck to an enemy */
  stuck: number;
  t: number;
  armed: boolean;
}
