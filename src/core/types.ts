/**
 * Shared TypeScript types for PROJECT COSMOS.
 * Strictly decoupled from DOM and Three.js internals.
 */

export type BodyClassification =
  | 'star'
  | 'planet'
  | 'dwarf_planet'
  | 'moon'
  | 'asteroid'
  | 'comet'
  | 'black_hole';

export type TextureStyle =
  | 'sun'
  | 'blue_giant'
  | 'red_dwarf'
  | 'white_dwarf'
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto'
  | 'ceres'
  | 'moon'
  | 'io'
  | 'europa'
  | 'ganymede'
  | 'titan'
  | 'asteroid'
  | 'comet'
  | 'lava'
  | 'ice_world'
  | 'terrestrial'
  | 'gas_giant'
  | 'black_hole';

export type IntegratorType = 'verlet' | 'leapfrog' | 'rk4';
export type CollisionMode = 'merge' | 'bounce' | 'ignore';
export type VisualScaleMode = 'exaggerated' | 'balanced' | 'true';
export type QualityPreset = 'low' | 'balanced' | 'high';
export type CameraMode = 'orbit' | 'free';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RingConfig {
  innerRatio: number; // Multiplier of visual radius
  outerRatio: number;
  color: string;
  opacity: number;
}

export interface BlackHoleConfig {
  /** Whether to enable Paczyński–Wiita pseudo-Newtonian potential approximation for close orbits. */
  usePseudoNewtonian: boolean;
  /** Accretion disk inner radius in multiples of Schwarzschild radius (visual or physical). */
  diskInnerRs: number;
  /** Accretion disk outer radius in multiples of Schwarzschild radius (visual or physical). */
  diskOuterRs: number;
  /** Disk luminosity multiplier for shader display. */
  diskBrightness: number;
  /** Lensing halo intensity (0..1.5). */
  lensingStrength: number;
  /** Spin visual parameter (0..1, cosmetic swirl speed). */
  spinVisual: number;
  /** Visual scale radius in AU when real r_s is sub-pixel. */
  visualHorizonAu?: number;
}

export interface CelestialBody {
  id: string;
  name: string;
  classification: BodyClassification;
  /** Mass in Solar Masses (M☉). */
  mass: number;
  /** True physical radius in kilometers. */
  radiusKm: number;
  /** Position in AU (double-precision heliocentric/barycentric frame). */
  position: Vec3;
  /** Velocity in AU/day. */
  velocity: Vec3;
  /** Acceleration in AU/day^2 (computed by physics engine). */
  acceleration: Vec3;
  /** Rotation period in hours (negative for retrograde). Cosmetic axial spin. */
  rotationPeriodHr?: number;
  /** Axial tilt in degrees. */
  axialTiltDeg?: number;
  /** Primary visual color hex. */
  color: string;
  /** Secondary color hex for atmospheres / bands / glow. */
  secondaryColor?: string;
  /** Procedural PBR surface generator preset. */
  textureStyle: TextureStyle;
  /** Optional planetary ring config. */
  rings?: RingConfig;
  /** Optional thin atmosphere color hex. */
  atmosphereColor?: string;
  /** Optional atmosphere opacity (0..1). */
  atmosphereOpacity?: number;
  /** Bond albedo (0..1) for radiative equilibrium temperature. */
  albedo?: number;
  /** Stellar luminosity in L☉ (for stars). */
  luminositySolar?: number;
  /** Optional fixed temperature override in Kelvin (for stars / lava / black holes). */
  fixedTemperatureK?: number;
  /** Optional parent body id hint for orbital elements, visuals, & moon clearance. */
  parentId?: string;
  /** Optional explicit visual radius override in Three.js units (base scale). */
  visualRadiusOverride?: number;
  /** Black hole parameters when classification === 'black_hole'. */
  blackHole?: BlackHoleConfig;
  /** Optional trail points history (positions in AU). Not serialized heavily if large. */
  trail: Vec3[];
  /** Descriptive scientific notes shown in Inspector. */
  description?: string;
  /** Whether body is locked from collision deletion (optional). */
  pinned?: boolean;
}

export interface SimulationConfig {
  integrator: IntegratorType;
  /** Fixed physics substep duration in simulated days. */
  dtDays: number;
  /** Number of substeps per rendered frame tick (controlled by speed multiplier). */
  substepsPerFrame: number;
  /** Target simulated days elapsed per real second at 1x speed multiplier. */
  baseDaysPerSecond: number;
  /** Speed multiplier (e.g. 0.01x to 500x). */
  speedMultiplier: number;
  /** Gravitational softening length ε in AU. */
  softeningAu: number;
  /** Collision resolution strategy. */
  collisionMode: CollisionMode;
  /** Multiplier applied to physical radii during collision checks (1.0 = exact physical radii). */
  collisionRadiusScale: number;
  /** Universal G multiplier (1.0 = real universe G). */
  gravityMultiplier: number;
  /** Max trail points kept per body. */
  maxTrailLength: number;
  /** Whether to record history snapshots for step backward. */
  recordHistory: boolean;
}

