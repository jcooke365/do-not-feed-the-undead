// GLASSHOUSE AFTER DARK — a multilevel rainforest pavilion.
//
//   Jungle floor (y 0): Orchid Clearing (start) · Fern Gully (west) · Waterfall Grotto (north) · Boiler Room (east)
//   Canopy bridges (y 6): a square ring above the floor, reached by the Waterfall Stairs (bought)
//                         and the Keeper Stairs (from the Boiler Room)
//   Service tunnel (y −3): flooded until the irrigation pumps (power) are restarted; then it is a
//                         shortcut under the pavilion from the Boiler Room back to the Clearing.
//
//   Loop A (floor):  Clearing → Fern Gully → Waterfall Grotto → Clearing
//   Loop B (canopy): Fern Gully → Waterfall Stairs → bridges → Keeper Stairs → Boiler → tunnel → Clearing
import { MapBuilder } from './build';

const m = new MapBuilder();
const PI = Math.PI;
const CY = 6; // canopy height
const TY = -3; // tunnel floor

// Glass perimeter (the pavilion walls)
m.box(-52, 52, -52, -50, 'glass', 14);
m.box(-52, 52, 50, 52, 'glass', 14);
m.box(-52, -50, -50, 50, 'glass', 14);
m.box(50, 52, -50, 50, 'glass', 14);

// ---- Vine walls between the floor zones (with buyable vine gates)
const VH = 3.6;
m.wallZ(8, 50, -24, 'plant', VH, [[26, 30, 'ferns']], 1.2); // clearing ↔ fern gully
m.wallX(-24, 24, 8, 'plant', VH, [[-3, 3, 'falls']], 1.2); // clearing ↔ grotto
m.wallZ(-50, 8, -24, 'plant', VH, [[-20, -16, 'fernfalls']], 1.2); // gully ↔ grotto
m.wallZ(-50, 8, 24, 'plant', VH, [[-24, -20, 'boiler']], 1.2); // grotto ↔ boiler
m.wallZ(8, 50, 24, 'plant', VH, [], 1.2); // clearing ↔ boiler (closed: use the tunnel)

// ---- Waterfall (north) + pool
m.box(-9, 9, -50, -44, 'rock', 10, { tag: 'waterfall' });
m.circ(0, -38, 5, 'water', 0.5, { tag: 'pool' });

// ---- Boiler room walls (east floor is an indoor plant room)
m.box(30, 46, -6, -4, 'machine', 2.2, { tag: 'pipes' });
m.circ(44, -26, 1.6, 'tank', 3.2, { tag: 'boiler' });
m.circ(38, -32, 1.0, 'tank', 2.4, { tag: 'pump' });

// ---- Canopy bridges (square ring at y 6, x/z ±28..32)
const B0 = 28, B1 = 32;
m.floor(-B1, B1, -B1, -B0, CY, 'bridge', { tag: 'N' });
m.floor(-B1, B1, B0, B1, CY, 'bridge', { tag: 'S' });
m.floor(-B1, -B0, -B0, B0, CY, 'bridge', { tag: 'W' });
m.floor(B0, B1, -B0, B0, CY, 'bridge', { tag: 'E' });
const RL = { y0: CY } as const;
const RH = 1.05;
// outer rails (gaps where stairs arrive)
m.box(-B1, B1, -B1, -B1 + 0.25, 'rail', RH, RL);
m.box(-B1, B1, B1 - 0.25, B1, 'rail', RH, RL);
m.box(-B1, -B1 + 0.25, -B1, -6, 'rail', RH, RL);
m.box(-B1, -B1 + 0.25, -2, B1, 'rail', RH, RL);
m.box(B1 - 0.25, B1, -B1, 2, 'rail', RH, RL);
m.box(B1 - 0.25, B1, 6, B1, 'rail', RH, RL);
// inner rails
m.box(-B0, B0, -B0 - 0.25, -B0, 'rail', RH, RL);
m.box(-B0, B0, B0, B0 + 0.25, 'rail', RH, RL);
m.box(-B0 - 0.25, -B0, -B0, B0, 'rail', RH, RL);
m.box(B0, B0 + 0.25, -B0, B0, 'rail', RH, RL);
// bridge pillars
for (const [x, z] of [[-30, -30], [30, -30], [-30, 30], [30, 30], [-30, 0], [30, -12], [0, -30], [0, 30]] as const) {
  m.circ(x, z, 0.7, 'pillar', CY - 0.02, { tag: 'trunk' });
}
// Waterfall Stairs (Fern Gully → west bridge), barred until bought
m.ramp(-44, -32, -6, -2, 'x', 0, CY, 'stairs');
m.box(-36, -32, -5.8, -2.2, 'rock', 1.2 + (4 / 12) * CY - 0.3, { tag: 'stair-base' });
m.box(-B1 - 0.25, -B1 + 0.25, -6, -2, 'barricade', 1.4, { y0: CY, gate: 'canopy' });
// Keeper Stairs (east bridge → Boiler Room), always open
m.ramp(32, 44, 2, 6, 'x', CY, 0, 'stairs');
m.box(32, 36, 2.2, 5.8, 'rock', 1.2 + (4 / 12) * CY - 0.3, { tag: 'stair-base' });

