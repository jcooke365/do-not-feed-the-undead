// MIDNIGHT PROMENADE — the original zoo after closing, expanded into a looping survival map.
// Classic modes (Last Tram Out, Zoo Blackout, Boss Rush) use the same layout without the
// survival fences.
//
//   Loop A: Fountain Plaza → Ticket Hall → West Walk (Penguin Tunnel, Gift Shop) → Plaza
//   Loop B: Fountain Plaza → Lagoon Walk → Tram Station (+ Upper Platform) → Plaza
//   Ticket Hall also links to Lagoon Walk; power is in the Elephant House behind the hall.
import { MapBuilder } from './build';

const m = new MapBuilder();

// ------------------------------------------------------------------ shared (classic + survival)
// Perimeter
m.box(-72, 72, -72, -70, 'wall', 4);
m.box(-72, 72, 70, 72, 'wall', 4);
m.box(-72, -70, -70, 70, 'wall', 4);
m.box(70, 72, -70, 70, 'wall', 4);

// Banana fountain + fruit cart
m.circ(0, 0, 4.6, 'fountain', 1.1);
export const FRUIT_CART = { x: 8, z: 7 };
m.circ(FRUIT_CART.x, FRUIT_CART.z, 1.3, 'cart', 2);

// Elephant house (north). Door on the south side; classic gate g0 = back door to the east.
m.box(-14, 14, -64, -63, 'building', 7);
m.box(-14, -13, -64, -42, 'building', 7);
m.box(13, 14, -64, -55, 'building', 7);
m.box(13, 14, -55, -50, 'building', 7, { gate: 'g0' });
m.box(13, 14, -50, -42, 'building', 7);
m.box(-14, -3, -43, -42, 'building', 7);
m.box(3, 14, -43, -42, 'building', 7);

// Penguin tunnel (west). Classic gate g1 = service hatch in the north wall.
m.box(-58, -46, -5, -4, 'building', 4.5);
m.box(-46, -42, -5, -4, 'building', 4.5, { gate: 'g1' });
m.box(-42, -32, -5, -4, 'building', 4.5);
m.box(-58, -32, 4, 5, 'building', 4.5);
m.box(-62, -38, 12, 24, 'water', 0.4, { noShot: true });

// Gift shop (south-west). Door north side; classic gate g2 = stockroom door on the west.
m.box(-36, -29, 34, 35, 'building', 5);
m.box(-23, -16, 34, 35, 'building', 5);
m.box(-36, -16, 49, 50, 'building', 5);
m.box(-36, -35, 34, 40, 'building', 5);
m.box(-36, -35, 40, 45, 'building', 5, { gate: 'g2' });
m.box(-36, -35, 45, 50, 'building', 5);
m.box(-17, -16, 34, 50, 'building', 5);

// Rescue tram (south-east). Car interior x 28..58, z 55..62; doors on its north side.
m.box(28, 58, 62, 63, 'tram', 3.2);
m.box(27, 28, 55, 63, 'tram', 3.2);
m.box(58, 59, 55, 63, 'tram', 3.2);
m.box(27, 34, 54, 55, 'tram', 3.2);
m.box(34, 37, 54, 55, 'tram', 3.2, { gate: 'door' });
m.box(37, 42, 54, 55, 'tram', 3.2);
m.box(42, 45, 54, 55, 'tram', 3.2, { gate: 'door' });
m.box(45, 50, 54, 55, 'tram', 3.2);
m.box(50, 53, 54, 55, 'tram', 3.2, { gate: 'door' });
m.box(53, 59, 54, 55, 'tram', 3.2);
export const TRAM_ZONE = { minX: 28.3, maxX: 57.7, minZ: 55.3, maxZ: 61.7 };
export const TRAM_PLATFORM = { minX: 26, maxX: 60, minZ: 49, maxZ: 54 };

// Flamingo lagoon (east)
export const LAGOON = { x: 48, z: -10, r: 12 };
m.circ(LAGOON.x, LAGOON.z, LAGOON.r, 'water', 0.3);

// Plaza hedges (L shapes at the corners, leaving the cross paths open)
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    const x0 = sx > 0 ? 12 : -26;
    const x1 = sx > 0 ? 26 : -12;
    const zEdge0 = sz > 0 ? 14 : -16;
    m.box(x0, x1, zEdge0, zEdge0 + 2, 'hedge', 1.6);
    const hx0 = sx > 0 ? 24 : -26;
    const hz0 = sz > 0 ? 16 : -26;
    m.box(hx0, hx0 + 2, hz0, hz0 + 10, 'hedge', 1.6);
  }
}

