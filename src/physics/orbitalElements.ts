import {
  AU_DAY_TO_KM_S,
  AU_IN_M,
  G_AU,
  L_SUN_W,
  SIGMA_SB,
} from '../core/constants.ts';
import type { CelestialBody, OrbitalElements, Vec3 } from '../core/types.ts';
import { vecCross, vecDot, vecMag, vecSub } from '../core/utils.ts';

/**
 * Compute instantaneous osculating Keplerian orbital elements for `body` relative to `ref`.
 * Uses the standard two-body vis-viva energy and Laplace-Runge-Lenz eccentricity vector.
 */
export function computeOrbitalElements(
  body: CelestialBody,
  ref: CelestialBody,
  gMultiplier = 1,
): OrbitalElements {
  const rVec = vecSub(body.position, ref.position);
  const vVec = vecSub(body.velocity, ref.velocity);
  const r = vecMag(rVec);
  const v = vecMag(vVec);
  const gEff = G_AU * gMultiplier;
  const mu = gEff * (ref.mass + body.mass);

  const escapeVelocityKmS = r > 1e-12 ? Math.sqrt((2 * mu) / r) * AU_DAY_TO_KM_S : 0;

  if (r < 1e-12 || mu <= 0) {
    return {
      referenceId: ref.id,
      referenceName: ref.name,
      distanceAu: r,
      relativeSpeedKmS: v * AU_DAY_TO_KM_S,
      semiMajorAxisAu: null,
      eccentricity: 0,
      inclinationDeg: 0,
      periodDays: null,
      periapsisAu: null,
      apoapsisAu: null,
      escapeVelocityKmS,
      orbitalType: 'n/a',
    };
  }

  // Specific angular momentum vector h = r × v
  const hVec = vecCross(rVec, vVec);
  const h = vecMag(hVec);

  // Inclination relative to ecliptic XZ plane (Y is ecliptic north in Three.js)
  const inclinationDeg =
    h > 1e-14 ? (Math.acos(Math.max(-1, Math.min(1, hVec.y / h))) * 180) / Math.PI : 0;

  // Specific orbital energy ε = v^2 / 2 - μ / r
  const eps = 0.5 * v * v - mu / r;

  // Eccentricity vector e = ((v^2 - μ/r)r - (r·v)v) / μ
  const rv = vecDot(rVec, vVec);
  const coeffR = v * v - mu / r;
  const eVec: Vec3 = {
    x: (coeffR * rVec.x - rv * vVec.x) / mu,
    y: (coeffR * rVec.y - rv * vVec.y) / mu,
    z: (coeffR * rVec.z - rv * vVec.z) / mu,
  };
  const e = vecMag(eVec);

  let semiMajorAxisAu: number | null = null;
  let periodDays: number | null = null;
  let periapsisAu: number | null = null;
  let apoapsisAu: number | null = null;
  let orbitalType: OrbitalElements['orbitalType'] = 'n/a';

  if (Math.abs(eps) < 1e-12 || Math.abs(e - 1) < 1e-5) {
    orbitalType = 'parabolic';
    periapsisAu = h > 1e-14 ? (h * h) / (2 * mu) : 0;
  } else if (eps < 0) {
    semiMajorAxisAu = -mu / (2 * eps);
    periodDays = 2 * Math.PI * Math.sqrt((semiMajorAxisAu ** 3) / mu);
    periapsisAu = semiMajorAxisAu * (1 - e);
    apoapsisAu = semiMajorAxisAu * (1 + e);
    orbitalType = e < 0.015 ? 'circular' : 'elliptical';
  } else {
    semiMajorAxisAu = -mu / (2 * eps); // Negative by convention for hyperbola
    periapsisAu = semiMajorAxisAu * (1 - e); // Positive
    orbitalType = 'hyperbolic';
  }

  return {
    referenceId: ref.id,
    referenceName: ref.name,
    distanceAu: r,
    relativeSpeedKmS: v * AU_DAY_TO_KM_S,
    semiMajorAxisAu,
    eccentricity: e,
    inclinationDeg,
    periodDays,
    periapsisAu,
    apoapsisAu,
    escapeVelocityKmS,
    orbitalType,
  };
}