// ---- Service tunnel (y −3) from the Clearing (x 4) to the Boiler Room (x 46), z 18..22
m.hole(4, 46, 18, 22);
m.floor(10, 40, 18, 22, 0, 'grate', { tag: 'over-tunnel' });
m.floor(10, 40, 18, 22, TY, 'tunnel');
m.ramp(4, 10, 18, 22, 'x', 0, TY, 'stairs');
m.ramp(40, 46, 18, 22, 'x', TY, 0, 'stairs');
m.box(4, 46, 17.6, 18, 'wall', 3, { y0: TY, tag: 'tunnel-wall' });
m.box(4, 46, 22, 22.4, 'wall', 3, { y0: TY, tag: 'tunnel-wall' });
// stairwell railings at ground level (entries open at the outer ends)
m.box(4, 10, 17.6, 18, 'rail', 1, { tag: 'well' });
m.box(4, 10, 22, 22.4, 'rail', 1, { tag: 'well' });
m.box(40, 46, 17.6, 18, 'rail', 1, { tag: 'well' });
m.box(40, 46, 22, 22.4, 'rail', 1, { tag: 'well' });
m.box(9.8, 10.2, 18, 22, 'rail', 1, { tag: 'well' });
m.box(39.8, 40.2, 18, 22, 'rail', 1, { tag: 'well' });
// flood water blocks the tunnel until the pumps run
m.box(10, 10.6, 18, 22, 'water', 3, { y0: TY, gate: 'pumps', tag: 'flood' });
m.box(39.4, 40, 18, 22, 'water', 3, { y0: TY, gate: 'pumps', tag: 'flood' });

// ---- Jungle: winding paths made of plant clumps, palms and rocks
const plants: [number, number, number][] = [
  // clearing
  [-14, 14, 2.2], [14, 12, 2], [-8, 24, 1.6], [12, 30, 1.8], [-18, 36, 2.4], [6, 38, 1.4], [18, 44, 1.6], [-12, 46, 1.5],
  // fern gully
  [-34, 40, 2.6], [-42, 22, 2.2], [-32, 14, 1.8], [-44, 4, 2], [-36, -14, 2.4], [-44, -30, 2.2], [-32, -40, 2.6], [-40, -46, 1.6],
  // grotto
  [-14, -14, 2.2], [12, -12, 2.4], [-16, -32, 1.8], [16, -30, 2], [-6, -4, 1.4], [8, 0, 1.6], [-18, -44, 1.8], [18, -44, 1.6],
  // boiler
  [30, 30, 1.6], [42, 40, 2], [34, 14, 1.4], [46, 6, 1.4], [30, -40, 1.6], [46, -44, 1.2],
];
for (const [x, z, r] of plants) m.circ(x, z, r, 'plant', 2.6, { tag: 'fern' });
const palms: [number, number][] = [[-20, 20], [20, 22], [-38, -2], [-28, 30], [10, -20], [-10, -22], [38, 34], [44, -12]];
for (const [x, z] of palms) m.circ(x, z, 0.55, 'palm', 9);
m.box(-6, 4, 14, 16, 'rock', 1.2, { tag: 'log' });
m.box(-40, -36, 30, 34, 'rock', 1.8);
m.box(36, 40, -18, -14, 'rock', 1.5);
m.box(-28, -26, -30, -24, 'rock', 1.6);

// ---- Zones
m.zone('clearing', 'Orchid Clearing', [{ minX: -24, maxX: 24, minZ: 8, maxZ: 50 }]);
m.zone('ferns', 'Fern Gully', [{ minX: -50, maxX: -24, minZ: -50, maxZ: 50 }]);
m.zone('falls', 'Waterfall Grotto', [{ minX: -24, maxX: 24, minZ: -50, maxZ: 8 }]);
m.zone('boiler', 'Boiler Room', [{ minX: 24, maxX: 50, minZ: -50, maxZ: 50 }]);
m.zone('canopy', 'Canopy Bridges', [
  { minX: -B1, maxX: B1, minZ: -B1, maxZ: -B0 }, { minX: -B1, maxX: B1, minZ: B0, maxZ: B1 },
  { minX: -B1, maxX: -B0, minZ: -B0, maxZ: B0 }, { minX: B0, maxX: B1, minZ: -B0, maxZ: B0 },
], CY);
m.zone('tunnel', 'Service Tunnel', [{ minX: 4, maxX: 46, minZ: 18, maxZ: 22 }], TY);

