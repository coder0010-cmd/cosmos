import {
  C_AU_DAY,
  G_AU,
  GAUSS_K,
  M_EARTH_IN_SUN,
  M_JUPITER_IN_SUN,
  M_MOON_IN_SUN,
  R_EARTH_KM,
  R_SUN_KM,
} from '../core/constants.ts';
import type { CelestialBody, ScenarioDefinition, Vec3 } from '../core/types.ts';
import { schwarzschildRadiusKm } from '../core/utils.ts';

type BodyInit = Omit<CelestialBody, 'acceleration' | 'trail'>;

/**
 * Place a body at periapsis with exact vis-viva two-body velocity relative to `parent`,
 * rotated by true orbital phase angle `angleDeg` around ecliptic Y and inclination `incDeg`.
 */
function placeKeplerian(
  parentPos: Vec3,
  parentVel: Vec3,
  parentMass: number,
  bodyMass: number,
  semiMajorAu: number,
  eccentricity: number,
  inclinationDeg = 0,
  nodeAngleDeg = 0,
): { position: Vec3; velocity: Vec3 } {
  const e = Math.min(Math.max(eccentricity, 0), 0.995);
  const rPeri = semiMajorAu * (1 - e);
  const mu = G_AU * (parentMass + bodyMass);
  const vPeri = Math.sqrt((mu * (1 + e)) / rPeri);

  const inc = (inclinationDeg * Math.PI) / 180;
  const omega = (nodeAngleDeg * Math.PI) / 180;

  // In perifocal frame (XZ plane, Y ecliptic north): periapsis along +X, velocity along -Z (CCW seen from +Y)
  const px0 = rPeri;
  const py0 = 0;
  const pz0 = 0;

  const vx0 = 0;
  const vy0 = 0;
  const vz0 = -vPeri;

  // Tilt by inclination around X axis
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);
  const px1 = px0;
  const py1 = py0 * cosI - pz0 * sinI;
  const pz1 = py0 * sinI + pz0 * cosI;

  const vx1 = vx0;
  const vy1 = vy0 * cosI - vz0 * sinI;
  const vz1 = vy0 * sinI + vz0 * cosI;

  // Rotate around Y axis by nodeAngleDeg to spread planets gracefully across 3D space
  const cosO = Math.cos(omega);
  const sinO = Math.sin(omega);

  return {
    position: {
      x: parentPos.x + px1 * cosO + pz1 * sinO,
      y: parentPos.y + py1,
      z: parentPos.z - px1 * sinO + pz1 * cosO,
    },
    velocity: {
      x: parentVel.x + vx1 * cosO + vz1 * sinO,
      y: parentVel.y + vy1,
      z: parentVel.z - vx1 * sinO + vz1 * cosO,
    },
  };
}

