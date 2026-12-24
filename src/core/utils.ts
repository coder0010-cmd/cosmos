import {
  AU_DAY_TO_KM_S,
  AU_IN_KM,
  M_EARTH_IN_SUN,
  M_JUPITER_IN_SUN,
  M_SUN_KG,
  YEAR_IN_DAYS,
} from './constants.ts';
import type { Vec3 } from './types.ts';

/** Generate a deterministic-safe short unique ID. */
export function generateId(prefix = 'body'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36).slice(-4);
  return `${prefix}_${ts}_${rand}`;
}

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function vecMag(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

export function vecDist(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cloneVec3(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

/** Format mass from Solar Masses into clean scientific/astronomical readout. */
export function formatMass(massSolar: number): string {
  if (!Number.isFinite(massSolar)) return '—';
  const kg = massSolar * M_SUN_KG;
  if (massSolar >= 0.05) {
    if (massSolar >= 1e4) return `${massSolar.toExponential(2)} M☉`;
    return `${massSolar.toFixed(massSolar >= 100 ? 1 : 3)} M☉`;
  }
  const jup = massSolar / M_JUPITER_IN_SUN;
  if (jup >= 0.2) {
    return `${jup.toFixed(2)} M♃`;
  }
  const earth = massSolar / M_EARTH_IN_SUN;
  if (earth >= 0.01) {
    return `${earth.toFixed(earth >= 10 ? 1 : 3)} M⊕`;
  }
  return `${kg.toExponential(2)} kg`;
}

export function formatMassKg(massSolar: number): string {
  if (!Number.isFinite(massSolar)) return '—';
  return `${(massSolar * M_SUN_KG).toExponential(3)} kg`;
}

export function formatDistanceAu(au: number): string {
  if (!Number.isFinite(au)) return '—';
  const abs = Math.abs(au);
  if (abs === 0) return '0.000 AU';
  if (abs < 0.005) {
    return `${(au * AU_IN_KM).toLocaleString('en-US', { maximumFractionDigits: 0 })} km`;
  }
  if (abs < 100) return `${au.toFixed(3)} AU`;
  return `${au.toFixed(1)} AU`;
}

export function formatSpeed(auPerDay: number): string {
  return formatSpeedKmS(auPerDay * AU_DAY_TO_KM_S);
}

export function formatSpeedKmS(kmS: number): string {
  if (!Number.isFinite(kmS)) return '—';
  const abs = Math.abs(kmS);
  if (abs >= 1000) return `${kmS.toFixed(0)} km/s`;
  if (abs >= 10) return `${kmS.toFixed(2)} km/s`;
  return `${kmS.toFixed(3)} km/s`;
}

export function formatDurationDays(days: number): string {
  if (!Number.isFinite(days)) return '—';
  const sign = days < 0 ? '−' : '';
  const abs = Math.abs(days);
  if (abs < 1 / 24) {
    const mins = abs * 24 * 60;
    if (mins < 1) return `${sign}${(mins * 60).toFixed(1)} s`;
    return `${sign}${mins.toFixed(1)} min`;
  }
  if (abs < 2) return `${sign}${(abs * 24).toFixed(1)} h`;
  if (abs < 365.25) return `${sign}${abs.toFixed(1)} d`;
  const years = abs / YEAR_IN_DAYS;
  if (years < 1000) return `${sign}${years.toFixed(2)} yr`;
  if (years < 1e6) return `${sign}${(years / 1000).toFixed(2)} kyr`;
  return `${sign}${(years / 1e6).toFixed(2)} Myr`;
}

export function formatEnergy(joules: number): string {
  if (!Number.isFinite(joules)) return '—';
  if (Math.abs(joules) < 1e-10) return '0 J';
  return `${joules.toExponential(3)} J`;
}

export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return '—';
  const pct = ratio * 100;
  if (Math.abs(pct) < 1e-6) return '<0.000001%';
  if (Math.abs(pct) < 0.01) return `${pct.toExponential(2)}%`;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(4)}%`;
}

export function formatTemp(kelvin: number | null): string {
  if (kelvin === null || !Number.isFinite(kelvin)) return 'N/A';
  if (kelvin >= 10000) return `${Math.round(kelvin).toLocaleString('en-US')} K`;
  return `${Math.round(kelvin)} K (${Math.round(kelvin - 273.15)} °C)`;
}

/** Calculate sphere density in g/cm^3 given mass in M☉ and radius in km. */
export function computeDensityGcm3(massSolar: number, radiusKm: number): number {
  const massGrams = massSolar * M_SUN_KG * 1000;
  const radiusCm = radiusKm * 1e5;
  const volumeCm3 = (4 / 3) * Math.PI * radiusCm * radiusCm * radiusCm;
  if (volumeCm3 <= 0) return 0;
  return massGrams / volumeCm3;
}

/** Solve radius (km) from mass (M☉) and density (g/cm^3). */
export function radiusFromMassAndDensity(massSolar: number, densityGcm3: number): number {
  if (densityGcm3 <= 0 || massSolar <= 0) return 1;
  const massGrams = massSolar * M_SUN_KG * 1000;
  const volCm3 = massGrams / densityGcm3;
  const radiusCm = Math.cbrt((3 * volCm3) / (4 * Math.PI));
  return radiusCm / 1e5;
}

/** Solve mass (M☉) from radius (km) and density (g/cm^3). */
export function massFromRadiusAndDensity(radiusKm: number, densityGcm3: number): number {
  if (radiusKm <= 0 || densityGcm3 <= 0) return 1e-12;
  const radiusCm = radiusKm * 1e5;
  const volCm3 = (4 / 3) * Math.PI * radiusCm * radiusCm * radiusCm;
  const massGrams = volCm3 * densityGcm3;
  return massGrams / (M_SUN_KG * 1000);
}

/** Format classification key into human-readable label. */
export function formatClassName(cls: string): string {
  switch (cls) {
    case 'star':
      return 'Star';
    case 'planet':
      return 'Planet';
    case 'dwarf_planet':
      return 'Dwarf Planet';
    case 'moon':
      return 'Moon';
    case 'asteroid':
      return 'Asteroid';
    case 'comet':
      return 'Comet';
    case 'black_hole':
      return 'Black Hole';
    default:
      return cls;
  }
}

export function isValidHexColor(str: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(str);
}

/** Compute Schwarzschild radius r_s in AU for a given mass in Solar Masses. */
export function schwarzschildRadiusAu(massSolar: number, gMultiplier = 1): number {
  // r_s = 2 * G * M / c^2
  const G = 2.959122082855911e-4 * gMultiplier;
  const c = 173.14463267424;
  return (2 * G * Math.max(0, massSolar)) / (c * c);
}

export function schwarzschildRadiusKm(massSolar: number): number {
  return schwarzschildRadiusAu(massSolar) * AU_IN_KM;
}
