import { AU_DAY_TO_KM_S, PHYSICS_DISCLOSURES } from '../core/constants.ts';
import type {
  BlackHoleConfig,
  CelestialBody,
  CollisionMode,
  IntegratorType,
  SimulationConfig,
  Vec3,
} from '../core/types.ts';
import {
  computeDensityGcm3,
  formatClassName,
  formatDistanceAu,
  formatDurationDays,
  formatMass,
  formatMassKg,
  formatSpeedKmS,
  formatTemp,
  massFromRadiusAndDensity,
  radiusFromMassAndDensity,
  schwarzschildRadiusAu,
  schwarzschildRadiusKm,
  vecMag,
} from '../core/utils.ts';
import {
  computeCircularVelocity,
  computeOrbitalElements,
  estimateHillSphereAu,
  estimateTemperatureK,
  findDominantAttractor,
  surfaceGravityMs2,
} from '../physics/orbitalElements.ts';
import { SANDBOX_QUICK_PRESETS, SANDBOX_TEMPLATES } from '../scenarios/sandboxTemplates.ts';
import { escapeHtml, ICONS } from './icons.ts';

export type RightTab = 'inspector' | 'black_hole' | 'sandbox';

export interface RightPanelCallbacks {
  onChangeTab: (tab: RightTab) => void;
  onFocusBody: (id: string) => void;
  onToggleBookmark: (id: string) => void;
  onDuplicateBody: (id: string) => void;
  onDeleteBody: (id: string) => void;
  onSelectReference: (refId: string) => void;
  onMutateBody: (id: string, patch: Partial<CelestialBody>, clearTrail?: boolean) => void;
  onAutoCircularize: (id: string) => void;
  onCreateFromTemplate: (params: {
    templateId: string;
    name: string;
    massSolar: number;
    radiusKm: number;
    position: Vec3;
    velocity: Vec3;
    color: string;
    parentId?: string;
    autoCircular: boolean;
  }) => void;
  onQuickPreset: (presetId: string) => void;
  onResetCustom: () => void;
  onUpdateConfig: (patch: Partial<SimulationConfig>) => void;
  onCenterMomentumFrame: () => void;
}

export class RightPanelView {
  private el: HTMLElement;
  private cb: RightPanelCallbacks;
  private lastStructureKey = '';
  private selectedTemplateId = SANDBOX_TEMPLATES[3].id; // Oceanic terrestrial planet
  private lockDensity = false;

  constructor(el: HTMLElement, cb: RightPanelCallbacks) {
    this.el = el;
    this.cb = cb;
  }

  /**
   * Re-render structural panel DOM only when selection, tab, or body list changes,
   * preserving focused input elements during live telemetry updates.
   */
  render(params: {
    tab: RightTab;
    bodies: CelestialBody[];
    selectedBody: CelestialBody | null;
    referenceId: string | null;
    bookmarks: string[];
    config: SimulationConfig;
  }): void {
    const bhBodies = params.bodies.filter((b) => b.classification === 'black_hole');
    const structureKey = `${params.tab}|${params.selectedBody?.id ?? 'none'}|${params.bodies.length}|${bhBodies.length}|${params.bookmarks.includes(params.selectedBody?.id ?? '')}|${this.selectedTemplateId}|${params.referenceId ?? ''}|${this.lockDensity}`;

    if (structureKey === this.lastStructureKey) {
      this.updateLiveTelemetry(params);
      return;
    }
    this.lastStructureKey = structureKey;

    const showBhTab = bhBodies.length > 0;
    const activeTab = params.tab === 'black_hole' && !showBhTab ? 'inspector' : params.tab;

    let bodyHtml = '';
    if (activeTab === 'inspector') {
      bodyHtml = this.buildInspectorHtml(params.selectedBody, params.bodies, params.referenceId, params.bookmarks, params.config);
    } else if (activeTab === 'black_hole') {
      const bh =
        params.selectedBody?.classification === 'black_hole'
          ? params.selectedBody
          : bhBodies[0] ?? null;
      bodyHtml = this.buildBlackHoleHtml(bh, params.config);
    } else {
      bodyHtml = this.buildSandboxHtml(params.bodies, params.config);
    }

    this.el.innerHTML = `
      <div class="panel-tabs">
        <button class="panel-tab ${activeTab === 'inspector' ? 'active' : ''}" data-right-tab="inspector">Inspector</button>
        ${showBhTab ? `<button class="panel-tab ${activeTab === 'black_hole' ? 'active' : ''}" data-right-tab="black_hole">Black Hole</button>` : ''}
        <button class="panel-tab ${activeTab === 'sandbox' ? 'active' : ''}" data-right-tab="sandbox">Sandbox</button>
      </div>
      <div class="panel-body">${bodyHtml}</div>
    `;

    this.bindHandlers(params, activeTab, bhBodies[0] ?? null);
    this.updateLiveTelemetry(params);
  }