function buildSolarSystemBodies(): BodyInit[] {
  const sun: BodyInit = {
    id: 'sun',
    name: 'Sun',
    classification: 'star',
    mass: 1.0,
    radiusKm: R_SUN_KM,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    rotationPeriodHr: 609.12,
    axialTiltDeg: 7.25,
    color: '#ffd089',
    secondaryColor: '#ff7b29',
    textureStyle: 'sun',
    luminositySolar: 1.0,
    fixedTemperatureK: 5772,
    description:
      'G2V main-sequence yellow dwarf containing 99.86% of the Solar System’s mass. Drives planetary climates and orbital dynamics.',
  };

  const mercuryOrb = placeKeplerian(sun.position, sun.velocity, 1, 1.6601e-7, 0.3871, 0.2056, 7.0, 28);
  const mercury: BodyInit = {
    id: 'mercury',
    name: 'Mercury',
    classification: 'planet',
    mass: 1.6601e-7,
    radiusKm: 2439.7,
    ...mercuryOrb,
    rotationPeriodHr: 1407.6,
    axialTiltDeg: 0.03,
    color: '#a89f94',
    textureStyle: 'mercury',
    albedo: 0.088,
    parentId: 'sun',
    description: 'Innermost rocky planet with the highest orbital eccentricity among the eight planets.',
  };

  const venusOrb = placeKeplerian(sun.position, sun.velocity, 1, 2.4478e-6, 0.7233, 0.0068, 3.39, 130);
  const venus: BodyInit = {
    id: 'venus',
    name: 'Venus',
    classification: 'planet',
    mass: 2.4478e-6,
    radiusKm: 6051.8,
    ...venusOrb,
    rotationPeriodHr: -5832.5,
    axialTiltDeg: 177.4,
    color: '#e6c58f',
    atmosphereColor: '#e9c893',
    atmosphereOpacity: 0.35,
    textureStyle: 'venus',
    albedo: 0.76,
    parentId: 'sun',
    description: 'Dense CO₂ atmosphere (runaway greenhouse raises surface far above equilibrium T_eq shown here).',
  };

  const earthMass = M_EARTH_IN_SUN;
  const earthOrb = placeKeplerian(sun.position, sun.velocity, 1, earthMass, 1.0, 0.0167, 0.0, 215);
  const earth: BodyInit = {
    id: 'earth',
    name: 'Earth',
    classification: 'planet',
    mass: earthMass,
    radiusKm: R_EARTH_KM,
    ...earthOrb,
    rotationPeriodHr: 23.93,
    axialTiltDeg: 23.44,
    color: '#4c86c6',
    secondaryColor: '#5da678',
    atmosphereColor: '#6cb4ff',
    atmosphereOpacity: 0.42,
    textureStyle: 'earth',
    albedo: 0.306,
    parentId: 'sun',
    description: 'Oceanic terrestrial world supporting complex life; orbits at 1.000 AU.',
  };

  // True lunar orbital distance ~0.00257 AU, placed relative to Earth position & velocity
  const moonOrb = placeKeplerian(earth.position, earth.velocity, earthMass, M_MOON_IN_SUN, 0.00257, 0.0549, 5.14, 45);
  const moon: BodyInit = {
    id: 'moon',
    name: 'Moon',
    classification: 'moon',
    mass: M_MOON_IN_SUN,
    radiusKm: 1737.4,
    ...moonOrb,
    rotationPeriodHr: 655.7,
    axialTiltDeg: 6.68,
    color: '#b7bcc4',
    textureStyle: 'moon',
    albedo: 0.12,
    parentId: 'earth',
    description: 'Earth’s sole natural satellite. Visual clearance is scaled outside Earth’s enlarged mesh.',
  };

  const marsOrb = placeKeplerian(sun.position, sun.velocity, 1, 3.2272e-7, 1.5237, 0.0934, 1.85, 310);
  const mars: BodyInit = {
    id: 'mars',
    name: 'Mars',
    classification: 'planet',
    mass: 3.2272e-7,
    radiusKm: 3389.5,
    ...marsOrb,
    rotationPeriodHr: 24.62,
    axialTiltDeg: 25.19,
    color: '#c66d4a',
    atmosphereColor: '#d98a66',
    atmosphereOpacity: 0.16,
    textureStyle: 'mars',
    albedo: 0.25,
    parentId: 'sun',
    description: 'Desert terrestrial planet hosting Olympus Mons and Valles Marineris.',
  };

  const ceresOrb = placeKeplerian(sun.position, sun.velocity, 1, 4.72e-10, 2.7675, 0.0758, 10.59, 80);
  const ceres: BodyInit = {
    id: 'ceres',
    name: 'Ceres',
    classification: 'dwarf_planet',
    mass: 4.72e-10,
    radiusKm: 469.7,
    ...ceresOrb,
    rotationPeriodHr: 9.07,
    color: '#8f9296',
    textureStyle: 'ceres',
    albedo: 0.09,
    parentId: 'sun',
    description: 'Largest body in the Main Asteroid Belt between Mars and Jupiter.',
  };

  const jupMass = M_JUPITER_IN_SUN;
  const jupOrb = placeKeplerian(sun.position, sun.velocity, 1, jupMass, 5.2044, 0.0489, 1.3, 18);
  const jupiter: BodyInit = {
    id: 'jupiter',
    name: 'Jupiter',
    classification: 'planet',
    mass: jupMass,
    radiusKm: 69911,
    ...jupOrb,
    rotationPeriodHr: 9.93,
    axialTiltDeg: 3.13,
    color: '#d4a678',
    secondaryColor: '#a36446',
    atmosphereColor: '#e0b98e',
    atmosphereOpacity: 0.18,
    textureStyle: 'jupiter',
    albedo: 0.503,
    parentId: 'sun',
    description: 'Largest planet in the Solar System, containing more than twice the mass of all other planets combined.',
  };

  const ioOrb = placeKeplerian(jupiter.position, jupiter.velocity, jupMass, 4.49e-8, 0.00282, 0.0041, 0.05, 0);
  const io: BodyInit = {
    id: 'io',
    name: 'Io',
    classification: 'moon',
    mass: 4.49e-8,
    radiusKm: 1821.6,
    ...ioOrb,
    color: '#d9bf66',
    textureStyle: 'io',
    albedo: 0.63,
    parentId: 'jupiter',
    description: 'Volcanically active Galilean moon heated by tidal resonance with Europa and Ganymede.',
  };

  const europaOrb = placeKeplerian(jupiter.position, jupiter.velocity, jupMass, 2.41e-8, 0.00449, 0.009, 0.47, 118);
  const europa: BodyInit = {
    id: 'europa',
    name: 'Europa',
    classification: 'moon',
    mass: 2.41e-8,
    radiusKm: 1560.8,
    ...europaOrb,
    color: '#c9c4ba',
    textureStyle: 'europa',
    albedo: 0.67,
    parentId: 'jupiter',
    description: 'Icy Galilean satellite concealing a global subsurface saltwater ocean.',
  };

  const ganymedeOrb = placeKeplerian(jupiter.position, jupiter.velocity, jupMass, 7.45e-8, 0.00715, 0.0013, 0.2, 236);
  const ganymede: BodyInit = {
    id: 'ganymede',
    name: 'Ganymede',
    classification: 'moon',
    mass: 7.45e-8,
    radiusKm: 2634.1,
    ...ganymedeOrb,
    color: '#9c958b',
    textureStyle: 'ganymede',
    albedo: 0.43,
    parentId: 'jupiter',
    description: 'Largest moon in the Solar System, larger than Mercury and generating its own magnetosphere.',
  };

  const satMass = 2.8588e-4;
  const satOrb = placeKeplerian(sun.position, sun.velocity, 1, satMass, 9.5826, 0.0565, 2.49, 148);
  const saturn: BodyInit = {
    id: 'saturn',
    name: 'Saturn',
    classification: 'planet',
    mass: satMass,
    radiusKm: 58232,
    ...satOrb,
    rotationPeriodHr: 10.7,
    axialTiltDeg: 26.73,
    color: '#dec696',
    secondaryColor: '#bfa16c',
    atmosphereColor: '#e6d3ac',
    atmosphereOpacity: 0.16,
    textureStyle: 'saturn',
    rings: { innerRatio: 1.28, outerRatio: 2.38, color: '#cbb792', opacity: 0.78 },
    albedo: 0.342,
    parentId: 'sun',
    description: 'Ringed gas giant composed largely of hydrogen and helium; lowest mean density of any planet.',
  };

  const titanOrb = placeKeplerian(saturn.position, saturn.velocity, satMass, 6.76e-8, 0.00817, 0.0288, 0.35, 90);
  const titan: BodyInit = {
    id: 'titan',
    name: 'Titan',
    classification: 'moon',
    mass: 6.76e-8,
    radiusKm: 2574.7,
    ...titanOrb,
    color: '#d4a15e',
    atmosphereColor: '#d99e4c',
    atmosphereOpacity: 0.32,
    textureStyle: 'titan',
    albedo: 0.22,
    parentId: 'saturn',
    description: 'Saturn’s largest moon featuring a dense nitrogen-methane atmosphere and hydrocarbon seas.',
  };

  const uranusOrb = placeKeplerian(sun.position, sun.velocity, 1, 4.3662e-5, 19.191, 0.0472, 0.77, 252);
  const uranus: BodyInit = {
    id: 'uranus',
    name: 'Uranus',
    classification: 'planet',
    mass: 4.3662e-5,
    radiusKm: 25362,
    ...uranusOrb,
    rotationPeriodHr: -17.24,
    axialTiltDeg: 97.77,
    color: '#8cc5d1',
    atmosphereColor: '#9ad0db',
    atmosphereOpacity: 0.25,
    textureStyle: 'uranus',
    rings: { innerRatio: 1.45, outerRatio: 1.62, color: '#7fa1aa', opacity: 0.28 },
    albedo: 0.3,
    parentId: 'sun',
    description: 'Ice giant rotating nearly sideways with an axial obliquity of 97.8°.',
  };

  const neptuneOrb = placeKeplerian(sun.position, sun.velocity, 1, 5.1514e-5, 30.07, 0.0086, 1.77, 326);
  const neptune: BodyInit = {
    id: 'neptune',
    name: 'Neptune',
    classification: 'planet',
    mass: 5.1514e-5,
    radiusKm: 24622,
    ...neptuneOrb,
    rotationPeriodHr: 16.11,
    axialTiltDeg: 28.32,
    color: '#4674c9',
    atmosphereColor: '#5d91eb',
    atmosphereOpacity: 0.3,
    textureStyle: 'neptune',
    albedo: 0.29,
    parentId: 'sun',
    description: 'Outermost major planet discovered via gravitational perturbation predictions.',
  };

  const plutoOrb = placeKeplerian(sun.position, sun.velocity, 1, 6.55e-9, 39.482, 0.2488, 17.16, 40);
  const pluto: BodyInit = {
    id: 'pluto',
    name: 'Pluto',
    classification: 'dwarf_planet',
    mass: 6.55e-9,
    radiusKm: 1188.3,
    ...plutoOrb,
    rotationPeriodHr: -153.3,
    axialTiltDeg: 122.5,
    color: '#b8a596',
    textureStyle: 'pluto',
    albedo: 0.58,
    parentId: 'sun',
    description: 'Kuiper Belt dwarf planet on an eccentric, 17°-inclined orbit resonant with Neptune.',
  };

  // Halley's Comet (1P/Halley) started near perihelion passage (a=17.834 AU, e=0.967, inclined retrograde!)
  const halleyOrb = placeKeplerian(sun.position, sun.velocity, 1, 1.1e-16, 17.834, 0.967, 162.26, 200);
  const halley: BodyInit = {
    id: 'halley',
    name: '1P/Halley',
    classification: 'comet',
    mass: 1.1e-16,
    radiusKm: 5.5,
    ...halleyOrb,
    color: '#8cd9eb',
    textureStyle: 'comet',
    albedo: 0.04,
    parentId: 'sun',
    description: 'Famous periodic comet on a steep retrograde orbit; coma/tail dynamically points away from the Sun.',
  };

  // Compensate barycentric drift so Sun-planet system stays anchored
  const bodies = [
    sun,
    mercury,
    venus,
    earth,
    moon,
    mars,
    ceres,
    jupiter,
    io,
    europa,
    ganymede,
    saturn,
    titan,
    uranus,
    neptune,
    pluto,
    halley,
  ];
  return zeroLinearMomentum(bodies);
}