m.gate({ id: 'ferns', name: 'Fern Gully vines', price: 750, a: 'clearing', b: 'ferns', x: -23, y: 0, z: 28, kind: 'gate', effect: 'Cuts into Fern Gully: Waterfall Stairs, two wall-buys and a perk.' });
m.gate({ id: 'falls', name: 'Grotto vines', price: 1000, a: 'clearing', b: 'falls', x: 0, y: 0, z: 9, kind: 'gate', effect: 'Opens the Waterfall Grotto at the heart of the pavilion.' });
m.gate({ id: 'fernfalls', name: 'Gully–Grotto vines', price: 750, a: 'ferns', b: 'falls', x: -23, y: 0, z: -18, kind: 'gate', effect: 'Closes the jungle-floor loop (Loop A).' });
m.gate({ id: 'boiler', name: 'Boiler Room door', price: 1000, a: 'falls', b: 'boiler', x: 23, y: 0, z: -22, kind: 'gate', effect: 'The Boiler Room: power, the Ripening Press and the Keeper Stairs.' });
m.gate({ id: 'canopy', name: 'Waterfall Stairs gate', price: 1250, a: 'ferns', b: 'canopy', x: -33, y: CY, z: -4, kind: 'route', effect: 'Climb to the canopy bridges: cover your team from above.' });
m.gate({ id: 'pumps', name: 'Flooded service tunnel', price: 0, a: 'tunnel', b: 'clearing', x: 8, y: 0, z: 20, kind: 'objective', effect: 'Drains when the irrigation pumps restart (power): a shortcut from the Boiler Room to the Clearing.' });

m.entrance('c1', 'roof', -12, 40, 0, 'clearing', 'Roof vent');
m.entrance('c2', 'roof', 14, 18, 0, 'clearing', 'Roof vent');
m.entrance('c3', 'service', 0, 49.2, PI, 'clearing', 'Keeper door');
m.entrance('c4', 'hatch', -20, 11, 0, 'clearing', 'Drain grate');
m.entrance('f1', 'hatch', -46, 40, 0, 'ferns', 'Drain grate');
m.entrance('f2', 'roof', -46, -40, 0, 'ferns', 'Roof vent');
m.entrance('f3', 'service', -49.2, 12, PI / 2, 'ferns', 'Potting-shed door');
m.entrance('g1', 'roof', 0, -26, 0, 'falls', 'Roof vent');
m.entrance('g2', 'hatch', -12, -47, 0, 'falls', 'Drain grate');
m.entrance('g3', 'service', 20, -48.6, 0, 'falls', 'Keeper door');
m.entrance('b1', 'service', 49.2, -40, -PI / 2, 'boiler', 'Loading door');
m.entrance('b2', 'hatch', 40, 30, 0, 'boiler', 'Drain grate');
m.entrance('b3', 'roof', 34, -2 + 10, 0, 'boiler', 'Roof vent');
m.entrance('k1', 'roof', -30, -14, 0, 'canopy', 'Canopy vent', CY);
m.entrance('k2', 'roof', 30, 18, 0, 'canopy', 'Canopy vent', CY);
m.entrance('k3', 'roof', 10, -30, 0, 'canopy', 'Canopy vent', CY);
m.entrance('t1', 'hatch', 25, 20, PI / 2, 'tunnel', 'Sump hatch', TY);

