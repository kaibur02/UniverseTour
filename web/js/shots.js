/** The itinerary, in director order. `key` is the manual-mode camera number. */
import { Ringed } from './scenes/ringed.js';
import { RingFlight } from './scenes/ringflight.js';
import { Giant } from './scenes/giant.js';
import { Terra } from './scenes/terra.js';
import { Moon } from './scenes/moon.js';
import { Surface } from './scenes/surface.js';
import { Star } from './scenes/star.js';
import { Nursery } from './scenes/cliffs.js';
import { BlackHole } from './scenes/blackhole.js';
import { Insignificance } from './scenes/galaxy.js';
import { Between } from './scenes/between.js';

export const SHOTS = [
  { id: 'dawn', key: '1', title: 'Dawn behind the rings', make: (e, s) => new Ringed(e, s, 'dawn'), world: 'ringed-dawn', assets: ['ring_profile.png', 'saturn_bands.png'], duration: 48, fadeIn: 1.4, fadeOut: 3.5 },
  { id: 'ice', key: '3', title: 'Among the ice', make: (e, s) => new RingFlight(e, s), world: 'ringflight', startScale: 0.92, heavy: true, assets: ['shapes.bin', 'ring_profile.png', 'saturn_bands.png'], duration: 46, fadeIn: 3, fadeOut: 3.5 },
  { id: 'storm', key: '4', title: 'The storm deep', make: (e, s) => new Giant(e, s), world: 'giant', assets: ['juno_blues.jpg', 'juno_storms.jpg', 'jupiter_global.jpg'], duration: 54, fadeIn: 3, fadeOut: 3.5 },
  { id: 'frozen', key: '9', title: 'The frozen moon', make: (e, s) => new Moon(e, s), world: 'moon', assets: ['enceladus.jpg', 'saturn_bands.png', 'ring_profile.png'], duration: 44, fadeIn: 4, fadeOut: 3.5 },
  { id: 'sunrise', key: '5', title: 'First light', make: (e, s) => new Terra(e, s), world: 'terra', assets: ['earth_weather.jpg', 'earth_land.jpg', 'earth_night.jpg'], duration: 52, fadeIn: 4, fadeOut: 3.5 },
  { id: 'suns', key: '6', title: 'Two suns', make: (e, s) => new Surface(e, s), world: 'surface', startScale: 0.82, heavy: true, duration: 48, fadeIn: 4, fadeOut: 3.5 },
  { id: 'furnace', key: '8', title: 'The furnace', make: (e, s) => new Star(e, s), world: 'star', assets: ['sun304.jpg'], duration: 46, fadeIn: 3, fadeOut: 3.5, flareOut: true },
  { id: 'nursery', key: '7', title: 'The nursery', make: (e, s) => new Nursery(e, s), world: 'cliffs', assets: ['carina.jpg', 'carina_depth.jpg'], duration: 56, fadeIn: 4, fadeOut: 4 },
  { id: 'maw', key: '0', title: 'The maw', make: (e, s) => new BlackHole(e, s), world: 'blackhole', duration: 58, fadeIn: 5, fadeOut: 4 },
  { id: 'insignificance', key: '-', title: 'Insignificance', make: (e, s) => new Insignificance(e, s), world: 'galaxy', assets: ['m51.jpg', 'm51_companion.jpg', 'deepfield_sprites.jpg'], duration: 60, fadeIn: 5, fadeOut: 4 },
  { id: 'between', key: '=', title: 'Between', make: (e, s) => new Between(e, s), world: 'void', assets: ['deepfield_sprites.jpg', 'deepfield.jpg', 'sombrero.jpg', 'ngc1300.jpg', 'cartwheel.jpg', 'm51.jpg'], duration: 46, fadeIn: 7, fadeOut: 5 },
  { id: 'pale', key: '2', title: 'The pale giant', make: (e, s) => new Ringed(e, s, 'pale'), world: 'ringed-pale', assets: ['ring_profile.png', 'saturn_bands.png'], duration: 44, fadeIn: 6, fadeOut: 3.5 },
];

export const byId = (id) => SHOTS.findIndex((s) => s.id === id);
