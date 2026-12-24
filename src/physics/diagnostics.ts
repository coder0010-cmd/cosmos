import { AU_DAY_TO_KM_S, ENERGY_AU_TO_JOULES, G_AU } from '../core/constants.ts';
import type { CelestialBody, SimDiagnostics, Vec3 } from '../core/types.ts';
import { computePotentialAu, type NBodyBuffers } from './gravity.ts';

/**
 * Compute live physical diagnostics:
 * - Total mass, kinetic/potential/mechanical energy, relative drift
 * - Total linear momentum P and angular momentum L around origin
 * - System center of mass, average & max velocity
 */
export function computeDiagnostics(
  bodies: CelestialBody[],
  buf: NBodyBuffers | null,
  simTimeDays: number,
  gMultiplier: number,
  softeningAu: number,
  initialEnergyJ: number | null,
  collisionCount: number,
  fps: number,
  physicsHz: number,
  lastStepCostMs: number,
): SimDiagnostics {
  const n = bodies.length;
  let totalMass = 0;
  let sumVx = 0;
  let maxSpeedAuD = 0;
  let maxBodyId: string | null = null;
  let kAu = 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  let lx = 0;
  let ly = 0;
  let lz = 0;
  let comX = 0;
  let comY = 0;
  let comZ = 0;

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const m = b.mass;
    const vx = b.velocity.x;
    const vy = b.velocity.y;
    const vz = b.velocity.z;
    const v2 = vx * vx + vy * vy + vz * vz;
    const vMag = Math.sqrt(v2);

    totalMass += m;
    sumVx += vMag;
    if (vMag >= maxSpeedAuD) {
      maxSpeedAuD = vMag;
      maxBodyId = b.id;
    }

    kAu += 0.5 * m * v2;

    px += m * vx;
    py += m * vy;
    pz += m * vz;

    lx += m * (b.position.y * vz - b.position.z * vy);
    ly += m * (b.position.z * vx - b.position.x * vz);
    lz += m * (b.position.x * vy - b.position.y * vx);

    comX += m * b.position.x;
    comY += m * b.position.y;
    comZ += m * b.position.z;
  }

  const gEff = G_AU * gMultiplier;
  let uAu = 0;
  if (buf && buf.n === n) {
    uAu = computePotentialAu(
      buf.px,
      buf.py,
      buf.pz,
      buf.mass,
      buf.pwRs,
      n,
      gEff,
      softeningAu,
    );
  } else {
    const eps2 = softeningAu * softeningAu;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = bodies[j].position.x - bodies[i].position.x;
        const dy = bodies[j].position.y - bodies[i].position.y;
        const dz = bodies[j].position.z - bodies[i].position.z;
        uAu -= (gEff * bodies[i].mass * bodies[j].mass) / Math.sqrt(dx * dx + dy * dy + dz * dz + eps2);
      }
    }
  }

  const kineticEnergyJ = kAu * ENERGY_AU_TO_JOULES;
  const potentialEnergyJ = uAu * ENERGY_AU_TO_JOULES;
  const totalEnergyJ = kineticEnergyJ + potentialEnergyJ;
  const baseEnergy = initialEnergyJ ?? totalEnergyJ;
  const relativeEnergyDrift =
    Math.abs(baseEnergy) > 1e-12 ? (totalEnergyJ - baseEnergy) / Math.abs(baseEnergy) : 0;

  const com: Vec3 =
    totalMass > 0
      ? { x: comX / totalMass, y: comY / totalMass, z: comZ / totalMass }
      : { x: 0, y: 0, z: 0 };

  return {
    simTimeDays,
    bodyCount: n,
    totalMassSolar: totalMass,
    avgVelocityKmS: n > 0 ? (sumVx / n) * AU_DAY_TO_KM_S : 0,
    maxVelocityKmS: maxSpeedAuD * AU_DAY_TO_KM_S,
    maxVelocityBodyId: maxBodyId,
    kineticEnergyJ,
    potentialEnergyJ,
    totalEnergyJ,
    initialEnergyJ: baseEnergy,
    relativeEnergyDrift,
    linearMomentumMag: Math.sqrt(px * px + py * py + pz * pz),
    angularMomentumMag: Math.sqrt(lx * lx + ly * ly + lz * lz),
    centerOfMassAu: com,
    fps,
    physicsHz,
    collisionCount,
    lastStepCostMs,
  };
}