/**
 * Sample 3D points along the osculating conic trajectory (ellipse or bounded hyperbola)
 * relative to `ref`, in AU (absolute coordinates centered at current `ref.position`).
 */
export function sampleOsculatingOrbit(
  body: CelestialBody,
  ref: CelestialBody,
  segments = 128,
  gMultiplier = 1,
): Vec3[] {
  const rVec = vecSub(body.position, ref.position);
  const vVec = vecSub(body.velocity, ref.velocity);
  const r = vecMag(rVec);
  const v = vecMag(vVec);
  const mu = G_AU * gMultiplier * (ref.mass + body.mass);
  if (r < 1e-12 || mu <= 0) return [];

  const hVec = vecCross(rVec, vVec);
  const h = vecMag(hVec);
  if (h < 1e-12) return []; // Radial trajectory

  const rv = vecDot(rVec, vVec);
  const coeffR = v * v - mu / r;
  const eVec: Vec3 = {
    x: (coeffR * rVec.x - rv * vVec.x) / mu,
    y: (coeffR * rVec.y - rv * vVec.y) / mu,
    z: (coeffR * rVec.z - rv * vVec.z) / mu,
  };
  const e = vecMag(eVec);
  const p = (h * h) / mu; // Semi-latus rectum

  // Orthonormal perifocal basis: P points toward periapsis, W along h, Q = W × P
  const w: Vec3 = { x: hVec.x / h, y: hVec.y / h, z: hVec.z / h };
  let pBasis: Vec3;
  if (e > 1e-6) {
    pBasis = { x: eVec.x / e, y: eVec.y / e, z: eVec.z / e };
  } else {
    pBasis = { x: rVec.x / r, y: rVec.y / r, z: rVec.z / r };
  }
  const qBasis = vecCross(w, pBasis);

  const pts: Vec3[] = [];
  if (e < 0.995) {
    // Closed ellipse
    for (let i = 0; i <= segments; i++) {
      const nu = (i / segments) * Math.PI * 2;
      const denom = 1 + e * Math.cos(nu);
      if (denom <= 1e-5) continue;
      const rad = p / denom;
      const cx = rad * Math.cos(nu);
      const cy = rad * Math.sin(nu);
      pts.push({
        x: ref.position.x + pBasis.x * cx + qBasis.x * cy,
        y: ref.position.y + pBasis.y * cx + qBasis.y * cy,
        z: ref.position.z + pBasis.z * cx + qBasis.z * cy,
      });
    }
  } else {
    // Open parabola/hyperbola segment clamped to max radius
    const maxNu = e > 1.0001 ? Math.acos(-1 / e) * 0.88 : Math.PI * 0.82;
    const maxDist = Math.max(r * 4, 8);
    for (let i = 0; i <= segments; i++) {
      const nu = -maxNu + (i / segments) * (2 * maxNu);
      const denom = 1 + e * Math.cos(nu);
      if (denom <= 1e-4) continue;
      const rad = p / denom;
      if (rad > maxDist) continue;
      const cx = rad * Math.cos(nu);
      const cy = rad * Math.sin(nu);
      pts.push({
        x: ref.position.x + pBasis.x * cx + qBasis.x * cy,
        y: ref.position.y + pBasis.y * cx + qBasis.y * cy,
        z: ref.position.z + pBasis.z * cx + qBasis.z * cy,
      });
    }
  }

  return pts;
}

/**
 * Helper to compute the circular orbital velocity vector around `parent` at `position`,
 * in the plane orthogonal to `normal` (defaults to ecliptic Y-up -> counter-clockwise orbit).
 */
