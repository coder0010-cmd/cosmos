import type { IntegratorType } from '../core/types.ts';
import { computeAccelerations, type NBodyBuffers } from './gravity.ts';

/**
 * Reusable scratch storage for RK4 intermediate stages so integration runs with zero GC pressure.
 */
interface Rk4Scratch {
  n: number;
  x0: Float64Array;
  y0: Float64Array;
  z0: Float64Array;
  vx0: Float64Array;
  vy0: Float64Array;
  vz0: Float64Array;
  k1ax: Float64Array;
  k1ay: Float64Array;
  k1az: Float64Array;
  k2vx: Float64Array;
  k2vy: Float64Array;
  k2vz: Float64Array;
  k2ax: Float64Array;
  k2ay: Float64Array;
  k2az: Float64Array;
  k3vx: Float64Array;
  k3vy: Float64Array;
  k3vz: Float64Array;
  k3ax: Float64Array;
  k3ay: Float64Array;
  k3az: Float64Array;
  k4vx: Float64Array;
  k4vy: Float64Array;
  k4vz: Float64Array;
  k4ax: Float64Array;
  k4ay: Float64Array;
  k4az: Float64Array;
  tx: Float64Array;
  ty: Float64Array;
  tz: Float64Array;
}

let rk4Cache: Rk4Scratch | null = null;

function getRk4Scratch(n: number): Rk4Scratch {
  if (rk4Cache && rk4Cache.n === n) return rk4Cache;
  rk4Cache = {
    n,
    x0: new Float64Array(n),
    y0: new Float64Array(n),
    z0: new Float64Array(n),
    vx0: new Float64Array(n),
    vy0: new Float64Array(n),
    vz0: new Float64Array(n),
    k1ax: new Float64Array(n),
    k1ay: new Float64Array(n),
    k1az: new Float64Array(n),
    k2vx: new Float64Array(n),
    k2vy: new Float64Array(n),
    k2vz: new Float64Array(n),
    k2ax: new Float64Array(n),
    k2ay: new Float64Array(n),
    k2az: new Float64Array(n),
    k3vx: new Float64Array(n),
    k3vy: new Float64Array(n),
    k3vz: new Float64Array(n),
    k3ax: new Float64Array(n),
    k3ay: new Float64Array(n),
    k3az: new Float64Array(n),
    k4vx: new Float64Array(n),
    k4vy: new Float64Array(n),
    k4vz: new Float64Array(n),
    k4ax: new Float64Array(n),
    k4ay: new Float64Array(n),
    k4az: new Float64Array(n),
    tx: new Float64Array(n),
    ty: new Float64Array(n),
    tz: new Float64Array(n),
  };
  return rk4Cache;
}

/**
 * Velocity Verlet (symplectic, time-reversible, 2nd order):
 *   x(t + dt) = x(t) + v(t)*dt + 0.5*a(t)*dt^2
 *   a(t + dt) = F(x(t + dt)) / m
 *   v(t + dt) = v(t) + 0.5*(a(t) + a(t + dt))*dt
 *
 * Preserves the Hamiltonian phase-space volume, preventing secular orbital energy drift.
 */
function stepVelocityVerlet(
  buf: NBodyBuffers,
  dt: number,
  gEffective: number,
  softeningAu: number,
): void {
  const n = buf.n;
  const halfDt = 0.5 * dt;
  const halfDt2 = 0.5 * dt * dt;

  // Drift positions + store old acceleration into velocity via half-kick?
  // Using velocity-Verlet explicit half-kick keeps current acceleration intact during drift.
  for (let i = 0; i < n; i++) {
    buf.px[i] += buf.vx[i] * dt + buf.ax[i] * halfDt2;
    buf.py[i] += buf.vy[i] * dt + buf.ay[i] * halfDt2;
    buf.pz[i] += buf.vz[i] * dt + buf.az[i] * halfDt2;

    buf.vx[i] += buf.ax[i] * halfDt;
    buf.vy[i] += buf.ay[i] * halfDt;
    buf.vz[i] += buf.az[i] * halfDt;
  }

  // Recompute accelerations at new positions
  computeAccelerations(
    buf.px,
    buf.py,
    buf.pz,
    buf.mass,
    buf.pwRs,
    n,
    gEffective,
    softeningAu,
    buf.ax,
    buf.ay,
    buf.az,
  );

  // Final half-kick using new accelerations
  for (let i = 0; i < n; i++) {
    buf.vx[i] += buf.ax[i] * halfDt;
    buf.vy[i] += buf.ay[i] * halfDt;
    buf.vz[i] += buf.az[i] * halfDt;
  }
}