// Trees and small props
const trees: [number, number][] = [
  [-30, -36], [-40, -40], [-55, -55], [36, -32], [40, -45], [58, -50], [-62, 0], [62, 18],
  [-8, 34], [12, 36], [-50, 55], [5, 55], [-60, -20], [20, -28], [-20, -36],
  [36, 20], [-45, 30], [50, 34], [-5, -26],
];
for (const [x, z] of trees) m.circ(x, z, 0.8, 'tree', 6);
m.box(-10, -7, 9, 10, 'prop', 0.6, { tag: 'bench' });
m.box(3, 6, -10, -9, 'prop', 0.6, { tag: 'bench' });
m.box(-10, -9, -6, -3, 'prop', 0.6, { tag: 'bench' });

// Generators (Zoo Blackout + survival power switch)
export const GENERATORS = [
  { x: -8, z: -58, area: 'Elephant House', gate: 'g0', light: { x: 0, z: -48 } },
  { x: -52, z: 2.4, area: 'Penguin Tunnel', gate: 'g1', light: { x: -45, z: 0 } },
  { x: -30, z: 46, area: 'Gift Shop', gate: 'g2', light: { x: -26, z: 40 } },
];
for (const g of GENERATORS) m.circ(g.x, g.z, 0.7, 'generator', 1.4);

export const BATTERY_SPOTS: [number, number][] = [
  [-60, -50], [55, -55], [60, 25], [20, 40], [-60, 34], [-5, -25], [30, -30], [-40, -25],
];

// Boss arenas (classic Boss Rush; far outside the zoo square)
export const ARENAS = {
  king: { x: 200, z: 0, r: 24, name: 'Ice Rink' },
  rhino: { x: 300, z: 0, r: 22, name: 'Rhino Paddock' },
  elephant: { x: 400, z: 0, r: 26, name: 'Elephant Arena' },
};
{
  const a = ARENAS.rhino;
  m.box(a.x - a.r - 1, a.x + a.r + 1, a.z - a.r - 1, a.z - a.r, 'arena', 2.5);
  m.box(a.x - a.r - 1, a.x + a.r + 1, a.z + a.r, a.z + a.r + 1, 'arena', 2.5);
  m.box(a.x - a.r - 1, a.x - a.r, a.z - a.r, a.z + a.r, 'arena', 2.5);
  m.box(a.x + a.r, a.x + a.r + 1, a.z - a.r, a.z + a.r, 'arena', 2.5);
}

// Upper tram platform: a deck over the station with one main ramp (west). Shared with classic.
export const UPPER = { minX: 30, maxX: 58, minZ: 38, maxZ: 46, y: 3.5 };
m.floor(UPPER.minX, UPPER.maxX, UPPER.minZ, UPPER.maxZ, UPPER.y, 'platform');
m.box(UPPER.minX, UPPER.maxX, UPPER.minZ + 0.3, UPPER.maxZ - 0.3, 'building', UPPER.y - 0.05, { tag: 'platform-base' });
m.ramp(18, 30, 40, 44, 'x', 0, UPPER.y, 'stairs');
m.box(24.6, 30, 40.2, 43.8, 'building', 1.7, { tag: 'ramp-base' });
// railings on the deck (shoulder height on top of it)
const R = { y0: UPPER.y, noShot: false } as const;
m.box(UPPER.minX, UPPER.maxX, UPPER.minZ, UPPER.minZ + 0.25, 'rail', 1.05, R);
m.box(UPPER.minX, UPPER.maxX, UPPER.maxZ - 0.25, UPPER.maxZ, 'rail', 1.05, R);
m.box(UPPER.minX, UPPER.minX + 0.25, UPPER.minZ, 40, 'rail', 1.05, R);
m.box(UPPER.minX, UPPER.minX + 0.25, 44, UPPER.maxZ, 'rail', 1.05, R);
m.box(UPPER.maxX - 0.25, UPPER.maxX, UPPER.minZ, 40, 'rail', 1.05, R);
m.box(UPPER.maxX - 0.25, UPPER.maxX, 44, UPPER.maxZ, 'rail', 1.05, R);
// Maintenance stairs (east end): the railing gap is closed until bought
m.box(UPPER.maxX - 0.25, UPPER.maxX + 0.25, 40, 44, 'barricade', 1.4, { y0: UPPER.y, gate: 'stairs', only: 'survival' });
m.ramp(58, 64, 40, 44, 'x', UPPER.y, 0, 'stairs');
m.box(58, 60.2, 40.2, 43.8, 'building', 1.6, { tag: 'ramp-base' });

