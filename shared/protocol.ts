// Wire format shared by client and server.
import type { ModeId } from './constants';
import type { PerkId, WeaponId, WeaponSnap } from './weapons';
import type { MapId } from './world/types';

export type EnemyType =
  | 'penguin' | 'flamingo' | 'rhino' | 'hyena' | 'tortoise' | 'howler'
  | 'king' | 'armorRhino' | 'alpha'
  | 'elephant' | 'python' | 'walrus';
export const ENEMY_TYPES: EnemyType[] = [
  'penguin', 'flamingo', 'rhino', 'elephant', 'king', 'armorRhino', 'hyena', 'tortoise', 'howler', 'alpha', 'python', 'walrus',
];
export const ENEMY_NAMES: Record<EnemyType, string> = {
  penguin: 'Zombie Penguin',
  flamingo: 'Zombie Flamingo',
  rhino: 'Zombie Rhino',
  hyena: 'Zombie Hyena',
  tortoise: 'Zombie Tortoise',
  howler: 'Howler Monkey',
  king: 'Penguin King',
  armorRhino: 'Armored Rhino',
  alpha: 'Howler Alpha',
  elephant: 'Zombie Elephant',
  python: 'Strangler Python',
  walrus: 'Walrus Warlord',
};

/** Enemy AI states (sent in snapshots so clients can animate the telegraphs). */
export const ES = {
  Walk: 0,
  Windup: 1, // penguin crouch, flamingo head-back, rhino hoof scrape, elephant rear-up, hyena laugh, python hiss
  Attack: 2, // slide / spit / charge / stomp / lunge
  Recover: 3,
  Stunned: 4, // wall stun (rhinos), dazed bosses: double damage
  Tripped: 5, // slipped on a peel / staggered / flipped tortoise
  Summon: 6, // king summon, elephant trumpet
  Sweep: 7, // elephant trunk sweep, python tail sweep, king belly-flop
  Call: 8, // howler call (interruptible)
  Emerge: 9, // climbing out of an entrance
  Dive: 10, // walrus under the ice
  Frozen: 11, // frost splitter
} as const;

export const PROJ_KINDS = ['banana', 'rang', 'peel', 'spit', 'pellet', 'slug', 'pike', 'belt', 'frost', 'bolt', 'pod', 'lunar', 'venom'] as const;
export type ProjKind = (typeof PROJ_KINDS)[number];
export const HAZ_KINDS = ['peel', 'puddle', 'shock', 'battery', 'pod', 'well', 'skewer', 'fire', 'drop', 'spike', 'mark', 'aura'] as const;
export type HazKind = (typeof HAZ_KINDS)[number];

/** enemy status flags (EnemySnap[10] low byte) */
export const EF = {
  Slow: 1,
  Frozen: 2,
  Marked: 4,
  Pod: 8,
  Elite: 16,
  Flipped: 32,
  Rallied: 64,
  Held: 128,
} as const;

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
  ar: number; // armor
  st: PState;
  w: [WeaponSnap | null, WeaponSnap | null]; // two weapon slots
  s: number; // held slot
  pk: PerkId[];
  bk: number; // banana bucks
  rv: number; // revive progress 0..1
  dt: number; // bleed-out time left when down
  cr: number; // carrying battery id or -1
  ab: boolean; // aboard tram
  k: number; // kills
  c: boolean; // connected
  sr: number; // self revives left (solo)
  hd: number; // held (constricted) by enemy id, or 0
  tk: number; // free Ripening tokens
}

/** enemy: [id, typeIdx, x*10, z*10, y*10, yaw*100, hpPermille, state, stateT*10, flash, flags | armor<<8] */
export type EnemySnap = number[];
/** projectile: [id, kindIdx, x*10, y*10, z*10, vx*10, vy*10, vz*10, ownerIdx, ripe, shotId] */
export type ProjSnap = number[];
/** hazard: [id, kindIdx, x*10, z*10, r*10, level, life*10, angle*100, y*10] */
export type HazSnap = number[];

