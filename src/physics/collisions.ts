import { AU_DAY_TO_KM_S, AU_IN_KM, ENERGY_AU_TO_JOULES } from '../core/constants.ts';
import type { CelestialBody, CollisionEvent, CollisionMode } from '../core/types.ts';
import { schwarzschildRadiusAu, schwarzschildRadiusKm } from '../core/utils.ts';

function bodyCollisionRadiusAu(
  b: CelestialBody,
  collisionRadiusScale: number,
  gMultiplier: number,
): number {
  const physicalAu = b.radiusKm / AU_IN_KM;
  if (b.classification === 'black_hole') {
    const rs = schwarzschildRadiusAu(b.mass, gMultiplier);
    return Math.max(physicalAu, rs) * collisionRadiusScale;
  }
  return physicalAu * collisionRadiusScale;
}

/**
 * Resolve pairwise collisions after an integration step.
 * - 'merge': Perfectly inelastic momentum-conserving merger; preserves total mass & linear momentum,
 *   computes volume-conserving radius (R' = (R1^3 + R2^3)^(1/3)), and logs released kinetic energy.
 * - 'bounce': Elastic restitution along the contact normal, resolving overlap symmetrically.
 * - 'ignore': No collision handling.
 */
export function resolveCollisions(
  bodies: CelestialBody[],
  simTimeDays: number,
  mode: CollisionMode,
  collisionRadiusScale: number,
  gMultiplier: number,
): { events: CollisionEvent[]; changed: boolean } {
  const events: CollisionEvent[] = [];
  if (mode === 'ignore' || bodies.length < 2) {
    return { events, changed: false };
  }

  let changed = false;
  const removed = new Set<number>();

  for (let i = 0; i < bodies.length; i++) {
    if (removed.has(i)) continue;
    const a = bodies[i];
    const ra = bodyCollisionRadiusAu(a, collisionRadiusScale, gMultiplier);

    for (let j = i + 1; j < bodies.length; j++) {
      if (removed.has(j)) continue;
      const b = bodies[j];
      const rb = bodyCollisionRadiusAu(b, collisionRadiusScale, gMultiplier);

      const dx = b.position.x - a.position.x;
      const dy = b.position.y - a.position.y;
      const dz = b.position.z - a.position.z;
      const dist2 = dx * dx + dy * dy + dz * dz;
      const contact = ra + rb;

      if (dist2 > contact * contact) continue;

      const dist = Math.sqrt(dist2);
      const rvx = b.velocity.x - a.velocity.x;
      const rvy = b.velocity.y - a.velocity.y;
      const rvz = b.velocity.z - a.velocity.z;
      const impactSpeedAuD = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz);

      if (mode === 'merge') {
        // Choose survivor: black hole always absorbs non-BH; otherwise heavier body survives
        let survivor = a;
        let absorbed = b;
        let absorbedIdx = j;
        if (
          (b.classification === 'black_hole' && a.classification !== 'black_hole') ||
          (a.classification === b.classification && b.mass > a.mass) ||
          (a.classification !== 'black_hole' && b.mass > a.mass)
        ) {
          survivor = b;
          absorbed = a;
          absorbedIdx = i;
        }

        const m1 = survivor.mass;
        const m2 = absorbed.mass;
        const mTotal = m1 + m2;

        // Kinetic energy before merger (AU units)
        const kBefore =
          0.5 *
            m1 *
            (survivor.velocity.x ** 2 +
              survivor.velocity.y ** 2 +
              survivor.velocity.z ** 2) +
          0.5 *
            m2 *
            (absorbed.velocity.x ** 2 +
              absorbed.velocity.y ** 2 +
              absorbed.velocity.z ** 2);

        // Center-of-mass position & momentum-conserving velocity
        const nx = (m1 * survivor.position.x + m2 * absorbed.position.x) / mTotal;
        const ny = (m1 * survivor.position.y + m2 * absorbed.position.y) / mTotal;
        const nz = (m1 * survivor.position.z + m2 * absorbed.position.z) / mTotal;

        const nvx = (m1 * survivor.velocity.x + m2 * absorbed.velocity.x) / mTotal;
        const nvy = (m1 * survivor.velocity.y + m2 * absorbed.velocity.y) / mTotal;
        const nvz = (m1 * survivor.velocity.z + m2 * absorbed.velocity.z) / mTotal;

        const kAfter = 0.5 * mTotal * (nvx * nvx + nvy * nvy + nvz * nvz);
        const energyReleasedJ = Math.max(0, kBefore - kAfter) * ENERGY_AU_TO_JOULES;

        survivor.mass = mTotal;
        survivor.position.x = nx;
        survivor.position.y = ny;
        survivor.position.z = nz;
        survivor.velocity.x = nvx;
        survivor.velocity.y = nvy;
        survivor.velocity.z = nvz;

        // Volume conservation for normal bodies; Schwarzschild radius for black holes
        if (survivor.classification === 'black_hole') {
          survivor.radiusKm = Math.max(survivor.radiusKm, schwarzschildRadiusKm(mTotal));
        } else {
          survivor.radiusKm = Math.cbrt(
            survivor.radiusKm ** 3 + absorbed.radiusKm ** 3,
          );
          if (survivor.visualRadiusOverride !== undefined && absorbed.visualRadiusOverride !== undefined) {
            survivor.visualRadiusOverride = Math.cbrt(
              survivor.visualRadiusOverride ** 3 + absorbed.visualRadiusOverride ** 3,
            );
          }
        }

        events.push({
          timeDays: simTimeDays,
          survivorId: survivor.id,
          survivorName: survivor.name,
          absorbedName: absorbed.name,
          position: { x: nx, y: ny, z: nz },
          impactSpeedKmS: impactSpeedAuD * AU_DAY_TO_KM_S,
          energyReleasedJ,
          mode: 'merge',
        });

        removed.add(absorbedIdx);
        changed = true;
        if (absorbedIdx === i) break; // a was absorbed; move to next i
      } else {
        // Elastic bounce resolution (restitution e = 0.85)
        const nx = dist > 1e-12 ? dx / dist : 1;
        const ny = dist > 1e-12 ? dy / dist : 0;
        const nz = dist > 1e-12 ? dz / dist : 0;

        const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;
        if (velAlongNormal > 0) continue; // Separating

        const restitution = 0.85;
        const invMa = 1 / a.mass;
        const invMb = 1 / b.mass;
        const impulseMag = (-(1 + restitution) * velAlongNormal) / (invMa + invMb);

        const ix = impulseMag * nx;
        const iy = impulseMag * ny;
        const iz = impulseMag * nz;

        a.velocity.x -= ix * invMa;
        a.velocity.y -= iy * invMa;
        a.velocity.z -= iz * invMa;

        b.velocity.x += ix * invMb;
        b.velocity.y += iy * invMb;
        b.velocity.z += iz * invMb;

        // Positional overlap correction weighted by inverse mass
        const overlap = contact - dist;
        if (overlap > 0) {
          const share = overlap / (invMa + invMb);
          a.position.x -= nx * share * invMa;
          a.position.y -= ny * share * invMa;
          a.position.z -= nz * share * invMa;
          b.position.x += nx * share * invMb;
          b.position.y += ny * share * invMb;
          b.position.z += nz * share * invMb;
        }

        const reducedMass = (a.mass * b.mass) / (a.mass + b.mass);
        const energyReleasedJ =
          0.5 *
          reducedMass *
          velAlongNormal *
          velAlongNormal *
          (1 - restitution * restitution) *
          ENERGY_AU_TO_JOULES;

        events.push({
          timeDays: simTimeDays,
          survivorId: a.id,
          survivorName: a.name,
          absorbedName: b.name,
          position: {
            x: 0.5 * (a.position.x + b.position.x),
            y: 0.5 * (a.position.y + b.position.y),
            z: 0.5 * (a.position.z + b.position.z),
          },
          impactSpeedKmS: impactSpeedAuD * AU_DAY_TO_KM_S,
          energyReleasedJ,
          mode: 'bounce',
        });
      }
    }
  }

  if (removed.size > 0) {
    const survivors = bodies.filter((_, idx) => !removed.has(idx));
    bodies.length = 0;
    bodies.push(...survivors);
  }

  return { events, changed };
}
