import { R_SUN_KM } from '../core/constants.ts';
import type {
  BodyClassification,
  QualityPreset,
  ScenarioDefinition,
  SerializedSimulation,
  VisualizationFlags,
  VisualScaleMode,
} from '../core/types.ts';
import { generateId } from '../core/utils.ts';
import { serializeSimulation, validateSimulationJson } from '../data/serialization.ts';
import {
  deleteSavedUniverse,
  listSavedUniverses,
  loadBookmarks,
  loadRecents,
  loadSavedUniverse,
  saveBookmarks,
  saveRecents,
  saveUniverseLocal,
  triggerJsonDownload,
} from '../data/storage.ts';
import { computeCircularVelocity } from '../physics/orbitalElements.ts';
import { PhysicsEngine } from '../physics/physicsEngine.ts';
import { SceneManager, type ProjectedLabel } from '../rendering/sceneManager.ts';
import { getScenarioById, SCENARIOS } from '../scenarios/presets.ts';
import { SANDBOX_TEMPLATES } from '../scenarios/sandboxTemplates.ts';
import { AnalyticsPanelView } from './analyticsPanel.ts';
import { escapeHtml } from './icons.ts';
import { LeftPanelView, type LeftTab } from './leftPanel.ts';
import { MobileNavView, type MobileNavAction } from './mobileNav.ts';
import { ModalManager } from './modals.ts';
import { RightPanelView, type RightTab } from './rightPanel.ts';
import { TimelineBarView } from './timelineBar.ts';
import { TopHudView } from './topHud.ts';
import { TouchPadView } from './touchPad.ts';

function isMobileViewport(): boolean {
  return window.innerWidth <= 860;
}

/**
 * Application coordinator uniting PhysicsEngine, SceneManager, Persistence, and UI Views.
 * Throttles live DOM telemetry to ~10 Hz so the WebGL loop runs unimpeded at 60 FPS.
 */
export class CosmosApp {
  private physics = new PhysicsEngine();
  private sceneManager: SceneManager;
  private topHud: TopHudView;
  private leftPanel: LeftPanelView;
  private rightPanel: RightPanelView;
  private timelineBar: TimelineBarView;
  private analyticsPanel: AnalyticsPanelView;
  private mobileNav: MobileNavView;
  private touchPad: TouchPadView;
  private modals: ModalManager;
  private appEl: HTMLElement;
  private hudOverlay: HTMLElement;
  private toastRoot: HTMLElement;
  private leftEl: HTMLElement;
  private rightEl: HTMLElement;
  private analyticsEl: HTMLElement;
  private backdropEl: HTMLElement;

  private activeScenario: ScenarioDefinition = SCENARIOS[0];
  private activeVariantId: string | undefined;
  private sceneScale = SCENARIOS[0].sceneScale;
  private visualScale: VisualScaleMode = SCENARIOS[0].defaultVisualScale;
  private quality: QualityPreset = isMobileViewport() ? 'low' : 'balanced';
  private selectedId: string | null = 'earth';
  private referenceId: string | null = 'sun';

  private leftTab: LeftTab = 'explorer';
  private rightTab: RightTab = 'inspector';
  private leftOpen = !isMobileViewport();
  private rightOpen = !isMobileViewport();
  private analyticsOpen = false;
  private wasMobile = isMobileViewport();
  private searchQuery = '';
  private classFilter: BodyClassification | 'all' = 'all';
  private bookmarks: string[] = loadBookmarks();
  private recents: string[] = loadRecents();

  private visFlags: VisualizationFlags = {
    gravityField: false,
    velocityVectors: false,
    accelerationVectors: false,
    orbitalTrails: true,
    orbitalPaths: true,
    referenceAxes: false,
    distanceCaliper: false,
    labels: true,
    asteroidBelts: true,
    nebulae: true,
    starfield: true,
  };

  private rafId = 0;
  private lastFrameMs = performance.now();
  private lastUiSyncMs = 0;
  private lastSparkPushMs = 0;

