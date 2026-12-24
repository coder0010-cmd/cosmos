import { C_AU_DAY, G_AU } from '../core/constants.ts';
import type { CelestialBody } from '../core/types.ts';

/**
 * Reusable flat buffers to avoid GC allocations during high-frequency N-body integration.
 */
export interface NBodyBuffers {
  n: number;
  mass: Float64Array;
  px: Float64Array;
  py: Float64Array;
  pz: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  vz: Float64Array;
  ax: Float64Array;
  ay: Float64Array;
  az: Float64Array;
  /** Schwarzschild radius r_s in AU for Paczyński–Wiita bodies (0 otherwise). */
  pwRs: Float64Array;
}

export function createBuffers(bodies: CelestialBody[]): NBodyBuffers {
  const n = bodies.length;
  const buf: NBodyBuffers = {
    n,
    mass: new Float64Array(n),
    px: new Float64Array(n),
    py: new Float64Array(n),
    pz: new Float64Array(n),
    vx: new Float64Array(n),
    vy: new Float64Array(n),
    vz: new Float64Array(n),
    ax: new Float64Array(n),
    ay: new Float64Array(n),
    az: new Float64Array(n),
    pwRs: new Float64Array(n),
  };
  syncBodiesToBuffers(bodies, buf);
  return buf;
}

export function syncBodiesToBuffers(bodies: CelestialBody[], buf: NBodyBuffers): void {
  const n = bodies.length;
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    buf.mass[i] = b.mass;
    buf.px[i] = b.position.x;
    buf.py[i] = b.position.y;
    buf.pz[i] = b.position.z;
    buf.vx[i] = b.velocity.x;
    buf.vy[i] = b.velocity.y;
    buf.vz[i] = b.velocity.z;
    buf.ax[i] = b.acceleration.x;
    buf.ay[i] = b.acceleration.y;
    buf.az[i] = b.acceleration.z;
    if (b.classification === 'black_hole' && b.blackHole?.usePseudoNewtonian) {
      buf.pwRs[i] = (2 * G_AU * b.mass) / (C_AU_DAY * C_AU_DAY);
    } else {
      buf.pwRs[i] = 0;
    }
  }
}

export function syncBuffersToBodies(buf: NBodyBuffers, bodies: CelestialBody[]): void {
  for (let i = 0; i < buf.n; i++) {
    const b = bodies[i];
    b.position.x = buf.px[i];
    b.position.y = buf.py[i];
    b.position.z = buf.pz[i];
    b.velocity.x = buf.vx[i];
    b.velocity.y = buf.vy[i];
    b.velocity.z = buf.vz[i];
    b.acceleration.x = buf.ax[i];
    b.acceleration.y = buf.ay[i];
    b.acceleration.z = buf.az[i];
  }
}

/**
 * Compute gravitational accelerations using pairwise Newtonian gravity with Plummer softening ε:
 *   a_i = Σ_{j≠i} G * m_j * (r_j - r_i) / (|r_j - r_i|^2 + ε^2)^(3/2)
 *
 * When body j is a black hole with `usePseudoNewtonian = true`, applies the
 * Paczyński–Wiita pseudo-Newtonian approximation:
 *   |a_ij| = G * m_j / (r - r_s)^2
 * (clamped safely near r_s to avoid numerical singularity inside the event horizon).
 *
 * Complexity: O(N^2), using symmetry (computing each unordered pair once for pure Newtonian pairs).
 * Wait: for Newton's 3rd law symmetry when mixing PW and Newtonian, note that PW potential
 * is explicitly non-symmetric unless paired identically; we compute symmetric force magnitudes
 * on the pair using the black hole's r_s so linear momentum stays strictly balanced.
 */
