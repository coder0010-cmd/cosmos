/**
 * Fundamental physical constants & unit conversions for PROJECT COSMOS.
 *
 * Internal Physics Unit System (Double Precision Float64):
 * - Length: AU (1 Astronomical Unit = 1.495978707e11 m)
 * - Mass:   M☉ (1 Solar Mass = 1.98847e30 kg)
 * - Time:   d  (1 Julian Day = 86,400 s)
 *
 * Using heliocentric astronomical units avoids IEEE-754 exponent underflow/overflow
 * issues common when mixing 1e30 kg masses with 1e11 m distances in simulations.
 */

/** Gauss's gravitational constant k (AU^(3/2) * M☉^(-1/2) * d^(-1)). */
export const GAUSS_K = 0.01720209895;

/** Newtonian gravitational constant G = k^2 (AU^3 * M☉^-1 * d^-2). */
export const G_AU = GAUSS_K * GAUSS_K; // 2.959122082855911e-4

/** Speed of light in vacuum (AU / day). */
export const C_AU_DAY = 173.14463267424;

/** Speed of light in km/s. */
export const C_KM_S = 299792.458;

/** 1 Astronomical Unit in meters. */
export const AU_IN_M = 1.495978707e11;

/** 1 Astronomical Unit in kilometers. */
export const AU_IN_KM = 1.495978707e8;

/** 1 Solar Mass in kilograms. */
export const M_SUN_KG = 1.98847e30;

/** 1 Earth Mass in Solar Masses. */
export const M_EARTH_IN_SUN = 3.00348959632e-6;

/** 1 Earth Mass in kilograms. */
export const M_EARTH_KG = 5.97219e24;

/** 1 Jupiter Mass in Solar Masses. */
export const M_JUPITER_IN_SUN = 9.54588e-4;

/** 1 Lunar Mass in Solar Masses. */
export const M_MOON_IN_SUN = 3.694e-8;

/** 1 Solar Radius in kilometers. */
export const R_SUN_KM = 696340;

/** 1 Earth Radius in kilometers. */
export const R_EARTH_KM = 6371;

/** 1 Julian Day in seconds. */
export const DAY_IN_S = 86400;

/** 1 Julian Year in days. */
export const YEAR_IN_DAYS = 365.25;

/** Velocity conversion: AU/day -> km/s. */
export const AU_DAY_TO_KM_S = AU_IN_KM / DAY_IN_S; // ~1731.4568368 km/s

/** Energy conversion: (M☉ * AU^2 / day^2) -> Joules. */
export const ENERGY_AU_TO_JOULES =
  M_SUN_KG * (AU_IN_M / DAY_IN_S) * (AU_IN_M / DAY_IN_S);

/** Stefan-Boltzmann constant (W m^-2 K^-4). */
export const SIGMA_SB = 5.670374419e-8;

/** Nominal Solar luminosity (Watts). */
export const L_SUN_W = 3.828e26;

/** Minimum valid numeric guardrails to prevent division-by-zero & NaNs. */
export const MIN_MASS_SUN = 1e-18;
export const MAX_MASS_SUN = 1e10;
export const MIN_RADIUS_KM = 0.05;
export const MAX_RADIUS_KM = 1e9;
export const MIN_DT_DAYS = 1e-5;
export const MAX_DT_DAYS = 50;

/** Visual classification colors (restrained observatory palette). */
export const CLASS_COLORS: Record<string, string> = {
  star: '#f2c179',
  planet: '#6ca8e8',
  dwarf_planet: '#9aaec7',
  moon: '#b6c2d2',
  asteroid: '#8f887d',
  comet: '#7ad4e6',
  black_hole: '#e08d47',
};

/** Physical approximation labels shown transparently in the UI. */
export const PHYSICS_DISCLOSURES = {
  visualScaling:
    'In Exaggerated/Balanced visual modes, celestial radii (and close moon clearances) are enlarged for visibility. Core N-body orbital positions remain strictly exact in AU.',
  blackHole:
    'Accretion disk turbulence, Doppler beaming, and Einstein lensing halo are real-time WebGL shader approximations—not full general-relativistic Kerr metric raytracing. Particle orbits optionally use the Paczyński–Wiita pseudo-Newtonian potential Φ = −GM / (r − rₛ) to approximate the ISCO.',
  temperature:
    'Planetary temperatures estimate radiative equilibrium T_eq = [Σ L_i (1 − A) / (16π σ r_i²)]^(1/4), excluding greenhouse forcing and internal heat unless overridden.',
  softening:
    'A tiny Plummer softening length ε prevents singular forces during near-zero close encounters (adjustable in physics settings).',
};
