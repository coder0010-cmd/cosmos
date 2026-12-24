import {
  G_AU,
  MAX_DT_DAYS,
  MAX_MASS_SUN,
  MAX_RADIUS_KM,
  MIN_DT_DAYS,
  MIN_MASS_SUN,
  MIN_RADIUS_KM,
} from '../core/constants.ts';
import { EventBus } from '../core/eventBus.ts';
import type {
  CelestialBody,
  CollisionEvent,
  HistorySnapshot,
  SimDiagnostics,
  SimulationConfig,
} from '../core/types.ts';
import { clamp, cloneVec3 } from '../core/utils.ts';
import { resolveCollisions } from './collisions.ts';
import { computeDiagnostics } from './diagnostics.ts';
import {
  computeAccelerations,
  createBuffers,
  syncBodiesToBuffers,
  syncBuffersToBodies,
  type NBodyBuffers,
} from './gravity.ts';
import { SimulationHistory } from './history.ts';
import { integrateStep } from './integrator.ts';

export type PhysicsEvents = {
  bodiesChanged: CelestialBody[];
  collision: CollisionEvent;
  stateRestored: void;
};

export const DEFAULT_SIM_CONFIG: SimulationConfig = {
  integrator: 'verlet',
  dtDays: 0.25,
  substepsPerFrame: 4,
  baseDaysPerSecond: 10,
  speedMultiplier: 1,
  softeningAu: 1e-4,
  collisionMode: 'merge',
  collisionRadiusScale: 1,
  gravityMultiplier: 1,
  maxTrailLength: 260,
  recordHistory: true,
};

/**
 * Core stateful N-body physics simulation engine.
 * Completely independent of Three.js and DOM so it can be unit-tested in Node directly.
 */
export class PhysicsEngine {
  public bodies: CelestialBody[] = [];
  public config: SimulationConfig = { ...DEFAULT_SIM_CONFIG };
  public simTimeDays = 0;
  public playing = true;
  public collisionCount = 0;
  public readonly events = new EventBus<PhysicsEvents>();
  public readonly history = new SimulationHistory(240);

  /** Ring buffers of recent telemetry for analytics sparkline graphs. */
  public readonly energyDriftLog: number[] = [];
  public readonly maxSpeedLog: number[] = [];

  private buffers: NBodyBuffers | null = null;
  private initialEnergyJ: number | null = null;
  private accumulatorDays = 0;
  private stepCountSinceRecord = 0;
  private lastTrailPushDay = 0;
  private trailSampleIntervalDays = 0.25;
  private physicsStepCounter = 0;
  private physicsHz = 0;
  private hzWindowStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  private lastStepCostMs = 0;
  private latestDiagnostics: SimDiagnostics | null = null;
  private historySampleEveryNSteps = 4;

  /** Load a fresh set of bodies and configuration, resetting time, energy baseline, and history. */
  loadState(
    bodiesInput: Omit<CelestialBody, 'acceleration' | 'trail'>[],
    configOverride?: Partial<SimulationConfig>,
    initialTimeDays = 0,
  ): void {
    this.config = { ...DEFAULT_SIM_CONFIG, ...(configOverride ?? {}) };
    this.config.dtDays = clamp(this.config.dtDays, MIN_DT_DAYS, MAX_DT_DAYS);
    this.simTimeDays = initialTimeDays;
    this.accumulatorDays = 0;
    this.collisionCount = 0;
    this.stepCountSinceRecord = 0;
    this.lastTrailPushDay = initialTimeDays;
    this.energyDriftLog.length = 0;
    this.maxSpeedLog.length = 0;

    // Scale trail sampling interval with default time step so trails stay crisp across scenarios
    this.trailSampleIntervalDays = Math.max(this.config.dtDays * 2, 1e-4);
    this.historySampleEveryNSteps = 6;

    this.bodies = bodiesInput.map((b) => ({
      ...b,
      mass: clamp(b.mass, MIN_MASS_SUN, MAX_MASS_SUN),
      radiusKm: clamp(b.radiusKm, MIN_RADIUS_KM, MAX_RADIUS_KM),
      position: cloneVec3(b.position),
      velocity: cloneVec3(b.velocity),
      acceleration: { x: 0, y: 0, z: 0 },
      rings: b.rings ? { ...b.rings } : undefined,
      blackHole: b.blackHole ? { ...b.blackHole } : undefined,
      trail: [cloneVec3(b.position)],
    }));

    this.rebuildBuffersAndAccelerations();
    this.initialEnergyJ = null;
    const diag = this.getDiagnostics(60);
    this.initialEnergyJ = diag.totalEnergyJ;
    this.latestDiagnostics = { ...diag, initialEnergyJ: diag.totalEnergyJ, relativeEnergyDrift: 0 };

    this.history.clear();
    if (this.config.recordHistory) {
      this.history.push(
        SimulationHistory.capture(
          this.bodies,
          this.simTimeDays,
          this.collisionCount,
          this.initialEnergyJ,
        ),
      );
    }

    this.events.emit('bodiesChanged', this.bodies);
  }

