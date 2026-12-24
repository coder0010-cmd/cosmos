import * as THREE from 'three';
import { AU_IN_KM, R_EARTH_KM, R_SUN_KM } from '../core/constants.ts';
import type { CelestialBody, CollisionEvent, VisualScaleMode } from '../core/types.ts';
import { schwarzschildRadiusAu } from '../core/utils.ts';
import { BlackHoleVisual } from './blackHoleRenderer.ts';
import { getPlanetTextures, getRingTexture } from './proceduralTextures.ts';
import type { QualityConfig } from './quality.ts';
import { createAtmosphereMaterial } from './shaders/atmosphereShader.ts';
import { createStarCoronaMaterial, createStarSurfaceMaterial } from './shaders/starShader.ts';

interface BodyVisualEntry {
  bodyId: string;
  classification: CelestialBody['classification'];
  textureStyle: CelestialBody['textureStyle'];
  color: string;
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  atmoMesh?: THREE.Mesh;
  ringMesh?: THREE.Mesh;
  coronaMesh?: THREE.Mesh;
  starLight?: THREE.PointLight;
  cometTail?: THREE.Mesh;
  bhVisual?: BlackHoleVisual;
  visualRadius: number;
  lastStyleKey: string;
}

interface EjectaBurst {
  points: THREE.Points;
  velocities: Float32Array;
  age: number;
  lifetime: number;
}

/**
 * Computes consistent visual mesh radius in Three.js world units.
 * Discloses scale differences transparently via VisualScaleMode:
 * - 'true': exact physical radius scaled by sceneScale (tiny floor for raycast picking).
 * - 'balanced': gently readable power-law radii.
 * - 'exaggerated': clear planetary & lunar visibility from wide system views.
 */
export function computeVisualRadius(
  body: CelestialBody,
  sceneScale: number,
  visualScale: VisualScaleMode,
  gMultiplier: number,
): number {
  const physicalAu =
    body.classification === 'black_hole'
      ? schwarzschildRadiusAu(body.mass, gMultiplier)
      : body.radiusKm / AU_IN_KM;
  const trueUnits = physicalAu * sceneScale;

  if (visualScale === 'true') {
    return Math.max(trueUnits, body.classification === 'star' ? 0.08 : 0.03);
  }

  // Ultra-close scenes (e.g. Planetary Collision at sceneScale = 90000) naturally render near true scale!
  if (sceneScale >= 10000) {
    return Math.max(trueUnits, 0.14);
  }

  if (body.visualRadiusOverride !== undefined) {
    return body.visualRadiusOverride;
  }

  const boost = visualScale === 'exaggerated' ? 1.0 : 0.65;

  if (body.classification === 'black_hole') {
    // Scale dynamically with cube-root or real r_s so mass adjustments visibly grow the horizon
    const scaledRs = Math.max(trueUnits * (visualScale === 'exaggerated' ? 1.35 : 1.0), 0.9 * boost);
    return Math.min(scaledRs, 9.5);
  }

  if (body.classification === 'star') {
    const relSun = Math.max(body.radiusKm / R_SUN_KM, 0.08);
    // Keep stars majestic yet clear of Mercury's orbit (Mercury perihelion ≈ 7.4 u at scale 24)
    const r = Math.min(3.8, Math.max(1.25, 2.35 * Math.pow(relSun, 0.28)));
    return sceneScale > 500 ? r * 1.15 : r * (visualScale === 'exaggerated' ? 1.0 : 0.72);
  }

  if (body.classification === 'planet' || body.classification === 'dwarf_planet') {
    const relEarth = Math.max(body.radiusKm / R_EARTH_KM, 0.08);
    const base = 0.72 * Math.pow(relEarth, 0.38);
    return Math.min(2.6, Math.max(0.28, base * boost));
  }

  if (body.classification === 'moon') {
    const relEarth = Math.max(body.radiusKm / R_EARTH_KM, 0.05);
    return Math.min(0.45, Math.max(0.16, 0.36 * Math.pow(relEarth, 0.35) * boost));
  }

  if (body.classification === 'comet') {
    return 0.22 * boost;
  }

  // Asteroid
  return Math.max(0.12, Math.min(0.42, 0.16 + Math.pow(body.radiusKm / 500, 0.3) * 0.14)) * boost;
}

/**
 * Create planar ring geometry with radial UV mapping (u = 0 inner edge, u = 1 outer edge).
 */
function createRadialRingGeometry(
  innerR: number,
  outerR: number,
  segments: number,
): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(innerR, outerR, segments, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const v3 = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i);
    const rad = v3.length();
    const u = (rad - innerR) / Math.max(outerR - innerR, 1e-5);
    uv.setXY(i, u, 0.5);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

