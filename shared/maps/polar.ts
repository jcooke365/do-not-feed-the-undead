// POLAR PIER — an aquarium and frozen research dock.
//
//   Aquarium Lobby (start, trader) · West & East Viewing Tubes (narrow glass tunnels through the tanks)
//   Generator Room (west, power) · Research Shed (east, Ripening Press) · the Docks (open piers over icy water)
//
//   Loop A (indoor):  Lobby → West Tube → Generator Room → Docks → Main Pier → Lobby
//   Loop B (outdoor): Lobby → Main Pier → Cross Pier → East Pier → Research Shed → East Tube → Lobby
//   Power (heat) thaws the frozen service corridor: a second route from the Generator Room back to the Lobby.
import { MapBuilder } from './build';

const m = new MapBuilder();
const PI = Math.PI;
const WH = 2.6; // invisible-height for water so nobody hops in

// perimeter
m.box(-62, 62, -62, -60, 'wall', 5);
m.box(-62, 62, 60, 62, 'wall', 5);
m.box(-62, -60, -60, 60, 'wall', 5);
m.box(60, 62, -60, 60, 'wall', 5);

// ---- open water (north half) around the piers
const water = (x0: number, x1: number, z0: number, z1: number) => m.box(x0, x1, z0, z1, 'water', WH, { noShot: true, tag: 'sea' });
// row A z −60..−34 (piers: west −50..−44, main −6..6, east 44..50)
water(-60, -50, -60, -34); water(-44, -6, -60, -34); water(6, 44, -60, -34); water(50, 60, -60, -34);
// row B z −34..−26 (cross pier spans −50..50)
water(-60, -50, -34, -26); water(50, 60, -34, -26);
// row C z −26..−10
water(-60, -50, -26, -10); water(-44, -6, -26, -10); water(6, 44, -26, -10); water(50, 60, -26, -10);
// row D z −10..18 (generator room −58..−36, main pier, shed 36..58 up to z 10)
water(-60, -58, -10, 26); water(-36, -6, -10, 18); water(6, 36, -10, 18); water(58, 60, -10, 10);
water(36, 44, 10, 18); water(50, 60, 10, 18);

// ---- aquarium tanks (solid glass + water: they ARE the walls of the viewing tubes)
const tank = (x0: number, x1: number, z0: number, z1: number, tag: string) => m.box(x0, x1, z0, z1, 'tank', 5, { tag });
tank(-60, -50, 24, 60, 'kelp');
tank(-50, -20, 44, 60, 'shark');
tank(-44, -20, 24, 38, 'jelly');
tank(20, 44, 18, 38, 'coral');
tank(50, 60, 18, 60, 'seal');
tank(20, 50, 44, 60, 'penguin');

// ---- Aquarium Lobby x −20..20, z 18..58
m.wallX(-20, 20, 18, 'building', 6, [[-4, 4, 'pier']], 0.8);
m.wallX(-20, 20, 58, 'building', 6, [], 0.8);
m.wallZ(18, 58, -20, 'glass', 6, [[18, 24], [38, 44, 'wtube']], 0.6);
m.wallZ(18, 58, 20, 'glass', 6, [[38, 44, 'etube']], 0.6);
m.circ(0, 36, 3.2, 'tank', 4.5, { tag: 'cylinder' }); // central jellyfish column
m.box(-14, -8, 50, 52, 'counter', 1.1, { tag: 'tickets' });

// ---- frozen service corridor x −36..−20, z 18..24 (thawed by power)
m.box(-36, -20, 17.6, 18, 'wall', 4, { tag: 'corridor' });
m.box(-36, -20, 24, 24.4, 'wall', 4, { tag: 'corridor' });

// ---- Viewing tubes: corridors between the tanks (the tanks are their walls)
//   west tube: x −50..−20, z 38..44 and x −50..−44, z 24..38
//   east tube: x 20..50, z 38..44 and x 44..50, z 10..38