  /** Recompute accelerations immediately (call after any body mutation, addition, or deletion). */
  rebuildBuffersAndAccelerations(): void {
    this.buffers = createBuffers(this.bodies);
    const gEff = G_AU * this.config.gravityMultiplier;
    computeAccelerations(
      this.buffers.px,
      this.buffers.py,
      this.buffers.pz,
      this.buffers.mass,
      this.buffers.pwRs,
      this.buffers.n,
      gEff,
      this.config.softeningAu,
      this.buffers.ax,
      this.buffers.ay,
      this.buffers.az,
    );
    syncBuffersToBodies(this.buffers, this.bodies);
  }

  /** Re-anchor initial energy baseline after intentional user edits (mass/velocity changes). */
  resetEnergyBaseline(): void {
    this.initialEnergyJ = null;
    const diag = this.getDiagnostics(this.latestDiagnostics?.fps ?? 60);
    this.initialEnergyJ = diag.totalEnergyJ;
    this.energyDriftLog.length = 0;
  }

  /** Update simulation config safely with numerical stability clamping. */
  updateConfig(partial: Partial<SimulationConfig>): void {
    const prevGravity = this.config.gravityMultiplier;
    const prevSoft = this.config.softeningAu;
    Object.assign(this.config, partial);
    this.config.dtDays = clamp(this.config.dtDays, MIN_DT_DAYS, MAX_DT_DAYS);
    this.config.speedMultiplier = clamp(this.config.speedMultiplier, 0.001, 1000);
    this.config.softeningAu = clamp(this.config.softeningAu, 0, 1);
    this.config.gravityMultiplier = clamp(this.config.gravityMultiplier, 0, 10);
    this.config.collisionRadiusScale = clamp(this.config.collisionRadiusScale, 0.1, 100);
    this.trailSampleIntervalDays = Math.max(this.config.dtDays * 1.5, 1e-4);

    if (prevGravity !== this.config.gravityMultiplier || prevSoft !== this.config.softeningAu) {
      this.rebuildBuffersAndAccelerations();
      this.resetEnergyBaseline();
    }
  }

  addBody(body: Omit<CelestialBody, 'acceleration' | 'trail'>): CelestialBody {
    const full: CelestialBody = {
      ...body,
      mass: clamp(body.mass, MIN_MASS_SUN, MAX_MASS_SUN),
      radiusKm: clamp(body.radiusKm, MIN_RADIUS_KM, MAX_RADIUS_KM),
      position: cloneVec3(body.position),
      velocity: cloneVec3(body.velocity),
      acceleration: { x: 0, y: 0, z: 0 },
      rings: body.rings ? { ...body.rings } : undefined,
      blackHole: body.blackHole ? { ...body.blackHole } : undefined,
      trail: [cloneVec3(body.position)],
    };
    this.bodies.push(full);
    this.rebuildBuffersAndAccelerations();
    this.resetEnergyBaseline();
    this.events.emit('bodiesChanged', this.bodies);
    return full;
  }

  removeBody(id: string): boolean {
    const idx = this.bodies.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    this.bodies.splice(idx, 1);
    this.rebuildBuffersAndAccelerations();
    this.resetEnergyBaseline();
    this.events.emit('bodiesChanged', this.bodies);
    return true;
  }

  getBodyById(id: string | null): CelestialBody | null {
    if (!id) return null;
    return this.bodies.find((b) => b.id === id) ?? null;
  }

