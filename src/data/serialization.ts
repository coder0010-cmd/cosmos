import {
  MAX_DT_DAYS,
  MAX_MASS_SUN,
  MAX_RADIUS_KM,
  MIN_DT_DAYS,
  MIN_MASS_SUN,
  MIN_RADIUS_KM,
} from '../core/constants.ts';
import type {
  BodyClassification,
  CelestialBody,
  CollisionMode,
  IntegratorType,
  SerializedSimulation,
  SimulationConfig,
  TextureStyle,
  VisualScaleMode,
} from '../core/types.ts';
import { isValidHexColor } from '../core/utils.ts';

const VALID_CLASSES = new Set<BodyClassification>([
  'star',
  'planet',
  'dwarf_planet',
  'moon',
  'asteroid',
  'comet',
  'black_hole',
]);

const VALID_INTEGRATORS = new Set<IntegratorType>(['verlet', 'leapfrog', 'rk4']);
const VALID_COLLISION_MODES = new Set<CollisionMode>(['merge', 'bounce', 'ignore']);
const VALID_VISUAL_SCALES = new Set<VisualScaleMode>(['exaggerated', 'balanced', 'true']);

export function serializeSimulation(params: {
  name: string;
  scenarioId: string;
  sceneScale: number;
  visualScale: VisualScaleMode;
  simTimeDays: number;
  config: SimulationConfig;
  bodies: CelestialBody[];
  notes?: string;
}): SerializedSimulation {
  return {
    schemaVersion: 1,
    app: 'PROJECT_COSMOS',
    name: params.name.trim() || 'Untitled Universe',
    savedAtIso: new Date().toISOString(),
    scenarioId: params.scenarioId,
    sceneScale: params.sceneScale,
    visualScale: params.visualScale,
    simTimeDays: params.simTimeDays,
    config: { ...params.config },
    bodies: params.bodies.map((b) => {
      const { acceleration: _a, trail: _t, ...rest } = b;
      return {
        ...rest,
        position: { ...b.position },
        velocity: { ...b.velocity },
        rings: b.rings ? { ...b.rings } : undefined,
        blackHole: b.blackHole ? { ...b.blackHole } : undefined,
      };
    }),
    notes: params.notes,
  };
}

export type ValidationResult =
  | { ok: true; data: SerializedSimulation }
  | { ok: false; error: string };

function isFiniteVec3(v: unknown): v is { x: number; y: number; z: number } {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.x === 'number' &&
    Number.isFinite(o.x) &&
    typeof o.y === 'number' &&
    Number.isFinite(o.y) &&
    typeof o.z === 'number' &&
    Number.isFinite(o.z)
  );
}

/**
 * Strictly validate an imported JSON simulation payload before loading into the physics engine.
 */