// ------------------------------------------------------------------ survival only
m.only = 'survival';
const FH = 2.4; // park fence height
// Fountain Plaza fence ring with gates
m.wallX(-30, 30, -30, 'fence', FH, [[-16, 16]]); // north side is the Ticket Hall's south wall (below)
m.wallX(-30, 30, 30, 'fence', FH, [[14, 20, 'turnstile']]);
m.wallZ(-30, 30, -30, 'fence', FH, [[-4, 4, 'west']]);
m.wallZ(-30, 30, 30, 'fence', FH, [[-4, 4, 'lagoon']]);

// Ticket Hall (north of the plaza): x -16..16, z -41..-30
m.wallX(-16, 16, -30, 'building', 5.5, [[-3, 3, 'hall']], 0.8);
m.wallX(-16, 16, -41, 'building', 5.5, [[-3, 3]], 0.8);
m.wallZ(-41, -30, -16, 'building', 5.5, [[-37, -34]], 0.8);
m.wallZ(-41, -30, 16, 'building', 5.5, [[-37, -34]], 0.8);
m.box(-12, -5, -35.5, -34.5, 'counter', 1.15, { tag: 'tickets' });
m.box(5, 12, -35.5, -34.5, 'counter', 1.15, { tag: 'tickets' });
m.circ(-9, -32.5, 0.35, 'pillar', 5.5);
m.circ(9, -32.5, 0.35, 'pillar', 5.5);
m.circ(-9, -38.5, 0.35, 'pillar', 5.5);
m.circ(9, -38.5, 0.35, 'pillar', 5.5);

// Zone boundaries
m.wallZ(-70, -30, -30, 'fence', FH, [[-50, -46, 'hallwest']]); // hall ↔ west
m.wallZ(-70, -30, 30, 'fence', FH, [[-40, -36, 'halleast']]); // hall ↔ east
m.wallX(30, 70, 30, 'fence', FH, [[40, 46, 'eastram']]); // east ↔ tram
m.wallZ(30, 70, -12, 'fence', FH, []); // west ↔ tram (closed)
m.wallX(-30, -12, 30, 'fence', FH, []); // plaza ↔ west along the south edge

m.zone('plaza', 'Fountain Plaza', [{ minX: -30, maxX: 30, minZ: -30, maxZ: 30 }]);
m.zone('hall', 'Ticket Hall', [{ minX: -30, maxX: 30, minZ: -70, maxZ: -30 }]);
m.zone('west', 'West Walk', [{ minX: -70, maxX: -30, minZ: -70, maxZ: 70 }, { minX: -30, maxX: -12, minZ: 30, maxZ: 70 }]);
m.zone('east', 'Lagoon Walk', [{ minX: 30, maxX: 70, minZ: -70, maxZ: 30 }]);
m.zone('tram', 'Tram Station', [{ minX: -12, maxX: 70, minZ: 30, maxZ: 70 }]);
m.zone('upper', 'Upper Platform', [{ minX: UPPER.minX, maxX: UPPER.maxX, minZ: UPPER.minZ, maxZ: UPPER.maxZ }], UPPER.y);

m.gate({ id: 'hall', name: 'Ticket Hall doors', price: 750, a: 'plaza', b: 'hall', x: 0, y: 0, z: -29, kind: 'gate', effect: 'Opens the Ticket Hall: two wall-buys, a perk stand and the way to the power switch.' });
m.gate({ id: 'west', name: 'West Walk gate', price: 1000, a: 'plaza', b: 'west', x: -29, y: 0, z: 0, kind: 'gate', effect: 'Opens the Penguin Tunnel and Gift Shop path.' });
m.gate({ id: 'lagoon', name: 'Lagoon Walk gate', price: 1000, a: 'plaza', b: 'east', x: 29, y: 0, z: 0, kind: 'gate', effect: 'Opens the Flamingo Lagoon walk.' });
m.gate({ id: 'turnstile', name: 'Tram turnstiles', price: 1250, a: 'plaza', b: 'tram', x: 17, y: 0, z: 29, kind: 'gate', effect: 'Straight from the plaza to the Tram Station.' });
m.gate({ id: 'hallwest', name: 'Keeper path (west)', price: 750, a: 'hall', b: 'west', x: -29, y: 0, z: -48, kind: 'gate', effect: 'Links the Ticket Hall to the West Walk (Loop A).' });
m.gate({ id: 'halleast', name: 'Keeper path (east)', price: 750, a: 'hall', b: 'east', x: 29, y: 0, z: -38, kind: 'gate', effect: 'Links the Ticket Hall to the Lagoon Walk.' });
m.gate({ id: 'eastram', name: 'Lagoon–Tram gate', price: 1000, a: 'east', b: 'tram', x: 43, y: 0, z: 29, kind: 'gate', effect: 'Links the Lagoon Walk to the Tram Station (Loop B).' });
m.gate({ id: 'stairs', name: 'Maintenance stairs', price: 1250, a: 'upper', b: 'tram', x: 57, y: UPPER.y, z: 42, kind: 'route', effect: 'A second way off the Upper Platform: turns it into a team fallback spot.' });