  /** Apply validated live mutations to a body and refresh gravity accelerations. */
  mutateBody(
    id: string,
    patch: Partial<
      Pick<
        CelestialBody,
        | 'name'
        | 'mass'
        | 'radiusKm'
        | 'position'
        | 'velocity'
        | 'color'
        | 'secondaryColor'
        | 'albedo'
        | 'fixedTemperatureK'
        | 'luminositySolar'
        | 'blackHole'
        | 'description'
        | 'rings'
      >
    >,
    clearTrail = false,
  ): boolean {
    const b = this.getBodyById(id);
    if (!b) return false;
    if (patch.name !== undefined) b.name = patch.name.trim() || b.name;
    if (patch.mass !== undefined && Number.isFinite(patch.mass)) {
      b.mass = clamp(patch.mass, MIN_MASS_SUN, MAX_MASS_SUN);
    }
    if (patch.radiusKm !== undefined && Number.isFinite(patch.radiusKm)) {
      b.radiusKm = clamp(patch.radiusKm, MIN_RADIUS_KM, MAX_RADIUS_KM);
    }
    if (patch.position) {
      if (
        Number.isFinite(patch.position.x) &&
        Number.isFinite(patch.position.y) &&
        Number.isFinite(patch.position.z)
      ) {
        b.position = cloneVec3(patch.position);
        if (clearTrail) b.trail = [cloneVec3(b.position)];
      }
    }
    if (patch.velocity) {
      if (
        Number.isFinite(patch.velocity.x) &&
        Number.isFinite(patch.velocity.y) &&
        Number.isFinite(patch.velocity.z)
      ) {
        b.velocity = cloneVec3(patch.velocity);
      }
    }
    if (patch.color) b.color = patch.color;
    if (patch.secondaryColor !== undefined) b.secondaryColor = patch.secondaryColor;
    if (patch.albedo !== undefined) b.albedo = clamp(patch.albedo, 0, 1);
    if (patch.fixedTemperatureK !== undefined) b.fixedTemperatureK = patch.fixedTemperatureK;
    if (patch.luminositySolar !== undefined) b.luminositySolar = Math.max(0, patch.luminositySolar);
    if (patch.blackHole !== undefined) b.blackHole = { ...patch.blackHole };
    if (patch.description !== undefined) b.description = patch.description;
    if (patch.rings !== undefined) b.rings = patch.rings ? { ...patch.rings } : undefined;

    this.rebuildBuffersAndAccelerations();
    this.resetEnergyBaseline();
    return true;
  }

  /** Advance simulation by real-time frame delta (seconds), capped for numerical stability. */
  advanceFrame(realDtSeconds: number): number {
    if (!this.playing || this.bodies.length === 0) return 0;

    // Guard against tab-switch spikes
    const clampedRealDt = Math.min(Math.max(realDtSeconds, 0), 0.05);
    const targetSimDays =
      clampedRealDt * this.config.baseDaysPerSecond * this.config.speedMultiplier;

    this.accumulatorDays += targetSimDays;

    const dt = this.config.dtDays;
    // Cap max substeps per frame to prevent spiral-of-death on low-end GPUs
    const maxSteps = Math.max(this.config.substepsPerFrame * 4, 32);
    let stepsDone = 0;

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    while (this.accumulatorDays >= dt && stepsDone < maxSteps) {
      this.stepOnce(dt);
      this.accumulatorDays -= dt;
      stepsDone++;
    }
    // Prevent runaway backlog if CPU can't keep up with extreme speed multiplier
    if (stepsDone >= maxSteps) {
      this.accumulatorDays = Math.min(this.accumulatorDays, dt);
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (stepsDone > 0) {
      this.lastStepCostMs = t1 - t0;
      this.physicsStepCounter += stepsDone;
    }

    const elapsedMs = t1 - this.hzWindowStart;
    if (elapsedMs >= 500) {
      this.physicsHz = (this.physicsStepCounter * 1000) / elapsedMs;
      this.physicsStepCounter = 0;
      this.hzWindowStart = t1;
    }

    return stepsDone;
  }

  /** Execute one exact physics integration step of duration `dt` (days). */
  stepOnce(dt = this.config.dtDays): void {
    const n = this.bodies.length;
    if (n === 0) return;

    if (!this.buffers || this.buffers.n !== n) {
      this.rebuildBuffersAndAccelerations();
    } else {
      syncBodiesToBuffers(this.bodies, this.buffers);
    }

    const gEff = G_AU * this.config.gravityMultiplier;
    integrateStep(
      this.config.integrator,
      this.buffers!,
      dt,
      gEff,
      this.config.softeningAu,
    );
    syncBuffersToBodies(this.buffers!, this.bodies);
    this.simTimeDays += dt;

    // Collision handling
    const colResult = resolveCollisions(
      this.bodies,
      this.simTimeDays,
      this.config.collisionMode,
      this.config.collisionRadiusScale,
      this.config.gravityMultiplier,
    );

    if (colResult.events.length > 0) {
      this.collisionCount += colResult.events.length;
      for (const ev of colResult.events) {
        this.events.emit('collision', ev);
      }
    }

    if (colResult.changed) {
      this.rebuildBuffersAndAccelerations();
      this.events.emit('bodiesChanged', this.bodies);
    }

    // Record orbital trails at controlled cadence
    if (this.simTimeDays - this.lastTrailPushDay >= this.trailSampleIntervalDays) {
      this.lastTrailPushDay = this.simTimeDays;
      const maxLen = Math.max(10, this.config.maxTrailLength);
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        b.trail.push(cloneVec3(b.position));
        if (b.trail.length > maxLen) {
          b.trail.splice(0, b.trail.length - maxLen);
        }
      }
    }

    // Record history snapshot periodically
    this.stepCountSinceRecord++;
    if (
      this.config.recordHistory &&
      this.stepCountSinceRecord >= this.historySampleEveryNSteps
    ) {
      this.stepCountSinceRecord = 0;
      this.history.push(
        SimulationHistory.capture(
          this.bodies,
          this.simTimeDays,
          this.collisionCount,
          this.initialEnergyJ ?? 0,
        ),
      );
    }
  }

