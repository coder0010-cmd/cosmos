import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/mobile.css';
import { CosmosApp } from './ui/uiController.ts';
import { mountAxiomWidget } from './ui/axiomWidget.ts';

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (location.protocol !== 'https:' && !isLocal) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal; app still functions fully without SW
    });
  });
}

function bootstrap(): void {
  const fallback = document.getElementById('webgl-fallback')!;
  if (!isWebGLAvailable()) {
    fallback.hidden = false;
    fallback.innerHTML = `
      <div style="max-width:440px;">
        <h2 style="margin:0 0 8px;">WebGL Unavailable</h2>
        <p style="color:#a2b4cb;line-height:1.5;">
          PROJECT COSMOS requires WebGL to render the 3D universe. Please enable hardware acceleration or use a modern WebGL-capable browser.
        </p>
      </div>
    `;
    return;
  }

  try {
    const app = new CosmosApp();
    window.addEventListener('beforeunload', () => app.dispose());
    // Expose safe diagnostic hook for automated testing/inspection
    (window as unknown as Record<string, unknown>).__COSMOS__ = app;
    mountAxiomWidget({
      projectName: 'PROJECT COSMOS — 3D Universe',
      accentHex: '#78b4f5',
      bottomOffsetPx: 82,
      welcomeMessage:
        'Welcome! Main **AXIOM** hoon — **PROJECT COSMOS** (Built by **Abhishek**) ka orbital physics & black hole guide.\n\nMujhse **Verlet vs RK4**, **8 scenarios**, **Three-Body Figure-8**, **Sagittarius A-star Black Hole** (`r_s`, photon sphere, ISCO), ya **controls** ke baare me pooch sakte ho!',
      suggestedPrompts: [
        'Compare Velocity Verlet, Leapfrog & RK4',
        'Explain the Black Hole scenario (r_s & ISCO)',
        'What are the 8 prebuilt scenarios?',
        'How does True Physical vs Balanced scale work?',
      ],
      contextDossier: JSON.stringify({
        project: 'PROJECT COSMOS — Interactive 3D N-Body Universe Simulator',
        creator: 'Built by Abhishek (coder0010-cmd)',
        physicsEngine: 'Double-precision Float64 heliocentric units: AU, Solar Masses (M_sun), Julian Days (G = k^2 ~ 2.959122e-4 AU^3/(M_sun*d^2)). Zero backend APIs, offline installable PWA.',
        integrators: ['Velocity Verlet (symplectic — preserves energy long-term)', 'Leapfrog DKD (symplectic)', 'Runge-Kutta 4 / RK4 (4th-order accurate short-term, slight energy drift over huge orbits)'],
        collisionModes: 'Inelastic Merge (conserves mass & linear momentum), Elastic Bounce, or Ignore.',
        scenarios8: [
          '1. Our Solar System (Sun, 8 planets, Ceres, Pluto, Moon, Io, Europa, Ganymede, Titan, Halley, Asteroid & Kuiper belts)',
          '2. Binary Star System (eccentric barycentric stars + P-type circumbinary planets)',
          '3. Three-Body Problem (Figure-8 choreography, Lagrange equilateral, Pythagorean 3-4-5)',
          '4. Planetary Collision (Proto-Earth + Theia giant impact + debris ring)',
          '5. Stable Orbital System (TRAPPIST-1 compact resonant chain)',
          '6. Unstable Orbital System (below Gladman Hill stability limit)',
          '7. Black Hole Environment (4.3M M_sun Sgr A*-analog SMBH, S-stars, Paczynski-Wiita potential Phi = -GM/(r - r_s), accretion disk shader, Einstein lensing halo, r_s, photon sphere 1.5 r_s, ISCO 3 r_s)',
          '8. Custom Universe (sandbox builder with Auto Circular Orbit helper)',
        ],
        overlays: 'Gravitational potential well, velocity/acceleration vectors, trajectory trails, osculating Keplerian orbits, ecliptic axes, distance caliper, labels, instanced belts, nebulae, starfield.',
        controls: 'Desktop: Space play/pause, R reset, Click select, Dbl-Click track, Right-Drag pan, WASD+QE free cam. Mobile: 1-finger orbit, 2-finger pinch/pan, Tap select, bottom dock.',
        disclosures: 'Exaggerated/Balanced scale enlarges radii for readability while N-body positions stay exact in AU. Black hole accretion/lensing are GLSL shader approximations (not full Kerr GR raytracing).',
      }),
      faqs: [
        {
          keywords: ['verlet', 'leapfrog', 'rk4', 'integrator', 'energy', 'symplectic'],
          answer:
            '**Integrators in PROJECT COSMOS (`Float64`):**\n• **Velocity Verlet & Leapfrog DKD (Symplectic):** Conserve orbital energy oscillation cleanly over thousands of simulated years — best for solar systems & long runs.\n• **RK4 (Runge–Kutta 4):** Very high short-term precision for close encounters, though energy can slowly drift over very long orbits.',
        },
        {
          keywords: ['black hole', 'sgr', 'isco', 'photon', 'schwarzschild', 'rs', 'lensing'],
          answer:
            'The **Black Hole scenario** models a **4.3M `M☉` Sgr A*-analog SMBH** using the **Paczyński–Wiita** pseudo-Newtonian potential (`Φ = −GM / (r − r_s)`):\n• Event Horizon: **`r_s = 2GM/c²`**\n• Photon Sphere: **`1.5 r_s`**\n• Innermost Stable Circular Orbit (**ISCO**): **`3 r_s`**\n\n*(Note: Disk Doppler beaming & Einstein halo are real-time GLSL approximations.)*',
        },
        {
          keywords: ['scenario', '8', 'binary', 'three', 'figure', 'trappist', 'collision'],
          answer:
            '**8 Prebuilt Scenarios:**\n1. Our Solar System · 2. Binary Star System · 3. Three-Body Problem (Figure-8 / Lagrange / 3-4-5) · 4. Planetary Collision (Proto-Earth + Theia) · 5. Stable Resonant System (TRAPPIST-1) · 6. Unstable Gas Giants · 7. Sgr A* Black Hole · 8. Custom Universe Sandbox!',
        },
        {
          keywords: ['scale', 'physical', 'exaggerated', 'who', 'abhishek', 'built'],
          answer:
            'In `Balanced` / `Exaggerated` scale, planet radii are enlarged so you can actually see them across AU distances — **orbital positions stay exact in AU**! Switch to `True Physical` for 1:1 ratios. **PROJECT COSMOS** was built by **Abhishek Jha** (`coder0010-cmd`).',
        },
      ],
    });
    registerServiceWorker();
  } catch (err) {
    console.error('COSMOS failed to initialize:', err);
    fallback.hidden = false;
    fallback.innerHTML = `
      <div style="max-width:480px;">
        <h2 style="margin:0 0 8px;color:#df6f64;">Initialization Error</h2>
        <p style="color:#a2b4cb;line-height:1.5;">${(err as Error).message}</p>
      </div>
    `;
  }
}

bootstrap();