// ---- Generator Room x −58..−36, z −10..24
m.wallX(-58, -36, -10, 'building', 6, [[-50, -44, 'gendock']], 0.8);
m.wallX(-58, -36, 24, 'building', 6, [[-50, -44, 'gen']], 0.8);
m.wallZ(-10, 24, -36, 'building', 6, [[18, 24, 'heat']], 0.8);
m.box(-56, -50, -6, -2, 'machine', 2.6, { tag: 'generator' });
m.box(-42, -38, 2, 8, 'machine', 2, { tag: 'boiler' });
m.circ(-50, 12, 1.2, 'tank', 3, { tag: 'fuel' });

// ---- Research Shed x 36..58, z −10..10
m.wallX(36, 58, -10, 'building', 5, [[44, 50, 'sheddock']], 0.8);
m.wallX(36, 58, 10, 'building', 5, [[44, 50, 'shed']], 0.8);
m.wallZ(-10, 10, 36, 'building', 5, [], 0.8);
m.wallZ(-10, 10, 58, 'building', 5, [], 0.8);
m.box(52, 56, -6, 0, 'counter', 1.1, { tag: 'lab' });

// ---- dock clutter: crates, bollards, ice
for (const [x, z] of [[-3, -12], [3, -40], [-30, -31], [26, -29], [-47, -40], [47, -20], [0, 8]] as const) m.circ(x, z, 0.35, 'bollard', 0.9);
m.box(-4.5, -2, -22, -19, 'crate', 1.6);
m.box(2.5, 5, 0, 3, 'crate', 1.2);
m.box(-22, -18, -32.5, -29.8, 'crate', 1.8);
m.box(16, 20, -33, -30.5, 'crate', 1.2);
m.box(46.6, 47.4, -48, -45, 'ice', 1.4);
m.box(-47.4, -46.6, -26, -22, 'ice', 1.2);

// ---- Zones
m.zone('lobby', 'Aquarium Lobby', [{ minX: -20, maxX: 20, minZ: 18, maxZ: 58 }, { minX: -36, maxX: -20, minZ: 18, maxZ: 24 }]);
m.zone('wtube', 'West Viewing Tube', [{ minX: -50, maxX: -20, minZ: 38, maxZ: 44 }, { minX: -50, maxX: -44, minZ: 24, maxZ: 38 }]);
m.zone('etube', 'East Viewing Tube', [{ minX: 20, maxX: 50, minZ: 38, maxZ: 44 }, { minX: 44, maxX: 50, minZ: 10, maxZ: 38 }]);
m.zone('gen', 'Generator Room', [{ minX: -58, maxX: -36, minZ: -10, maxZ: 24 }]);
m.zone('shed', 'Research Shed', [{ minX: 36, maxX: 58, minZ: -10, maxZ: 10 }]);
m.zone('dock', 'Research Dock', [
  { minX: -6, maxX: 6, minZ: -60, maxZ: 18 }, { minX: -50, maxX: 50, minZ: -34, maxZ: -26 },
  { minX: -50, maxX: -44, minZ: -60, maxZ: -10 }, { minX: 44, maxX: 50, minZ: -60, maxZ: -10 },
]);

