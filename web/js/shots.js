/** The itinerary, in director order. `key` is the manual-mode camera number. */
import { Ringed } from './scenes/ringed.js';
import { RingFlight } from './scenes/ringflight.js';
import { Giant } from './scenes/giant.js';
import { Terra } from './scenes/terra.js';
import { Moon } from './scenes/moon.js';
import { Surface } from './scenes/surface.js';
import { Star } from './scenes/star.js';
import { Nebula } from './scenes/nebula.js';
import { BlackHole } from './scenes/blackhole.js';
import { Insignificance, Between } from './scenes/galaxy.js';

export const SHOTS = [
  { id: 'dawn', key: '1', title: 'Dawn behind the rings', make: (e, s) => new Ringed(e, s, 'dawn'), world: 'ringed-dawn', duration: 48, fadeIn: 1.4, fadeOut: 3.5 },
  { id: 'ice', key: '3', title: 'Among the ice', make: (e, s) => new RingFlight(e, s), world: 'ringflight', startScale: 0.92, duration: 46, fadeIn: 3, fadeOut: 3.5 },
  { id: 'storm', key: '4', title: 'The storm deep', make: (e, s) => new Giant(e, s), world: 'giant', duration: 54, fadeIn: 3, fadeOut: 3.5 },
  { id: 'frozen', key: '9', title: 'The frozen moon', make: (e, s) => new Moon(e, s), world: 'moon', duration: 44, fadeIn: 4, fadeOut: 3.5 },
  { id: 'sunrise', key: '5', title: 'First light', make: (e, s) => new Terra(e, s), world: 'terra', duration: 52, fadeIn: 4, fadeOut: 3.5 },
  { id: 'suns', key: '6', title: 'Two suns', make: (e, s) => new Surface(e, s), world: 'surface', startScale: 0.82, duration: 48, fadeIn: 4, fadeOut: 3.5 },
  { id: 'furnace', key: '8', title: 'The furnace', make: (e, s) => new Star(e, s), world: 'star', duration: 46, fadeIn: 3, fadeOut: 3.5, flareOut: true },
  { id: 'nursery', key: '7', title: 'The nursery', make: (e, s) => new Nebula(e, s), world: 'nebula', startScale: 0.9, duration: 56, fadeIn: 4, fadeOut: 4 },
  { id: 'maw', key: '0', title: 'The maw', make: (e, s) => new BlackHole(e, s), world: 'blackhole', duration: 58, fadeIn: 5, fadeOut: 4 },
  { id: 'insignificance', key: '-', title: 'Insignificance', make: (e, s) => new Insignificance(e, s), world: 'galaxy', duration: 60, fadeIn: 5, fadeOut: 4 },
  { id: 'between', key: '=', title: 'Between', make: (e, s) => new Between(e, s), world: 'void', duration: 46, fadeIn: 7, fadeOut: 5 },
  { id: 'pale', key: '2', title: 'The pale giant', make: (e, s) => new Ringed(e, s, 'pale'), world: 'ringed-pale', duration: 44, fadeIn: 6, fadeOut: 3.5 },
];

export const byId = (id) => SHOTS.findIndex((s) => s.id === id);