  /** Step forward by N discrete physics steps (used by Step Forward button). */
  stepForwardDiscrete(steps = 1): void {
    this.playing = false;
    for (let i = 0; i < steps; i++) {
      this.stepOnce(this.config.dtDays);
    }
    if (this.config.recordHistory) {
      this.history.push(
        SimulationHistory.capture(
          this.bodies,
          this.simTimeDays,
          this.collisionCount,
          this.initialEnergyJ ?? 0,
        ),
      );
    }
  }

  /** Step backward via history snapshot ring buffer. */
  stepBackward(): boolean {
    this.playing = false;
    const snap = this.history.stepBackward();
    if (!snap) return false;
    this.restoreSnapshot(snap);
    return true;
  }

  /** Seek to a specific history snapshot index. */
  seekHistory(index: number): boolean {
    this.playing = false;
    const snap = this.history.seek(index);
    if (!snap) return false;
    this.restoreSnapshot(snap);
    return true;
  }

  private restoreSnapshot(snap: HistorySnapshot): void {
    this.simTimeDays = snap.simTimeDays;
    this.collisionCount = snap.collisionCount;
    this.initialEnergyJ = snap.initialEnergyJ;
    this.accumulatorDays = 0;
    this.bodies = snap.bodies.map((b) => ({
      ...b,
      position: cloneVec3(b.position),
      velocity: cloneVec3(b.velocity),
      acceleration: cloneVec3(b.acceleration),
      rings: b.rings ? { ...b.rings } : undefined,
      blackHole: b.blackHole ? { ...b.blackHole } : undefined,
      trail: [cloneVec3(b.position)],
    }));
    this.rebuildBuffersAndAccelerations();
    this.events.emit('bodiesChanged', this.bodies);
    this.events.emit('stateRestored', undefined);
  }

  /** Compute and return live diagnostics; optionally pushes to analytics sparkline logs. */
  getDiagnostics(fps: number, pushLogs = false): SimDiagnostics {
    const diag = computeDiagnostics(
      this.bodies,
      this.buffers,
      this.simTimeDays,
      this.config.gravityMultiplier,
      this.config.softeningAu,
      this.initialEnergyJ,
      this.collisionCount,
      fps,
      this.physicsHz,
      this.lastStepCostMs,
    );
    this.latestDiagnostics = diag;
    if (pushLogs) {
      this.energyDriftLog.push(diag.relativeEnergyDrift);
      if (this.energyDriftLog.length > 100) this.energyDriftLog.shift();
      this.maxSpeedLog.push(diag.maxVelocityKmS);
      if (this.maxSpeedLog.length > 100) this.maxSpeedLog.shift();
    }
    return diag;
  }

  /** Shift system into center-of-mass rest frame (zero net linear momentum & origin CoM). */
  centerMomentumFrame(): void {
    if (this.bodies.length === 0) return;
    let totalMass = 0;
    let px = 0;
    let py = 0;
    let pz = 0;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const b of this.bodies) {
      totalMass += b.mass;
      px += b.mass * b.velocity.x;
      py += b.mass * b.velocity.y;
      pz += b.mass * b.velocity.z;
      cx += b.mass * b.position.x;
      cy += b.mass * b.position.y;
      cz += b.mass * b.position.z;
    }
    if (totalMass <= 0) return;
    const vx0 = px / totalMass;
    const vy0 = py / totalMass;
    const vz0 = pz / totalMass;
    const x0 = cx / totalMass;
    const y0 = cy / totalMass;
    const z0 = cz / totalMass;
    for (const b of this.bodies) {
      b.velocity.x -= vx0;
      b.velocity.y -= vy0;
      b.velocity.z -= vz0;
      b.position.x -= x0;
      b.position.y -= y0;
      b.position.z -= z0;
      b.trail = [cloneVec3(b.position)];
    }
    this.rebuildBuffersAndAccelerations();
    this.resetEnergyBaseline();
  }
}