  constructor() {
    this.appEl = document.getElementById('app')!;
    const viewport = document.getElementById('viewport')!;
    this.hudOverlay = document.getElementById('hud-overlay')!;
    this.toastRoot = document.getElementById('toast-container')!;
    this.leftEl = document.getElementById('left-panel')!;
    this.rightEl = document.getElementById('right-panel')!;
    this.analyticsEl = document.getElementById('analytics-panel')!;
    this.backdropEl = document.getElementById('sheet-backdrop')!;

    this.sceneManager = new SceneManager(viewport, this.quality);
    this.sceneManager.setPickHandler((id, doubleClick) => {
      if (!id) return;
      this.selectBody(id, isMobileViewport());
      if (doubleClick) this.focusBody(id);
    });

    this.mobileNav = new MobileNavView(document.getElementById('mobile-nav')!, (action) => {
      this.handleMobileNav(action);
    });

    this.touchPad = new TouchPadView(document.getElementById('mobile-touch-pad')!, (f, r, u) => {
      this.sceneManager.cameraController.setVirtualMove(f, r, u);
    });

    this.backdropEl.addEventListener('click', () => {
      this.closeAllSheets();
    });

    window.addEventListener('resize', () => {
      const mobileNow = isMobileViewport();
      if (mobileNow !== this.wasMobile) {
        this.wasMobile = mobileNow;
        if (mobileNow) {
          this.leftOpen = false;
          this.rightOpen = false;
          this.analyticsOpen = false;
        }
        this.syncPanelVisibility();
      }
      this.syncTouchPad();
    });

    this.topHud = new TopHudView(document.getElementById('top-hud')!, {
      onToggleLeft: () => {
        this.leftOpen = !this.leftOpen;
        if (isMobileViewport() && this.leftOpen) {
          this.rightOpen = false;
          this.analyticsOpen = false;
        }
        this.syncPanelVisibility();
      },
      onToggleRight: () => {
        this.rightOpen = !this.rightOpen;
        if (isMobileViewport() && this.rightOpen) {
          this.leftOpen = false;
          this.analyticsOpen = false;
        }
        this.syncPanelVisibility();
      },
      onToggleAnalytics: () => {
        this.analyticsOpen = !this.analyticsOpen;
        if (isMobileViewport() && this.analyticsOpen) {
          this.leftOpen = false;
          this.rightOpen = false;
        }
        this.syncPanelVisibility();
      },
      onOpenScenarios: () => {
        this.leftTab = 'scenarios';
        this.leftOpen = true;
        if (isMobileViewport()) {
          this.rightOpen = false;
          this.analyticsOpen = false;
        }
        this.renderLeftPanel();
        this.syncPanelVisibility();
      },
      onSelectVariant: (variantId) => this.loadScenario(this.activeScenario.id, variantId),
      onChangeVisualScale: (mode) => {
        this.visualScale = mode;
        this.sceneManager.bodyRenderer.syncBodies(
          this.physics.bodies,
          this.sceneScale,
          this.visualScale,
          this.sceneManager.quality,
          this.physics.config.gravityMultiplier,
        );
        this.sceneManager.visualizers.resetDynamicOverlays();
        this.toast(
          mode === 'true'
            ? 'True Physical Scale active — real radii are vastly smaller than orbits!'
            : `Visual scale set to ${mode}. Physics positions stay exact in AU.`,
        );
      },
      onChangeQuality: (preset) => {
        this.quality = preset;
        this.sceneManager.setQuality(
          preset,
          this.activeScenario,
          this.physics.bodies,
          this.visualScale,
          this.physics.config.gravityMultiplier,
        );
        this.physics.updateConfig({ maxTrailLength: this.sceneManager.quality.maxTrailSegments });
        this.renderTopHud();
        this.toast(`Graphics quality set to ${preset.toUpperCase()}.`);
      },
      onToggleCameraMode: () => {
        const next = this.sceneManager.cameraController.mode === 'orbit' ? 'free' : 'orbit';
        this.sceneManager.cameraController.setMode(next);
        if (next === 'free' && isMobileViewport()) {
          this.closeAllSheets();
        }
        this.syncTouchPad();
        this.renderTopHud();
        this.toast(
          next === 'free'
            ? isMobileViewport()
              ? 'Free Cam — drag to look, use touch pad to fly.'
              : 'Free-Fly Camera active — drag to look, WASD/QE to fly.'
            : 'Orbit Camera active.',
        );
      },
      onResetCamera: () => {
        this.sceneManager.cameraController.resetView();
        this.syncTouchPad();
      },
      onToggleVisFlag: (key, value) => {
        this.visFlags[key] = value;
      },
      onOpenSaveModal: () => this.openSaveModal(),
      onOpenInfoModal: () => this.modals.openScienceInfo(this.activeScenario.scientificNote),
    });

    this.leftPanel = new LeftPanelView(this.leftEl, {
      onChangeTab: (tab) => {
        this.leftTab = tab;
        this.renderLeftPanel();
      },
      onSearch: (q) => {
        this.searchQuery = q;
        this.renderLeftPanel();
        const inp = this.leftEl.querySelector('#explorer-search') as HTMLInputElement | null;
        if (inp) {
          inp.focus();
          inp.setSelectionRange(q.length, q.length);
        }
      },
      onFilterClass: (cls) => {
        this.classFilter = cls;
        this.renderLeftPanel();
      },
      onSelectBody: (id) => this.selectBody(id),
      onFocusBody: (id) => this.focusBody(id),
      onToggleBookmark: (id) => this.toggleBookmark(id),
      onSelectScenario: (id) => this.loadScenario(id),
    });

    this.rightPanel = new RightPanelView(this.rightEl, {
      onChangeTab: (tab) => {
        this.rightTab = tab;
        this.renderRightPanel();
      },
      onFocusBody: (id) => this.focusBody(id),
      onToggleBookmark: (id) => this.toggleBookmark(id),
      onDuplicateBody: (id) => this.duplicateBody(id),
      onDeleteBody: (id) => this.deleteBody(id),
      onSelectReference: (refId) => {
        this.referenceId = refId;
        this.renderRightPanel();
      },
      onMutateBody: (id, patch, clearTrail) => {
        this.physics.mutateBody(id, patch, clearTrail);
        this.sceneManager.bodyRenderer.syncBodies(
          this.physics.bodies,
          this.sceneScale,
          this.visualScale,
          this.sceneManager.quality,
          this.physics.config.gravityMultiplier,
        );
        if (clearTrail) this.sceneManager.visualizers.resetDynamicOverlays();
        this.renderLeftPanel();
        this.renderRightPanel();
      },
      onAutoCircularize: (id) => {
        const body = this.physics.getBodyById(id);
        const ref = this.physics.getBodyById(this.referenceId);
        if (!body || !ref || body.id === ref.id) return;
        const v = computeCircularVelocity(ref, body.position, this.physics.config.gravityMultiplier);
        this.physics.mutateBody(id, { velocity: v });
        this.toast(`Circularized ${body.name} around ${ref.name}.`, 'success');
        this.renderRightPanel();
      },
      onCreateFromTemplate: (p) => this.createBodyFromTemplate(p),
      onQuickPreset: (presetId) => this.runQuickPreset(presetId),
      onResetCustom: () => this.loadScenario('custom_universe'),
      onUpdateConfig: (patch) => {
        this.physics.updateConfig(patch);
        this.sceneManager.bodyRenderer.syncBodies(
          this.physics.bodies,
          this.sceneScale,
          this.visualScale,
          this.sceneManager.quality,
          this.physics.config.gravityMultiplier,
        );
        this.renderRightPanel();
      },
      onCenterMomentumFrame: () => {
        this.physics.centerMomentumFrame();
        this.sceneManager.visualizers.resetDynamicOverlays();
        this.toast('Shifted system to zero-momentum Center of Mass frame.', 'success');
      },
    });

    this.timelineBar = new TimelineBarView(document.getElementById('timeline-bar')!, {
      onTogglePlay: () => {
        this.physics.playing = !this.physics.playing;
        this.syncTimeline();
      },
      onStepBack: () => {
        const ok = this.physics.stepBackward();
        if (!ok) this.toast('Reached start of recorded history buffer.', 'warn');
        else this.sceneManager.visualizers.resetDynamicOverlays();
        this.syncAllUi();
      },
      onStepForward: () => {
        this.physics.stepForwardDiscrete(1);
        this.syncAllUi();
      },
      onReset: () => this.loadScenario(this.activeScenario.id, this.activeVariantId),
      onSpeedChange: (mult) => {
        this.physics.updateConfig({ speedMultiplier: mult });
        this.syncTimeline();
      },
      onSeekHistory: (idx) => {
        this.physics.seekHistory(idx);
        this.sceneManager.visualizers.resetDynamicOverlays();
        this.syncAllUi();
      },
    });

    this.analyticsPanel = new AnalyticsPanelView(this.analyticsEl, () => {
      this.analyticsOpen = false;
      this.syncPanelVisibility();
    });

    this.modals = new ModalManager(document.getElementById('modal-root')!);

    // Wire physics events to visual renderer
    this.physics.events.on('bodiesChanged', (bodies) => {
      this.sceneManager.bodyRenderer.syncBodies(
        bodies,
        this.sceneScale,
        this.visualScale,
        this.sceneManager.quality,
        this.physics.config.gravityMultiplier,
      );
      if (this.selectedId && !this.physics.getBodyById(this.selectedId)) {
        this.selectedId = bodies[0]?.id ?? null;
      }
      if (this.referenceId && !this.physics.getBodyById(this.referenceId)) {
        this.referenceId = bodies[0]?.id ?? null;
      }
      this.renderLeftPanel();
      this.renderRightPanel();
    });

    this.physics.events.on('collision', (ev) => {
      this.sceneManager.spawnCollisionBurst(ev, this.sceneScale);
      const action = ev.mode === 'merge' ? 'absorbed' : 'collided with';
      this.toast(
        `${ev.survivorName} ${action} ${ev.absorbedName} • ${ev.impactSpeedKmS.toFixed(1)} km/s (${ev.energyReleasedJ.toExponential(1)} J)`,
        'warn',
      );
    });

    this.bindKeyboardShortcuts();

    // Load default flagship scenario: Our Solar System
    this.loadScenario('solar_system');
    this.syncPanelVisibility();
    this.startLoop();
  }

