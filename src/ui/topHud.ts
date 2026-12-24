import type {
  CameraMode,
  QualityPreset,
  ScenarioDefinition,
  VisualizationFlags,
  VisualScaleMode,
} from '../core/types.ts';
import { escapeHtml, ICONS } from './icons.ts';

export interface TopHudState {
  scenario: ScenarioDefinition;
  activeVariantId?: string;
  visualScale: VisualScaleMode;
  quality: QualityPreset;
  cameraMode: CameraMode;
  leftOpen: boolean;
  rightOpen: boolean;
  analyticsOpen: boolean;
  visFlags: VisualizationFlags;
}

export interface TopHudCallbacks {
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleAnalytics: () => void;
  onOpenScenarios: () => void;
  onSelectVariant: (variantId: string) => void;
  onChangeVisualScale: (mode: VisualScaleMode) => void;
  onChangeQuality: (preset: QualityPreset) => void;
  onToggleCameraMode: () => void;
  onResetCamera: () => void;
  onToggleVisFlag: (key: keyof VisualizationFlags, value: boolean) => void;
  onOpenSaveModal: () => void;
  onOpenInfoModal: () => void;
}

export class TopHudView {
  private el: HTMLElement;
  private cb: TopHudCallbacks;
  private visMenuOpen = false;

  constructor(el: HTMLElement, cb: TopHudCallbacks) {
    this.el = el;
    this.cb = cb;
    document.addEventListener('pointerdown', (e) => {
      if (this.visMenuOpen && !this.el.querySelector('#vis-popover-wrap')?.contains(e.target as Node)) {
        this.visMenuOpen = false;
        const menu = this.el.querySelector('#vis-popover-menu') as HTMLElement | null;
        if (menu) menu.hidden = true;
      }
    });
  }

