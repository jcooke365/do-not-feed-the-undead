// Map data model shared by the simulation (collision, nav, objectives) and the renderer.
// X = east, Z = south (north is -Z), Y = up. Units are meters.

export type MapId = 'promenade' | 'glasshouse' | 'polar';
export const MAP_IDS: MapId[] = ['promenade', 'glasshouse', 'polar'];

/** Which rule set a piece of geometry belongs to. Classic = Last Tram Out / Blackout / Boss Rush. */
export type Only = 'survival' | 'classic';

export type BoxKind =
  | 'wall' | 'hedge' | 'building' | 'fence' | 'tram' | 'water' | 'prop' | 'arena' | 'glass' | 'rock' | 'ice'
  | 'crate' | 'rail' | 'tank' | 'barricade' | 'counter' | 'pillar' | 'machine' | 'pipe' | 'plant';

export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** bottom of the solid (default 0) */
  y0: number;
  /** height above y0 */
  h: number;
  kind: BoxKind;
  /** solid only while this gate is closed */
  gate?: string;
  only?: Only;
  /** decorative tag for the renderer (sign text, material variant…) */
  tag?: string;
  /** does not block projectiles (low water, railings you can shoot over are still solid) */
  noShot?: boolean;
}

export type CircleKind = 'plant' | 'fountain' | 'tree' | 'water' | 'prop' | 'generator' | 'cart' | 'pillar' | 'palm' | 'tank' | 'bollard' | 'rock';

export interface Circle {
  x: number;
  z: number;
  r: number;
  y0: number;
  h: number;
  kind: CircleKind;
  only?: Only;
  gate?: string;
  tag?: string;
}

/** Keeps entities INSIDE the circle (round boss arenas). */
export interface Bowl {
  x: number;
  z: number;
  r: number;
}

export type FloorKind = 'deck' | 'bridge' | 'stairs' | 'ramp' | 'tunnel' | 'dock' | 'ice' | 'platform' | 'grate' | 'tile';

/** Walkable surface. Flat (y) or a ramp rising from y at min to y1 at max along `axis`. */
export interface Floor {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  y1?: number;
  axis?: 'x' | 'z';
  kind: FloorKind;
  only?: Only;
  tag?: string;
}

/** Rectangle where the base ground (y = 0) does not exist (tunnels, pools you can't stand in). */
export interface Hole {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  only?: Only;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ZoneDef {
  id: string;
  name: string;
  rects: Rect[];
  /** default y of this zone (for spawning / player placement) */
  y?: number;
}

export interface GateDef {
  id: string;
  name: string;
  /** pooled price (0 = opened by an objective, not bought) */
  price: number;
  /** zones this gate connects */
  a: string;
  b: string;
  /** where its sign / pay point stands */
  x: number;
  y: number;
  z: number;
  kind: 'gate' | 'route' | 'door' | 'objective';
  /** what opening it does, shown before paying */
  effect: string;
}

export type EntranceKind = 'enclosure' | 'vent' | 'service' | 'hatch' | 'icehole' | 'roof';

export interface EntranceDef {
  id: string;
  kind: EntranceKind;
  x: number;
  y: number;
  z: number;
  /** facing (radians, model yaw) */
  yaw: number;
  zone: string;
  name: string;
}

export type InteractKind = 'kiosk' | 'cart' | 'crate' | 'press' | 'perk' | 'power' | 'secret';

export interface InteractDef {
  id: string;
  kind: InteractKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  zone: string;
  /** kiosk: weapon id; perk: perk id; secret: index */
  item?: string;
  /** crate: candidate spot (only one active) */
  name: string;
}

export interface Landmark {
  name: string;
  x: number;
  z: number;
  r: number;
  y?: number;
}

export interface MapDef {
  id: MapId;
  name: string;
  tagline: string;
  /** one-paragraph "how it plays" for the lobby */
  blurb: string;
  tips: string[];
  /** square play area half-size (nav grid covers [-half, half]) */
  half: number;
  boxes: Box[];
  circles: Circle[];
  bowls: Bowl[];
  floors: Floor[];
  holes: Hole[];
  zones: ZoneDef[];
  gates: GateDef[];
  entrances: EntranceDef[];
  interact: InteractDef[];
  landmarks: Landmark[];
  /** survival start positions (4) */
  starts: { x: number; y: number; z: number; yaw: number }[];
  startZone: string;
  /** zone connections that need no purchase: [a, b, gate that must be open (optional)] */
  links: [string, string, string?][];
  /** gates that open when the power comes on */
  powerOpens: string[];
  /** where the boss of round 10/20/… makes its entrance */
  bossSpawn: { x: number; y: number; z: number };
  /** secret: three items to find and a clue sign */
  secret: { name: string; clue: string; clueAt: { x: number; y: number; z: number }; reward: string };
  /** random per-run encounter events this map can roll */
  events: string[];
}