/**
 * Leapfrog Drift-Kick-Drift (DKD, symplectic, 2nd order):
 *   x_{1/2} = x_0 + v_0 * (dt/2)
 *   a_{1/2} = F(x_{1/2}) / m
 *   v_1     = v_0 + a_{1/2} * dt
 *   x_1     = x_{1/2} + v_1 * (dt/2)
 *
 * Mathematically conjugate to KDK Velocity Verlet; here we expose DKD distinctly so
 * users can compare both symplectic formulations in the inspector & analytics panel.
 */
function stepLeapfrogDKD(
  buf: NBodyBuffers,
  dt: number,
  gEffective: number,
  softeningAu: number,
): void {
  const n = buf.n;
  const halfDt = 0.5 * dt;

  for (let i = 0; i < n; i++) {
    buf.px[i] += buf.vx[i] * halfDt;
    buf.py[i] += buf.vy[i] * halfDt;
    buf.pz[i] += buf.vz[i] * halfDt;
  }

  computeAccelerations(
    buf.px,
    buf.py,
    buf.pz,
    buf.mass,
    buf.pwRs,
    n,
    gEffective,
    softeningAu,
    buf.ax,
    buf.ay,
    buf.az,
  );

  for (let i = 0; i < n; i++) {
    buf.vx[i] += buf.ax[i] * dt;
    buf.vy[i] += buf.ay[i] * dt;
    buf.vz[i] += buf.az[i] * dt;

    buf.px[i] += buf.vx[i] * halfDt;
    buf.py[i] += buf.vy[i] * halfDt;
    buf.pz[i] += buf.vz[i] * halfDt;
  }

  // Refresh accelerations at synchronized final position for diagnostics & vector display
  computeAccelerations(
    buf.px,
    buf.py,
    buf.pz,
    buf.mass,
    buf.pwRs,
    n,
    gEffective,
    softeningAu,
    buf.ax,
    buf.ay,
    buf.az,
  );
}

/**
 * Classical 4th-Order Runge-Kutta (RK4):
 * High local accuracy O(dt^4) — ideal for chaotic 3-body close passages and collisions.
 * Non-symplectic, so over thousands of orbits a small secular energy drift can appear.
 */
