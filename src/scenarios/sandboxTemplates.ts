import { M_EARTH_IN_SUN, M_JUPITER_IN_SUN, R_EARTH_KM, R_SUN_KM } from '../core/constants.ts';
import type { BodyClassification, CelestialBody, TextureStyle } from '../core/types.ts';
import { schwarzschildRadiusKm } from '../core/utils.ts';

export interface SandboxTemplate {
  id: string;
  label: string;
  classification: BodyClassification;
  defaultMassSolar: number;
  defaultRadiusKm: number;
  color: string;
  textureStyle: TextureStyle;
  luminositySolar?: number;
  fixedTemperatureK?: number;
  albedo?: number;
  atmosphereColor?: string;
  atmosphereOpacity?: number;
  rings?: CelestialBody['rings'];
  blackHole?: CelestialBody['blackHole'];
  description: string;
}

export const SANDBOX_TEMPLATES: SandboxTemplate[] = [
  {
    id: 'tpl_star_yellow',
    label: 'Solar-Type Star (G2V)',
    classification: 'star',
    defaultMassSolar: 1.0,
    defaultRadiusKm: R_SUN_KM,
    color: '#ffd089',
    textureStyle: 'sun',
    luminositySolar: 1.0,
    fixedTemperatureK: 5772,
    description: 'Main-sequence yellow star similar to our Sun.',
  },
  {
    id: 'tpl_star_blue',
    label: 'Blue Giant Star (O/B)',
    classification: 'star',
    defaultMassSolar: 4.5,
    defaultRadiusKm: R_SUN_KM * 2.8,
    color: '#95c7ff',
    textureStyle: 'blue_giant',
    luminositySolar: 120,
    fixedTemperatureK: 16500,
    description: 'Hot, massive luminous blue star.',
  },
  {
    id: 'tpl_star_red',
    label: 'Red Dwarf Star (M-type)',
    classification: 'star',
    defaultMassSolar: 0.25,
    defaultRadiusKm: R_SUN_KM * 0.3,
    color: '#ff8e63',
    textureStyle: 'red_dwarf',
    luminositySolar: 0.01,
    fixedTemperatureK: 3200,
    description: 'Cool, compact long-lived red dwarf star.',
  },
  {
    id: 'tpl_planet_earth',
    label: 'Oceanic Terrestrial Planet',
    classification: 'planet',
    defaultMassSolar: M_EARTH_IN_SUN,
    defaultRadiusKm: R_EARTH_KM,
    color: '#4c86c6',
    textureStyle: 'earth',
    albedo: 0.3,
    atmosphereColor: '#6cb4ff',
    atmosphereOpacity: 0.4,
    description: 'Temperate rocky planet with thin atmosphere.',
  },
  {
    id: 'tpl_planet_gas',
    label: 'Ringed Gas Giant',
    classification: 'planet',
    defaultMassSolar: M_JUPITER_IN_SUN * 0.5,
    defaultRadiusKm: 56000,
    color: '#d9bf91',
    textureStyle: 'saturn',
    albedo: 0.4,
    atmosphereColor: '#e6d3ac',
    atmosphereOpacity: 0.16,
    rings: { innerRatio: 1.32, outerRatio: 2.2, color: '#cbb792', opacity: 0.72 },
    description: 'Massive gas giant surrounded by icy rings.',
  },
  {
    id: 'tpl_planet_lava',
    label: 'Molten Super-Earth',
    classification: 'planet',
    defaultMassSolar: M_EARTH_IN_SUN * 3.5,
    defaultRadiusKm: R_EARTH_KM * 1.6,
    color: '#d1683f',
    textureStyle: 'lava',
    albedo: 0.12,
    fixedTemperatureK: 1450,
    description: 'High-density rocky world with glowing volcanic fissures.',
  },
  {
    id: 'tpl_planet_ice',
    label: 'Cryo Ice World',
    classification: 'planet',
    defaultMassSolar: M_EARTH_IN_SUN * 4.0,
    defaultRadiusKm: R_EARTH_KM * 2.1,
    color: '#8bc4e0',
    textureStyle: 'ice_world',
    albedo: 0.62,
    atmosphereColor: '#9ad3ed',
    atmosphereOpacity: 0.25,
    description: 'High-albedo frozen ocean planet.',
  },
  {
    id: 'tpl_moon',
    label: 'Natural Satellite (Moon)',
    classification: 'moon',
    defaultMassSolar: 3.7e-8,
    defaultRadiusKm: 1737,
    color: '#b7bcc4',
    textureStyle: 'moon',
    albedo: 0.12,
    description: 'Cratered rocky natural satellite.',
  },
  {
    id: 'tpl_asteroid',
    label: 'Rocky Asteroid',
    classification: 'asteroid',
    defaultMassSolar: 5e-11,
    defaultRadiusKm: 280,
    color: '#8f887d',
    textureStyle: 'asteroid',
    albedo: 0.1,
    description: 'Small low-mass minor body responding to planetary perturbations.',
  },
  {
    id: 'tpl_comet',
    label: 'Icy Comet',
    classification: 'comet',
    defaultMassSolar: 1e-15,
    defaultRadiusKm: 12,
    color: '#8ad9eb',
    textureStyle: 'comet',
    albedo: 0.05,
    description: 'Volatile-rich comet sporting a dynamic solar-wind tail.',
  },
  {
    id: 'tpl_black_hole',
    label: 'Black Hole',
    classification: 'black_hole',
    defaultMassSolar: 1e5,
    defaultRadiusKm: schwarzschildRadiusKm(1e5),
    color: '#e08d47',
    textureStyle: 'black_hole',
    blackHole: {
      usePseudoNewtonian: true,
      diskInnerRs: 2.4,
      diskOuterRs: 12.0,
      diskBrightness: 1.0,
      lensingStrength: 0.9,
      spinVisual: 0.55,
    },
    description: 'Compact gravitational sink with accretion disk and lensing halo.',
  },
];

export const SANDBOX_QUICK_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
}> = [
  { id: 'twin_stars', label: 'Add Binary Companion', description: 'Drops a solar companion star on an outer eccentric arc.' },
  { id: 'rogue_planet', label: 'Launch Rogue Planet', description: 'Sends a Jupiter-mass interloper crossing the inner system.' },
  { id: 'asteroid_cluster', label: 'Spawn Asteroid Swarm (8)', description: 'Creates 8 interacting physics asteroids around the primary.' },
];