// Visible enemy entrances (enclosure doors, vents, service doors)
const PI = Math.PI;
m.entrance('p1', 'enclosure', -20, -28.6, 0, 'plaza', 'Aviary door');
m.entrance('p2', 'enclosure', 22, -28.6, 0, 'plaza', 'Reptile door');
m.entrance('p3', 'enclosure', -28.6, -18, PI / 2, 'plaza', 'Petting-zoo pen');
m.entrance('p4', 'enclosure', 28.6, 18, -PI / 2, 'plaza', 'Otter pen');
m.entrance('p5', 'service', -6, 28.6, PI, 'plaza', 'Keeper door');
m.entrance('h1', 'vent', -26, -66, 0, 'hall', 'Hall vent');
m.entrance('h2', 'vent', 26, -66, 0, 'hall', 'Hall vent');
m.entrance('h3', 'service', -24, -46, PI / 2, 'hall', 'Hay store door');
m.entrance('w1', 'hatch', -50, 26, PI, 'west', 'Penguin pool hatch');
m.entrance('w2', 'enclosure', -66, -30, PI / 2, 'west', 'Sea-lion pen');
m.entrance('w3', 'service', -64, 52, PI / 2, 'west', 'Stockroom yard');
m.entrance('e1', 'enclosure', 48, -26, 0, 'east', 'Lagoon reeds');
m.entrance('e2', 'enclosure', 66, -52, -PI / 2, 'east', 'Flamingo pen');
m.entrance('e3', 'vent', 66, 10, -PI / 2, 'east', 'Boathouse vent');
m.entrance('t1', 'service', 66, 66, PI, 'tram', 'Depot door');
m.entrance('t2', 'enclosure', 8, 66, PI, 'tram', 'Camel pen');
m.entrance('t3', 'vent', -8, 46, PI / 2, 'tram', 'Ticket vent');
m.entrance('t4', 'service', 66, 36, -PI / 2, 'tram', 'Track tunnel');

// Kiosks, cart, crate spots, press, perks, power
m.use('k_twin', 'kiosk', 24, -8, -PI / 2, 'plaza', 'Otter Snack Stall', 'twin');
m.use('k_popper', 'kiosk', -24, 8, PI / 2, 'plaza', 'Monkey Bars Stall', 'popper');
m.use('k_rang', 'kiosk', -12, -39.8, 0, 'hall', 'Ticket Hall stall', 'rang');
m.use('k_breaker', 'kiosk', 12, -39.8, 0, 'hall', 'Ticket Hall stall', 'breaker');
m.use('k_cav', 'kiosk', -44, -8, 0, 'west', 'Tunnel stall', 'cavendish');
m.use('k_smoothie', 'kiosk', -20, 37, -PI / 2, 'west', 'Gift Shop counter', 'smoothie');
m.use('k_toffee', 'kiosk', -60, 40, PI / 2, 'west', 'Fudge Hut', 'toffee');
m.use('k_frost', 'kiosk', 36, -24, PI, 'east', 'Ice-cream Kiosk', 'frost');
m.use('k_static', 'kiosk', 62, -4, -PI / 2, 'east', 'Boathouse stall', 'static');
m.use('k_pike', 'kiosk', 44, 39, 0, 'upper', 'Platform stall', 'pike', UPPER.y);
m.use('k_belt', 'kiosk', 6, 48, PI, 'tram', 'Depot stall', 'belt');
m.use('cart', 'cart', FRUIT_CART.x, FRUIT_CART.z, 0, 'plaza', 'Fruit Cart');
m.use('crate0', 'crate', 6, -37.5, 0, 'hall', 'Mystery Produce Crate');
m.use('crate1', 'crate', -26, 40, 0, 'west', 'Mystery Produce Crate');
m.use('crate2', 'crate', 40, 12, 0, 'east', 'Mystery Produce Crate');
m.use('crate3', 'crate', 20, 36, 0, 'tram', 'Mystery Produce Crate');
m.use('press', 'press', 38, 34, 0, 'tram', 'Ripening Press');
m.use('power', 'power', -8, -56, 0, 'hall', 'Main breaker');
m.use('perk_quick', 'perk', -14, -33, PI / 2, 'hall', 'Quick Peel stand', 'quick');
m.use('perk_thick', 'perk', 58, -36, -PI / 2, 'east', 'Thick Hide stand', 'thick');
m.use('perk_paw', 'perk', -40, 30, 0, 'west', 'Helping Paw stand', 'paw');
m.use('perk_legs', 'perk', 54, 44.5, PI, 'upper', 'Jungle Legs stand', 'legs', UPPER.y);
// Secret: three lost plush chimps
m.use('plush0', 'secret', -56, -64, 0, 'west', 'Lost plush chimp', '0');
m.use('plush1', 'secret', 64, -64, 0, 'east', 'Lost plush chimp', '1');
m.use('plush2', 'secret', 56, 44, 0, 'upper', 'Lost plush chimp', '2', UPPER.y);