  private buildInspectorHtml(
    body: CelestialBody | null,
    bodies: CelestialBody[],
    referenceId: string | null,
    bookmarks: string[],
    config: SimulationConfig,
  ): string {
    if (!body) {
      return `<div class="empty-state">Click any celestial body in the 3D viewport or Explorer to inspect its live physical state and modify parameters.</div>`;
    }

    const isBm = bookmarks.includes(body.id);
    const refOptions = bodies
      .filter((b) => b.id !== body.id)
      .map(
        (b) =>
          `<option value="${escapeHtml(b.id)}" ${b.id === referenceId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`,
      )
      .join('');

    const density = computeDensityGcm3(body.mass, body.radiusKm);
    const speedKmS = vecMag(body.velocity) * AU_DAY_TO_KM_S;

    return `
      <div class="section">
        <div class="inspector-head">
          <div class="inspector-orb" style="background:${escapeHtml(body.color)};${body.classification === 'black_hole' ? 'background:#000;border-color:#e08d47;' : ''}"></div>
          <div style="min-width:0;flex:1;">
            <span class="inspector-class">${escapeHtml(formatClassName(body.classification))}</span>
            <h2 class="inspector-title">${escapeHtml(body.name)}</h2>
          </div>
          <button id="insp-bm" class="mini-icon-btn ${isBm ? 'bookmarked' : ''}" title="${isBm ? 'Unbookmark' : 'Bookmark'}">${isBm ? ICONS.starFilled : ICONS.starOutline}</button>
        </div>
        ${body.description ? `<p class="inspector-desc">${escapeHtml(body.description)}</p>` : ''}
        <div class="action-row">
          <button id="insp-focus" class="btn primary sm">${ICONS.target} Focus</button>
          <button id="insp-dup" class="btn sm">${ICONS.copy} Duplicate</button>
          <button id="insp-del" class="btn danger sm" ${bodies.length <= 1 ? 'disabled' : ''}>${ICONS.trash} Delete</button>
        </div>
      </div>

      <div class="section">
        <div class="section-label"><span>Live Telemetry</span></div>
        <div class="kv-grid">
          <div class="kv-cell"><span class="kv-label">Mass</span><span id="live-mass" class="kv-val">${escapeHtml(formatMass(body.mass))}</span></div>
          <div class="kv-cell"><span class="kv-label">Mass (kg)</span><span id="live-mass-kg" class="kv-val">${escapeHtml(formatMassKg(body.mass))}</span></div>
          <div class="kv-cell"><span class="kv-label">Radius</span><span id="live-radius" class="kv-val">${Math.round(body.radiusKm).toLocaleString('en-US')} km</span></div>
          <div class="kv-cell"><span class="kv-label">Density</span><span id="live-density" class="kv-val">${density.toFixed(2)} g/cm³</span></div>
          <div class="kv-cell"><span class="kv-label">Speed</span><span id="live-speed" class="kv-val teal">${escapeHtml(formatSpeedKmS(speedKmS))}</span></div>
          <div class="kv-cell"><span class="kv-label">Temperature</span><span id="live-temp" class="kv-val amber">—</span></div>
          <div class="kv-cell"><span class="kv-label">Surface g</span><span id="live-surf-g" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Accel |a|</span><span id="live-accel" class="kv-val amber">—</span></div>
          <div class="kv-cell full"><span class="kv-label">Position (AU)</span><span id="live-pos" class="kv-val">—</span></div>
          <div class="kv-cell full"><span class="kv-label">Velocity (km/s)</span><span id="live-vel" class="kv-val">—</span></div>
        </div>
      </div>

      <div class="section">
        <div class="section-label">
          <span>Orbital Elements</span>
          <select id="insp-ref-select" class="select select-compact" aria-label="Reference body for orbital elements">${refOptions}</select>
        </div>
        <div class="kv-grid">
          <div class="kv-cell"><span class="kv-label">Distance</span><span id="live-orb-dist" class="kv-val blue">—</span></div>
          <div class="kv-cell"><span class="kv-label">Period</span><span id="live-orb-period" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Semi-major a</span><span id="live-orb-a" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Eccentricity e</span><span id="live-orb-e" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Inclination i</span><span id="live-orb-i" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Escape v</span><span id="live-orb-vesc" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Hill Sphere</span><span id="live-orb-hill" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Trajectory</span><span id="live-orb-type" class="kv-val teal">—</span></div>
        </div>
        <button id="insp-circ" class="btn sm" style="width:100%;" ${!referenceId || referenceId === body.id ? 'disabled' : ''}>Circularize Orbit Around Reference</button>
      </div>

      <div class="section">
        <div class="section-label">
          <span>Edit Physical Parameters</span>
          <label style="display:flex;align-items:center;gap:4px;font-size:10px;text-transform:none;cursor:pointer;color:var(--text-secondary);">
            <input id="insp-lock-density" type="checkbox" ${this.lockDensity ? 'checked' : ''} style="accent-color:var(--accent-blue);" /> Lock ρ
          </label>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Name</span></span>
          <input id="edit-name" class="input" type="text" value="${escapeHtml(body.name)}" />
        </div>
        <div class="field-row">
          <span class="field-label"><span>Mass (M☉)</span><span class="mono" style="color:var(--text-muted);">${body.mass.toExponential(2)}</span></span>
          <div style="display:flex;gap:5px;">
            <input id="edit-mass" class="input mono" type="text" value="${body.mass.toExponential(4)}" />
            <button id="edit-mass-half" class="btn sm" title="Halve mass">×0.5</button>
            <button id="edit-mass-double" class="btn sm" title="Double mass">×2</button>
          </div>
        </div>
        <div class="kv-grid" style="grid-template-columns:1fr 1fr;">
          <div class="field-row">
            <span class="field-label"><span>Radius (km)</span></span>
            <input id="edit-radius" class="input mono" type="number" step="any" min="0.1" value="${Number(body.radiusKm.toFixed(1))}" />
          </div>
          <div class="field-row">
            <span class="field-label"><span>Appearance</span></span>
            <input id="edit-color" class="input" type="color" value="${escapeHtml(body.color)}" style="padding:2px;height:29px;cursor:pointer;" />
          </div>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Position (AU)</span><button id="edit-apply-pos" class="btn sm">Apply</button></span>
          <div class="vec3-grid">
            <div class="vec3-cell"><span>X</span><input id="edit-px" class="input" type="number" step="any" value="${body.position.x.toFixed(4)}" /></div>
            <div class="vec3-cell"><span>Y</span><input id="edit-py" class="input" type="number" step="any" value="${body.position.y.toFixed(4)}" /></div>
            <div class="vec3-cell"><span>Z</span><input id="edit-pz" class="input" type="number" step="any" value="${body.position.z.toFixed(4)}" /></div>
          </div>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Velocity (km/s)</span><button id="edit-apply-vel" class="btn sm">Apply</button></span>
          <div class="vec3-grid">
            <div class="vec3-cell"><span>Vx</span><input id="edit-vx" class="input" type="number" step="any" value="${(body.velocity.x * AU_DAY_TO_KM_S).toFixed(3)}" /></div>
            <div class="vec3-cell"><span>Vy</span><input id="edit-vy" class="input" type="number" step="any" value="${(body.velocity.y * AU_DAY_TO_KM_S).toFixed(3)}" /></div>
            <div class="vec3-cell"><span>Vz</span><input id="edit-vz" class="input" type="number" step="any" value="${(body.velocity.z * AU_DAY_TO_KM_S).toFixed(3)}" /></div>
          </div>
        </div>
        ${config.gravityMultiplier !== 1 ? `<div class="science-note">Custom G multiplier active (${config.gravityMultiplier.toFixed(2)}× real G).</div>` : ''}
      </div>
    `;
  }