export function validateSimulationJson(raw: unknown): ValidationResult {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax. Please check the file formatting.' };
    }
  }

  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Configuration must be a JSON object.' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== 'PROJECT_COSMOS') {
    return { ok: false, error: 'Unrecognized file format (expected app: "PROJECT_COSMOS").' };
  }
  if (obj.schemaVersion !== 1) {
    return { ok: false, error: `Unsupported schema version: ${String(obj.schemaVersion)}.` };
  }
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { ok: false, error: 'Simulation name is missing or invalid.' };
  }
  if (typeof obj.sceneScale !== 'number' || !Number.isFinite(obj.sceneScale) || obj.sceneScale <= 0) {
    return { ok: false, error: 'sceneScale must be a positive finite number.' };
  }
  if (!VALID_VISUAL_SCALES.has(obj.visualScale as VisualScaleMode)) {
    return { ok: false, error: 'visualScale must be "exaggerated", "balanced", or "true".' };
  }
  if (!Array.isArray(obj.bodies) || obj.bodies.length === 0) {
    return { ok: false, error: 'Configuration must contain at least one celestial body.' };
  }
  if (obj.bodies.length > 500) {
    return { ok: false, error: 'Too many bodies in import (safety limit: 500).' };
  }

  // Validate config
  const cfg = obj.config as Record<string, unknown> | undefined;
  if (!cfg || typeof cfg !== 'object') {
    return { ok: false, error: 'Missing simulation config object.' };
  }
  if (!VALID_INTEGRATORS.has(cfg.integrator as IntegratorType)) {
    return { ok: false, error: 'Invalid integrator type.' };
  }
  if (!VALID_COLLISION_MODES.has(cfg.collisionMode as CollisionMode)) {
    return { ok: false, error: 'Invalid collisionMode.' };
  }
  if (
    typeof cfg.dtDays !== 'number' ||
    !Number.isFinite(cfg.dtDays) ||
    cfg.dtDays < MIN_DT_DAYS ||
    cfg.dtDays > MAX_DT_DAYS
  ) {
    return { ok: false, error: `dtDays must be within [${MIN_DT_DAYS}, ${MAX_DT_DAYS}].` };
  }

  // Validate bodies & uniqueness
  const seenIds = new Set<string>();
  const validatedBodies: Omit<CelestialBody, 'acceleration' | 'trail'>[] = [];

  for (let i = 0; i < obj.bodies.length; i++) {
    const item = obj.bodies[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Body #${i + 1} is not an object.` };
    }
    const b = item as Record<string, unknown>;
    if (typeof b.id !== 'string' || !b.id.trim()) {
      return { ok: false, error: `Body #${i + 1} is missing a valid id.` };
    }
    if (seenIds.has(b.id)) {
      return { ok: false, error: `Duplicate body id detected: "${b.id}".` };
    }
    seenIds.add(b.id);

    if (typeof b.name !== 'string' || !b.name.trim()) {
      return { ok: false, error: `Body "${b.id}" is missing a valid name.` };
    }
    if (!VALID_CLASSES.has(b.classification as BodyClassification)) {
      return { ok: false, error: `Body "${b.name}" has unsupported classification.` };
    }
    if (
      typeof b.mass !== 'number' ||
      !Number.isFinite(b.mass) ||
      b.mass < MIN_MASS_SUN ||
      b.mass > MAX_MASS_SUN
    ) {
      return { ok: false, error: `Body "${b.name}" has invalid mass.` };
    }
    if (
      typeof b.radiusKm !== 'number' ||
      !Number.isFinite(b.radiusKm) ||
      b.radiusKm < MIN_RADIUS_KM ||
      b.radiusKm > MAX_RADIUS_KM
    ) {
      return { ok: false, error: `Body "${b.name}" has invalid radiusKm.` };
    }
    if (!isFiniteVec3(b.position)) {
      return { ok: false, error: `Body "${b.name}" has invalid position vector.` };
    }
    if (!isFiniteVec3(b.velocity)) {
      return { ok: false, error: `Body "${b.name}" has invalid velocity vector.` };
    }

    const color = typeof b.color === 'string' && isValidHexColor(b.color) ? b.color : '#8cb4e8';
    validatedBodies.push({
      id: b.id,
      name: b.name.slice(0, 64),
      classification: b.classification as BodyClassification,
      mass: b.mass,
      radiusKm: b.radiusKm,
      position: { ...b.position },
      velocity: { ...b.velocity },
      color,
      textureStyle: (typeof b.textureStyle === 'string' ? b.textureStyle : 'terrestrial') as TextureStyle,
      secondaryColor: typeof b.secondaryColor === 'string' ? b.secondaryColor : undefined,
      atmosphereColor: typeof b.atmosphereColor === 'string' ? b.atmosphereColor : undefined,
      atmosphereOpacity: typeof b.atmosphereOpacity === 'number' ? b.atmosphereOpacity : undefined,
      albedo: typeof b.albedo === 'number' ? Math.max(0, Math.min(1, b.albedo)) : undefined,
      luminositySolar: typeof b.luminositySolar === 'number' ? Math.max(0, b.luminositySolar) : undefined,
      fixedTemperatureK: typeof b.fixedTemperatureK === 'number' ? Math.max(0, b.fixedTemperatureK) : undefined,
      parentId: typeof b.parentId === 'string' ? b.parentId : undefined,
      rotationPeriodHr: typeof b.rotationPeriodHr === 'number' ? b.rotationPeriodHr : undefined,
      axialTiltDeg: typeof b.axialTiltDeg === 'number' ? b.axialTiltDeg : undefined,
      rings: b.rings && typeof b.rings === 'object' ? (b.rings as CelestialBody['rings']) : undefined,
      blackHole: b.blackHole && typeof b.blackHole === 'object' ? (b.blackHole as CelestialBody['blackHole']) : undefined,
      description: typeof b.description === 'string' ? b.description.slice(0, 500) : undefined,
    });
  }

  return {
    ok: true,
    data: {
      schemaVersion: 1,
      app: 'PROJECT_COSMOS',
      name: obj.name.slice(0, 80),
      savedAtIso: typeof obj.savedAtIso === 'string' ? obj.savedAtIso : new Date().toISOString(),
      scenarioId: typeof obj.scenarioId === 'string' ? obj.scenarioId : 'custom_universe',
      sceneScale: obj.sceneScale,
      visualScale: obj.visualScale as VisualScaleMode,
      simTimeDays: typeof obj.simTimeDays === 'number' && Number.isFinite(obj.simTimeDays) ? obj.simTimeDays : 0,
      config: {
        integrator: cfg.integrator as IntegratorType,
        dtDays: cfg.dtDays,
        substepsPerFrame: typeof cfg.substepsPerFrame === 'number' ? Math.max(1, Math.min(64, cfg.substepsPerFrame)) : 8,
        baseDaysPerSecond: typeof cfg.baseDaysPerSecond === 'number' ? Math.max(0.0001, cfg.baseDaysPerSecond) : 10,
        speedMultiplier: typeof cfg.speedMultiplier === 'number' ? Math.max(0.001, Math.min(1000, cfg.speedMultiplier)) : 1,
        softeningAu: typeof cfg.softeningAu === 'number' ? Math.max(0, Math.min(1, cfg.softeningAu)) : 1e-4,
        collisionMode: cfg.collisionMode as CollisionMode,
        collisionRadiusScale: typeof cfg.collisionRadiusScale === 'number' ? Math.max(0.1, Math.min(100, cfg.collisionRadiusScale)) : 1,
        gravityMultiplier: typeof cfg.gravityMultiplier === 'number' ? Math.max(0, Math.min(10, cfg.gravityMultiplier)) : 1,
        maxTrailLength: typeof cfg.maxTrailLength === 'number' ? Math.max(10, Math.min(1000, cfg.maxTrailLength)) : 260,
        recordHistory: cfg.recordHistory !== false,
      },
      bodies: validatedBodies,
      notes: typeof obj.notes === 'string' ? obj.notes.slice(0, 1000) : undefined,
    },
  };
}