function stepRK4(
  buf: NBodyBuffers,
  dt: number,
  gEffective: number,
  softeningAu: number,
): void {
  const n = buf.n;
  const s = getRk4Scratch(n);
  const halfDt = 0.5 * dt;
  const sixthDt = dt / 6;

  s.x0.set(buf.px);
  s.y0.set(buf.py);
  s.z0.set(buf.pz);
  s.vx0.set(buf.vx);
  s.vy0.set(buf.vy);
  s.vz0.set(buf.vz);

  // Stage 1 (already have ax/ay/az at x0)
  s.k1ax.set(buf.ax);
  s.k1ay.set(buf.ay);
  s.k1az.set(buf.az);

  // Stage 2
  for (let i = 0; i < n; i++) {
    s.tx[i] = s.x0[i] + s.vx0[i] * halfDt;
    s.ty[i] = s.y0[i] + s.vy0[i] * halfDt;
    s.tz[i] = s.z0[i] + s.vz0[i] * halfDt;
    s.k2vx[i] = s.vx0[i] + s.k1ax[i] * halfDt;
    s.k2vy[i] = s.vy0[i] + s.k1ay[i] * halfDt;
    s.k2vz[i] = s.vz0[i] + s.k1az[i] * halfDt;
  }
  computeAccelerations(
    s.tx,
    s.ty,
    s.tz,
    buf.mass,
    buf.pwRs,
    n,
    gEffective,
    softeningAu,
    s.k2ax,
    s.k2ay,
    s.k2az,
  );

  // Stage 3
  for (let i = 0; i < n; i++) {
    s.tx[i] = s.x0[i] + s.k2vx[i] * halfDt;
    s.ty[i] = s.y0[i] + s.k2vy[i] * halfDt;
    s.tz[i] = s.z0[i] + s.k2vz[i] * halfDt;
    s.k3vx[i] = s.vx0[i] + s.k2ax[i] * halfDt;
    s.k3vy[i] = s.vy0[i] + s.k2ay[i] * halfDt;
    s.k3vz[i] = s.vz0[i] + s.k2az[i] * halfDt;
  }
  computeAccelerations(
    s.tx,
    s.ty,
    s.tz,
    buf.mass,
    buf.pwRs,
    n,
    gEffective,
    softeningAu,
    s.k3ax,
    s.k3ay,
    s.k3az,
  );

  // Stage 4
  for (let i = 0; i < n; i++) {
    s.tx[i] = s.x0[i] + s.k3vx[i] * dt;
    s.ty[i] = s.y0[i] + s.k3vy[i] * dt;
    s.tz[i] = s.z0[i] + s.k3vz[i] * dt;
    s.k4vx[i] = s.vx0[i] + s.k3ax[i] * dt;
    s.k4vy[i] = s.vy0[i] + s.k3ay[i] * dt;
    s.k4vz[i] = s.vz0[i] + s.k3az[i] * dt;
  }
  computeAccelerations(
    s.tx,
    s.ty,
    s.tz,
    buf.mass,
    buf.pwRs,
    n,
    gEffective,
    softeningAu,
    s.k4ax,
    s.k4ay,
    s.k4az,
  );

  // Combine weighted increments
  for (let i = 0; i < n; i++) {
    buf.px[i] = s.x0[i] + sixthDt * (s.vx0[i] + 2 * s.k2vx[i] + 2 * s.k3vx[i] + s.k4vx[i]);
    buf.py[i] = s.y0[i] + sixthDt * (s.vy0[i] + 2 * s.k2vy[i] + 2 * s.k3vy[i] + s.k4vy[i]);
    buf.pz[i] = s.z0[i] + sixthDt * (s.vz0[i] + 2 * s.k2vz[i] + 2 * s.k3vz[i] + s.k4vz[i]);

    buf.vx[i] = s.vx0[i] + sixthDt * (s.k1ax[i] + 2 * s.k2ax[i] + 2 * s.k3ax[i] + s.k4ax[i]);
    buf.vy[i] = s.vy0[i] + sixthDt * (s.k1ay[i] + 2 * s.k2ay[i] + 2 * s.k3ay[i] + s.k4ay[i]);
    buf.vz[i] = s.vz0[i] + sixthDt * (s.k1az[i] + 2 * s.k2az[i] + 2 * s.k3az[i] + s.k4az[i]);
  }

  // Refresh acceleration at final position
  computeAccelerations(
    buf.px,
    buf.py,
    buf.pz,
    buf.mass,
    buf.pwRs,
    n,
    gEffective,
    softeningAu,
    buf.ax,
    buf.ay,
    buf.az,
  );
}

export function integrateStep(
  integrator: IntegratorType,
  buf: NBodyBuffers,
  dt: number,
  gEffective: number,
  softeningAu: number,
): void {
  switch (integrator) {
    case 'verlet':
      stepVelocityVerlet(buf, dt, gEffective, softeningAu);
      break;
    case 'leapfrog':
      stepLeapfrogDKD(buf, dt, gEffective, softeningAu);
      break;
    case 'rk4':
      stepRK4(buf, dt, gEffective, softeningAu);
      break;
  }
}