export function computeCircularVelocity(
  parent: Pick<CelestialBody, 'mass' | 'position' | 'velocity'>,
  position: Vec3,
  gMultiplier = 1,
  retrograde = false,
): Vec3 {
  const rx = position.x - parent.position.x;
  const ry = position.y - parent.position.y;
  const rz = position.z - parent.position.z;
  const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
  if (r < 1e-10) {
    return { ...parent.velocity };
  }
  const vMag = Math.sqrt((G_AU * gMultiplier * parent.mass) / r);
  // Tangent vector in XZ plane: up × r = (0,1,0) × (rx,ry,rz) = (rz, 0, -rx)
  let tx = rz;
  let ty = 0;
  let tz = -rx;
  let tLen = Math.sqrt(tx * tx + tz * tz);
  if (tLen < 1e-8) {
    tx = 1;
    tz = 0;
    tLen = 1;
  }
  const sign = retrograde ? -1 : 1;
  return {
    x: parent.velocity.x + (sign * vMag * tx) / tLen,
    y: parent.velocity.y + (sign * vMag * ty) / tLen,
    z: parent.velocity.z + (sign * vMag * tz) / tLen,
  };
}

/**
 * Find the dominant gravitational attractor for a body (maximizing M / r^2).
 */
export function findDominantAttractor(
  body: CelestialBody,
  bodies: CelestialBody[],
): CelestialBody | null {
  let best: CelestialBody | null = null;
  let bestScore = -1;
  for (let i = 0; i < bodies.length; i++) {
    const other = bodies[i];
    if (other.id === body.id) continue;
    const dx = other.position.x - body.position.x;
    const dy = other.position.y - body.position.y;
    const dz = other.position.z - body.position.z;
    const dist2 = dx * dx + dy * dy + dz * dz + 1e-12;
    const score = other.mass / dist2;
    if (score > bestScore && other.mass > body.mass * 0.5) {
      bestScore = score;
      best = other;
    }
  }
  return best;
}

/**
 * Estimate radiative equilibrium temperature (Kelvin) from all luminous stars in the system.
 * Uses T_eq = [ Σ L_i * (1 - A) / (16 π σ r_i^2) ]^(1/4).
 * Ignores greenhouse warming & internal geothermal heat unless `fixedTemperatureK` is set.
 */
export function estimateTemperatureK(
  body: CelestialBody,
  bodies: CelestialBody[],
): number | null {
  if (body.fixedTemperatureK !== undefined && Number.isFinite(body.fixedTemperatureK)) {
    return body.fixedTemperatureK;
  }
  if (body.classification === 'black_hole') {
    return null; // Hawking temperature is ~10^-8 K for stellar mass, negligible in this display
  }

  let totalFlux = 0;
  for (let i = 0; i < bodies.length; i++) {
    const src = bodies[i];
    if (src.id === body.id || src.classification !== 'star') continue;
    const lum = (src.luminositySolar ?? 1) * L_SUN_W;
    const dx = body.position.x - src.position.x;
    const dy = body.position.y - src.position.y;
    const dz = body.position.z - src.position.z;
    const distM = Math.sqrt(dx * dx + dy * dy + dz * dz) * AU_IN_M;
    if (distM < 1e6) continue;
    totalFlux += lum / (4 * Math.PI * distM * distM);
  }

  if (totalFlux <= 0) return 2.725; // CMB baseline floor
  const albedo = Math.max(0, Math.min(0.99, body.albedo ?? 0.3));
  const tEq = Math.pow((totalFlux * (1 - albedo)) / (4 * SIGMA_SB), 0.25);
  return Math.max(2.725, tEq);
}

/** Estimate Hill sphere radius in AU around parent body. */
export function estimateHillSphereAu(
  body: CelestialBody,
  parent: CelestialBody,
  semiMajorAxisAu: number | null,
  eccentricity: number,
): number | null {
  if (!semiMajorAxisAu || semiMajorAxisAu <= 0 || parent.mass <= 0) return null;
  const rFactor = semiMajorAxisAu * (1 - Math.min(eccentricity, 0.99));
  return rFactor * Math.cbrt(body.mass / (3 * parent.mass));
}

/** Surface gravitational acceleration in m/s^2. */
export function surfaceGravityMs2(body: CelestialBody): number {
  const G_SI = 6.6743e-11;
  const M_KG = body.mass * 1.98847e30;
  const R_M = body.radiusKm * 1000;
  if (R_M <= 0) return 0;
  return (G_SI * M_KG) / (R_M * R_M);
}