function zeroLinearMomentum(bodies: BodyInit[]): BodyInit[] {
  let totalM = 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  for (const b of bodies) {
    totalM += b.mass;
    px += b.mass * b.velocity.x;
    py += b.mass * b.velocity.y;
    pz += b.mass * b.velocity.z;
  }
  if (totalM <= 0) return bodies;
  const vx0 = px / totalM;
  const vy0 = py / totalM;
  const vz0 = pz / totalM;
  return bodies.map((b) => ({
    ...b,
    velocity: {
      x: b.velocity.x - vx0,
      y: b.velocity.y - vy0,
      z: b.velocity.z - vz0,
    },
  }));
}

function buildBinaryStarBodies(): BodyInit[] {
  // Alpha Centauri–inspired unequal binary pair orbiting mutual barycenter
  const m1 = 1.1;
  const m2 = 0.85;
  const sep = 1.6; // AU
  const e = 0.25;
  const mu = G_AU * (m1 + m2);
  const rPeri = sep * (1 - e);
  const vRel = Math.sqrt((mu * (1 + e)) / rPeri);

  const r1 = (m2 / (m1 + m2)) * rPeri;
  const r2 = (m1 / (m1 + m2)) * rPeri;
  const v1 = (m2 / (m1 + m2)) * vRel;
  const v2 = (m1 / (m1 + m2)) * vRel;

  const starA: BodyInit = {
    id: 'star_a',
    name: 'Rigil A',
    classification: 'star',
    mass: m1,
    radiusKm: R_SUN_KM * 1.15,
    position: { x: -r1, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: v1 },
    color: '#ffe0a3',
    secondaryColor: '#ffaa55',
    textureStyle: 'sun',
    luminositySolar: 1.5,
    fixedTemperatureK: 5900,
    description: 'Primary G-type star in a mutual eccentric barycentric orbit.',
  };
  const starB: BodyInit = {
    id: 'star_b',
    name: 'Rigil B',
    classification: 'star',
    mass: m2,
    radiusKm: R_SUN_KM * 0.88,
    position: { x: r2, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: -v2 },
    color: '#ffb074',
    secondaryColor: '#e0632b',
    textureStyle: 'red_dwarf',
    luminositySolar: 0.55,
    fixedTemperatureK: 4900,
    description: 'Secondary K-type companion star orbiting the shared center of mass.',
  };

  // Circumbinary exoplanet (P-type) orbiting total mass well beyond stability limit
  const p1Orb = placeKeplerian({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, m1 + m2, 4e-5, 4.6, 0.04, 2.5, 40);
  const planet1: BodyInit = {
    id: 'cb_planet_1',
    name: 'Tatooine I',
    classification: 'planet',
    mass: 4e-5,
    radiusKm: R_EARTH_KM * 3.8,
    ...p1Orb,
    color: '#7aa8d6',
    atmosphereColor: '#8ec0f2',
    atmosphereOpacity: 0.28,
    textureStyle: 'terrestrial',
    albedo: 0.34,
    description: 'Circumbinary (P-type) super-Earth orbiting outside the binary critical stability zone.',
  };

  const p2Orb = placeKeplerian({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, m1 + m2, 6e-4, 7.2, 0.02, 0.8, 195);
  const planet2: BodyInit = {
    id: 'cb_planet_2',
    name: 'Binaris II',
    classification: 'planet',
    mass: 6e-4,
    radiusKm: 52000,
    ...p2Orb,
    color: '#c9a97f',
    textureStyle: 'gas_giant',
    rings: { innerRatio: 1.35, outerRatio: 2.05, color: '#bfa882', opacity: 0.62 },
    albedo: 0.45,
    description: 'Outer ringed circumbinary gas giant perturbed subtly by both stellar potentials.',
  };

  // Distant rogue comet sampling the binary well
  const cOrb = placeKeplerian({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, m1 + m2, 1e-15, 6.2, 0.65, 22, 115);
  const comet: BodyInit = {
    id: 'bin_comet',
    name: 'C/Binary-1',
    classification: 'comet',
    mass: 1e-15,
    radiusKm: 8,
    ...cOrb,
    color: '#88d6e8',
    textureStyle: 'comet',
    albedo: 0.05,
    description: 'Eccentric comet interacting with the shifting dual-star gravitational field.',
  };

  return zeroLinearMomentum([starA, starB, planet1, planet2, comet]);
}

/**
 * Chenciner–Montgomery Figure-8 equal-mass three-body choreography (exact published ICs).
 * Period T_norm ≈ 6.32591398; scaled to M = 1 M☉, L = 1 AU -> T ≈ 367.7 days.
 */
export function buildFigure8Bodies(): BodyInit[] {
  const m = 1.0;
  const vScale = GAUSS_K; // sqrt(G_AU * 1 / 1)
  const r1x = 0.97000436;
  const r1z = -0.24308753;
  const v3x = -0.93240737 * vScale;
  const v3z = -0.86473146 * vScale;

  return [
    {
      id: 'fig8_a',
      name: 'Body α',
      classification: 'star',
      mass: m,
      radiusKm: R_SUN_KM * 0.9,
      position: { x: -r1x, y: 0, z: -r1z },
      velocity: { x: -v3x * 0.5, y: 0, z: -v3z * 0.5 },
      color: '#f2c179',
      secondaryColor: '#e07a3d',
      textureStyle: 'sun',
      luminositySolar: 1,
      fixedTemperatureK: 5600,
      description: 'Chenciner–Montgomery periodic equal-mass figure-8 solution (body 1 of 3).',
    },
    {
      id: 'fig8_b',
      name: 'Body β',
      classification: 'star',
      mass: m,
      radiusKm: R_SUN_KM * 0.9,
      position: { x: r1x, y: 0, z: r1z },
      velocity: { x: -v3x * 0.5, y: 0, z: -v3z * 0.5 },
      color: '#88c5ff',
      secondaryColor: '#487fd6',
      textureStyle: 'blue_giant',
      luminositySolar: 1.4,
      fixedTemperatureK: 8200,
      description: 'Chenciner–Montgomery periodic equal-mass figure-8 solution (body 2 of 3).',
    },
    {
      id: 'fig8_c',
      name: 'Body γ',
      classification: 'star',
      mass: m,
      radiusKm: R_SUN_KM * 0.9,
      position: { x: 0, y: 0, z: 0 },
      velocity: { x: v3x, y: 0, z: v3z },
      color: '#f29579',
      secondaryColor: '#c94c38',
      textureStyle: 'red_dwarf',
      luminositySolar: 0.7,
      fixedTemperatureK: 4300,
      description: 'Chenciner–Montgomery periodic equal-mass figure-8 solution (body 3 of 3).',
    },
  ];
}

function buildLagrangeThreeBody(): BodyInit[] {
  // Equilateral Lagrange L4/L5 choreography: 3 equal masses rotating at omega = sqrt(3*G*M/r^3)
  const m = 0.8;
  const R = 1.2; // distance from barycenter
  const s = Math.sqrt(3) * R; // side length
  const omega = Math.sqrt((3 * G_AU * m) / (s * s * s));
  const v = omega * R;

  return [0, 120, 240].map((deg, idx) => {
    const rad = (deg * Math.PI) / 180;
    const names = ['Lagrange α', 'Lagrange β', 'Lagrange γ'];
    const styles: BodyInit['textureStyle'][] = ['sun', 'blue_giant', 'red_dwarf'];
    const colors = ['#f2c179', '#88c5ff', '#f08a6c'];
    return {
      id: `lag_${idx}`,
      name: names[idx],
      classification: 'star',
      mass: m,
      radiusKm: R_SUN_KM * 0.85,
      position: { x: R * Math.cos(rad), y: 0, z: R * Math.sin(rad) },
      velocity: { x: -v * Math.sin(rad), y: 0, z: v * Math.cos(rad) },
      color: colors[idx],
      textureStyle: styles[idx],
      luminositySolar: 0.8,
      fixedTemperatureK: 5400 - idx * 300,
      description: 'Exact equilateral triangular Lagrange configuration (equal-mass periodic solution).',
    };
  });
}

function buildChaoticThreeBody(): BodyInit[] {
  // Burrau/Pythagorean-inspired 3-4-5 right-triangle asymmetric problem
  const mScale = 0.5;
  const s = 0.5;
  return zeroLinearMomentum([
    {
      id: 'pyth_1',
      name: 'Pyth A (3M)',
      classification: 'star',
      mass: 3 * mScale,
      radiusKm: R_SUN_KM,
      position: { x: s, y: 0, z: 3 * s },
      velocity: { x: 0, y: 0, z: 0 },
      color: '#f2c179',
      textureStyle: 'sun',
      luminositySolar: 1.3,
      fixedTemperatureK: 6100,
      description: 'Pythagorean 3-4-5 initial condition (mass 3) released from rest.',
    },
    {
      id: 'pyth_2',
      name: 'Pyth B (4M)',
      classification: 'star',
      mass: 4 * mScale,
      radiusKm: R_SUN_KM * 1.15,
      position: { x: -2 * s, y: 0, z: -s },
      velocity: { x: 0, y: 0, z: 0 },
      color: '#88c5ff',
      textureStyle: 'blue_giant',
      luminositySolar: 2.0,
      fixedTemperatureK: 8500,
      description: 'Pythagorean 3-4-5 initial condition (mass 4) released from rest.',
    },
    {
      id: 'pyth_3',
      name: 'Pyth C (5M)',
      classification: 'star',
      mass: 5 * mScale,
      radiusKm: R_SUN_KM * 1.3,
      position: { x: s, y: 0, z: -s },
      velocity: { x: 0, y: 0, z: 0 },
      color: '#f08a6c',
      textureStyle: 'red_dwarf',
      luminositySolar: 0.9,
      fixedTemperatureK: 4700,
      description: 'Pythagorean 3-4-5 initial condition (mass 5) released from rest; chaotic close passages ensue.',
    },
  ]);
}

function buildPlanetaryCollisionBodies(): BodyInit[] {
  // Giant-impact oblique collision inspired by the Theia hypothesis (Earth + Mars-sized impactor)
  // Using elevated collision radius scale (scenario sets collisionRadiusScale: 1.0 with scaled planetary radii)
  // Wait: to keep mass/physics exact while making impact visibly clear, place them with true colliding impact parameter
  // and give generous visual/collision radii matching a closer zoom scale (sceneScale = 18000!).
  const mEarth = M_EARTH_IN_SUN * 0.9;
  const mTheia = M_EARTH_IN_SUN * 0.14;
  // ~0.0008 AU = ~120,000 km separation!
  return zeroLinearMomentum([
    {
      id: 'proto_earth',
      name: 'Proto-Earth',
      classification: 'planet',
      mass: mEarth,
      radiusKm: 6200,
      position: { x: -0.00018, y: 0, z: 0 },
      velocity: { x: 0.0005, y: 0, z: 0.00004 },
      color: '#5c8ec4',
      secondaryColor: '#d97736',
      atmosphereColor: '#7eb7ff',
      atmosphereOpacity: 0.35,
      textureStyle: 'terrestrial',
      albedo: 0.3,
      fixedTemperatureK: 340,
      description: 'Early molten-crust proto-Earth awaiting an oblique giant impact.',
    },
    {
      id: 'theia',
      name: 'Theia',
      classification: 'planet',
      mass: mTheia,
      radiusKm: 3400,
      position: { x: 0.00062, y: 0.00004, z: -0.00015 },
      velocity: { x: -0.0034, y: -0.0001, z: 0.00072 },
      color: '#c9784f',
      secondaryColor: '#753922',
      textureStyle: 'lava',
      albedo: 0.18,
      fixedTemperatureK: 680,
      description: 'Mars-sized protoplanet on an oblique collision trajectory conserving total linear momentum.',
    },
    // Debris ring of small planetesimals reacting to the collision gravity
    ...Array.from({ length: 12 }, (_, i) => {
      const ang = (i / 12) * Math.PI * 2;
      const dist = 0.00095 + (i % 3) * 0.00022;
      const vOrb = Math.sqrt((G_AU * (mEarth + mTheia)) / dist);
      return {
        id: `debris_${i}`,
        name: `Planetesimal ${i + 1}`,
        classification: 'asteroid' as const,
        mass: M_EARTH_IN_SUN * 0.0008,
        radiusKm: 280 + (i % 4) * 90,
        position: { x: Math.cos(ang) * dist, y: ((i % 3) - 1) * 0.00004, z: Math.sin(ang) * dist },
        velocity: { x: -Math.sin(ang) * vOrb, y: 0, z: Math.cos(ang) * vOrb },
        color: '#9e8f82',
        textureStyle: 'asteroid' as const,
        albedo: 0.1,
        description: 'Surrounding protoplanetary fragment responding to post-impact mass redistribution.',
      };
    }),
  ]);
}

function buildStableResonantSystem(): BodyInit[] {
  // Compact resonant chain inspired by TRAPPIST-1 around an ultra-cool red dwarf (0.09 M☉)
  const mStar = 0.09;
  const star: BodyInit = {
    id: 'trappist_star',
    name: 'Kestrel-1',
    classification: 'star',
    mass: mStar,
    radiusKm: R_SUN_KM * 0.12,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    color: '#ff9666',
    secondaryColor: '#c93c28',
    textureStyle: 'red_dwarf',
    luminositySolar: 0.00055,
    fixedTemperatureK: 2566,
    description: 'Ultra-cool M8V red dwarf anchoring a tightly packed, Laplace-resonant terrestrial system.',
  };

  // Semi-major axes matching approximate 8:5, 5:3, 3:2, 3:2 mean-motion ratios
  const planetsSpec: Array<{
    name: string;
    a: number;
    e: number;
    mEarth: number;
    rEarth: number;
    style: BodyInit['textureStyle'];
    color: string;
    phase: number;
    atmo?: string;
  }> = [
    { name: 'Kestrel b', a: 0.0115, e: 0.004, mEarth: 1.0, rEarth: 1.12, style: 'lava', color: '#c47b5a', phase: 10 },
    { name: 'Kestrel c', a: 0.0158, e: 0.005, mEarth: 1.15, rEarth: 1.1, style: 'venus', color: '#d4b487', phase: 92, atmo: '#e0c094' },
    { name: 'Kestrel d', a: 0.0223, e: 0.003, mEarth: 0.39, rEarth: 0.78, style: 'mars', color: '#b57b63', phase: 175 },
    { name: 'Kestrel e', a: 0.0293, e: 0.004, mEarth: 0.69, rEarth: 0.92, style: 'earth', color: '#4d87b8', phase: 255, atmo: '#6bb5ff' },
    { name: 'Kestrel f', a: 0.0385, e: 0.005, mEarth: 1.04, rEarth: 1.05, style: 'ice_world', color: '#8ab4cf', phase: 320, atmo: '#9ec8e6' },
    { name: 'Kestrel g', a: 0.0468, e: 0.003, mEarth: 1.32, rEarth: 1.13, style: 'ice_world', color: '#6f96b8', phase: 42 },
  ];

  const planets: BodyInit[] = planetsSpec.map((p, idx) => {
    const m = p.mEarth * M_EARTH_IN_SUN;
    const orb = placeKeplerian(star.position, star.velocity, mStar, m, p.a, p.e, (idx % 2) * 0.25, p.phase);
    return {
      id: `kestrel_${idx}`,
      name: p.name,
      classification: 'planet',
      mass: m,
      radiusKm: p.rEarth * R_EARTH_KM,
      ...orb,
      color: p.color,
      atmosphereColor: p.atmo,
      atmosphereOpacity: p.atmo ? 0.3 : undefined,
      textureStyle: p.style,
      albedo: 0.3,
      parentId: star.id,
      description: `Compact resonant terrestrial exoplanet #${idx + 1}; maintains long-term Hill stability.`,
    };
  });

  return zeroLinearMomentum([star, ...planets]);
}

function buildUnstableSystem(): BodyInit[] {
  // Tightly packed gas giants violating mutual Hill radius stability -> dramatic scattering & ejections!
  const star: BodyInit = {
    id: 'chaos_star',
    name: 'Vespera',
    classification: 'star',
    mass: 1.0,
    radiusKm: R_SUN_KM,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    color: '#ffe0a8',
    textureStyle: 'sun',
    luminositySolar: 1.1,
    fixedTemperatureK: 5900,
    description: 'Solar-type star hosting four over-packed gas giants below the Gladman Hill stability limit.',
  };

  const giants: Array<{
    name: string;
    a: number;
    e: number;
    mJup: number;
    inc: number;
    phase: number;
    style: BodyInit['textureStyle'];
    color: string;
  }> = [
    { name: 'Goliath I', a: 1.0, e: 0.14, mJup: 6.0, inc: 0.5, phase: 0, style: 'jupiter', color: '#cf966b' },
    { name: 'Goliath II', a: 1.32, e: 0.12, mJup: 8.5, inc: 3.5, phase: 38, style: 'gas_giant', color: '#c9a677' },
    { name: 'Goliath III', a: 1.66, e: 0.18, mJup: 7.0, inc: -4.0, phase: 110, style: 'neptune', color: '#5c82c9' },
    { name: 'Goliath IV', a: 2.02, e: 0.15, mJup: 5.5, inc: 2.2, phase: 225, style: 'uranus', color: '#78b0bf' },
    { name: 'Scout Minor', a: 1.48, e: 0.08, mJup: 0.05, inc: 1.2, phase: 72, style: 'lava', color: '#c46c51' },
  ];

  const planets: BodyInit[] = giants.map((g, idx) => {
    const m = g.mJup * M_JUPITER_IN_SUN;
    const orb = placeKeplerian(star.position, star.velocity, 1.0, m, g.a, g.e, g.inc, g.phase);
    return {
      id: `unstable_${idx}`,
      name: g.name,
      classification: 'planet',
      mass: m,
      radiusKm: g.mJup > 1 ? 72000 : 14000,
      ...orb,
      color: g.color,
      textureStyle: g.style,
      albedo: 0.4,
      parentId: star.id,
      description: 'Closely spaced massive giant experiencing strong mutual gravitational perturbations.',
    };
  });

  return zeroLinearMomentum([star, ...planets]);
}

function buildBlackHoleEnvironment(): BodyInit[] {
  // Inspired by Sagittarius A*: 4.3e6 M☉ supermassive black hole (true r_s ≈ 0.0849 AU!)
  const bhMass = 4.3e6;
  const rsAu = (2 * G_AU * bhMass) / (C_AU_DAY * C_AU_DAY); // ~0.0849 AU

  const bh: BodyInit = {
    id: 'sgr_a',
    name: 'Aetheris A* (SMBH)',
    classification: 'black_hole',
    mass: bhMass,
    radiusKm: schwarzschildRadiusKm(bhMass),
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    color: '#e08d47',
    textureStyle: 'black_hole',
    visualRadiusOverride: undefined,
    blackHole: {
      usePseudoNewtonian: true,
      diskInnerRs: 2.2,
      diskOuterRs: 14.0,
      diskBrightness: 1.15,
      lensingStrength: 1.0,
      spinVisual: 0.65,
      visualHorizonAu: rsAu,
    },
    description:
      'Supermassive black hole (4.3 × 10⁶ M☉, true rₛ ≈ 0.085 AU). Uses optional Paczyński–Wiita pseudo-Newtonian approximation for relativistic-like orbital precession & ISCO capture.',
  };

  // S-stars orbiting close to the SMBH (compressed AU scale to showcase rapid relativistic-like arcs)
  const starsSpec: Array<{
    name: string;
    a: number;
    e: number;
    inc: number;
    node: number;
    mass: number;
    color: string;
    style: BodyInit['textureStyle'];
    temp: number;
  }> = [
    { name: 'S2-Analog', a: 4.2, e: 0.78, inc: 34, node: 15, mass: 14, color: '#9ccbff', style: 'blue_giant', temp: 28000 },
    { name: 'S14-Analog', a: 5.5, e: 0.62, inc: 112, node: 125, mass: 8, color: '#c4dcff', style: 'blue_giant', temp: 19500 },
    { name: 'S38-Analog', a: 6.4, e: 0.55, inc: -28, node: 220, mass: 4.5, color: '#ffd99e', style: 'sun', temp: 6200 },
    { name: 'S62-Analog', a: 3.1, e: 0.72, inc: 68, node: 295, mass: 2.4, color: '#ffd08f', style: 'sun', temp: 5800 },
    { name: 'Red Giant K1', a: 8.6, e: 0.28, inc: 16, node: 75, mass: 6.0, color: '#f2956b', style: 'red_dwarf', temp: 3900 },
  ];

  const stars: BodyInit[] = starsSpec.map((s, idx) => {
    const orb = placeKeplerian(bh.position, bh.velocity, bhMass, s.mass, s.a, s.e, s.inc, s.node);
    return {
      id: `s_star_${idx}`,
      name: s.name,
      classification: 'star',
      mass: s.mass,
      radiusKm: R_SUN_KM * (1.2 + s.mass * 0.15),
      ...orb,
      color: s.color,
      textureStyle: s.style,
      luminositySolar: Math.pow(s.mass, 2.2),
      fixedTemperatureK: s.temp,
      parentId: bh.id,
      description: 'High-velocity star on a steeply inclined orbit around the central SMBH.',
    };
  });

  // Stream of 10 actual physics test bodies tracing near-ISCO accretion trajectories
  const probes: BodyInit[] = Array.from({ length: 10 }, (_, i) => {
    const a = 1.45 + i * 0.32;
    const e = 0.08 + (i % 3) * 0.09;
    const orb = placeKeplerian(bh.position, bh.velocity, bhMass, 1e-6, a, e, ((i % 4) - 1.5) * 3.5, i * 36);
    return {
      id: `bh_stream_${i}`,
      name: `Accretion Clump ${i + 1}`,
      classification: 'asteroid',
      mass: 1e-6,
      radiusKm: 4000,
      ...orb,
      color: '#e8b67d',
      textureStyle: 'lava',
      parentId: bh.id,
      description: 'Simulated gas clump orbiting inside the inner accretion zone under SMBH gravity.',
    };
  });

  return zeroLinearMomentum([bh, ...stars, ...probes]);
}

function buildCustomStarterBodies(): BodyInit[] {
  const star: BodyInit = {
    id: 'custom_star',
    name: 'Helios Prime',
    classification: 'star',
    mass: 1.0,
    radiusKm: R_SUN_KM,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    color: '#ffd089',
    secondaryColor: '#ff7b29',
    textureStyle: 'sun',
    luminositySolar: 1.0,
    fixedTemperatureK: 5772,
    description: 'Starter central star. Use the Sandbox tab to add planets, moons, asteroids, or black holes.',
  };
  const pOrb = placeKeplerian(star.position, star.velocity, 1.0, M_EARTH_IN_SUN, 1.0, 0.02, 0, 20);
  const planet: BodyInit = {
    id: 'custom_terra',
    name: 'Terra Nova',
    classification: 'planet',
    mass: M_EARTH_IN_SUN,
    radiusKm: R_EARTH_KM,
    ...pOrb,
    color: '#5a94cf',
    atmosphereColor: '#75b8ff',
    atmosphereOpacity: 0.35,
    textureStyle: 'earth',
    albedo: 0.3,
    parentId: star.id,
    description: 'Editable starter planet orbiting at 1.0 AU.',
  };
  return zeroLinearMomentum([star, planet]);
}

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'solar_system',
    name: 'Our Solar System',
    subtitle: 'Sun, 8 planets, dwarfs, major moons & Halley’s Comet',
    category: 'Real System',
    description:
      'Full Newtonian multi-body simulation of the Solar System in heliocentric Astronomical Units (AU, M☉, days) including major Galilean moons, Titan, Ceres, Pluto, and retrograde Halley’s Comet.',
    scientificNote:
      'Orbital semi-major axes, masses, eccentricities, and inclinations are astronomically grounded. Radii and close lunar visual clearances are enlarged in Balanced/Exaggerated visual modes; toggle True Scale to inspect true physical emptiness.',
    sceneScale: 24,
    defaultCameraPos: { x: 38, y: 42, z: 120 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultFocusId: 'sun',
    defaultReferenceId: 'sun',
    defaultVisualScale: 'exaggerated',
    defaultConfig: {
      integrator: 'verlet',
      dtDays: 0.05,
      baseDaysPerSecond: 18,
      substepsPerFrame: 12,
      speedMultiplier: 1,
      softeningAu: 1e-6,
      collisionMode: 'merge',
      collisionRadiusScale: 1,
      maxTrailLength: 260,
    },
    asteroidBelts: [
      {
        innerAu: 2.15,
        outerAu: 3.35,
        count: 1400,
        thicknessAu: 0.25,
        color: '#8f887d',
      },
      {
        innerAu: 30.8,
        outerAu: 46.0,
        count: 900,
        thicknessAu: 1.8,
        color: '#738296',
      },
    ],
    bodies: buildSolarSystemBodies(),
  },
  {
    id: 'binary_star',
    name: 'Binary Star System',
    subtitle: 'Dual eccentric stars with circumbinary planets',
    category: 'Classic Dynamics',
    description:
      'Two unequal stars (1.1 M☉ and 0.85 M☉) orbiting their shared barycenter with two circumbinary (P-type) planets and an eccentric comet.',
    scientificNote:
      'Demonstrates mutual barycentric orbital motion and subtle dynamical perturbations on outer P-type planets from a rotating quadrupole potential.',
    sceneScale: 22,
    defaultCameraPos: { x: 0, y: 115, z: 195 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultReferenceId: 'star_a',
    defaultVisualScale: 'exaggerated',
    defaultConfig: {
      integrator: 'verlet',
      dtDays: 0.25,
      baseDaysPerSecond: 90,
      substepsPerFrame: 10,
      speedMultiplier: 1,
      softeningAu: 1e-4,
      collisionMode: 'merge',
      maxTrailLength: 320,
    },
    bodies: buildBinaryStarBodies(),
  },
  {
    id: 'three_body',
    name: 'Three-Body Problem',
    subtitle: 'Figure-8, Lagrange equilateral & chaotic Pythagorean',
    category: 'Classic Dynamics',
    description:
      'Explore three landmark solutions to Newton’s gravitational three-body problem: the astonishing Chenciner–Montgomery figure-8 orbit, the rotating Lagrange triangle, and the chaotic Pythagorean 3-4-5 problem.',
    scientificNote:
      'Switch between variants below. RK4 or small-step Velocity Verlet preserves the periodic figure-8 choreography across many cycles.',
    sceneScale: 55,
    defaultCameraPos: { x: 0, y: 145, z: 120 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultVisualScale: 'balanced',
    defaultConfig: {
      integrator: 'rk4',
      dtDays: 0.2,
      baseDaysPerSecond: 85,
      substepsPerFrame: 10,
      speedMultiplier: 1,
      softeningAu: 1e-4,
      collisionMode: 'merge',
      maxTrailLength: 420,
    },
    bodies: buildFigure8Bodies(),
    variants: [
      {
        id: 'figure8',
        label: 'Figure-8 Choreography',
        description: 'Equal-mass periodic choreography discovered by Moore (1993) and proved by Chenciner & Montgomery (2000).',
        bodies: buildFigure8Bodies(),
        defaultConfig: { integrator: 'rk4', dtDays: 0.2, softeningAu: 1e-5 },
      },
      {
        id: 'lagrange',
        label: 'Lagrange Triangle',
        description: 'Exact equilateral triangular periodic solution where all three stars chase one another around the barycenter.',
        bodies: buildLagrangeThreeBody(),
        defaultConfig: { integrator: 'verlet', dtDays: 0.25, softeningAu: 1e-4 },
      },
      {
        id: 'pythagorean',
        label: 'Pythagorean Chaos',
        description: 'Asymmetric 3-4-5 masses released from rest producing wild close approaches and eventual binary+ejecta outcome.',
        bodies: buildChaoticThreeBody(),
        defaultConfig: { integrator: 'rk4', dtDays: 0.1, softeningAu: 0.015 },
      },
    ],
  },
  {
    id: 'planetary_collision',
    name: 'Planetary Collision',
    subtitle: 'Oblique giant impact & momentum-conserving merger',
    category: 'Experiment',
    description:
      'Proto-Earth and a Mars-mass impactor (Theia) approach along an oblique trajectory surrounded by planetesimals. Watch real inelastic merger physics conserve total linear momentum and eject debris.',
    scientificNote:
      'Uses physical radii in kilometers at an ultra-close scene scale (1 AU = 90,000 units) so the merger reflects real impact velocities (~6–10 km/s) and kinetic energy release.',
    sceneScale: 90000,
    defaultCameraPos: { x: 25, y: 78, z: 125 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultFocusId: 'proto_earth',
    defaultReferenceId: 'theia',
    defaultVisualScale: 'balanced',
    defaultConfig: {
      integrator: 'rk4',
      dtDays: 0.0005,
      baseDaysPerSecond: 0.05,
      substepsPerFrame: 12,
      speedMultiplier: 1,
      softeningAu: 1e-7,
      collisionMode: 'merge',
      collisionRadiusScale: 1.0,
      maxTrailLength: 280,
    },
    bodies: buildPlanetaryCollisionBodies(),
  },
  {
    id: 'stable_system',
    name: 'Stable Orbital System',
    subtitle: 'Compact resonant chain around a red dwarf',
    category: 'Experiment',
    description:
      'Six Earth-sized terrestrial worlds in a tightly packed near-resonant architecture inspired by TRAPPIST-1, showing remarkably low energy drift and long-term dynamical stability.',
    scientificNote:
      'Observe how symplectic Velocity Verlet bounds mechanical energy oscillation over hundreds of orbits.',
    sceneScale: 1700,
    defaultCameraPos: { x: 0, y: 92, z: 145 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultFocusId: 'trappist_star',
    defaultReferenceId: 'trappist_star',
    defaultVisualScale: 'exaggerated',
    defaultConfig: {
      integrator: 'verlet',
      dtDays: 0.02,
      baseDaysPerSecond: 2.2,
      substepsPerFrame: 10,
      speedMultiplier: 1,
      softeningAu: 1e-6,
      collisionMode: 'merge',
      maxTrailLength: 300,
    },
    bodies: buildStableResonantSystem(),
  },
  {
    id: 'unstable_system',
    name: 'Unstable Orbital System',
    subtitle: 'Over-packed gas giants triggering scattering',
    category: 'Experiment',
    description:
      'Four super-Jovian gas giants packed closer than the mutual Hill stability limit. Watch gravitational resonances amplify eccentricities, triggering dramatic scattering, mergers, or ejections.',
    scientificNote:
      'Violates the Gladman Hill stability criterion Δ < 2√3 R_H. Try switching between Merge and Bounce collision modes!',
    sceneScale: 34,
    defaultCameraPos: { x: 0, y: 105, z: 165 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultFocusId: 'chaos_star',
    defaultReferenceId: 'chaos_star',
    defaultVisualScale: 'exaggerated',
    defaultConfig: {
      integrator: 'rk4',
      dtDays: 0.35,
      baseDaysPerSecond: 140,
      substepsPerFrame: 12,
      speedMultiplier: 1,
      softeningAu: 1e-4,
      collisionMode: 'merge',
      maxTrailLength: 360,
    },
    bodies: buildUnstableSystem(),
  },
  {
    id: 'black_hole_env',
    name: 'Black Hole Environment',
    subtitle: '4.3M M☉ SMBH, accretion disk & S-stars',
    category: 'Extreme Gravity',
    description:
      'Supermassive black hole environment modeled after Sagittarius A* featuring an animated accretion disk, simplified gravitational lensing halo, orbiting S-stars, and inner accretion clumps.',
    scientificNote:
      'Accretion disk Doppler beaming and Einstein ring distortion are real-time WebGL shader approximations. Physics optionally applies the Paczyński–Wiita potential Φ = −GM/(r − rₛ) to mimic ISCO capture.',
    sceneScale: 13,
    defaultCameraPos: { x: 35, y: 52, z: 138 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultFocusId: 'sgr_a',
    defaultReferenceId: 'sgr_a',
    defaultVisualScale: 'balanced',
    defaultConfig: {
      integrator: 'rk4',
      dtDays: 0.0005,
      baseDaysPerSecond: 0.05,
      substepsPerFrame: 12,
      speedMultiplier: 1,
      softeningAu: 0.005,
      collisionMode: 'merge',
      collisionRadiusScale: 1.0,
      maxTrailLength: 320,
    },
    particleSwarm: {
      centerBodyId: 'sgr_a',
      innerAu: 0.25,
      outerAu: 2.35,
      count: 1400,
      colorInner: '#ffddb0',
      colorOuter: '#d46c31',
      tiltDeg: 10,
    },
    bodies: buildBlackHoleEnvironment(),
  },
  {
    id: 'custom_universe',
    name: 'Custom Universe',
    subtitle: 'Open sandbox ready for your own cosmic system',
    category: 'Sandbox',
    description:
      'Minimal starter configuration featuring a central solar-analog star and a single terrestrial world. Add stars, planets, moons, asteroids, comets, or black holes with the Sandbox Builder.',
    scientificNote:
      'Use "Auto Circular Orbit" when adding new bodies so they immediately enter stable Newtonian trajectories around any chosen parent body.',
    sceneScale: 32,
    defaultCameraPos: { x: 0, y: 78, z: 120 },
    defaultCameraTarget: { x: 0, y: 0, z: 0 },
    defaultFocusId: 'custom_star',
    defaultReferenceId: 'custom_star',
    defaultVisualScale: 'exaggerated',
    defaultConfig: {
      integrator: 'verlet',
      dtDays: 0.25,
      baseDaysPerSecond: 40,
      substepsPerFrame: 8,
      speedMultiplier: 1,
      softeningAu: 1e-4,
      collisionMode: 'merge',
      maxTrailLength: 300,
    },
    bodies: buildCustomStarterBodies(),
  },
];

export function getScenarioById(id: string): ScenarioDefinition {
  return SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
}