export function computeAccelerations(
  px: Float64Array,
  py: Float64Array,
  pz: Float64Array,
  mass: Float64Array,
  pwRs: Float64Array,
  n: number,
  gEffective: number,
  softeningAu: number,
  outAx: Float64Array,
  outAy: Float64Array,
  outAz: Float64Array,
): void {
  outAx.fill(0);
  outAy.fill(0);
  outAz.fill(0);

  const eps2 = softeningAu * softeningAu;

  for (let i = 0; i < n; i++) {
    const xi = px[i];
    const yi = py[i];
    const zi = pz[i];
    const mi = mass[i];
    const rsi = pwRs[i];

    for (let j = i + 1; j < n; j++) {
      const dx = px[j] - xi;
      const dy = py[j] - yi;
      const dz = pz[j] - zi;
      const dist2 = dx * dx + dy * dy + dz * dz;
      const mj = mass[j];
      const rsj = pwRs[j];

      let factor: number;
      if (rsi > 0 || rsj > 0) {
        // Paczyński–Wiita pseudo-Newtonian approximation for black hole encounters.
        // Effective r_s uses the dominant black hole horizon (usually only one in the pair is a BH).
        const rs = Math.max(rsi, rsj);
        const r = Math.sqrt(dist2 + eps2);
        // Clamp denominator (r - r_s) to avoid Inf when an object plunges past the horizon
        const denom = Math.max(r - rs, rs * 0.25, softeningAu);
        factor = gEffective / (denom * denom * r);
      } else {
        const softDist2 = dist2 + eps2;
        const invDist = 1 / Math.sqrt(softDist2);
        factor = gEffective * invDist * invDist * invDist;
      }

      const fx = factor * dx;
      const fy = factor * dy;
      const fz = factor * dz;

      // Equal and opposite forces conserve linear momentum
      outAx[i] += mj * fx;
      outAy[i] += mj * fy;
      outAz[i] += mj * fz;

      outAx[j] -= mi * fx;
      outAy[j] -= mi * fy;
      outAz[j] -= mi * fz;
    }
  }
}

/**
 * Compute gravitational potential energy (in simulation units M☉ * AU^2 / d^2).
 * Matches the force law used in `computeAccelerations` so E = K + U stays consistent.
 */
export function computePotentialAu(
  px: Float64Array,
  py: Float64Array,
  pz: Float64Array,
  mass: Float64Array,
  pwRs: Float64Array,
  n: number,
  gEffective: number,
  softeningAu: number,
): number {
  let u = 0;
  const eps2 = softeningAu * softeningAu;

  for (let i = 0; i < n; i++) {
    const xi = px[i];
    const yi = py[i];
    const zi = pz[i];
    const mi = mass[i];
    const rsi = pwRs[i];

    for (let j = i + 1; j < n; j++) {
      const dx = px[j] - xi;
      const dy = py[j] - yi;
      const dz = pz[j] - zi;
      const dist2 = dx * dx + dy * dy + dz * dz;
      const mj = mass[j];
      const rsj = pwRs[j];

      if (rsi > 0 || rsj > 0) {
        const rs = Math.max(rsi, rsj);
        const r = Math.sqrt(dist2 + eps2);
        const denom = Math.max(r - rs, rs * 0.25, softeningAu);
        u -= (gEffective * mi * mj) / denom;
      } else {
        u -= (gEffective * mi * mj) / Math.sqrt(dist2 + eps2);
      }
    }
  }

  return u;
}

/** Evaluate gravitational potential Φ(x, y, z) at an arbitrary field point (for potential well visualization). */
export function evaluatePotentialAtPoint(
  bodies: CelestialBody[],
  x: number,
  y: number,
  z: number,
  gEffective: number,
  softeningAu: number,
): number {
  let phi = 0;
  const eps2 = Math.max(softeningAu * softeningAu, 1e-4);
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    const dx = x - b.position.x;
    const dy = y - b.position.y;
    const dz = z - b.position.z;
    phi -= (gEffective * b.mass) / Math.sqrt(dx * dx + dy * dy + dz * dz + eps2);
  }
  return phi;
}
