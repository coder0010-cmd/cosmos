import * as THREE from 'three';
import type {
  AsteroidBeltConfig,
  CelestialBody,
  CollisionEvent,
  ParticleSwarmConfig,
  QualityPreset,
  ScenarioDefinition,
  VisualizationFlags,
  VisualScaleMode,
} from '../core/types.ts';
import { BodyRenderer } from './bodyRenderer.ts';
import { CameraController } from './cameraController.ts';
import { disposeCachedTextures } from './proceduralTextures.ts';
import {
  AdaptiveQualityMonitor,
  QUALITY_PRESETS,
  type QualityConfig,
} from './quality.ts';
import { createDeepSpaceDomeMaterial } from './shaders/nebulaShader.ts';
import { ScientificVisualizers } from './visualizers.ts';

export interface ProjectedLabel {
  id: string;
  name: string;
  classification: CelestialBody['classification'];
  x: number;
  y: number;
  visible: boolean;
  selected: boolean;
}

/**
 * Top-level Three.js WebGL scene manager.
 * Coordinates renderer, sky dome/nebula, starfield, instanced asteroid belts,
 * black hole accretion particle swarm, BodyRenderer, Visualizers, CameraController,
 * raycast picking, and resource disposal.
 */
export class SceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly cameraController: CameraController;
  public readonly bodyRenderer: BodyRenderer;
  public readonly visualizers: ScientificVisualizers;
  public readonly adaptiveMonitor = new AdaptiveQualityMonitor();
  public quality: QualityConfig = QUALITY_PRESETS.balanced;

  private container: HTMLElement;
  private resizeObserver: ResizeObserver;
  private skyDome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private starfield: THREE.Points | null = null;
  private asteroidMeshes: THREE.InstancedMesh[] = [];
  private particleSwarm: THREE.Points | null = null;
  private swarmMeta: {
    config: ParticleSwarmConfig;
    radii: Float32Array;
    angles: Float32Array;
    heights: Float32Array;
    speeds: Float32Array;
  } | null = null;

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private onPickBody: ((id: string | null, doubleClick: boolean) => void) | null = null;
  private lastTap = { id: '', time: 0 };
  private dummy = new THREE.Object3D();

  constructor(container: HTMLElement, initialQuality: QualityPreset = 'balanced') {
    this.container = container;
    this.quality = QUALITY_PRESETS[initialQuality];

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.quality.antialias,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioMax));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#04070e');

    this.camera = new THREE.PerspectiveCamera(
      48,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      20000,
    );

    this.cameraController = new CameraController(this.camera, this.renderer.domElement);

    // Subtle observatory ambient + hemisphere fill so dark hemispheres retain readable silhouette
    const ambient = new THREE.AmbientLight('#8ca4c4', 0.34);
    const hemi = new THREE.HemisphereLight('#92b4de', '#1e2738', 0.25);
    this.scene.add(ambient, hemi);

    // Deep-space nebula sky dome
    this.skyMat = createDeepSpaceDomeMaterial();
    const skyGeo = new THREE.SphereGeometry(9500, 32, 24);
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    this.buildStarfield();

    this.bodyRenderer = new BodyRenderer();
    this.scene.add(this.bodyRenderer.root);

    this.visualizers = new ScientificVisualizers(this.quality);
    this.scene.add(this.visualizers.root);

    this.bindPicking();
    this.handleResize();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  private bindPicking(): void {
    const el = this.renderer.domElement;
    const activePointers = new Set<number>();
    let multiTouchActive = false;

    el.addEventListener('pointerdown', (e) => {
      activePointers.add(e.pointerId);
      if (activePointers.size > 1) {
        multiTouchActive = true;
      } else {
        multiTouchActive = false;
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
      }
    });
    el.addEventListener('pointercancel', (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) multiTouchActive = false;
    });
    el.addEventListener('pointerup', (e) => {
      activePointers.delete(e.pointerId);
      if (multiTouchActive) {
        if (activePointers.size === 0) multiTouchActive = false;
        return;
      }
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      const maxMoveSq = e.pointerType === 'touch' ? 100 : 25;
      if (dx * dx + dy * dy > maxMoveSq) return; // Was a drag, not a tap/click

      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObjects(this.bodyRenderer.getPickableMeshes(), false);
      if (hits.length > 0) {
        const bodyId = hits[0].object.userData?.bodyId as string | undefined;
        if (bodyId) {
          const now = performance.now();
          const isDouble = this.lastTap.id === bodyId && now - this.lastTap.time < 380;
          this.lastTap = { id: bodyId, time: now };
          this.onPickBody?.(bodyId, isDouble);
        }
      }
    });
  }

  setPickHandler(handler: (id: string | null, doubleClick: boolean) => void): void {
    this.onPickBody = handler;
  }

  handleResize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Widen vertical FOV on portrait phones so horizontal orbits remain nicely framed
    this.camera.fov = aspect < 0.75 ? 72 : aspect < 1.0 ? 62 : 48;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setQuality(preset: QualityPreset, scenario?: ScenarioDefinition, bodies?: CelestialBody[], visualScale?: VisualScaleMode, gMult = 1): void {
    this.quality = QUALITY_PRESETS[preset];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioMax));
    this.buildStarfield();
    this.visualizers.setQuality(this.quality);
    if (scenario) {
      this.loadEnvironmentDecor(scenario);
    }
    if (bodies && scenario && visualScale) {
      this.bodyRenderer.syncBodies(bodies, scenario.sceneScale, visualScale, this.quality, gMult);
    }
    this.adaptiveMonitor.reset();
  }

  private buildStarfield(): void {
    if (this.starfield) {
      this.scene.remove(this.starfield);
      this.starfield.geometry.dispose();
      (this.starfield.material as THREE.Material).dispose();
    }
    const count = this.quality.starfieldCount;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    // Astronomically realistic O/B/A/F/G/K/M temperature tints (subtle, no garish saturation)
    const palette = [
      new THREE.Color('#c8ddff'),
      new THREE.Color('#e6eefc'),
      new THREE.Color('#fff9ed'),
      new THREE.Color('#ffe5bf'),
      new THREE.Color('#ffd0a3'),
    ];

    for (let i = 0; i < count; i++) {
      const r = 4200 + Math.random() * 3800;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = palette[Math.floor(Math.pow(Math.random(), 1.3) * palette.length)];
      const brightness = 0.35 + Math.random() * 0.65;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.85,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.starfield = new THREE.Points(geo, mat);
    this.starfield.frustumCulled = false;
    this.scene.add(this.starfield);
  }

  /** Build instanced asteroid belts & black hole particle swarms for the active scenario. */
  loadEnvironmentDecor(scenario: ScenarioDefinition): void {
    this.clearEnvironmentDecor();

    // Instanced asteroid/Kuiper belts
    if (scenario.asteroidBelts) {
      for (const belt of scenario.asteroidBelts) {
        this.buildAsteroidBelt(belt, scenario.sceneScale);
      }
    }

    // Black hole accretion test particle swarm
    if (scenario.particleSwarm) {
      this.buildParticleSwarm(scenario.particleSwarm, scenario.sceneScale);
    }
  }

  private clearEnvironmentDecor(): void {
    for (const mesh of this.asteroidMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.asteroidMeshes = [];

    if (this.particleSwarm) {
      this.scene.remove(this.particleSwarm);
      this.particleSwarm.geometry.dispose();
      (this.particleSwarm.material as THREE.Material).dispose();
      this.particleSwarm = null;
      this.swarmMeta = null;
    }
  }

  private buildAsteroidBelt(cfg: AsteroidBeltConfig, sceneScale: number): void {
    const count = Math.max(40, Math.floor(cfg.count * this.quality.asteroidMultiplier));
    const geo = new THREE.DodecahedronGeometry(0.085, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: cfg.color,
      roughness: 0.94,
      metalness: 0.06,
    });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.userData = { speedAuFactor: 0.03 };

    const metaRadii = new Float32Array(count);
    const metaAngles = new Float32Array(count);
    const metaHeights = new Float32Array(count);
    const metaScales = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const rAu = cfg.innerAu + Math.random() * (cfg.outerAu - cfg.innerAu);
      const a = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.5) * cfg.thicknessAu * sceneScale;
      const sc = 0.55 + Math.random() * 1.65;
      metaRadii[i] = rAu * sceneScale;
      metaAngles[i] = a;
      metaHeights[i] = y;
      metaScales[i] = sc;

      this.dummy.position.set(Math.cos(a) * metaRadii[i], y, Math.sin(a) * metaRadii[i]);
      this.dummy.rotation.set(a * 0.7, a * 1.3, 0);
      this.dummy.scale.set(sc * (0.8 + Math.random() * 0.4), sc * 0.75, sc);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
    }

    inst.userData.radii = metaRadii;
    inst.userData.angles = metaAngles;
    inst.userData.heights = metaHeights;
    inst.userData.scales = metaScales;
    inst.instanceMatrix.needsUpdate = true;
    this.asteroidMeshes.push(inst);
    this.scene.add(inst);
  }

  private buildParticleSwarm(cfg: ParticleSwarmConfig, sceneScale: number): void {
    const count = Math.max(80, Math.floor(cfg.count * this.quality.swarmMultiplier));
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const radii = new Float32Array(count);
    const angles = new Float32Array(count);
    const heights = new Float32Array(count);
    const speeds = new Float32Array(count);

    const cIn = new THREE.Color(cfg.colorInner);
    const cOut = new THREE.Color(cfg.colorOuter);
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const t = Math.pow(Math.random(), 1.35);
      const rAu = cfg.innerAu + t * (cfg.outerAu - cfg.innerAu);
      const r = rAu * sceneScale;
      const a = Math.random() * Math.PI * 2;
      const h = (Math.random() - 0.5) * (0.4 + t * 1.6);

      radii[i] = r;
      angles[i] = a;
      heights[i] = h;
      // Keplerian angular speed ~ r^(-3/2)
      speeds[i] = 1.65 / Math.pow(Math.max(rAu, 0.25), 1.35);

      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = h;
      positions[i * 3 + 2] = Math.sin(a) * r;

      tmp.copy(cIn).lerp(cOut, t);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.45,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.particleSwarm = new THREE.Points(geo, mat);
    this.particleSwarm.rotation.z = ((cfg.tiltDeg ?? 0) * Math.PI) / 180;
    this.swarmMeta = { config: cfg, radii, angles, heights, speeds };
    this.scene.add(this.particleSwarm);
  }

  spawnCollisionBurst(ev: CollisionEvent, sceneScale: number): void {
    this.bodyRenderer.spawnCollisionBurst(ev, sceneScale);
  }

  /** Advance visual frame, overlays, camera, and WebGL draw. */
  render(params: {
    bodies: CelestialBody[];
    sceneScale: number;
    visualScale: VisualScaleMode;
    flags: VisualizationFlags;
    selectedId: string | null;
    referenceId: string | null;
    gMultiplier: number;
    softeningAu: number;
    realDtSec: number;
    playing: boolean;
    speedMultiplier: number;
    nowMs: number;
  }): { labels: ProjectedLabel[] } {
    // Visibility toggles for ambient cosmic decor
    this.skyMat.uniforms.uEnabled.value = params.flags.nebulae ? 1.0 : 0.0;
    if (this.starfield) this.starfield.visible = params.flags.starfield;

    // Gentle Keplerian rotation for cosmetic instanced asteroid belts
    const beltStep = params.playing ? params.realDtSec * 0.04 * Math.min(params.speedMultiplier, 8) : 0;
    for (const mesh of this.asteroidMeshes) {
      mesh.visible = params.flags.asteroidBelts;
      if (params.flags.asteroidBelts && beltStep > 0) {
        mesh.rotation.y += beltStep * 0.25;
      }
    }

    // Animate black hole test particle swarm (Keplerian approximation around BH center)
    if (this.particleSwarm && this.swarmMeta) {
      const bhPos = this.bodyRenderer.getVisualPosition(this.swarmMeta.config.centerBodyId);
      if (bhPos) this.particleSwarm.position.copy(bhPos);
      if (params.playing) {
        const dtSwarm = params.realDtSec * Math.min(params.speedMultiplier, 6) * 0.45;
        const pos = this.particleSwarm.geometry.attributes.position as THREE.BufferAttribute;
        const { radii, angles, heights, speeds } = this.swarmMeta;
        for (let i = 0; i < pos.count; i++) {
          angles[i] += speeds[i] * dtSwarm;
          pos.setXYZ(
            i,
            Math.cos(angles[i]) * radii[i],
            heights[i],
            Math.sin(angles[i]) * radii[i],
          );
        }
        pos.needsUpdate = true;
      }
    }

    this.bodyRenderer.updateFrame(
      params.bodies,
      params.sceneScale,
      params.visualScale,
      params.selectedId,
      params.realDtSec,
      this.camera,
    );

    this.cameraController.update(params.realDtSec, (id) =>
      this.bodyRenderer.getVisualPosition(id),
    );

    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);

    this.visualizers.update(
      params.bodies,
      this.bodyRenderer.visualPositions,
      params.flags,
      params.sceneScale,
      params.gMultiplier,
      params.softeningAu,
      params.selectedId,
      params.referenceId,
      this.camera,
      w,
      h,
      params.nowMs,
    );

    this.renderer.render(this.scene, this.camera);

    // Project clean subtle 2D labels for bodies inside camera frustum
    const labels: ProjectedLabel[] = [];
    if (params.flags.labels) {
      const proj = new THREE.Vector3();
      for (const b of params.bodies) {
        const wp = this.bodyRenderer.getVisualPosition(b.id);
        if (!wp) continue;
        proj.copy(wp);
        proj.y += this.bodyRenderer.getVisualRadius(b.id) * 1.35 + 0.35;
        proj.project(this.camera);
        const visible = proj.z > -1 && proj.z < 1 && Math.abs(proj.x) <= 1.05 && Math.abs(proj.y) <= 1.05;
        if (!visible) continue;
        labels.push({
          id: b.id,
          name: b.name,
          classification: b.classification,
          x: (proj.x * 0.5 + 0.5) * w,
          y: (-proj.y * 0.5 + 0.5) * h,
          visible: true,
          selected: b.id === params.selectedId,
        });
      }
    }

    return { labels };
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.clearEnvironmentDecor();
    this.bodyRenderer.dispose();
    this.visualizers.dispose();
    this.cameraController.dispose();
    if (this.starfield) {
      this.starfield.geometry.dispose();
      (this.starfield.material as THREE.Material).dispose();
    }
    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
    disposeCachedTextures();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