  private bindKeyboardShortcuts(): void {
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (e.code === 'Space' && this.sceneManager.cameraController.mode === 'orbit') {
        e.preventDefault();
        this.physics.playing = !this.physics.playing;
        this.syncTimeline();
      } else if (e.code === 'KeyR') {
        this.sceneManager.cameraController.resetView();
      }
    });
  }

  loadScenario(scenarioId: string, variantId?: string): void {
    const scenario = getScenarioById(scenarioId);
    this.activeScenario = scenario;
    const variant = variantId
      ? scenario.variants?.find((v) => v.id === variantId)
      : scenario.variants?.[0];
    this.activeVariantId = variant?.id;

    const bodies = variant?.bodies ?? scenario.bodies;
    const configOverride = {
      ...scenario.defaultConfig,
      ...(variant?.defaultConfig ?? {}),
      maxTrailLength: this.sceneManager.quality.maxTrailSegments,
    };

    this.sceneScale = scenario.sceneScale;
    this.visualScale = scenario.defaultVisualScale;
    this.physics.playing = true;
    this.physics.loadState(bodies, configOverride, 0);

    this.sceneManager.visualizers.resetDynamicOverlays();
    this.sceneManager.loadEnvironmentDecor(scenario);
    this.sceneManager.bodyRenderer.syncBodies(
      this.physics.bodies,
      this.sceneScale,
      this.visualScale,
      this.sceneManager.quality,
      this.physics.config.gravityMultiplier,
    );
    this.sceneManager.cameraController.setDefaultView(
      scenario.defaultCameraPos,
      scenario.defaultCameraTarget,
      true,
    );

    this.selectedId =
      scenario.defaultFocusId && this.physics.getBodyById(scenario.defaultFocusId)
        ? scenario.defaultFocusId
        : this.physics.bodies[0]?.id ?? null;
    this.referenceId =
      scenario.defaultReferenceId && this.physics.getBodyById(scenario.defaultReferenceId)
        ? scenario.defaultReferenceId
        : this.physics.bodies[0]?.id ?? null;

    if (scenario.id === 'black_hole_env') {
      this.rightTab = 'black_hole';
    } else if (scenario.id === 'custom_universe') {
      this.rightTab = 'sandbox';
    } else if (this.rightTab === 'black_hole') {
      this.rightTab = 'inspector';
    }

    if (isMobileViewport()) {
      this.leftOpen = false;
      this.rightOpen = false;
      this.analyticsOpen = false;
    }

    this.syncPanelVisibility();
    this.syncAllUi();
    this.toast(`Loaded: ${scenario.name}${variant ? ` — ${variant.label}` : ''}`);
  }

  private loadSerialized(data: SerializedSimulation): void {
    this.activeScenario = getScenarioById(data.scenarioId);
    this.sceneScale = data.sceneScale;
    this.visualScale = data.visualScale;
    this.physics.loadState(data.bodies, data.config, data.simTimeDays);
    this.sceneManager.visualizers.resetDynamicOverlays();
    this.sceneManager.loadEnvironmentDecor(this.activeScenario);
    this.sceneManager.bodyRenderer.syncBodies(
      this.physics.bodies,
      this.sceneScale,
      this.visualScale,
      this.sceneManager.quality,
      this.physics.config.gravityMultiplier,
    );
    this.selectedId = this.physics.bodies[0]?.id ?? null;
    this.referenceId = this.physics.bodies[0]?.id ?? null;
    this.syncAllUi();
    this.toast(`Loaded "${data.name}" (${data.bodies.length} bodies).`, 'success');
  }

  private selectBody(id: string, openInspectorOnMobile = false): void {
    this.selectedId = id;
    this.recents = [id, ...this.recents.filter((r) => r !== id)].slice(0, 12);
    saveRecents(this.recents);
    const body = this.physics.getBodyById(id);
    if (body && this.rightTab === 'black_hole' && body.classification !== 'black_hole') {
      this.rightTab = 'inspector';
    } else if (this.rightTab === 'sandbox') {
      this.rightTab = body?.classification === 'black_hole' ? 'black_hole' : 'inspector';
    }
    if (openInspectorOnMobile && isMobileViewport()) {
      this.leftOpen = false;
      this.analyticsOpen = false;
      this.rightOpen = true;
      this.syncPanelVisibility();
    }
    this.renderLeftPanel();
    this.renderRightPanel();
  }

  private focusBody(id: string): void {
    this.selectBody(id, false);
    if (isMobileViewport()) {
      this.closeAllSheets();
    }
    const pos = this.sceneManager.bodyRenderer.getVisualPosition(id);
    if (!pos) return;
    const vr = this.sceneManager.bodyRenderer.getVisualRadius(id);
    this.sceneManager.cameraController.focusOnObject(id, pos, vr, true);
  }

  private toggleBookmark(id: string): void {
    if (this.bookmarks.includes(id)) {
      this.bookmarks = this.bookmarks.filter((b) => b !== id);
    } else {
      this.bookmarks.unshift(id);
    }
    saveBookmarks(this.bookmarks);
    this.renderLeftPanel();
    this.renderRightPanel();
  }

  private duplicateBody(id: string): void {
    const src = this.physics.getBodyById(id);
    if (!src) return;
    const newId = generateId(src.classification);
    const offset = Math.max(0.25, Math.abs(src.position.x) * 0.12);
    this.physics.addBody({
      id: newId,
      name: `${src.name} Copy`,
      classification: src.classification,
      mass: src.mass,
      radiusKm: src.radiusKm,
      position: { x: src.position.x + offset, y: src.position.y + 0.05, z: src.position.z + offset },
      velocity: { ...src.velocity },
      color: src.color,
      secondaryColor: src.secondaryColor,
      textureStyle: src.textureStyle,
      rings: src.rings ? { ...src.rings } : undefined,
      atmosphereColor: src.atmosphereColor,
      atmosphereOpacity: src.atmosphereOpacity,
      albedo: src.albedo,
      luminositySolar: src.luminositySolar,
      fixedTemperatureK: src.fixedTemperatureK,
      blackHole: src.blackHole ? { ...src.blackHole } : undefined,
      description: src.description,
    });
    this.selectBody(newId);
    this.toast(`Duplicated ${src.name}.`, 'success');
  }

  private deleteBody(id: string): void {
    const target = this.physics.getBodyById(id);
    if (!target || this.physics.bodies.length <= 1) return;
    this.physics.removeBody(id);
    this.sceneManager.visualizers.resetDynamicOverlays();
    this.toast(`Deleted ${target.name}.`);
  }

  private createBodyFromTemplate(p: {
    templateId: string;
    name: string;
    massSolar: number;
    radiusKm: number;
    position: { x: number; y: number; z: number };
    velocity: { x: number; y: number; z: number };
    color: string;
    parentId?: string;
    autoCircular: boolean;
  }): void {
    const tpl = SANDBOX_TEMPLATES.find((t) => t.id === p.templateId) ?? SANDBOX_TEMPLATES[0];
    const id = generateId(tpl.classification);
    this.physics.addBody({
      id,
      name: p.name,
      classification: tpl.classification,
      mass: p.massSolar,
      radiusKm: p.radiusKm,
      position: p.position,
      velocity: p.velocity,
      color: p.color,
      textureStyle: tpl.textureStyle,
      luminositySolar: tpl.luminositySolar,
      fixedTemperatureK: tpl.fixedTemperatureK,
      albedo: tpl.albedo,
      atmosphereColor: tpl.atmosphereColor,
      atmosphereOpacity: tpl.atmosphereOpacity,
      rings: tpl.rings ? { ...tpl.rings } : undefined,
      blackHole: tpl.blackHole ? { ...tpl.blackHole } : undefined,
      parentId: p.parentId,
      description: tpl.description,
    });
    this.selectBody(id);
    this.focusBody(id);
    this.toast(`Created ${p.name}. Participating in N-body gravity!`, 'success');
  }

  private runQuickPreset(presetId: string): void {
    const primary =
      this.physics.bodies.find((b) => b.classification === 'star' || b.classification === 'black_hole') ??
      this.physics.bodies[0];
    if (!primary) return;

    if (presetId === 'twin_stars') {
      const pos = { x: primary.position.x + 2.8, y: 0, z: primary.position.z };
      const vel = computeCircularVelocity(primary, pos, this.physics.config.gravityMultiplier);
      vel.z *= 0.82;
      this.physics.addBody({
        id: generateId('star'),
        name: 'Companion B',
        classification: 'star',
        mass: primary.mass * 0.72,
        radiusKm: R_SUN_KM * 0.88,
        position: pos,
        velocity: vel,
        color: '#ffb074',
        secondaryColor: '#e0632b',
        textureStyle: 'red_dwarf',
        luminositySolar: 0.45,
        fixedTemperatureK: 4700,
        description: 'Added binary companion star.',
      });
      this.toast('Added binary companion star.', 'success');
    } else if (presetId === 'rogue_planet') {
      const pos = { x: -4.2, y: 0.35, z: 2.2 };
      this.physics.addBody({
        id: generateId('rogue'),
        name: 'Rogue Giant',
        classification: 'planet',
        mass: 0.0045,
        radiusKm: 70000,
        position: pos,
        velocity: { x: 0.015, y: -0.001, z: -0.008 },
        color: '#c4836a',
        textureStyle: 'jupiter',
        albedo: 0.35,
        description: 'Free-floating rogue gas giant passing through the system.',
      });
      this.toast('Launched rogue gas giant interloper!', 'warn');
    } else if (presetId === 'asteroid_cluster') {
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const r = 2.1 + (i % 3) * 0.42;
        const pos = { x: primary.position.x + Math.cos(ang) * r, y: ((i % 3) - 1) * 0.08, z: primary.position.z + Math.sin(ang) * r };
        const vel = computeCircularVelocity(primary, pos, this.physics.config.gravityMultiplier);
        this.physics.addBody({
          id: generateId('ast'),
          name: `Minor-${i + 1}`,
          classification: 'asteroid',
          mass: 2e-9,
          radiusKm: 240 + i * 25,
          position: pos,
          velocity: vel,
          color: '#9e958a',
          textureStyle: 'asteroid',
          albedo: 0.1,
          parentId: primary.id,
        });
      }
      this.toast('Spawned 8 interacting physics asteroids.', 'success');
    }
  }

  private openSaveModal(): void {
    this.modals.openSaveLoad({
      defaultName: `${this.activeScenario.name} Snapshot`,
      savedList: listSavedUniverses(),
      onSaveLocal: async (name) => {
        try {
          const payload = serializeSimulation({
            name,
            scenarioId: this.activeScenario.id,
            sceneScale: this.sceneScale,
            visualScale: this.visualScale,
            simTimeDays: this.physics.simTimeDays,
            config: this.physics.config,
            bodies: this.physics.bodies,
          });
          const meta = await saveUniverseLocal(payload);
          this.toast(`Saved "${meta.name}" to ${meta.storage}.`, 'success');
        } catch (err) {
          this.toast(`Save failed: ${(err as Error).message}`, 'error');
        }
      },
      onLoadLocal: async (id) => {
        const data = await loadSavedUniverse(id);
        if (!data) {
          this.toast('Could not load saved configuration (invalid or missing).', 'error');
          return;
        }
        this.loadSerialized(data);
      },
      onDeleteLocal: async (id) => {
        await deleteSavedUniverse(id);
        this.toast('Deleted saved configuration.');
      },
      onExportJson: (name) => {
        const payload = serializeSimulation({
          name,
          scenarioId: this.activeScenario.id,
          sceneScale: this.sceneScale,
          visualScale: this.visualScale,
          simTimeDays: this.physics.simTimeDays,
          config: this.physics.config,
          bodies: this.physics.bodies,
        });
        triggerJsonDownload(payload);
        this.toast(`Exported "${name}.cosmos.json".`, 'success');
      },
      onImportJson: (text) => {
        const res = validateSimulationJson(text);
        if (!res.ok) return { ok: false, error: res.error };
        this.loadSerialized(res.data);
        return { ok: true };
      },
      onResetScenario: () => this.loadScenario(this.activeScenario.id, this.activeVariantId),
    });
  }

  private closeAllSheets(): void {
    this.leftOpen = false;
    this.rightOpen = false;
    this.analyticsOpen = false;
    this.syncPanelVisibility();
  }

  private handleMobileNav(action: MobileNavAction): void {
    if (action === 'explorer') {
      const opening = !(this.leftOpen && this.leftTab === 'explorer');
      this.leftOpen = opening;
      this.leftTab = 'explorer';
      this.rightOpen = false;
      this.analyticsOpen = false;
    } else if (action === 'scenarios') {
      const opening = !(this.leftOpen && this.leftTab === 'scenarios');
      this.leftOpen = opening;
      this.leftTab = 'scenarios';
      this.rightOpen = false;
      this.analyticsOpen = false;
    } else if (action === 'inspector') {
      const sel = this.physics.getBodyById(this.selectedId);
      const targetTab: RightTab = sel?.classification === 'black_hole' ? 'black_hole' : 'inspector';
      const opening = !(this.rightOpen && this.rightTab !== 'sandbox');
      this.rightOpen = opening;
      this.rightTab = targetTab;
      this.leftOpen = false;
      this.analyticsOpen = false;
    } else if (action === 'sandbox') {
      const opening = !(this.rightOpen && this.rightTab === 'sandbox');
      this.rightOpen = opening;
      this.rightTab = 'sandbox';
      this.leftOpen = false;
      this.analyticsOpen = false;
    } else if (action === 'analytics') {
      this.analyticsOpen = !this.analyticsOpen;
      this.leftOpen = false;
      this.rightOpen = false;
    }
    this.renderLeftPanel();
    this.renderRightPanel();
    this.syncPanelVisibility();
  }

  private syncTouchPad(): void {
    const show =
      this.sceneManager.cameraController.mode === 'free' &&
      (isMobileViewport() || window.matchMedia('(pointer: coarse)').matches);
    this.touchPad.setVisible(show);
  }

  private syncPanelVisibility(): void {
    this.leftEl.classList.toggle('collapsed', !this.leftOpen);
    this.rightEl.classList.toggle('collapsed', !this.rightOpen);
    this.analyticsEl.classList.toggle('collapsed', !this.analyticsOpen);
    this.analyticsEl.classList.toggle('left-hidden', !this.leftOpen);

    const mobile = isMobileViewport();
    const anySheet = mobile && (this.leftOpen || this.rightOpen || this.analyticsOpen);
    this.backdropEl.hidden = !anySheet;
    this.appEl.classList.toggle('sheet-open', anySheet);

    let activeNav: MobileNavAction | null = null;
    if (this.leftOpen) activeNav = this.leftTab;
    else if (this.rightOpen) activeNav = this.rightTab === 'sandbox' ? 'sandbox' : 'inspector';
    else if (this.analyticsOpen) activeNav = 'analytics';
    this.mobileNav.update({ active: activeNav });

    this.syncTouchPad();
    this.renderTopHud();
  }

  private renderTopHud(): void {
    this.topHud.render({
      scenario: this.activeScenario,
      activeVariantId: this.activeVariantId,
      visualScale: this.visualScale,
      quality: this.quality,
      cameraMode: this.sceneManager.cameraController.mode,
      leftOpen: this.leftOpen,
      rightOpen: this.rightOpen,
      analyticsOpen: this.analyticsOpen,
      visFlags: this.visFlags,
    });
  }

  private renderLeftPanel(): void {
    this.leftPanel.render({
      tab: this.leftTab,
      bodies: this.physics.bodies,
      selectedId: this.selectedId,
      activeScenarioId: this.activeScenario.id,
      scenarios: SCENARIOS,
      bookmarks: this.bookmarks,
      recents: this.recents,
      searchQuery: this.searchQuery,
      classFilter: this.classFilter,
    });
  }

  private renderRightPanel(): void {
    this.rightPanel.render({
      tab: this.rightTab,
      bodies: this.physics.bodies,
      selectedBody: this.physics.getBodyById(this.selectedId),
      referenceId: this.referenceId,
      bookmarks: this.bookmarks,
      config: this.physics.config,
    });
  }

  private syncTimeline(): void {
    const hist = this.physics.history.getInfo();
    this.timelineBar.update({
      playing: this.physics.playing,
      simTimeDays: this.physics.simTimeDays,
      speedMultiplier: this.physics.config.speedMultiplier,
      dtDays: this.physics.config.dtDays,
      historyIndex: hist.index,
      historyCount: hist.count,
      canStepBack: hist.canStepBack,
    });
  }

  private syncAllUi(): void {
    this.renderTopHud();
    this.renderLeftPanel();
    this.renderRightPanel();
    this.syncTimeline();
    if (this.analyticsOpen) {
      const diag = this.physics.getDiagnostics(this.sceneManager.adaptiveMonitor.currentFps, false);
      this.analyticsPanel.update(
        diag,
        this.physics.config.integrator,
        this.physics.config.dtDays,
        this.physics.energyDriftLog,
      );
    }
  }

  private renderHudOverlay(labels: ProjectedLabel[]): void {
    const parts: string[] = [];
    if (this.visFlags.labels) {
      const priority: Record<string, number> = {
        star: 6,
        black_hole: 6,
        planet: 5,
        dwarf_planet: 4,
        comet: 3,
        moon: 2,
        asteroid: 1,
      };
      const sorted = [...labels].sort((a, b) => {
        if (a.selected !== b.selected) return a.selected ? -1 : 1;
        return (priority[b.classification] ?? 0) - (priority[a.classification] ?? 0);
      });
      const placed: Array<{ x: number; y: number; w: number }> = [];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const mobile = isMobileViewport();
      const minX = !mobile && this.leftOpen ? this.leftEl.offsetWidth + 32 : 20;
      const maxX = !mobile && this.rightOpen ? vw - this.rightEl.offsetWidth - 32 : vw - 20;
      const minY = mobile ? 66 : 58;
      const maxY = mobile ? vh - 126 : vh - 76;
      for (const l of sorted) {
        const estW = Math.max(44, l.name.length * 6.5 + 14);
        const halfW = estW * 0.5;
        if (!l.selected && (l.x - halfW < minX || l.x + halfW > maxX || l.y < minY || l.y > maxY)) continue;
        const collides =
          !l.selected &&
          placed.some((p) => Math.abs(p.x - l.x) < (p.w + estW) * 0.45 && Math.abs(p.y - l.y) < 18);
        if (collides) continue;
        placed.push({ x: l.x, y: l.y, w: estW });
        parts.push(
          `<div class="body-label ${l.selected ? 'selected' : ''}" style="left:${l.x.toFixed(1)}px;top:${l.y.toFixed(1)}px;">${escapeHtml(l.name)}</div>`,
        );
      }
    }
    const cal = this.sceneManager.visualizers.caliperMidpointScreen;
    if (this.visFlags.distanceCaliper && cal.visible) {
      parts.push(
        `<div class="caliper-badge" style="left:${cal.x.toFixed(1)}px;top:${cal.y.toFixed(1)}px;">${escapeHtml(cal.text)}</div>`,
      );
    }
    this.hudOverlay.innerHTML = parts.join('');
  }

  private toast(msg: string, level: 'info' | 'warn' | 'error' | 'success' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${level === 'info' ? '' : level}`;
    el.textContent = msg;
    this.toastRoot.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 250ms ease';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  private startLoop(): void {
    const tick = (nowMs: number) => {
      this.rafId = requestAnimationFrame(tick);
      const realDtSec = Math.min(Math.max((nowMs - this.lastFrameMs) / 1000, 0.001), 0.1);
      this.lastFrameMs = nowMs;

      // Adaptive performance advisory
      const shouldWarn = this.sceneManager.adaptiveMonitor.recordFrame(realDtSec);
      if (shouldWarn && this.quality !== 'low') {
        this.toast('Low FPS detected — consider switching Quality (Q) to Low for smoother performance.', 'warn');
      }

      // Physics step
      this.physics.advanceFrame(realDtSec);

      // WebGL render
      const { labels } = this.sceneManager.render({
        bodies: this.physics.bodies,
        sceneScale: this.sceneScale,
        visualScale: this.visualScale,
        flags: this.visFlags,
        selectedId: this.selectedId,
        referenceId: this.referenceId,
        gMultiplier: this.physics.config.gravityMultiplier,
        softeningAu: this.physics.config.softeningAu,
        realDtSec,
        playing: this.physics.playing,
        speedMultiplier: this.physics.config.speedMultiplier,
        nowMs,
      });

      this.renderHudOverlay(labels);

      // Throttled live DOM telemetry (~10 Hz)
      if (nowMs - this.lastUiSyncMs > 100) {
        this.lastUiSyncMs = nowMs;
        this.syncTimeline();
        if (this.rightOpen) this.renderRightPanel();

        const pushLogs = nowMs - this.lastSparkPushMs > 320;
        if (pushLogs) this.lastSparkPushMs = nowMs;
        if (this.analyticsOpen || pushLogs) {
          const diag = this.physics.getDiagnostics(this.sceneManager.adaptiveMonitor.currentFps, pushLogs);
          if (this.analyticsOpen) {
            this.analyticsPanel.update(
              diag,
              this.physics.config.integrator,
              this.physics.config.dtDays,
              this.physics.energyDriftLog,
            );
          }
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.sceneManager.dispose();
  }
}