  private buildBlackHoleHtml(bh: CelestialBody | null, config: SimulationConfig): string {
    if (!bh) {
      return `<div class="empty-state">No black hole present in the active scenario. Switch to <b>Black Hole Environment</b> or add one in the Sandbox tab.</div>`;
    }
    const bhCfg: BlackHoleConfig = bh.blackHole ?? {
      usePseudoNewtonian: true,
      diskInnerRs: 2.2,
      diskOuterRs: 12.0,
      diskBrightness: 1.0,
      lensingStrength: 1.0,
      spinVisual: 0.6,
    };
    const logMass = Math.log10(Math.max(1, bh.mass));
    const rsAu = schwarzschildRadiusAu(bh.mass, config.gravityMultiplier);
    const rsKm = schwarzschildRadiusKm(bh.mass);

    return `
      <div class="section">
        <div class="section-label"><span>Black Hole Simulator</span><span class="mono" style="color:var(--accent-amber);">SINGULARITY</span></div>
        <div class="kv-grid">
          <div class="kv-cell"><span class="kv-label">Mass</span><span id="bh-mass-val" class="kv-val amber">${escapeHtml(formatMass(bh.mass))}</span></div>
          <div class="kv-cell"><span class="kv-label">rₛ (Horizon)</span><span id="bh-rs-val" class="kv-val">${rsAu < 0.005 ? `${rsKm.toFixed(1)} km` : `${rsAu.toFixed(4)} AU`}</span></div>
          <div class="kv-cell"><span class="kv-label">Photon Sphere</span><span class="kv-val">${(rsAu * 1.5).toFixed(4)} AU</span></div>
          <div class="kv-cell"><span class="kv-label">ISCO (Schwarz.)</span><span class="kv-val">${(rsAu * 3.0).toFixed(4)} AU</span></div>
        </div>
      </div>

      <div class="section">
        <div class="field-row">
          <span class="field-label"><span>Mass (log₁₀ M☉)</span><span id="bh-logm-val" class="mono">${logMass.toFixed(2)}</span></span>
          <input id="bh-mass-slider" class="range-input" type="range" min="1" max="8.2" step="0.05" value="${Math.min(8.2, Math.max(1, logMass))}" />
        </div>
        <label class="toggle-row">
          <span>Paczyński–Wiita Potential</span>
          <input id="bh-pw-toggle" type="checkbox" ${bhCfg.usePseudoNewtonian ? 'checked' : ''} />
        </label>
        <div class="field-row">
          <span class="field-label"><span>Accretion Disk Luminosity</span><span class="mono">${bhCfg.diskBrightness.toFixed(2)}×</span></span>
          <input id="bh-disk-bright" class="range-input" type="range" min="0" max="2.0" step="0.05" value="${bhCfg.diskBrightness}" />
        </div>
        <div class="field-row">
          <span class="field-label"><span>Disk Outer Radius (rₛ)</span><span class="mono">${bhCfg.diskOuterRs.toFixed(1)}</span></span>
          <input id="bh-disk-outer" class="range-input" type="range" min="5" max="24" step="0.5" value="${bhCfg.diskOuterRs}" />
        </div>
        <div class="field-row">
          <span class="field-label"><span>Lensing Halo Strength</span><span class="mono">${bhCfg.lensingStrength.toFixed(2)}</span></span>
          <input id="bh-lensing" class="range-input" type="range" min="0" max="1.5" step="0.05" value="${bhCfg.lensingStrength}" />
        </div>
        <div class="field-row">
          <span class="field-label"><span>Visual Spin / Shear</span><span class="mono">${bhCfg.spinVisual.toFixed(2)}</span></span>
          <input id="bh-spin" class="range-input" type="range" min="0" max="1.5" step="0.05" value="${bhCfg.spinVisual}" />
        </div>
      </div>

      <div class="science-note">
        <b>Scientific Disclosure:</b> ${escapeHtml(PHYSICS_DISCLOSURES.blackHole)}
      </div>
    `;
  }