export interface SurvivalData {
  map: MapId;
  round: number;
  left: number;
  /** gates: id → paid so far (open gates are listed in md.open) */
  paid: Record<string, number>;
  power: boolean;
  crate: { spot: string; st: 'idle' | 'roll' | 'offer' | 'moving'; w: WeaponId | null; who: string | null; t: number };
  press: { busy: string | null; t: number };
  /** active zones (enemies spawn here) */
  zones: string[];
  secret: number[]; // found secret item indices
  doubleT: number; // Banana Split time left
  event: string; // this run's encounter event
  best: number; // personal best round on this map for this team size (server record)
  next: 'normal' | 'elite' | 'boss';
}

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
  // Feeding Frenzy (survival)
  surv?: SurvivalData;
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
  | { e: 'hit'; id: number; d: number; x: number; y: number; z: number; by: string; weak?: boolean; k?: string }
  | { e: 'kill'; id: number; by: string; type: EnemyType; x: number; y: number; z: number }
  | { e: 'pdmg'; id: string; d: number; sx: number; sz: number }
  | { e: 'kb'; id: string; vx: number; vz: number; vy: number }
  | { e: 'down'; id: string }
  | { e: 'rev'; id: string; by: string }
  | { e: 'dead'; id: string }
  | { e: 'bucks'; amt: number; why: string; to?: string }
  | { e: 'wave'; n: number; text: string; kind?: 'normal' | 'elite' | 'boss' }
  | { e: 'banner'; text: string; sub?: string }
  | { e: 'msg'; text: string }
  | { e: 'tp'; id: string; x: number; y: number; z: number; yaw: number }
  | { e: 'splat'; x: number; y: number; z: number; k: number }
  | { e: 'gen'; i: number; by: string }
  | { e: 'pick'; id: string; bat: number }
  | { e: 'plate'; id: number }
  | { e: 'buy'; id: string; item: string }
  | { e: 'shock'; x: number; z: number }
  | { e: 'trip'; id: number }
  | { e: 'block'; id: number; x: number; y: number; z: number }
  | { e: 'chain'; pts: number[] } // lightning arc points x,y,z,…
  | { e: 'boom'; x: number; y: number; z: number; r: number; k: string }
  | { e: 'shatter'; id: number; x: number; y: number; z: number }
  | { e: 'spray'; id: string; ripe: boolean }
  | { e: 'heal'; id: string; amt: number; by: string }
  | { e: 'call'; id: number; done: boolean }
  | { e: 'gate'; gate: string; paid: number; by: string; open: boolean }
  | { e: 'power'; by: string }
  | { e: 'crate'; st: string; w?: WeaponId; who?: string; spot?: string }
  | { e: 'press'; id: string; w: WeaponId }
  | { e: 'perk'; id: string; perk: PerkId; lost?: boolean }
  | { e: 'drop'; kind: string; by: string }
  | { e: 'secret'; i: number; by: string; done: boolean }
  | { e: 'cue'; id: number; k: string } // boss / special audio cue
  | { e: 'held'; id: string; by: number; on: boolean }
  | { e: 'fired'; id: string; w: WeaponId; ripe: boolean } // remote muzzle effect
  | { e: 'emerge'; ent: string; id: number };

export interface ResultStats {
  id: string;
  name: string;
  bandana: number;
  kills: number;
  downs: number;
  revives: number;
  escaped?: boolean;
  assists?: number;
  earned?: number;
  healed?: number;
  fav?: string;
}

export interface GameResult {
  win: boolean;
  title: string;
  lines: string[];
  stats: ResultStats[];
  mode: ModeId;
  map?: MapId;
  round?: number;
  record?: { label: string; value: string; isBest: boolean };
}

export interface RoomInfo {
  code: string;
  solo: boolean;
  host: string;
  mode: ModeId;
  map: MapId;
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
  map: { map: MapId };
  start: Record<string, never>;
  input: { x: number; y: number; z: number; yaw: number; pit: number; seq: number };
  fire: { s: number; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; sid: number; ch?: number; alt?: number };
  reload: Record<string, never>;
  swap: { s: number };
  buy: { item: string };
  use: { id: string };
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