m.gate({ id: 'wtube', name: 'West Tube doors', price: 750, a: 'lobby', b: 'wtube', x: -19.5, y: 0, z: 41, kind: 'gate', effect: 'The West Viewing Tube: narrow, perfect for traps.' });
m.gate({ id: 'pier', name: 'Pier doors', price: 1000, a: 'lobby', b: 'dock', x: 0, y: 0, z: 17.5, kind: 'gate', effect: 'Out onto the Main Pier: long sightlines for precision weapons.' });
m.gate({ id: 'etube', name: 'East Tube doors', price: 1000, a: 'lobby', b: 'etube', x: 19.5, y: 0, z: 41, kind: 'gate', effect: 'The East Viewing Tube, toward the Research Shed.' });
m.gate({ id: 'gen', name: 'Generator Room door', price: 750, a: 'wtube', b: 'gen', x: -47, y: 0, z: 24.5, kind: 'gate', effect: 'The Generator Room: restore heat and power.' });
m.gate({ id: 'gendock', name: 'Generator dock door', price: 1000, a: 'gen', b: 'dock', x: -47, y: 0, z: -10.5, kind: 'gate', effect: 'From the Generator Room out to the West Pier (Loop A).' });
m.gate({ id: 'shed', name: 'Research Shed door', price: 750, a: 'etube', b: 'shed', x: 47, y: 0, z: 10.5, kind: 'gate', effect: 'The Research Shed and its Ripening Press.' });
m.gate({ id: 'sheddock', name: 'Shed dock door', price: 1000, a: 'shed', b: 'dock', x: 47, y: 0, z: -10.5, kind: 'gate', effect: 'From the Shed out to the East Pier (Loop B).' });
m.gate({ id: 'heat', name: 'Frozen service gate', price: 0, a: 'gen', b: 'lobby', x: -36, y: 0, z: 21, kind: 'objective', effect: 'Thaws when the heat comes back on (power): a second route to the trader.' });

m.entrance('l1', 'service', 0, 57.2, PI, 'lobby', 'Staff door');
m.entrance('l2', 'hatch', -18.6, 50, PI / 2, 'lobby', 'Tank hatch');
m.entrance('l3', 'vent', 18.6, 26, -PI / 2, 'lobby', 'Lobby vent');
m.entrance('w1', 'hatch', -47, 30, 0, 'wtube', 'Kelp-tank hatch');
m.entrance('w2', 'vent', -32, 38.6, 0, 'wtube', 'Tube vent');
m.entrance('e1', 'hatch', 47, 28, 0, 'etube', 'Coral-tank hatch');
m.entrance('e2', 'vent', 34, 43.4, PI, 'etube', 'Tube vent');
m.entrance('g1', 'service', -57.2, 4, PI / 2, 'gen', 'Fuel door');
m.entrance('g2', 'vent', -40, -9, 0, 'gen', 'Exhaust vent');
m.entrance('s1', 'service', 57.2, 2, -PI / 2, 'shed', 'Loading door');
m.entrance('s2', 'vent', 40, 9.2, PI, 'shed', 'Shed vent');
m.entrance('d1', 'icehole', 0, -56, 0, 'dock', 'Ice hole');
m.entrance('d2', 'icehole', -47, -56, 0, 'dock', 'Ice hole');
m.entrance('d3', 'icehole', 47, -56, 0, 'dock', 'Ice hole');
m.entrance('d4', 'icehole', -40, -30, 0, 'dock', 'Ice hole');
m.entrance('d5', 'icehole', 36, -30, 0, 'dock', 'Ice hole');