m.use('k_twin', 'kiosk', -16, 20, PI / 2, 'clearing', 'Orchid stall', 'twin');
m.use('k_popper', 'kiosk', 20, 40, -PI / 2, 'clearing', 'Seed stall', 'popper');
m.use('k_smoothie', 'kiosk', -44, 30, PI / 2, 'ferns', 'Juice hut', 'smoothie');
m.use('k_static', 'kiosk', -46, -16, PI / 2, 'ferns', 'Mister control', 'static');
m.use('k_breaker', 'kiosk', -16, -4, PI / 2, 'falls', 'Grotto stall', 'breaker');
m.use('k_rang', 'kiosk', 16, -40, -PI / 2, 'falls', 'Grotto stall', 'rang');
m.use('k_frost', 'kiosk', 46, 12, -PI / 2, 'boiler', 'Cold-store', 'frost');
m.use('k_belt', 'kiosk', 30, -46, 0, 'boiler', 'Conveyor', 'belt');
m.use('k_cav', 'kiosk', -30, 12, PI / 2, 'canopy', 'Bridge stall', 'cavendish', CY);
m.use('k_pike', 'kiosk', 0, 31.6, PI, 'canopy', 'Bridge stall', 'pike', CY);
m.use('k_toffee', 'kiosk', 25, 21.6, PI, 'tunnel', 'Sump locker', 'toffee', TY);
m.use('cart', 'cart', 10, 40, 0, 'clearing', 'Fruit Cart');
m.circ(10, 40, 1.3, 'cart', 2);
m.use('crate0', 'crate', -8, -30, 0, 'falls', 'Mystery Produce Crate');
m.use('crate1', 'crate', -40, -6, 0, 'ferns', 'Mystery Produce Crate');
m.use('crate2', 'crate', 40, -8, 0, 'boiler', 'Mystery Produce Crate');
m.use('crate3', 'crate', -12, -31.4, 0, 'canopy', 'Mystery Produce Crate', undefined, CY);
m.use('press', 'press', 34, -36, 0, 'boiler', 'Ripening Press');
m.use('power', 'power', 46, -30, -PI / 2, 'boiler', 'Irrigation pumps');
m.use('perk_quick', 'perk', 12, -20, 0, 'falls', 'Quick Peel stand', 'quick');
m.use('perk_thick', 'perk', -40, -44, 0, 'ferns', 'Thick Hide stand', 'thick');
m.use('perk_paw', 'perk', 36, 44, PI, 'boiler', 'Helping Paw stand', 'paw');
m.use('perk_legs', 'perk', 31.4, -6, -PI / 2, 'canopy', 'Jungle Legs stand', 'legs', CY);
m.use('plant0', 'secret', -46, -48, 0, 'ferns', 'Hungry pitcher plant', '0');
m.use('plant1', 'secret', 6, -46, 0, 'falls', 'Hungry pitcher plant', '1');
m.use('plant2', 'secret', 30, 31.6, 0, 'canopy', 'Hungry pitcher plant', '2', CY);

m.mark('Orchid Clearing', 0, 30, 14);
m.mark('Fruit Cart', 10, 40, 3);
m.mark('Fern Gully', -38, 0, 14);
m.mark('Waterfall', 0, -40, 10);
m.mark('Waterfall Grotto', 0, -20, 14);
m.mark('Boiler Room', 38, -30, 12);
m.mark('Keeper Stairs', 38, 4, 5);
m.mark('Waterfall Stairs', -38, -4, 5);
m.mark('North Bridge', 0, -30, 26, CY);
m.mark('South Bridge', 0, 30, 26, CY);
m.mark('West Bridge', -30, 0, 26, CY);
m.mark('East Bridge', 30, 0, 26, CY);
m.mark('Service Tunnel', 25, 20, 22, TY);

export const GLASSHOUSE = m.done({
  id: 'glasshouse',
  name: 'Glasshouse After Dark',
  tagline: 'A humid rainforest pavilion with canopy bridges overhead.',
  blurb:
    'Winding jungle paths and short sightlines on the floor; canopy bridges six metres up let teammates cover the paths below. ' +
    'Restart the irrigation pumps in the Boiler Room to drain the service tunnel: a shortcut back to the Orchid Clearing.',
  tips: ['Short sightlines: shotguns and Static Bunch shine on the floor.', 'Hold the bridges with the Cavendish.', 'The tunnel is narrow: trap it with Toffee Pods.'],
  half: 55,
  starts: [
    { x: -3.3, y: 0, z: 42, yaw: 0 },
    { x: -1.1, y: 0, z: 42, yaw: 0 },
    { x: 1.1, y: 0, z: 42, yaw: 0 },
    { x: 3.3, y: 0, z: 42, yaw: 0 },
  ],
  startZone: 'clearing',
  links: [['canopy', 'boiler'], ['tunnel', 'boiler', 'pumps']],
  powerOpens: ['pumps'],
  bossSpawn: { x: 0, y: 0, z: -24 },
  secret: {
    name: 'Feed Me',
    clue: 'BOTANIST’S CHALKBOARD: “Our three pitcher plants are STARVING. Sticky treats only! One by the fern drain, one at the foot of the falls, one on the south bridge.”',
    clueAt: { x: -20, y: 1.6, z: 47 },
    reward: 'The plants spit out a Lunar Bunch for whoever fed the last one.',
  },
  events: ['feeding', 'flicker', 'mist'],
});