  private buildSandboxHtml(bodies: CelestialBody[], config: SimulationConfig): string {
    const tpl = SANDBOX_TEMPLATES.find((t) => t.id === this.selectedTemplateId) ?? SANDBOX_TEMPLATES[0];
    const parentOptions = bodies
      .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)} (${escapeHtml(formatMass(b.mass))})</option>`)
      .join('');

    return `
      <div class="section">
        <div class="section-label"><span>Create Celestial Object</span></div>
        <div class="field-row">
          <span class="field-label"><span>Template</span></span>
          <select id="sb-template" class="select">
            ${SANDBOX_TEMPLATES.map(
              (t) =>
                `<option value="${t.id}" ${t.id === tpl.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`,
            ).join('')}
          </select>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Object Name</span></span>
          <input id="sb-name" class="input" type="text" value="${escapeHtml(tpl.classification === 'planet' ? 'New World' : tpl.label.split(' (')[0])}" />
        </div>
        <div class="kv-grid">
          <div class="field-row">
            <span class="field-label"><span>Mass (M☉)</span></span>
            <input id="sb-mass" class="input mono" type="text" value="${tpl.defaultMassSolar.toExponential(3)}" />
          </div>
          <div class="field-row">
            <span class="field-label"><span>Radius (km)</span></span>
            <input id="sb-radius" class="input mono" type="number" step="any" value="${Math.round(tpl.defaultRadiusKm)}" />
          </div>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Initial Position (AU)</span></span>
          <div class="vec3-grid">
            <div class="vec3-cell"><span>X</span><input id="sb-px" class="input" type="number" step="any" value="2.2" /></div>
            <div class="vec3-cell"><span>Y</span><input id="sb-py" class="input" type="number" step="any" value="0" /></div>
            <div class="vec3-cell"><span>Z</span><input id="sb-pz" class="input" type="number" step="any" value="0" /></div>
          </div>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Orbit Parent / Auto Velocity</span></span>
          <select id="sb-parent" class="select">${parentOptions}</select>
        </div>
        <label class="toggle-row">
          <span>Auto Circular Orbit Velocity</span>
          <input id="sb-auto-circ" type="checkbox" checked />
        </label>
        <div class="field-row" id="sb-vel-wrap">
          <span class="field-label"><span>Manual Velocity (km/s)</span></span>
          <div class="vec3-grid">
            <div class="vec3-cell"><span>Vx</span><input id="sb-vx" class="input" type="number" step="any" value="0" /></div>
            <div class="vec3-cell"><span>Vy</span><input id="sb-vy" class="input" type="number" step="any" value="0" /></div>
            <div class="vec3-cell"><span>Vz</span><input id="sb-vz" class="input" type="number" step="any" value="-20" /></div>
          </div>
        </div>
        <div class="kv-grid" style="grid-template-columns:1fr 2fr;align-items:end;">
          <div class="field-row">
            <span class="field-label"><span>Color</span></span>
            <input id="sb-color" class="input" type="color" value="${escapeHtml(tpl.color)}" style="padding:2px;height:29px;cursor:pointer;" />
          </div>
          <button id="sb-add-btn" class="btn primary" style="height:29px;">+ Add to Simulation</button>
        </div>
      </div>

      <div class="section">
        <div class="section-label"><span>Quick Experiments</span></div>
        <div style="display:flex;flex-direction:column;gap:5px;">
          ${SANDBOX_QUICK_PRESETS.map(
            (p) =>
              `<button class="btn sm" data-sb-preset="${p.id}" style="justify-content:flex-start;" title="${escapeHtml(p.description)}">${escapeHtml(p.label)}</button>`,
          ).join('')}
          <button id="sb-reset-custom" class="btn danger sm" style="justify-content:flex-start;">Reset to Clean Custom Sandbox</button>
        </div>
      </div>

      <div class="section">
        <div class="section-label"><span>Physics Engine Parameters</span></div>
        <div class="field-row">
          <span class="field-label"><span>Numerical Integrator</span></span>
          <select id="phys-integrator" class="select">
            <option value="verlet" ${config.integrator === 'verlet' ? 'selected' : ''}>Velocity Verlet (Symplectic)</option>
            <option value="leapfrog" ${config.integrator === 'leapfrog' ? 'selected' : ''}>Leapfrog DKD (Symplectic)</option>
            <option value="rk4" ${config.integrator === 'rk4' ? 'selected' : ''}>Runge-Kutta 4 (High Local Accuracy)</option>
          </select>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Collision Resolution</span></span>
          <select id="phys-collision" class="select">
            <option value="merge" ${config.collisionMode === 'merge' ? 'selected' : ''}>Inelastic Merge (Conserves Momentum)</option>
            <option value="bounce" ${config.collisionMode === 'bounce' ? 'selected' : ''}>Elastic Bounce (e = 0.85)</option>
            <option value="ignore" ${config.collisionMode === 'ignore' ? 'selected' : ''}>Ignore Collisions</option>
          </select>
        </div>
        <div class="kv-grid">
          <div class="field-row">
            <span class="field-label"><span>Step dt (days)</span></span>
            <input id="phys-dt" class="input mono" type="number" step="any" min="0.00001" max="50" value="${config.dtDays}" />
          </div>
          <div class="field-row">
            <span class="field-label"><span>Softening ε (AU)</span></span>
            <input id="phys-soft" class="input mono" type="text" value="${config.softeningAu.toExponential(1)}" />
          </div>
        </div>
        <div class="field-row">
          <span class="field-label"><span>Gravity Multiplier (G)</span><span class="mono">${config.gravityMultiplier.toFixed(2)}×</span></span>
          <input id="phys-gmult" class="range-input" type="range" min="0.1" max="4.0" step="0.05" value="${config.gravityMultiplier}" />
        </div>
        <button id="phys-center-com" class="btn sm">Zero Net Momentum (CoM Frame)</button>
      </div>
    `;
  }

  private bindHandlers(
    params: {
      bodies: CelestialBody[];
      selectedBody: CelestialBody | null;
      config: SimulationConfig;
    },
    _activeTab: RightTab,
    bhFallback: CelestialBody | null,
  ): void {
    this.el.querySelectorAll('[data-right-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onChangeTab((btn as HTMLElement).dataset.rightTab as RightTab);
      });
    });

    const body = params.selectedBody;
    if (body) {
      this.el.querySelector('#insp-bm')?.addEventListener('click', () => this.cb.onToggleBookmark(body.id));
      this.el.querySelector('#insp-focus')?.addEventListener('click', () => this.cb.onFocusBody(body.id));
      this.el.querySelector('#insp-dup')?.addEventListener('click', () => this.cb.onDuplicateBody(body.id));
      this.el.querySelector('#insp-del')?.addEventListener('click', () => this.cb.onDeleteBody(body.id));
      this.el.querySelector('#insp-circ')?.addEventListener('click', () => this.cb.onAutoCircularize(body.id));
      this.el.querySelector('#insp-ref-select')?.addEventListener('change', (e) => {
        this.cb.onSelectReference((e.target as HTMLSelectElement).value);
      });

      this.el.querySelector('#insp-lock-density')?.addEventListener('change', (e) => {
        this.lockDensity = (e.target as HTMLInputElement).checked;
      });

      this.el.querySelector('#edit-name')?.addEventListener('change', (e) => {
        this.cb.onMutateBody(body.id, { name: (e.target as HTMLInputElement).value });
      });

      this.el.querySelector('#edit-color')?.addEventListener('input', (e) => {
        this.cb.onMutateBody(body.id, { color: (e.target as HTMLInputElement).value });
      });

      const applyMass = (newMass: number) => {
        if (!Number.isFinite(newMass) || newMass <= 0) return;
        const patch: Partial<CelestialBody> = { mass: newMass };
        if (this.lockDensity) {
          const rho = computeDensityGcm3(body.mass, body.radiusKm);
          if (rho > 0) patch.radiusKm = radiusFromMassAndDensity(newMass, rho);
        }
        this.cb.onMutateBody(body.id, patch);
      };

      this.el.querySelector('#edit-mass')?.addEventListener('change', (e) => {
        applyMass(parseFloat((e.target as HTMLInputElement).value));
      });
      this.el.querySelector('#edit-mass-half')?.addEventListener('click', () => applyMass(body.mass * 0.5));
      this.el.querySelector('#edit-mass-double')?.addEventListener('click', () => applyMass(body.mass * 2));

      this.el.querySelector('#edit-radius')?.addEventListener('change', (e) => {
        const newR = parseFloat((e.target as HTMLInputElement).value);
        if (!Number.isFinite(newR) || newR <= 0) return;
        const patch: Partial<CelestialBody> = { radiusKm: newR };
        if (this.lockDensity) {
          const rho = computeDensityGcm3(body.mass, body.radiusKm);
          if (rho > 0) patch.mass = massFromRadiusAndDensity(newR, rho);
        }
        this.cb.onMutateBody(body.id, patch);
      });

      this.el.querySelector('#edit-apply-pos')?.addEventListener('click', () => {
        const x = parseFloat((this.el.querySelector('#edit-px') as HTMLInputElement).value);
        const y = parseFloat((this.el.querySelector('#edit-py') as HTMLInputElement).value);
        const z = parseFloat((this.el.querySelector('#edit-pz') as HTMLInputElement).value);
        if ([x, y, z].every(Number.isFinite)) {
          this.cb.onMutateBody(body.id, { position: { x, y, z } }, true);
        }
      });

      this.el.querySelector('#edit-apply-vel')?.addEventListener('click', () => {
        const vx = parseFloat((this.el.querySelector('#edit-vx') as HTMLInputElement).value) / AU_DAY_TO_KM_S;
        const vy = parseFloat((this.el.querySelector('#edit-vy') as HTMLInputElement).value) / AU_DAY_TO_KM_S;
        const vz = parseFloat((this.el.querySelector('#edit-vz') as HTMLInputElement).value) / AU_DAY_TO_KM_S;
        if ([vx, vy, vz].every(Number.isFinite)) {
          this.cb.onMutateBody(body.id, { velocity: { x: vx, y: vy, z: vz } });
        }
      });
    }

    // Black Hole controls
    const bh = body?.classification === 'black_hole' ? body : bhFallback;
    if (bh) {
      const getBhCfg = (): BlackHoleConfig => ({
        usePseudoNewtonian: bh.blackHole?.usePseudoNewtonian ?? true,
        diskInnerRs: bh.blackHole?.diskInnerRs ?? 2.2,
        diskOuterRs: bh.blackHole?.diskOuterRs ?? 12.0,
        diskBrightness: bh.blackHole?.diskBrightness ?? 1.0,
        lensingStrength: bh.blackHole?.lensingStrength ?? 1.0,
        spinVisual: bh.blackHole?.spinVisual ?? 0.6,
      });

      this.el.querySelector('#bh-mass-slider')?.addEventListener('input', (e) => {
        const logM = parseFloat((e.target as HTMLInputElement).value);
        const mass = Math.pow(10, logM);
        this.cb.onMutateBody(bh.id, { mass, radiusKm: schwarzschildRadiusKm(mass) });
        const lbl = this.el.querySelector('#bh-logm-val');
        if (lbl) lbl.textContent = logM.toFixed(2);
      });
      this.el.querySelector('#bh-pw-toggle')?.addEventListener('change', (e) => {
        const cfg = getBhCfg();
        cfg.usePseudoNewtonian = (e.target as HTMLInputElement).checked;
        this.cb.onMutateBody(bh.id, { blackHole: cfg });
      });
      this.el.querySelector('#bh-disk-bright')?.addEventListener('input', (e) => {
        const cfg = getBhCfg();
        cfg.diskBrightness = parseFloat((e.target as HTMLInputElement).value);
        this.cb.onMutateBody(bh.id, { blackHole: cfg });
      });
      this.el.querySelector('#bh-disk-outer')?.addEventListener('input', (e) => {
        const cfg = getBhCfg();
        cfg.diskOuterRs = parseFloat((e.target as HTMLInputElement).value);
        this.cb.onMutateBody(bh.id, { blackHole: cfg });
      });
      this.el.querySelector('#bh-lensing')?.addEventListener('input', (e) => {
        const cfg = getBhCfg();
        cfg.lensingStrength = parseFloat((e.target as HTMLInputElement).value);
        this.cb.onMutateBody(bh.id, { blackHole: cfg });
      });
      this.el.querySelector('#bh-spin')?.addEventListener('input', (e) => {
        const cfg = getBhCfg();
        cfg.spinVisual = parseFloat((e.target as HTMLInputElement).value);
        this.cb.onMutateBody(bh.id, { blackHole: cfg });
      });
    }

    // Sandbox controls
    this.el.querySelector('#sb-template')?.addEventListener('change', (e) => {
      this.selectedTemplateId = (e.target as HTMLSelectElement).value;
      this.lastStructureKey = '';
      this.render({
        tab: 'sandbox',
        bodies: params.bodies,
        selectedBody: params.selectedBody,
        referenceId: params.bodies[0]?.id ?? null,
        bookmarks: [],
        config: params.config,
      });
    });

    this.el.querySelector('#sb-add-btn')?.addEventListener('click', () => {
      const name = (this.el.querySelector('#sb-name') as HTMLInputElement).value.trim() || 'Body';
      const massSolar = parseFloat((this.el.querySelector('#sb-mass') as HTMLInputElement).value);
      const radiusKm = parseFloat((this.el.querySelector('#sb-radius') as HTMLInputElement).value);
      const px = parseFloat((this.el.querySelector('#sb-px') as HTMLInputElement).value);
      const py = parseFloat((this.el.querySelector('#sb-py') as HTMLInputElement).value);
      const pz = parseFloat((this.el.querySelector('#sb-pz') as HTMLInputElement).value);
      const parentId = (this.el.querySelector('#sb-parent') as HTMLSelectElement)?.value;
      const autoCircular = (this.el.querySelector('#sb-auto-circ') as HTMLInputElement).checked;
      const color = (this.el.querySelector('#sb-color') as HTMLInputElement).value;
      const vxKm = parseFloat((this.el.querySelector('#sb-vx') as HTMLInputElement).value) || 0;
      const vyKm = parseFloat((this.el.querySelector('#sb-vy') as HTMLInputElement).value) || 0;
      const vzKm = parseFloat((this.el.querySelector('#sb-vz') as HTMLInputElement).value) || 0;

      const parent = params.bodies.find((b) => b.id === parentId);
      const pos: Vec3 = { x: Number.isFinite(px) ? px : 2, y: Number.isFinite(py) ? py : 0, z: Number.isFinite(pz) ? pz : 0 };
      const vel: Vec3 =
        autoCircular && parent
          ? computeCircularVelocity(parent, pos, params.config.gravityMultiplier)
          : { x: vxKm / AU_DAY_TO_KM_S, y: vyKm / AU_DAY_TO_KM_S, z: vzKm / AU_DAY_TO_KM_S };

      this.cb.onCreateFromTemplate({
        templateId: this.selectedTemplateId,
        name,
        massSolar: Number.isFinite(massSolar) && massSolar > 0 ? massSolar : 3e-6,
        radiusKm: Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : 6371,
        position: pos,
        velocity: vel,
        color,
        parentId,
        autoCircular,
      });
    });

    this.el.querySelectorAll('[data-sb-preset]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.cb.onQuickPreset((btn as HTMLElement).dataset.sbPreset!),
      );
    });
    this.el.querySelector('#sb-reset-custom')?.addEventListener('click', this.cb.onResetCustom);

    // Physics settings
    this.el.querySelector('#phys-integrator')?.addEventListener('change', (e) => {
      this.cb.onUpdateConfig({ integrator: (e.target as HTMLSelectElement).value as IntegratorType });
    });
    this.el.querySelector('#phys-collision')?.addEventListener('change', (e) => {
      this.cb.onUpdateConfig({ collisionMode: (e.target as HTMLSelectElement).value as CollisionMode });
    });
    this.el.querySelector('#phys-dt')?.addEventListener('change', (e) => {
      const dtDays = parseFloat((e.target as HTMLInputElement).value);
      if (Number.isFinite(dtDays) && dtDays > 0) this.cb.onUpdateConfig({ dtDays });
    });
    this.el.querySelector('#phys-soft')?.addEventListener('change', (e) => {
      const softeningAu = parseFloat((e.target as HTMLInputElement).value);
      if (Number.isFinite(softeningAu) && softeningAu >= 0) this.cb.onUpdateConfig({ softeningAu });
    });
    this.el.querySelector('#phys-gmult')?.addEventListener('input', (e) => {
      this.cb.onUpdateConfig({ gravityMultiplier: parseFloat((e.target as HTMLInputElement).value) });
    });
    this.el.querySelector('#phys-center-com')?.addEventListener('click', this.cb.onCenterMomentumFrame);
  }

  /** Fast DOM-only updates for live numbers (called ~10 Hz). */
  private updateLiveTelemetry(params: {
    bodies: CelestialBody[];
    selectedBody: CelestialBody | null;
    referenceId: string | null;
    config: SimulationConfig;
  }): void {
    const body = params.selectedBody;
    if (!body) return;

    const set = (id: string, text: string) => {
      const n = this.el.querySelector(`#${id}`);
      if (n) n.textContent = text;
    };

    set('live-mass', formatMass(body.mass));
    set('live-mass-kg', formatMassKg(body.mass));
    set('live-radius', `${Math.round(body.radiusKm).toLocaleString('en-US')} km`);
    set('live-density', `${computeDensityGcm3(body.mass, body.radiusKm).toFixed(2)} g/cm³`);
    set('live-speed', formatSpeedKmS(vecMag(body.velocity) * AU_DAY_TO_KM_S));
    set('live-temp', formatTemp(estimateTemperatureK(body, params.bodies)));
    const sg = surfaceGravityMs2(body);
    set('live-surf-g', sg >= 1000 ? `${sg.toExponential(2)} m/s²` : `${sg.toFixed(2)} m/s²`);
    set('live-accel', `${vecMag(body.acceleration).toExponential(2)} AU/d²`);
    set('live-pos', `${body.position.x.toFixed(3)}, ${body.position.y.toFixed(3)}, ${body.position.z.toFixed(3)}`);
    set(
      'live-vel',
      `${(body.velocity.x * AU_DAY_TO_KM_S).toFixed(2)}, ${(body.velocity.y * AU_DAY_TO_KM_S).toFixed(2)}, ${(body.velocity.z * AU_DAY_TO_KM_S).toFixed(2)}`,
    );

    const ref =
      params.bodies.find((b) => b.id === params.referenceId && b.id !== body.id) ??
      findDominantAttractor(body, params.bodies) ??
      params.bodies.filter((b) => b.id !== body.id).sort((a, b) => b.mass - a.mass)[0];

    if (ref) {
      const el = computeOrbitalElements(body, ref, params.config.gravityMultiplier);
      const hill = estimateHillSphereAu(body, ref, el.semiMajorAxisAu, el.eccentricity);
      set('live-orb-dist', formatDistanceAu(el.distanceAu));
      set('live-orb-period', el.periodDays ? formatDurationDays(el.periodDays) : 'Unbound');
      set('live-orb-a', el.semiMajorAxisAu ? `${el.semiMajorAxisAu.toFixed(3)} AU` : '—');
      set('live-orb-e', el.eccentricity.toFixed(4));
      set('live-orb-i', `${el.inclinationDeg.toFixed(2)}°`);
      set('live-orb-vesc', formatSpeedKmS(el.escapeVelocityKmS));
      set('live-orb-hill', hill ? formatDistanceAu(hill) : '—');
      set('live-orb-type', el.orbitalType.toUpperCase());
    }

    if (body.classification === 'black_hole') {
      const rsAu = schwarzschildRadiusAu(body.mass, params.config.gravityMultiplier);
      set('bh-mass-val', formatMass(body.mass));
      set('bh-rs-val', rsAu < 0.005 ? `${schwarzschildRadiusKm(body.mass).toFixed(1)} km` : `${rsAu.toFixed(4)} AU`);
    }
  }
}
