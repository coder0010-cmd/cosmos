# PROJECT COSMOS — Interactive 3D Universe Simulator

**Live Demo:** https://coder0010-cmd.github.io/cosmos/

Browser-based 3D N-body Universe Simulator built with **TypeScript**, **HTML/CSS**, **Three.js (WebGL)**, and a custom **double-precision Newtonian & pseudo-Newtonian physics engine**. Runs 100% locally in the browser with no backend, no external APIs, and no CDN dependencies (`three` is the sole runtime dependency).

## Features

- **Custom N-Body Physics Engine** (`src/physics/`)
  - Double-precision (`Float64`) heliocentric units: AU, Solar Masses ($M_\odot$), Julian Days ($G = k^2 \approx 2.959122 \times 10^{-4}\ \text{AU}^3 \cdot M_\odot^{-1} \cdot \text{d}^{-2}$).
  - Three selectable integrators: **Velocity Verlet** (symplectic), **Leapfrog DKD** (symplectic), and **Runge–Kutta 4 (RK4)**.
  - Configurable softening $\varepsilon$, time step `dt`, gravity multiplier $G$, and collision modes (**Inelastic Merge** conserving mass & linear momentum, **Elastic Bounce**, or **Ignore**).
  - Live osculating Keplerian elements ($a, e, i, T, v_\text{esc}$, Hill sphere), radiative equilibrium temperature, energy/momentum diagnostics, and snapshot history buffer for **Step Backward** / timeline scrubbing.
- **8 Prebuilt Scenarios** (`src/scenarios/presets.ts`)
  1. **Our Solar System** (Sun, 8 planets, Ceres, Pluto, Moon, Io, Europa, Ganymede, Titan, Halley's Comet, instanced asteroid/Kuiper belts)
  2. **Binary Star System** (Unequal eccentric barycentric stars + P-type circumbinary planets + comet)
  3. **Three-Body Problem** (Chenciner–Montgomery Figure-8 choreography, Lagrange equilateral triangle, Pythagorean chaotic 3-4-5)
  4. **Planetary Collision** (Proto-Earth + Theia oblique giant impact + planetesimal debris ring)
  5. **Stable Orbital System** (TRAPPIST-1–inspired compact resonant chain)
  6. **Unstable Orbital System** (Over-packed gas giants below Gladman Hill stability limit)
  7. **Black Hole Environment** (4.3M $M_\odot$ Sgr A*-analog SMBH, S-stars, Paczyński–Wiita potential, accretion disk shader, Einstein lensing halo, particle swarm)
  8. **Custom Universe** (Open sandbox starter)
- **Dedicated Black Hole Module & Shaders** (`src/rendering/`)
  - Live mass adjustment updating $r_s$, photon sphere ($1.5 r_s$), and ISCO ($3 r_s$).
  - Custom GLSL shaders for star photosphere/corona, Rayleigh atmospheric rim scattering, deep-space galactic dome, Doppler-beamed accretion disk approximation, Einstein lensing halo, and warped gravitational potential-well wireframe.
  - Procedural Canvas PBR textures (albedo, bump, clouds, lava emissive, planetary rings with Cassini division) — zero network fetches.
- **Scientific Overlays** (independently toggleable)
  - Gravitational potential well, Velocity vectors, Acceleration vectors, Trajectory history trails, Osculating orbital paths, Reference ecliptic axes, Distance caliper, Labels, Instanced belts, Nebulae, Starfield.
- **Universe Sandbox, Persistence & Performance**
  - Create/edit/duplicate/delete celestial objects with locked-density toggle and **Auto Circular Orbit** velocity helper.
  - Save/Load locally via `localStorage` with automatic `IndexedDB` fallback, plus strictly validated JSON Import/Export.
  - Three graphics quality presets (**Low**, **Balanced**, **High**) with adaptive FPS advisory and strict Three.js resource disposal.

## Scientific Disclosures & Approximations

- **Visual Scaling:** In `Exaggerated`/`Balanced` visual scale modes, body radii (and close moon clearances) are enlarged for readability while core N-body positions stay exact in AU. Switch to `True Physical` scale to view 1:1 physical ratios.
- **Black Hole Visuals & Potential:** Accretion disk turbulence, Doppler beaming, and lensing halo are real-time WebGL shader approximations rather than full general-relativistic Kerr raytracing. Optional Paczyński–Wiita potential $\Phi = -GM/(r - r_s)$ mimics ISCO capture.
- **Temperature:** Displays radiative equilibrium temperature $T_\text{eq}$ from star luminosities and Bond albedo (excluding greenhouse forcing unless overridden).

## Commands

```bash
# Install dependencies (only Three.js at runtime)
npm install

# Run automated physics & serialization validation suite
npm test

# Start local dev server
npm run dev

# Type-check and build static dist/ bundle
npm run build
```

You can serve `dist/` with any static local HTTP server (e.g., `npx vite preview` or `python3 -m http.server` inside `dist/`).

## Keyboard & Mobile Touch Controls

- **Desktop:** `Space` Play/Pause · `R` Reset camera · `Click` Select · `Dbl-Click` Focus & Track · `Right-Drag` Pan · `WASD` + `Q`/`E` Free Cam
- **Mobile & Tablet:** 1-finger drag to orbit · 2-finger pinch/drag to zoom & pan · Tap to select (opens Inspector bottom sheet) · Double-tap to focus & track · Virtual touch D-pad in Free Cam mode
- **Installable PWA:** Serves `manifest.webmanifest`, PNG/SVG app icons, and an offline service worker (`sw.js`) so you can **Add to Home Screen** on iOS Safari or Android Chrome for full-screen standalone launch with offline support.
- Auto-defaults to **Low** graphics quality on viewports ≤ 860px (adjustable anytime inside the **Overlays** sheet) and widens FOV smoothly in portrait orientation.

---

Built by Abhishek.