  render(state: TopHudState): void {
    const variantSelect = state.scenario.variants
      ? `<select id="variant-select" class="select select-compact" aria-label="Three-Body Variant">
          ${state.scenario.variants
            .map(
              (v) =>
                `<option value="${escapeHtml(v.id)}" ${v.id === (state.activeVariantId ?? state.scenario.variants![0].id) ? 'selected' : ''}>${escapeHtml(v.label)}</option>`,
            )
            .join('')}
        </select>`
      : '';

    const visItems: Array<{ key: keyof VisualizationFlags; label: string }> = [
      { key: 'orbitalPaths', label: 'Osculating Orbital Paths' },
      { key: 'orbitalTrails', label: 'Trajectory History Trails' },
      { key: 'gravityField', label: 'Gravitational Potential Well' },
      { key: 'velocityVectors', label: 'Velocity Vectors (Teal)' },
      { key: 'accelerationVectors', label: 'Acceleration Vectors (Amber)' },
      { key: 'distanceCaliper', label: 'Distance Caliper (Selected ↔ Ref)' },
      { key: 'referenceAxes', label: 'Reference Ecliptic Axes' },
      { key: 'labels', label: 'Object Name Labels' },
      { key: 'asteroidBelts', label: 'Instanced Belts (Visual)' },
      { key: 'nebulae', label: 'Deep-Space Nebulae' },
      { key: 'starfield', label: 'Background Starfield' },
    ];

    this.el.innerHTML = `
      <div class="top-group">
        <div class="brand">
          <span class="brand-mark">${ICONS.orbitLogo}</span>
          <div class="brand-text">
            <h1>COSMOS</h1>
            <span class="brand-credit">by Abhishek</span>
          </div>
        </div>
        <button id="btn-toggle-left" class="btn icon-only ${state.leftOpen ? 'active' : ''}" title="Toggle Explorer & Scenarios Panel" aria-label="Toggle Left Panel">${ICONS.panelLeft}</button>
        <button id="btn-scenario-chip" class="scenario-chip hide-narrow" title="${escapeHtml(state.scenario.subtitle)}" type="button" style="cursor:pointer;">
          <span class="dot"></span>
          <span>${escapeHtml(state.scenario.name)}</span>
        </button>
        ${variantSelect}
      </div>

      <div class="top-group">
        <select id="visual-scale-select" class="select select-compact hide-narrow" title="Visual Radius Scaling (Core Physics Always Exact in AU)" aria-label="Visual Scale Mode">
          <option value="exaggerated" ${state.visualScale === 'exaggerated' ? 'selected' : ''}>Scale: Exaggerated</option>
          <option value="balanced" ${state.visualScale === 'balanced' ? 'selected' : ''}>Scale: Balanced</option>
          <option value="true" ${state.visualScale === 'true' ? 'selected' : ''}>Scale: True Physical</option>
        </select>

        <div id="vis-popover-wrap" class="popover-anchor">
          <button id="btn-vis-menu" class="btn" title="Visualization Overlays" aria-label="Visualization Overlays">${ICONS.eye}<span class="hide-narrow">Overlays</span></button>
          <div id="vis-popover-menu" class="popover-menu" ${this.visMenuOpen ? '' : 'hidden'}>
            <div class="mobile-only-section">
              <div class="popover-title">Visual Scale &amp; Quality</div>
              <div class="mobile-popover-selects">
                <select id="mobile-scale-select" class="select" aria-label="Mobile Visual Scale">
                  <option value="exaggerated" ${state.visualScale === 'exaggerated' ? 'selected' : ''}>Exaggerated</option>
                  <option value="balanced" ${state.visualScale === 'balanced' ? 'selected' : ''}>Balanced</option>
                  <option value="true" ${state.visualScale === 'true' ? 'selected' : ''}>True Scale</option>
                </select>
                <select id="mobile-quality-select" class="select" aria-label="Mobile Quality Preset">
                  <option value="low" ${state.quality === 'low' ? 'selected' : ''}>Low Quality</option>
                  <option value="balanced" ${state.quality === 'balanced' ? 'selected' : ''}>Balanced Q</option>
                  <option value="high" ${state.quality === 'high' ? 'selected' : ''}>High Quality</option>
                </select>
              </div>
            </div>
            <div class="popover-title">Scientific Overlays</div>
            ${visItems
              .map(
                (item) => `
              <label class="toggle-row">
                <span>${item.label}</span>
                <input type="checkbox" data-vis-key="${item.key}" ${state.visFlags[item.key] ? 'checked' : ''} />
              </label>`,
              )
              .join('')}
          </div>
        </div>

        <button id="btn-camera-mode" class="btn ${state.cameraMode === 'free' ? 'active' : ''}" title="Toggle Orbit / Free-Fly Camera (WASD/QE)" aria-label="Toggle Camera Mode">${ICONS.camera}<span class="hide-narrow">${state.cameraMode === 'free' ? 'Free Cam' : 'Orbit'}</span></button>
        <button id="btn-camera-reset" class="btn icon-only" title="Reset Camera View (R)" aria-label="Reset Camera">${ICONS.reset}</button>

        <select id="quality-select" class="select select-compact hide-narrow" title="Graphics Quality Preset" aria-label="Graphics Quality">
          <option value="low" ${state.quality === 'low' ? 'selected' : ''}>Q: Low</option>
          <option value="balanced" ${state.quality === 'balanced' ? 'selected' : ''}>Q: Balanced</option>
          <option value="high" ${state.quality === 'high' ? 'selected' : ''}>Q: High</option>
        </select>

        <button id="btn-toggle-analytics" class="btn ${state.analyticsOpen ? 'active' : ''}" title="Toggle Live Analytics & Energy Panel">${ICONS.chart}<span class="hide-narrow">Analytics</span></button>
        <button id="btn-open-save" class="btn" title="Save / Load / Import / Export JSON" aria-label="Save and Load">${ICONS.save}<span class="hide-narrow">Save</span></button>
        <button id="btn-open-info" class="btn icon-only" title="Physics Approximations & Shortcuts" aria-label="Physics Notes and Shortcuts">${ICONS.info}</button>
        <button id="btn-toggle-right" class="btn icon-only ${state.rightOpen ? 'active' : ''}" title="Toggle Inspector & Sandbox Panel" aria-label="Toggle Right Panel">${ICONS.panelRight}</button>
      </div>
    `;

    this.el.querySelector('#btn-toggle-left')?.addEventListener('click', this.cb.onToggleLeft);
    this.el.querySelector('#btn-toggle-right')?.addEventListener('click', this.cb.onToggleRight);
    this.el.querySelector('#btn-toggle-analytics')?.addEventListener('click', this.cb.onToggleAnalytics);
    this.el.querySelector('#btn-scenario-chip')?.addEventListener('click', this.cb.onOpenScenarios);
    this.el.querySelector('#btn-camera-mode')?.addEventListener('click', this.cb.onToggleCameraMode);
    this.el.querySelector('#btn-camera-reset')?.addEventListener('click', this.cb.onResetCamera);
    this.el.querySelector('#btn-open-save')?.addEventListener('click', this.cb.onOpenSaveModal);
    this.el.querySelector('#btn-open-info')?.addEventListener('click', this.cb.onOpenInfoModal);

    this.el.querySelector('#variant-select')?.addEventListener('change', (e) => {
      this.cb.onSelectVariant((e.target as HTMLSelectElement).value);
    });
    this.el.querySelector('#visual-scale-select')?.addEventListener('change', (e) => {
      this.cb.onChangeVisualScale((e.target as HTMLSelectElement).value as VisualScaleMode);
    });
    this.el.querySelector('#mobile-scale-select')?.addEventListener('change', (e) => {
      this.cb.onChangeVisualScale((e.target as HTMLSelectElement).value as VisualScaleMode);
    });
    this.el.querySelector('#quality-select')?.addEventListener('change', (e) => {
      this.cb.onChangeQuality((e.target as HTMLSelectElement).value as QualityPreset);
    });
    this.el.querySelector('#mobile-quality-select')?.addEventListener('change', (e) => {
      this.cb.onChangeQuality((e.target as HTMLSelectElement).value as QualityPreset);
    });

    this.el.querySelector('#btn-vis-menu')?.addEventListener('click', () => {
      this.visMenuOpen = !this.visMenuOpen;
      const menu = this.el.querySelector('#vis-popover-menu') as HTMLElement | null;
      if (menu) menu.hidden = !this.visMenuOpen;
    });

    this.el.querySelectorAll('input[data-vis-key]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const target = e.target as HTMLInputElement;
        const key = target.dataset.visKey as keyof VisualizationFlags;
        this.cb.onToggleVisFlag(key, target.checked);
      });
    });
  }
}