m.mark('Banana Fountain', 0, 0, 12);
m.mark('Fruit Cart', FRUIT_CART.x, FRUIT_CART.z, 3);
m.mark('Ticket Hall', 0, -35.5, 14);
m.mark('Elephant House', 0, -53, 13);
m.mark('Penguin Tunnel', -45, 0, 14);
m.mark('Gift Shop', -26, 42, 10);
m.mark('Flamingo Lagoon', 48, -10, 15);
m.mark('Upper Platform', 44, 42, 15, UPPER.y);
m.mark('Tram Station', 43, 55, 16);
m.mark('Ice Rink', 200, 0, 30);
m.mark('Rhino Paddock', 300, 0, 30);
m.mark('Elephant Arena', 400, 0, 30);
m.only = undefined;

export const PROMENADE = m.done({
  id: 'promenade',
  name: 'Midnight Promenade',
  tagline: 'The zoo after closing: a looping network around the fountain.',
  blurb:
    'Start at the Banana Fountain. Two loops of paths run through the Ticket Hall, Gift Shop, Flamingo Lagoon and the Tram Station. ' +
    'The Upper Platform has the longest view in the zoo but only one way down until you buy the maintenance stairs.',
  tips: ['Power is in the Elephant House, behind the Ticket Hall.', 'The Ripening Press is at the Tram Station.', 'Kiting loop: Plaza → Hall → West Walk → Plaza.'],
  half: 70,
  bowls: [
    { x: ARENAS.king.x, z: ARENAS.king.z, r: ARENAS.king.r },
    { x: ARENAS.elephant.x, z: ARENAS.elephant.z, r: ARENAS.elephant.r },
  ],
  starts: [
    { x: -3.3, y: 0, z: 10, yaw: 0 },
    { x: -1.1, y: 0, z: 10, yaw: 0 },
    { x: 1.1, y: 0, z: 10, yaw: 0 },
    { x: 3.3, y: 0, z: 10, yaw: 0 },
  ],
  startZone: 'plaza',
  links: [['upper', 'tram']],
  powerOpens: [],
  bossSpawn: { x: 0, y: 0, z: -50 },
  secret: {
    name: 'Lost & Found',
    clue: 'LOST & FOUND: three plush chimps went missing tonight. Last seen: behind the sea-lion pen, past the flamingo pen, and up where the trams turn around.',
    clueAt: { x: -12, y: 1.6, z: -40.6 },
    reward: 'Every chimp gets one free Ripening at the Press.',
  },
  events: ['feeding', 'flicker', 'stampede'],
});

// Classic modes' helpers
export const PLAYER_SPAWN = { x: 0, z: 12 };
export function spawnPoint(i: number) {
  return { x: PLAYER_SPAWN.x + (i - 1.5) * 2.2, z: PLAYER_SPAWN.z };
}
export const SPAWNS: [number, number][] = [
  [-62, -62], [30, -64], [62, -35], [64, 14], [64, 66], [10, 64], [-50, 64], [-64, 30], [-64, -25], [-30, -64],
];
export const ENCLOSURES = [
  { id: 0, name: 'Penguin Tunnel', x: -45, z: 8, r: 12 },
  { id: 1, name: 'Flamingo Lagoon', x: 32, z: -4, r: 12 },
  { id: 2, name: 'Elephant House', x: 0, z: -50, r: 12 },
  { id: 3, name: 'Gift Shop', x: -26, z: 40, r: 12 },
];