/**
 * Manages Three.js representation of all physics bodies, plus moon visual clearance,
 * comet tails, selection indicator ring, and collision ejecta bursts.
 */
export class BodyRenderer {
  public readonly root = new THREE.Group();
  public readonly entries = new Map<string, BodyVisualEntry>();
  public readonly visualPositions = new Map<string, THREE.Vector3>();
  private selectionRing: THREE.Mesh;
  private ejectaBursts: EjectaBurst[] = [];
  private tmpVec = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpUp = new THREE.Vector3(0, 1, 0);
  private elapsedSec = 0;

  constructor() {
    const ringGeo = new THREE.RingGeometry(1.38, 1.48, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#7ab8ff',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.visible = false;
    this.root.add(this.selectionRing);
  }

  /** Sync visual entries list with current physics bodies. */
  syncBodies(
    bodies: CelestialBody[],
    sceneScale: number,
    visualScale: VisualScaleMode,
    quality: QualityConfig,
    gMultiplier: number,
  ): void {
    const activeIds = new Set(bodies.map((b) => b.id));

    // Remove meshes for deleted/merged bodies
    for (const [id, entry] of this.entries) {
      if (!activeIds.has(id)) {
        this.root.remove(entry.group);
        disposeObject3D(entry.group);
        this.entries.delete(id);
        this.visualPositions.delete(id);
      }
    }

    // Create or update visuals
    for (const body of bodies) {
      const styleKey = `${body.textureStyle}|${body.color}|${body.secondaryColor ?? ''}|${quality.preset}|${body.rings ? 'R' : '0'}`;
      let entry = this.entries.get(body.id);
      if (!entry || entry.lastStyleKey !== styleKey) {
        if (entry) {
          this.root.remove(entry.group);
          disposeObject3D(entry.group);
        }
        entry = this.createEntry(body, quality, styleKey);
        this.entries.set(body.id, entry);
        this.root.add(entry.group);
      }

      const vr = computeVisualRadius(body, sceneScale, visualScale, gMultiplier);
      entry.visualRadius = vr;
      if (entry.bhVisual) {
        entry.bhVisual.updateConfig(
          vr,
          body.blackHole ?? {
            usePseudoNewtonian: true,
            diskInnerRs: 2.2,
            diskOuterRs: 12.0,
            diskBrightness: 1.0,
            lensingStrength: 1.0,
            spinVisual: 0.6,
          },
        );
      } else {
        entry.coreMesh.scale.setScalar(vr);
        if (entry.cloudMesh) entry.cloudMesh.scale.setScalar(vr * 1.022);
        if (entry.atmoMesh) entry.atmoMesh.scale.setScalar(vr * 1.13);
        if (entry.ringMesh) entry.ringMesh.scale.setScalar(vr);
        if (entry.coronaMesh) entry.coronaMesh.scale.setScalar(vr * 2.35);
      }
    }
  }

  private createEntry(
    body: CelestialBody,
    quality: QualityConfig,
    styleKey: string,
  ): BodyVisualEntry {
    const group = new THREE.Group();
    group.userData = { bodyId: body.id };

    if (body.classification === 'black_hole') {
      const bhVisual = new BlackHoleVisual(
        quality.sphereSegments,
        body.blackHole ?? {
          usePseudoNewtonian: true,
          diskInnerRs: 2.2,
          diskOuterRs: 12.0,
          diskBrightness: 1.0,
          lensingStrength: 1.0,
          spinVisual: 0.6,
        },
      );
      bhVisual.horizonMesh.userData = { bodyId: body.id };
      group.add(bhVisual.group);
      return {
        bodyId: body.id,
        classification: body.classification,
        textureStyle: body.textureStyle,
        color: body.color,
        group,
        coreMesh: bhVisual.horizonMesh,
        bhVisual,
        visualRadius: 1,
        lastStyleKey: styleKey,
      };
    }

    const segs =
      body.classification === 'asteroid' || body.classification === 'comet'
        ? Math.max(12, Math.floor(quality.sphereSegments * 0.45))
        : quality.sphereSegments;
    const sphereGeo = new THREE.SphereGeometry(1, segs, Math.max(10, Math.floor(segs * 0.75)));

    let coreMesh: THREE.Mesh;
    let coronaMesh: THREE.Mesh | undefined;
    let starLight: THREE.PointLight | undefined;
    let cloudMesh: THREE.Mesh | undefined;
    let atmoMesh: THREE.Mesh | undefined;
    let ringMesh: THREE.Mesh | undefined;
    let cometTail: THREE.Mesh | undefined;

    if (body.classification === 'star') {
      const mat = createStarSurfaceMaterial(
        body.color,
        body.secondaryColor ?? '#d97236',
      );
      coreMesh = new THREE.Mesh(sphereGeo, mat);
      coreMesh.userData = { bodyId: body.id };
      group.add(coreMesh);

      const coronaMat = createStarCoronaMaterial(body.color);
      coronaMesh = new THREE.Mesh(sphereGeo.clone(), coronaMat);
      coronaMesh.raycast = () => {}; // non-pickable halo
      group.add(coronaMesh);

      starLight = new THREE.PointLight(
        new THREE.Color(body.color),
        Math.min(4.2, Math.max(1.8, 2.2 * Math.pow(body.luminositySolar ?? 1, 0.2))),
        0,
        0.001, // ultra-low decay so distant outer planets remain cleanly lit like an observatory view
      );
      group.add(starLight);
    } else {
      const texSet = getPlanetTextures(body.textureStyle, body.color, quality.textureSize);
      const isIcy = body.textureStyle === 'ice_world' || body.textureStyle === 'europa';
      const mat = new THREE.MeshStandardMaterial({
        map: texSet.map,
        bumpMap: texSet.bumpMap,
        bumpScale: body.textureStyle === 'jupiter' || body.textureStyle === 'saturn' ? 0.008 : 0.04,
        roughness: isIcy ? 0.42 : body.textureStyle === 'earth' ? 0.62 : 0.85,
        metalness: isIcy ? 0.08 : 0.02,
        emissive: texSet.emissiveMap ? new THREE.Color('#ff5514') : new THREE.Color('#000000'),
        emissiveMap: texSet.emissiveMap,
        emissiveIntensity: texSet.emissiveMap ? 1.2 : 0,
      });

      coreMesh = new THREE.Mesh(sphereGeo, mat);
      coreMesh.userData = { bodyId: body.id };
      if (body.axialTiltDeg) {
        coreMesh.rotation.z = (body.axialTiltDeg * Math.PI) / 180;
      }
      group.add(coreMesh);

      if (texSet.cloudsMap) {
        const cloudMat = new THREE.MeshStandardMaterial({
          map: texSet.cloudsMap,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          roughness: 0.9,
        });
        cloudMesh = new THREE.Mesh(sphereGeo.clone(), cloudMat);
        cloudMesh.raycast = () => {};
        group.add(cloudMesh);
      }

      if (body.atmosphereColor && (body.atmosphereOpacity ?? 0) > 0) {
        const atmoMat = createAtmosphereMaterial(body.atmosphereColor, body.atmosphereOpacity ?? 0.35);
        atmoMesh = new THREE.Mesh(sphereGeo.clone(), atmoMat);
        atmoMesh.raycast = () => {};
        group.add(atmoMesh);
      }

      if (body.rings) {
        const rGeo = createRadialRingGeometry(
          body.rings.innerRatio,
          body.rings.outerRatio,
          quality.ringSegments,
        );
        const rTex = getRingTexture(body.rings.color);
        const rMat = new THREE.MeshStandardMaterial({
          map: rTex,
          transparent: true,
          opacity: body.rings.opacity,
          side: THREE.DoubleSide,
          depthWrite: false,
          roughness: 0.9,
          metalness: 0,
        });
        ringMesh = new THREE.Mesh(rGeo, rMat);
        if (body.axialTiltDeg) {
          ringMesh.rotation.z = (body.axialTiltDeg * Math.PI) / 180;
        }
        ringMesh.raycast = () => {};
        group.add(ringMesh);
      }

      if (body.classification === 'comet') {
        // Tapered translucent ion/dust tail aligned anti-sunward every frame
        const tailGeo = new THREE.ConeGeometry(0.45, 7.2, 16, 1, true);
        tailGeo.translate(0, 3.6, 0);
        const tailMat = new THREE.MeshBasicMaterial({
          color: '#8ad9eb',
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
        cometTail = new THREE.Mesh(tailGeo, tailMat);
        cometTail.raycast = () => {};
        group.add(cometTail);
      }
    }

    return {
      bodyId: body.id,
      classification: body.classification,
      textureStyle: body.textureStyle,
      color: body.color,
      group,
      coreMesh,
      cloudMesh,
      atmoMesh,
      ringMesh,
      coronaMesh,
      starLight,
      cometTail,
      visualRadius: 1,
      lastStyleKey: styleKey,
    };
  }

  /**
   * Update world positions, visual moon clearances, star/BH shaders, axial rotations,
   * atmospheric light direction, comet tails, and collision debris bursts.
   */
  updateFrame(
    bodies: CelestialBody[],
    sceneScale: number,
    visualScale: VisualScaleMode,
    selectedId: string | null,
    realDtSec: number,
    camera: THREE.Camera,
  ): void {
    this.elapsedSec += realDtSec;

    // Locate primary luminous star for atmosphere rim & comet tail direction
    let primaryStarPos: THREE.Vector3 | null = null;
    for (const b of bodies) {
      if (b.classification === 'star') {
        primaryStarPos = new THREE.Vector3(
          b.position.x * sceneScale,
          b.position.y * sceneScale,
          b.position.z * sceneScale,
        );
        break;
      }
    }

    // Track moon indices per parent for clean visual ring clearance in non-true scale
    const moonSiblingCounts = new Map<string, number>();

    // First pass: position non-moons (or bodies without parent moons)
    for (const b of bodies) {
      const entry = this.entries.get(b.id);
      if (!entry) continue;

      if (b.classification === 'moon' && b.parentId && visualScale !== 'true' && sceneScale < 10000) {
        continue;
      }
      const pos = new THREE.Vector3(
        b.position.x * sceneScale,
        b.position.y * sceneScale,
        b.position.z * sceneScale,
      );
      entry.group.position.copy(pos);
      this.visualPositions.set(b.id, pos);
    }

    // Second pass: moons with smooth visual clearance outside enlarged parent planet spheres
    for (const b of bodies) {
      if (!(b.classification === 'moon' && b.parentId && visualScale !== 'true' && sceneScale < 10000)) {
        continue;
      }
      const entry = this.entries.get(b.id);
      const parentEntry = this.entries.get(b.parentId);
      const parentBody = bodies.find((p) => p.id === b.parentId);
      if (!entry || !parentEntry || !parentBody) {
        const fallback = new THREE.Vector3(
          b.position.x * sceneScale,
          b.position.y * sceneScale,
          b.position.z * sceneScale,
        );
        entry?.group.position.copy(fallback);
        this.visualPositions.set(b.id, fallback);
        continue;
      }

      const idx = moonSiblingCounts.get(b.parentId) ?? 0;
      moonSiblingCounts.set(b.parentId, idx + 1);

      const dx = (b.position.x - parentBody.position.x) * sceneScale;
      const dy = (b.position.y - parentBody.position.y) * sceneScale;
      const dz = (b.position.z - parentBody.position.z) * sceneScale;
      const rawDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const minClearance =
        parentEntry.visualRadius +
        entry.visualRadius +
        0.55 +
        idx * (entry.visualRadius * 2.6 + 0.52);

      let finalOffset: THREE.Vector3;
      if (rawDist < minClearance && rawDist > 1e-8) {
        finalOffset = new THREE.Vector3(
          (dx / rawDist) * minClearance,
          (dy / rawDist) * minClearance,
          (dz / rawDist) * minClearance,
        );
      } else {
        finalOffset = new THREE.Vector3(dx, dy, dz);
      }

      const pPos = this.visualPositions.get(b.parentId) ?? parentEntry.group.position;
      const moonPos = pPos.clone().add(finalOffset);
      entry.group.position.copy(moonPos);
      this.visualPositions.set(b.id, moonPos);
    }

    // Update shaders, spin, atmosphere sunlight vector, comet tail orientation
    for (const b of bodies) {
      const entry = this.entries.get(b.id);
      if (!entry) continue;

      if (entry.bhVisual) {
        entry.bhVisual.updateFrame(this.elapsedSec, camera);
        continue;
      }

      if (b.classification === 'star') {
        const sm = entry.coreMesh.material as THREE.ShaderMaterial;
        if (sm.uniforms?.uTime) sm.uniforms.uTime.value = this.elapsedSec;
      } else {
        const spinSpeed = b.rotationPeriodHr
          ? Math.sign(b.rotationPeriodHr) * Math.min(1.4, 18 / Math.abs(b.rotationPeriodHr))
          : 0.25;
        entry.coreMesh.rotation.y += realDtSec * spinSpeed * 0.25;
        if (entry.cloudMesh) entry.cloudMesh.rotation.y += realDtSec * (spinSpeed * 0.31 + 0.03);
        if (entry.atmoMesh && primaryStarPos) {
          const am = entry.atmoMesh.material as THREE.ShaderMaterial;
          if (am.uniforms?.uLightDir) {
            this.tmpDir.subVectors(primaryStarPos, entry.group.position).normalize();
            am.uniforms.uLightDir.value.copy(this.tmpDir);
          }
        }
        if (entry.cometTail && primaryStarPos) {
          // Point tail strictly away from the primary star
          this.tmpDir.subVectors(entry.group.position, primaryStarPos);
          const dist = Math.max(this.tmpDir.length(), 1e-4);
          this.tmpDir.divideScalar(dist);
          entry.cometTail.quaternion.setFromUnitVectors(this.tmpUp, this.tmpDir);
          // Scale comet tail stronger when closer to the Sun (sublimation activity approximation)
          const activity = Math.max(0.35, Math.min(2.6, (28 / Math.max(dist, 6))));
          entry.cometTail.scale.set(0.85, activity, 0.85);
        }
      }
    }

    // Update subtle selection indicator ring
    if (selectedId) {
      const selEntry = this.entries.get(selectedId);
      const selPos = this.visualPositions.get(selectedId);
      if (selEntry && selPos) {
        this.selectionRing.visible = true;
        this.selectionRing.position.copy(selPos);
        const pulse = 1.0 + Math.sin(this.elapsedSec * 3.0) * 0.04;
        const r = Math.max(selEntry.visualRadius * 1.15, 0.45) * pulse;
        this.selectionRing.scale.setScalar(r);
        this.selectionRing.quaternion.copy(camera.quaternion);
        this.selectionRing.rotateX(Math.PI / 2);
      } else {
        this.selectionRing.visible = false;
      }
    } else {
      this.selectionRing.visible = false;
    }

    // Animate collision ejecta bursts
    for (let i = this.ejectaBursts.length - 1; i >= 0; i--) {
      const burst = this.ejectaBursts[i];
      burst.age += realDtSec;
      const t = burst.age / burst.lifetime;
      if (t >= 1) {
        this.root.remove(burst.points);
        burst.points.geometry.dispose();
        (burst.points.material as THREE.Material).dispose();
        this.ejectaBursts.splice(i, 1);
        continue;
      }
      const posAttr = burst.points.geometry.attributes.position as THREE.BufferAttribute;
      for (let p = 0; p < posAttr.count; p++) {
        posAttr.setXYZ(
          p,
          posAttr.getX(p) + burst.velocities[p * 3] * realDtSec,
          posAttr.getY(p) + burst.velocities[p * 3 + 1] * realDtSec,
          posAttr.getZ(p) + burst.velocities[p * 3 + 2] * realDtSec,
        );
      }
      posAttr.needsUpdate = true;
      (burst.points.material as THREE.PointsMaterial).opacity = Math.pow(1 - t, 1.5);
    }
  }

  /** Spawn glowing debris ejecta burst at a collision site. */
  spawnCollisionBurst(ev: CollisionEvent, sceneScale: number): void {
    const count = ev.mode === 'merge' ? 160 : 60;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const origin = this.tmpVec.set(
      ev.position.x * sceneScale,
      ev.position.y * sceneScale,
      ev.position.z * sceneScale,
    );

    const cHot = new THREE.Color('#ffda9e');
    const cCool = new THREE.Color('#d95b2b');
    const tmpC = new THREE.Color();

    for (let i = 0; i < count; i++) {
      positions[i * 3] = origin.x;
      positions[i * 3 + 1] = origin.y;
      positions[i * 3 + 2] = origin.z;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = (2.5 + Math.random() * 14.0) * (ev.mode === 'merge' ? 1.2 : 0.65);
      velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      velocities[i * 3 + 1] = Math.cos(phi) * speed * 0.55;
      velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

      tmpC.copy(cCool).lerp(cHot, Math.random());
      colors[i * 3] = tmpC.r;
      colors[i * 3 + 1] = tmpC.g;
      colors[i * 3 + 2] = tmpC.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.75,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    this.root.add(points);
    this.ejectaBursts.push({ points, velocities, age: 0, lifetime: 3.2 });
  }

  getPickableMeshes(): THREE.Object3D[] {
    const arr: THREE.Object3D[] = [];
    for (const e of this.entries.values()) {
      arr.push(e.coreMesh);
    }
    return arr;
  }

  getVisualPosition(id: string): THREE.Vector3 | null {
    return this.visualPositions.get(id) ?? null;
  }

  getVisualRadius(id: string): number {
    return this.entries.get(id)?.visualRadius ?? 1;
  }

  dispose(): void {
    for (const entry of this.entries.values()) {
      this.root.remove(entry.group);
      disposeObject3D(entry.group);
    }
    this.entries.clear();
    this.visualPositions.clear();
    for (const burst of this.ejectaBursts) {
      this.root.remove(burst.points);
      burst.points.geometry.dispose();
      (burst.points.material as THREE.Material).dispose();
    }
    this.ejectaBursts = [];
  }
}
