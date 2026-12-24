import assert from 'node:assert/strict';
import { G_AU, M_EARTH_IN_SUN, R_EARTH_KM, R_SUN_KM, YEAR_IN_DAYS } from '../src/core/constants.ts';
import { schwarzschildRadiusAu, vecDist } from '../src/core/utils.ts';
import { validateSimulationJson, serializeSimulation } from '../src/data/serialization.ts';
import { computeOrbitalElements } from '../src/physics/orbitalElements.ts';
import { PhysicsEngine } from '../src/physics/physicsEngine.ts';
import { buildFigure8Bodies, getScenarioById } from '../src/scenarios/presets.ts';

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`  PASS  ${name}`);
}

console.log('\nPROJECT COSMOS — Physics & Data Validation Suite\n');

// 1. Two-body gravitational attraction & Newton's 3rd law momentum conservation
runTest('Two-body attraction and momentum conservation', () => {
  const engine = new PhysicsEngine();
  engine.loadState(
    [
      {
        id: 'a',
        name: 'A',
        classification: 'star',
        mass: 1.0,
        radiusKm: R_SUN_KM,
        position: { x: -1, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        color: '#fff',
        textureStyle: 'sun',
      },
      {
        id: 'b',
        name: 'B',
        classification: 'star',
        mass: 2.0,
        radiusKm: R_SUN_KM,
        position: { x: 1, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        color: '#fff',
        textureStyle: 'sun',
      },
    ],
    { integrator: 'verlet', dtDays: 0.1, softeningAu: 0, collisionMode: 'ignore' },
  );

  for (let i = 0; i < 200; i++) engine.stepOnce(0.1);
  const a = engine.getBodyById('a')!;
  const b = engine.getBodyById('b')!;
  assert.ok(a.position.x > -1, 'Body A must accelerate toward B (+X)');
  assert.ok(b.position.x < 1, 'Body B must accelerate toward A (-X)');
  const diag = engine.getDiagnostics(60);
  assert.ok(diag.linearMomentumMag < 1e-13, `Linear momentum should stay ~0, got ${diag.linearMomentumMag}`);
  assert.ok(Math.abs(diag.relativeEnergyDrift) < 1e-6, `Energy drift too large: ${diag.relativeEnergyDrift}`);
});

// 2. Earth circular orbit & Kepler's Third Law (T = 365.2569 d at 1 AU)
runTest('Orbital stability & Kepler 3rd Law (Verlet, Leapfrog, RK4)', () => {
  for (const integrator of ['verlet', 'leapfrog', 'rk4'] as const) {
    const engine = new PhysicsEngine();
    const vCirc = Math.sqrt(G_AU * (1 + M_EARTH_IN_SUN) / 1.0);
    engine.loadState(
      [
        {
          id: 'sun',
          name: 'Sun',
          classification: 'star',
          mass: 1.0,
          radiusKm: R_SUN_KM,
          position: { x: 0, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 },
          color: '#fff',
          textureStyle: 'sun',
        },
        {
          id: 'earth',
          name: 'Earth',
          classification: 'planet',
          mass: M_EARTH_IN_SUN,
          radiusKm: R_EARTH_KM,
          position: { x: 1, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: -vCirc },
          color: '#4c86c6',
          textureStyle: 'earth',
        },
      ],
      { integrator, dtDays: 0.5, softeningAu: 0, collisionMode: 'ignore' },
    );

    const startPos = { ...engine.getBodyById('earth')!.position };
    const stepsPerYear = Math.round(YEAR_IN_DAYS / 0.5);
    for (let i = 0; i < stepsPerYear; i++) engine.stepOnce(0.5);

    const earth = engine.getBodyById('earth')!;
    const sun = engine.getBodyById('sun')!;
    const distFromStart = vecDist(earth.position, startPos);
    assert.ok(
      distFromStart < 0.02,
      `[${integrator}] Earth should return near start after 1 yr (dist=${distFromStart.toFixed(4)} AU)`,
    );

    // Run 10 years to verify symplectic stability
    for (let i = 0; i < stepsPerYear * 9; i++) engine.stepOnce(0.5);
    const diag = engine.getDiagnostics(60);
    assert.ok(
      Math.abs(diag.relativeEnergyDrift) < 1e-5,
      `[${integrator}] 10-year energy drift exceeded 1e-5: ${diag.relativeEnergyDrift}`,
    );

    const els = computeOrbitalElements(earth, sun);
    assert.ok(Math.abs((els.semiMajorAxisAu ?? 0) - 1.0) < 0.002, `[${integrator}] semi-major axis drifted: ${els.semiMajorAxisAu}`);
    assert.ok(Math.abs((els.periodDays ?? 0) - 365.25) < 1.0, `[${integrator}] orbital period mismatch: ${els.periodDays}`);
  }
});

// 3. Three-Body Chenciner–Montgomery Figure-8 choreography returns to initial state after period ~367.74 d
runTest('Three-Body Figure-8 choreography periodicity', () => {
  const engine = new PhysicsEngine();
  const initial = buildFigure8Bodies();
  engine.loadState(initial, { integrator: 'rk4', dtDays: 0.1, softeningAu: 0, collisionMode: 'ignore' });

  const periodDays = 6.32591398 / 0.01720209895; // ~367.7406 days
  const steps = Math.floor(periodDays / 0.1);
  for (let i = 0; i < steps; i++) engine.stepOnce(0.1);
  engine.stepOnce(periodDays - steps * 0.1);

  const errA = vecDist(engine.getBodyById('fig8_a')!.position, initial[0].position);
  const errB = vecDist(engine.getBodyById('fig8_b')!.position, initial[1].position);
  const errC = vecDist(engine.getBodyById('fig8_c')!.position, initial[2].position);
  const diag = engine.getDiagnostics(60);

  assert.ok(errA < 0.005 && errB < 0.005 && errC < 0.005, `Figure-8 period error too large: ${errA}, ${errB}, ${errC}`);
  assert.ok(Math.abs(diag.relativeEnergyDrift) < 1e-6, `Figure-8 energy drift too large: ${diag.relativeEnergyDrift}`);
});

// 4. Mass modification dynamically alters gravitational pull on neighbors
runTest('Mass modification alters gravitational dynamics', () => {
  const scenario = getScenarioById('custom_universe');
  const engine1 = new PhysicsEngine();
  engine1.loadState(scenario.bodies, { dtDays: 0.25, softeningAu: 0 });
  const engine2 = new PhysicsEngine();
  engine2.loadState(scenario.bodies, { dtDays: 0.25, softeningAu: 0 });

  // Quadruple central star mass in engine2
  engine2.mutateBody('custom_star', { mass: 4.0 });

  for (let i = 0; i < 400; i++) {
    engine1.stepOnce(0.25);
    engine2.stepOnce(0.25);
  }

  const p1 = engine1.getBodyById('custom_terra')!;
  const p2 = engine2.getBodyById('custom_terra')!;
  const sep = vecDist(p1.position, p2.position);
  assert.ok(sep > 0.5, `Increasing central star mass must dramatically alter planet orbit (sep=${sep.toFixed(3)} AU)`);
});

// 5. Solar system multi-year stability (including moons like Io, Europa, Moon, Titan!)
runTest('Solar System 2-year stability check (including inner Galilean moons)', () => {
  const ss = getScenarioById('solar_system');
  const engine = new PhysicsEngine();
  engine.loadState(ss.bodies, ss.defaultConfig);
  const steps = Math.round((YEAR_IN_DAYS * 2) / ss.defaultConfig.dtDays!);
  for (let i = 0; i < steps; i++) engine.stepOnce(ss.defaultConfig.dtDays);

  const diag = engine.getDiagnostics(60);
  assert.equal(engine.bodies.length, ss.bodies.length, 'No planets or moons should collide or be lost in 2 yr');
  assert.ok(Math.abs(diag.relativeEnergyDrift) < 1e-3, `Solar system energy drift exceeded 1e-3: ${diag.relativeEnergyDrift}`);

  // Confirm Io stays orbiting Jupiter (< 0.01 AU from Jupiter!)
  const io = engine.getBodyById('io')!;
  const jup = engine.getBodyById('jupiter')!;
  assert.ok(vecDist(io.position, jup.position) < 0.01, `Io escaped Jupiter! dist=${vecDist(io.position, jup.position)}`);

  // Confirm Moon stays orbiting Earth (< 0.01 AU from Earth!)
  const moon = engine.getBodyById('moon')!;
  const earth = engine.getBodyById('earth')!;
  assert.ok(vecDist(moon.position, earth.position) < 0.01, `Moon escaped Earth! dist=${vecDist(moon.position, earth.position)}`);
});

// 6. Planetary collision inelastic merger conserves momentum & mass
runTest('Planetary Collision scenario merges with momentum & mass conservation', () => {
  const col = getScenarioById('planetary_collision');
  const engine = new PhysicsEngine();
  engine.loadState(col.bodies, col.defaultConfig);

  const diagBefore = engine.getDiagnostics(60);
  let merged = false;
  engine.events.on('collision', (ev) => {
    if (ev.absorbedName === 'Theia' || ev.survivorName === 'Theia') merged = true;
  });

  // Step forward ~1.5 days
  const dt = col.defaultConfig.dtDays!;
  for (let i = 0; i < Math.round(1.5 / dt); i++) {
    engine.stepOnce(dt);
  }
  const diagAfter = engine.getDiagnostics(60);

  assert.ok(merged, 'Proto-Earth and Theia should collide and merge in Planetary Collision scenario');
  assert.ok(
    Math.abs(diagAfter.totalMassSolar - diagBefore.totalMassSolar) / diagBefore.totalMassSolar < 1e-12,
    'Total system mass must be conserved after inelastic merger',
  );
  assert.ok(
    Math.abs(diagAfter.linearMomentumMag - diagBefore.linearMomentumMag) < 1e-12,
    `Linear momentum must be conserved after inelastic merger (diff=${Math.abs(diagAfter.linearMomentumMag - diagBefore.linearMomentumMag)})`,
  );
});

// 7. Black Hole Schwarzschild radius check & Paczynski-Wiita scenario stability
runTest('Black Hole Schwarzschild radius & SMBH scenario validity', () => {
  const rsSunAu = schwarzschildRadiusAu(1.0);
  // 2.95325 km / 1.495978707e8 km = 1.97412e-8 AU
  assert.ok(Math.abs(rsSunAu - 1.974e-8) < 1e-10, `Solar r_s mismatch: ${rsSunAu}`);

  const bhScenario = getScenarioById('black_hole_env');
  const engine = new PhysicsEngine();
  engine.loadState(bhScenario.bodies, bhScenario.defaultConfig);
  const sgr = engine.getBodyById('sgr_a')!;
  assert.equal(sgr.classification, 'black_hole');
  const rsSgr = schwarzschildRadiusAu(sgr.mass);
  assert.ok(rsSgr > 0.08 && rsSgr < 0.09, `Sgr A* analog r_s should be ~0.085 AU, got ${rsSgr}`);

  for (let i = 0; i < 600; i++) engine.stepOnce(bhScenario.defaultConfig.dtDays);
  const diag = engine.getDiagnostics(60);
  assert.ok(Number.isFinite(diag.totalEnergyJ), 'BH simulation energy must remain finite');
});

// 8. History step backward restores prior positions accurately
runTest('History Step Backward restores previous simulation state', () => {
  const scenario = getScenarioById('binary_star');
  const engine = new PhysicsEngine();
  engine.loadState(scenario.bodies, { ...scenario.defaultConfig, recordHistory: true });
  const t0 = engine.simTimeDays;
  const p0 = { ...engine.getBodyById('star_a')!.position };

  for (let i = 0; i < 60; i++) engine.stepOnce(0.25);
  assert.ok(engine.simTimeDays > t0 + 10);
  const steppedBack = engine.stepBackward();
  assert.ok(steppedBack, 'stepBackward must return true when history snapshots exist');
  assert.ok(engine.simTimeDays < t0 + 15, 'simTimeDays must decrease after stepping back');
  while (engine.stepBackward()) {
    // rewind to start
  }
  assert.equal(engine.simTimeDays, t0);
  assert.ok(vecDist(engine.getBodyById('star_a')!.position, p0) < 1e-12);
});

// 9. Object add/delete and JSON serialization/validation
runTest('Serialization roundtrip & malformed JSON rejection', () => {
  const scenario = getScenarioById('solar_system');
  const engine = new PhysicsEngine();
  engine.loadState(scenario.bodies, scenario.defaultConfig);

  const exported = serializeSimulation({
    name: 'Test Export',
    scenarioId: scenario.id,
    sceneScale: scenario.sceneScale,
    visualScale: 'exaggerated',
    simTimeDays: 12.5,
    config: engine.config,
    bodies: engine.bodies,
  });

  const valid = validateSimulationJson(JSON.stringify(exported));
  assert.ok(valid.ok, 'Valid serialized payload must pass validation');
  assert.equal(valid.data.bodies.length, scenario.bodies.length);

  // Reject invalid JSON / negative mass / NaN / unknown app
  assert.equal(validateSimulationJson('{broken').ok, false);
  assert.equal(validateSimulationJson({ app: 'OTHER' }).ok, false);
  const badMass = structuredClone(exported);
  badMass.bodies[0].mass = -5;
  assert.equal(validateSimulationJson(badMass).ok, false);
  const dupId = structuredClone(exported);
  dupId.bodies[1].id = dupId.bodies[0].id;
  assert.equal(validateSimulationJson(dupId).ok, false);
});

console.log('\nAll 9 validation suites passed!\n');