m.use('k_twin', 'kiosk', -16, 30, PI / 2, 'lobby', 'Gift kiosk', 'twin');
m.use('k_popper', 'kiosk', 16, 50, -PI / 2, 'lobby', 'Snack kiosk', 'popper');
m.use('k_toffee', 'kiosk', -32, 43.4, PI, 'wtube', 'Tube locker', 'toffee');
m.use('k_static', 'kiosk', 30, 38.6, 0, 'etube', 'Tube locker', 'static');
m.use('k_breaker', 'kiosk', -54, 6, PI / 2, 'gen', 'Tool rack', 'breaker');
m.use('k_smoothie', 'kiosk', -40, -6, 0, 'gen', 'Mess hall', 'smoothie');
m.use('k_cav', 'kiosk', 0, -52, 0, 'dock', 'Pier-end locker', 'cavendish');
m.use('k_pike', 'kiosk', -30, -27, PI, 'dock', 'Harpoon rack', 'pike');
m.use('k_rang', 'kiosk', 30, -27, PI, 'dock', 'Net shed', 'rang');
m.use('k_frost', 'kiosk', 54, 4, -PI / 2, 'shed', 'Sample freezer', 'frost');
m.use('k_belt', 'kiosk', 40, -6, PI / 2, 'shed', 'Conveyor', 'belt');
m.use('cart', 'cart', 6, 48, 0, 'lobby', 'Fruit Cart');
m.circ(6, 48, 1.3, 'cart', 2);
m.use('crate0', 'crate', -46, 10, 0, 'gen', 'Mystery Produce Crate');
m.use('crate1', 'crate', 48, 2, 0, 'shed', 'Mystery Produce Crate');
m.use('crate2', 'crate', 0, -24, 0, 'dock', 'Mystery Produce Crate');
m.use('crate3', 'crate', 47, 30, 0, 'etube', 'Mystery Produce Crate');
m.use('press', 'press', 41, 4, 0, 'shed', 'Ripening Press');
m.use('power', 'power', -56, 16, PI / 2, 'gen', 'Heat & power switch');
m.use('perk_quick', 'perk', -38, 43.4, PI, 'wtube', 'Quick Peel stand', 'quick');
m.use('perk_thick', 'perk', 4, -40, -PI / 2, 'dock', 'Thick Hide stand', 'thick');
m.use('perk_paw', 'perk', 38, 43.4, PI, 'etube', 'Helping Paw stand', 'paw');
m.use('perk_legs', 'perk', -47, -50, PI / 2, 'dock', 'Jungle Legs stand', 'legs');
m.use('bell0', 'secret', -47, -58.5, 0, 'dock', 'Buoy bell (west)', '0');
m.use('bell1', 'secret', 0, -58.5, 0, 'dock', 'Buoy bell (main)', '1');
m.use('bell2', 'secret', 47, -58.5, 0, 'dock', 'Buoy bell (east)', '2');

m.mark('Aquarium Lobby', 0, 38, 16);
m.mark('Jellyfish Column', 0, 36, 5);
m.mark('Fruit Cart', 6, 48, 3);
m.mark('West Tube', -35, 41, 12);
m.mark('East Tube', 35, 41, 12);
m.mark('Generator Room', -47, 7, 12);
m.mark('Research Shed', 47, 0, 11);
m.mark('Main Pier', 0, -20, 10);
m.mark('Pier End', 0, -52, 8);
m.mark('Cross Pier', 0, -30, 50);
m.mark('West Pier', -47, -45, 12);
m.mark('East Pier', 47, -45, 12);
m.mark('Service Corridor', -28, 21, 6);

export const POLAR = m.done({
  id: 'polar',
  name: 'Polar Pier',
  tagline: 'An aquarium and a frozen research dock under the aurora.',
  blurb:
    'Open piers over icy water give precision weapons room to shine; the glass viewing tubes are tight and reward traps and crowd control. ' +
    'Restore heat in the Generator Room to thaw the service gate: a second route back to the Fruit Cart.',
  tips: ['The piers are long and open: Cavendish and Pike.', 'The tubes are narrow: Toffee, Static, Peel Popper.', 'Heat thaws a shortcut from the Generator Room to the Lobby.'],
  half: 60,
  starts: [
    { x: -3.3, y: 0, z: 46, yaw: 0 },
    { x: -1.1, y: 0, z: 46, yaw: 0 },
    { x: 1.1, y: 0, z: 46, yaw: 0 },
    { x: 3.3, y: 0, z: 46, yaw: 0 },
  ],
  startZone: 'lobby',
  links: [],
  powerOpens: ['heat'],
  bossSpawn: { x: 0, y: 0, z: -30 },
  secret: {
    name: 'Tide Bells',
    clue: 'TIDE CHART (pinned by the ticket desk): “Low tide rings EAST, mid tide rings MAIN, high tide rings WEST. Ring them in tide order.”',
    clueAt: { x: -11, y: 1.6, z: 52.2 },
    reward: 'The aurora answers: everyone gets a free perk of their choice… well, Thick Hide.',
  },
  events: ['feeding', 'flicker', 'blizzard'],
});