export interface SimDiagnostics {
  simTimeDays: number;
  bodyCount: number;
  totalMassSolar: number;
  avgVelocityKmS: number;
  maxVelocityKmS: number;
  maxVelocityBodyId: string | null;
  kineticEnergyJ: number;
  potentialEnergyJ: number;
  totalEnergyJ: number;
  initialEnergyJ: number;
  relativeEnergyDrift: number; // (E - E0) / |E0|
  linearMomentumMag: number; // M☉ * AU / d
  angularMomentumMag: number; // M☉ * AU^2 / d
  centerOfMassAu: Vec3;
  fps: number;
  physicsHz: number;
  collisionCount: number;
  lastStepCostMs: number;
}

export interface OrbitalElements {
  referenceId: string;
  referenceName: string;
  distanceAu: number;
  relativeSpeedKmS: number;
  semiMajorAxisAu: number | null; // null if unbound/parabolic edge
  eccentricity: number;
  inclinationDeg: number;
  periodDays: number | null; // null if hyperbolic/parabolic
  periapsisAu: number | null;
  apoapsisAu: number | null;
  escapeVelocityKmS: number;
  orbitalType: 'circular' | 'elliptical' | 'parabolic' | 'hyperbolic' | 'n/a';
}

export interface CollisionEvent {
  timeDays: number;
  survivorId: string;
  survivorName: string;
  absorbedName: string;
  position: Vec3;
  impactSpeedKmS: number;
  energyReleasedJ: number;
  mode: 'merge' | 'bounce';
}

export interface VisualizationFlags {
  gravityField: boolean;
  velocityVectors: boolean;
  accelerationVectors: boolean;
  orbitalTrails: boolean;
  orbitalPaths: boolean;
  referenceAxes: boolean;
  distanceCaliper: boolean;
  labels: boolean;
  asteroidBelts: boolean;
  nebulae: boolean;
  starfield: boolean;
}

export interface AsteroidBeltConfig {
  innerAu: number;
  outerAu: number;
  count: number;
  thicknessAu: number;
  color: string;
  meanOrbitalRateScale?: number;
}

export interface ParticleSwarmConfig {
  centerBodyId: string;
  innerAu: number;
  outerAu: number;
  count: number;
  colorInner: string;
  colorOuter: string;
  tiltDeg?: number;
}

export interface ScenarioDefinition {
  id: string;
  name: string;
  subtitle: string;
  category: 'Real System' | 'Classic Dynamics' | 'Experiment' | 'Extreme Gravity' | 'Sandbox';
  description: string;
  scientificNote: string;
  sceneScale: number; // Three.js units per AU
  defaultCameraPos: Vec3; // In Three.js units
  defaultCameraTarget: Vec3;
  defaultFocusId?: string;
  defaultReferenceId?: string;
  defaultVisualScale: VisualScaleMode;
  defaultConfig: Partial<SimulationConfig>;
  asteroidBelts?: AsteroidBeltConfig[];
  particleSwarm?: ParticleSwarmConfig;
  bodies: Omit<CelestialBody, 'acceleration' | 'trail'>[];
  variants?: {
    id: string;
    label: string;
    description: string;
    bodies: Omit<CelestialBody, 'acceleration' | 'trail'>[];
    defaultConfig?: Partial<SimulationConfig>;
  }[];
}

export interface HistorySnapshot {
  simTimeDays: number;
  bodies: {
    id: string;
    name: string;
    classification: BodyClassification;
    mass: number;
    radiusKm: number;
    position: Vec3;
    velocity: Vec3;
    acceleration: Vec3;
    color: string;
    textureStyle: TextureStyle;
    secondaryColor?: string;
    rings?: RingConfig;
    atmosphereColor?: string;
    atmosphereOpacity?: number;
    albedo?: number;
    luminositySolar?: number;
    fixedTemperatureK?: number;
    parentId?: string;
    visualRadiusOverride?: number;
    blackHole?: BlackHoleConfig;
    description?: string;
    rotationPeriodHr?: number;
    axialTiltDeg?: number;
  }[];
  collisionCount: number;
  initialEnergyJ: number;
}

export interface SerializedSimulation {
  schemaVersion: 1;
  app: 'PROJECT_COSMOS';
  name: string;
  savedAtIso: string;
  scenarioId: string;
  sceneScale: number;
  visualScale: VisualScaleMode;
  simTimeDays: number;
  config: SimulationConfig;
  bodies: Omit<CelestialBody, 'acceleration' | 'trail'>[];
  notes?: string;
}

export interface SavedEntryMeta {
  id: string;
  name: string;
  savedAtIso: string;
  scenarioId: string;
  bodyCount: number;
  storage: 'localStorage' | 'indexedDB';
}
