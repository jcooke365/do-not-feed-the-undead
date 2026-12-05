// Wire format shared by client and server.
import type { ModeId } from './constants';
import type { WeaponId } from './weapons';

export type EnemyType = 'penguin' | 'flamingo' | 'rhino' | 'elephant' | 'king' | 'armorRhino';
export const ENEMY_TYPES: EnemyType[] = ['penguin', 'flamingo', 'rhino', 'elephant', 'king', 'armorRhino'];
export const ENEMY_NAMES: Record<EnemyType, string> = {
  penguin: 'Zombie Penguin',
  flamingo: 'Zombie Flamingo',
  rhino: 'Zombie Rhino',
  elephant: 'Zombie Elephant',
  king: 'Penguin King',
  armorRhino: 'Armored Rhino',
};

/** Enemy AI states (sent in snapshots so clients can animate the telegraphs). */
export const ES = {
  Walk: 0,
  Windup: 1, // penguin crouch, flamingo head-back, rhino hoof scrape, elephant rear-up
  Attack: 2, // slide / spit / charge / stomp
  Recover: 3,
  Stunned: 4, // wall stun (rhinos), double damage
  Tripped: 5, // slipped on a peel
  Summon: 6,
  Sweep: 7, // elephant trunk sweep windup
} as const;

export const PROJ_KINDS = ['banana', 'rang', 'peel', 'spit'] as const;
export type ProjKind = (typeof PROJ_KINDS)[number];
export const HAZ_KINDS = ['peel', 'puddle', 'shock', 'battery'] as const;
export type HazKind = (typeof HAZ_KINDS)[number];

export type PState = 'alive' | 'down' | 'dead';

export interface PlayerSnap {
  id: string;
  n: string; // name
  b: number; // bandana
  x: number;
  y: number;
  z: number;
  yaw: number;
  pit: number;
  hp: number;
  st: PState;
  w: WeaponId;
  lv: [number, number, number];
  bk: number; // banana bucks
  am: number; // ammo of current weapon
  rl: number; // reload remaining
  rv: number; // revive progress 0..1
  dt: number; // bleed-out time left when down
  cr: number; // carrying battery id or -1
  ab: boolean; // aboard tram
  k: number; // kills
  c: boolean; // connected
  sr: number; // self revives left (solo)
}

/** enemy: [id, typeIdx, x*10, z*10, y*10, yaw*100, hpPermille, state, stateT*10, flash, extra] */
export type EnemySnap = number[];
/** projectile: [id, kindIdx, x*10, y*10, z*10, vx*10, vy*10, vz*10, ownerIdx, level, shotId] */
export type ProjSnap = number[];
/** hazard: [id, kindIdx, x*10, z*10, r*10, level, life*10] */
export type HazSnap = number[];

export interface ModeData {
  mode: ModeId;
  obj: string; // objective line
  sub?: string; // secondary line
  wave: number;
  timer: number; // seconds (meaning depends on phase)
  shop: boolean; // fruit cart open for everybody
  priceMul: number;
  ready: string[];
  // Last Tram Out
  tram?: { st: 'away' | 'arriving' | 'open' | 'gone'; aboard: string[]; countdown: number };
  // Feeding Frenzy
  frenzy?: { enc: number; votes: Record<string, number>; score: number; kills: number; twist: string; nextTwist: number };
  // Zoo Blackout
  blackout?: { gens: boolean[]; batteries: { id: number; x: number; z: number; carrier: string | null }[]; light: number };
  // Boss Rush
  rush?: { stage: number; time: number; best: number | null; boss: string };
  boss?: { name: string; hp: number; max: number; armor: number } | null;
  open: string[]; // open gates
}

export interface Snapshot {
  t: number; // server time ms
  ph: Phase;
  md: ModeData;
  pl: PlayerSnap[];
  en: EnemySnap[];
  pr: ProjSnap[];
  hz: HazSnap[];
}

export type Phase = 'countdown' | 'wave' | 'intermission' | 'boss' | 'tram' | 'mission' | 'ended';

export type GameEvent =
  | { e: 'hit'; id: number; d: number; x: number; y: number; z: number; by: string; weak?: boolean }
  | { e: 'kill'; id: number; by: string; type: EnemyType; x: number; y: number; z: number }
  | { e: 'pdmg'; id: string; d: number; sx: number; sz: number }
  | { e: 'kb'; id: string; vx: number; vz: number; vy: number }
  | { e: 'down'; id: string }
  | { e: 'rev'; id: string; by: string }
  | { e: 'dead'; id: string }
  | { e: 'bucks'; amt: number; why: string; to?: string }
  | { e: 'wave'; n: number; text: string }
  | { e: 'banner'; text: string; sub?: string }
  | { e: 'msg'; text: string }
  | { e: 'tp'; id: string; x: number; y: number; z: number; yaw: number }
  | { e: 'splat'; x: number; y: number; z: number; k: number }
  | { e: 'gen'; i: number; by: string }
  | { e: 'pick'; id: string; bat: number }
  | { e: 'plate'; id: number }
  | { e: 'buy'; id: string; item: string }
  | { e: 'shock'; x: number; z: number }
  | { e: 'trip'; id: number };

export interface ResultStats {
  id: string;
  name: string;
  bandana: number;
  kills: number;
  downs: number;
  revives: number;
  escaped?: boolean;
}

export interface GameResult {
  win: boolean;
  title: string;
  lines: string[];
  stats: ResultStats[];
  mode: ModeId;
  record?: { label: string; value: string; isBest: boolean };
}

export interface RoomInfo {
  code: string;
  solo: boolean;
  host: string;
  mode: ModeId;
  phase: 'lobby' | 'game';
  players: { id: string; name: string; bandana: number; connected: boolean }[];
  result: GameResult | null;
}

// Client → server messages
export interface C2S {
  create: { name: string; bandana: number };
  join: { code: string; name: string; bandana: number };
  resume: { token: string; code: string };
  profile: { name: string; bandana: number };
  mode: { mode: ModeId };
  start: Record<string, never>;
  input: { x: number; y: number; z: number; yaw: number; pit: number; seq: number };
  fire: { w: WeaponId; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; sid: number };
  reload: Record<string, never>;
  swap: { w: WeaponId };
  buy: { item: string };
  vote: { enc: number };
  ready: Record<string, never>;
  replay: Record<string, never>;
  lobby: Record<string, never>;
  leave: Record<string, never>;
  debug: { cmd: string; arg?: any };
}

// Server → client messages
export interface S2C {
  joined: { token: string; code: string; you: string };
  room: RoomInfo;
  snap: Snapshot;
  ev: GameEvent[];
  err: { msg: string };
  ended: GameResult;
}
