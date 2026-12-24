import * as THREE from 'three';
import { AU_DAY_TO_KM_S, G_AU } from '../core/constants.ts';
import type { CelestialBody, VisualizationFlags } from '../core/types.ts';
import { vecDist, vecMag } from '../core/utils.ts';
import { evaluatePotentialAtPoint } from '../physics/gravity.ts';
import { sampleOsculatingOrbit } from '../physics/orbitalElements.ts';
import type { QualityConfig } from './quality.ts';
import { createPotentialGridMaterial } from './shaders/gridFieldShader.ts';

/**
 * Manages independently toggleable scientific visualization overlays:
 * - Gravitational potential-well wireframe surface
 * - Velocity vectors (emerald arrows)
 * - Acceleration vectors (amber arrows)
 * - Orbital trails (recent N-body trajectory history)
 * - Osculating Keplerian orbital paths
 * - Reference axes (ecliptic XYZ + radial scale rings)
 * - Object-to-object distance measurement caliper
 */
export class ScientificVisualizers {
  public readonly root = new THREE.Group();

  private potentialMesh: THREE.Mesh;
  private potentialMat: THREE.ShaderMaterial;
  private potentialDivisions = 52;
  private potentialExtent = 180;

  private axesGroup = new THREE.Group();
  private trailLines = new Map<string, THREE.Line>();
  private orbitLines = new Map<string, THREE.Line>();
  private velocityArrows = new Map<string, THREE.ArrowHelper>();
  private accelArrows = new Map<string, THREE.ArrowHelper>();

  private caliperLine: THREE.Line;
  private caliperEndpoints: THREE.Points;
  public caliperMidpointScreen: { x: number; y: number; text: string; visible: boolean } = {
    x: 0,
    y: 0,
    text: '',
    visible: false,
  };

  private trailsGroup = new THREE.Group();
  private orbitsGroup = new THREE.Group();
  private velGroup = new THREE.Group();
  private accGroup = new THREE.Group();

  private lastOrbitRefresh = 0;

  constructor(quality: QualityConfig) {
    this.potentialDivisions = quality.potentialGridDivisions;
    this.potentialMat = createPotentialGridMaterial();
    this.potentialMesh = this.buildPotentialGrid(this.potentialDivisions, this.potentialExtent);
    this.potentialMesh.visible = false;
    this.root.add(this.potentialMesh);

    this.buildReferenceAxes();
    this.axesGroup.visible = false;
    this.root.add(this.axesGroup);

    this.root.add(this.trailsGroup);
    this.root.add(this.orbitsGroup);
    this.root.add(this.velGroup);
    this.root.add(this.accGroup);

    // Distance measurement caliper
    const calGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const calMat = new THREE.LineBasicMaterial({
      color: '#7ab8ff',
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    this.caliperLine = new THREE.Line(calGeo, calMat);
    this.caliperLine.visible = false;
    this.root.add(this.caliperLine);

    const endGeo = new THREE.BufferGeometry();
    endGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const endMat = new THREE.PointsMaterial({
      color: '#b7d8ff',
      size: 5,
      sizeAttenuation: false,
      depthTest: false,
    });
    this.caliperEndpoints = new THREE.Points(endGeo, endMat);
    this.caliperEndpoints.visible = false;
    this.root.add(this.caliperEndpoints);
  }

  private buildPotentialGrid(divisions: number, extent: number): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(extent * 2, extent * 2, divisions, divisions);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const edge = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const nx = pos.getX(i) / extent;
      const nz = pos.getZ(i) / extent;
      edge[i] = Math.max(0, Math.min(1, (Math.sqrt(nx * nx + nz * nz) - 0.72) / 0.28));
    }
    geo.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
    const mesh = new THREE.Mesh(geo, this.potentialMat);
    mesh.position.y = -4;
    mesh.raycast = () => {};
    return mesh;
  }

  private buildReferenceAxes(): void {
    this.axesGroup.clear();
    const axisLen = 220;
    const makeLine = (a: THREE.Vector3, b: THREE.Vector3, color: string, opacity = 0.42) => {
      const g = new THREE.BufferGeometry().setFromPoints([a, b]);
      return new THREE.Line(
        g,
        new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
      );
    };
    this.axesGroup.add(makeLine(new THREE.Vector3(-axisLen, 0, 0), new THREE.Vector3(axisLen, 0, 0), '#d97268'));
    this.axesGroup.add(makeLine(new THREE.Vector3(0, -axisLen * 0.4, 0), new THREE.Vector3(0, axisLen * 0.4, 0), '#6ac28e'));
    this.axesGroup.add(makeLine(new THREE.Vector3(0, 0, -axisLen), new THREE.Vector3(0, 0, axisLen), '#6fa6e8'));

    // Subtle polar reference rings
    for (const r of [24, 60, 120, 200]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      this.axesGroup.add(
        new THREE.Line(
          g,
          new THREE.LineBasicMaterial({ color: '#456180', transparent: true, opacity: 0.24 }),
        ),
      );
    }
  }

  setQuality(quality: QualityConfig): void {
    if (quality.potentialGridDivisions !== this.potentialDivisions) {
      this.potentialDivisions = quality.potentialGridDivisions;
      this.root.remove(this.potentialMesh);
      this.potentialMesh.geometry.dispose();
      this.potentialMesh = this.buildPotentialGrid(this.potentialDivisions, this.potentialExtent);
      this.root.add(this.potentialMesh);
    }
  }

  resetDynamicOverlays(): void {
    for (const l of this.trailLines.values()) {
      this.trailsGroup.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    this.trailLines.clear();

    for (const l of this.orbitLines.values()) {
      this.orbitsGroup.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    this.orbitLines.clear();

    for (const a of this.velocityArrows.values()) {
      this.velGroup.remove(a);
    }
    this.velocityArrows.clear();

    for (const a of this.accelArrows.values()) {
      this.accGroup.remove(a);
    }
    this.accelArrows.clear();

    this.lastOrbitRefresh = 0;
  }

  update(
    bodies: CelestialBody[],
    visualPositions: Map<string, THREE.Vector3>,
    flags: VisualizationFlags,
    sceneScale: number,
    gMultiplier: number,
    softeningAu: number,
    selectedId: string | null,
    referenceId: string | null,
    camera: THREE.Camera,
    viewportW: number,
    viewportH: number,
    nowMs: number,
  ): void {
    this.axesGroup.visible = flags.referenceAxes;
    this.trailsGroup.visible = flags.orbitalTrails;
    this.orbitsGroup.visible = flags.orbitalPaths;
    this.velGroup.visible = flags.velocityVectors;
    this.accGroup.visible = flags.accelerationVectors;
    this.potentialMesh.visible = flags.gravityField;

    const activeIds = new Set(bodies.map((b) => b.id));
    this.pruneMap(this.trailLines, this.trailsGroup, activeIds);
    this.pruneMap(this.orbitLines, this.orbitsGroup, activeIds);
    this.pruneArrows(this.velocityArrows, this.velGroup, activeIds);
    this.pruneArrows(this.accelArrows, this.accGroup, activeIds);

    // 1. Orbital Trails (from actual physics trail buffer)
    if (flags.orbitalTrails) {
      for (const b of bodies) {
        if (b.trail.length < 2) continue;
        let line = this.trailLines.get(b.id);
        const col = new THREE.Color(b.color);
        if (!line) {
          const geo = new THREE.BufferGeometry();
          const mat = new THREE.LineBasicMaterial({
            color: col,
            transparent: true,
            opacity: b.classification === 'star' ? 0.55 : b.classification === 'moon' ? 0.35 : 0.48,
          });
          line = new THREE.Line(geo, mat);
          line.raycast = () => {};
          this.trailLines.set(b.id, line);
          this.trailsGroup.add(line);
        }

        const len = b.trail.length;
        const arr = new Float32Array(len * 3);
        // Apply visual moon offset shift smoothly so trail tracks the visible moon position
        const curVis = visualPositions.get(b.id);
        const shiftX = curVis ? curVis.x - b.position.x * sceneScale : 0;
        const shiftY = curVis ? curVis.y - b.position.y * sceneScale : 0;
        const shiftZ = curVis ? curVis.z - b.position.z * sceneScale : 0;

        for (let i = 0; i < len; i++) {
          const pt = b.trail[i];
          arr[i * 3] = pt.x * sceneScale + (b.classification === 'moon' ? shiftX : 0);
          arr[i * 3 + 1] = pt.y * sceneScale + (b.classification === 'moon' ? shiftY : 0);
          arr[i * 3 + 2] = pt.z * sceneScale + (b.classification === 'moon' ? shiftZ : 0);
        }
        line.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        line.geometry.computeBoundingSphere();
      }
    }

    // 2. Osculating Keplerian orbital paths (throttled ~10 Hz for smooth efficiency)
    if (flags.orbitalPaths && nowMs - this.lastOrbitRefresh > 95) {
      this.lastOrbitRefresh = nowMs;
      const defaultRef =
        bodies.find((b) => b.id === referenceId) ??
        bodies.find((b) => b.classification === 'black_hole') ??
        bodies.find((b) => b.classification === 'star');

      for (const b of bodies) {
        const ref = b.parentId
          ? bodies.find((p) => p.id === b.parentId) ?? defaultRef
          : defaultRef;
        if (!ref || ref.id === b.id || b.classification === 'black_hole') {
          const existing = this.orbitLines.get(b.id);
          if (existing) existing.visible = false;
          continue;
        }
        // Only draw clean reference ellipses around heavier parent or selected body
        if (b.mass > ref.mass * 0.5 && selectedId !== b.id) {
          const existing = this.orbitLines.get(b.id);
          if (existing) existing.visible = false;
          continue;
        }

        const ptsAu = sampleOsculatingOrbit(b, ref, 128, gMultiplier);
        if (ptsAu.length < 3) continue;

        let line = this.orbitLines.get(b.id);
        const isSelected = b.id === selectedId;
        if (!line) {
          const geo = new THREE.BufferGeometry();
          const mat = new THREE.LineBasicMaterial({
            color: isSelected ? '#92c5ff' : b.color,
            transparent: true,
            opacity: isSelected ? 0.62 : 0.22,
          });
          line = new THREE.Line(geo, mat);
          line.raycast = () => {};
          this.orbitLines.set(b.id, line);
          this.orbitsGroup.add(line);
        } else {
          line.visible = true;
          const mat = line.material as THREE.LineBasicMaterial;
          mat.color.set(isSelected ? '#92c5ff' : b.color);
          mat.opacity = isSelected ? 0.62 : b.classification === 'moon' ? 0.14 : 0.22;
        }

        // For visually offset moons, scale ellipse radially around parent visual position
        const arr = new Float32Array(ptsAu.length * 3);
        const pVis = visualPositions.get(ref.id);
        const bVis = visualPositions.get(b.id);
        let moonRatio = 1;
        if (b.classification === 'moon' && pVis && bVis) {
          const physDist = Math.max(vecDist(b.position, ref.position) * sceneScale, 1e-6);
          const visDist = pVis.distanceTo(bVis);
          moonRatio = visDist / physDist;
        }

        for (let i = 0; i < ptsAu.length; i++) {
          const pt = ptsAu[i];
          if (b.classification === 'moon' && pVis && moonRatio > 1.05) {
            arr[i * 3] = pVis.x + (pt.x - ref.position.x) * sceneScale * moonRatio;
            arr[i * 3 + 1] = pVis.y + (pt.y - ref.position.y) * sceneScale * moonRatio;
            arr[i * 3 + 2] = pVis.z + (pt.z - ref.position.z) * sceneScale * moonRatio;
          } else {
            arr[i * 3] = pt.x * sceneScale;
            arr[i * 3 + 1] = pt.y * sceneScale;
            arr[i * 3 + 2] = pt.z * sceneScale;
          }
        }
        line.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        line.geometry.computeBoundingSphere();
      }
    }

    // 3. Velocity vectors (emerald arrows)
    if (flags.velocityVectors) {
      let maxV = 1e-6;
      for (const b of bodies) maxV = Math.max(maxV, vecMag(b.velocity));
      for (const b of bodies) {
        const pos = visualPositions.get(b.id);
        if (!pos) continue;
        const speed = vecMag(b.velocity);
        if (speed < 1e-9) continue;
        const dir = new THREE.Vector3(b.velocity.x, b.velocity.y, b.velocity.z).normalize();
        const len = Math.max(1.8, Math.min(20, (speed / maxV) * 16));
        let arrow = this.velocityArrows.get(b.id);
        if (!arrow) {
          arrow = new THREE.ArrowHelper(dir, pos, len, 0x4cb8a3, Math.min(len * 0.25, 1.8), Math.min(len * 0.14, 0.9));
          this.velocityArrows.set(b.id, arrow);
          this.velGroup.add(arrow);
        } else {
          arrow.position.copy(pos);
          arrow.setDirection(dir);
          arrow.setLength(len, Math.min(len * 0.25, 1.8), Math.min(len * 0.14, 0.9));
        }
      }
    }

    // 4. Acceleration vectors (amber arrows)
    if (flags.accelerationVectors) {
      let maxA = 1e-12;
      for (const b of bodies) maxA = Math.max(maxA, vecMag(b.acceleration));
      for (const b of bodies) {
        const pos = visualPositions.get(b.id);
        if (!pos) continue;
        const acc = vecMag(b.acceleration);
        if (acc < 1e-14) continue;
        const dir = new THREE.Vector3(b.acceleration.x, b.acceleration.y, b.acceleration.z).normalize();
        // Logarithmic compression keeps both weak outer and strong inner pulls legible
        const len = Math.max(1.8, Math.min(18, (Math.log10(1 + (acc / maxA) * 50) / Math.log10(51)) * 15));
        let arrow = this.accelArrows.get(b.id);
        if (!arrow) {
          arrow = new THREE.ArrowHelper(dir, pos, len, 0xe0a458, Math.min(len * 0.25, 1.8), Math.min(len * 0.14, 0.9));
          this.accelArrows.set(b.id, arrow);
          this.accGroup.add(arrow);
        } else {
          arrow.position.copy(pos);
          arrow.setDirection(dir);
          arrow.setLength(len, Math.min(len * 0.25, 1.8), Math.min(len * 0.14, 0.9));
        }
      }
    }

    // 5. Gravitational Potential Well deformed wireframe mesh
    if (flags.gravityField) {
      const posAttr = this.potentialMesh.geometry.attributes.position as THREE.BufferAttribute;
      const gEff = G_AU * gMultiplier;
      let maxDepth = 1.0;
      const totalM = Math.max(bodies.reduce((s, b) => s + b.mass, 0), 1e-9);
      const scaleNorm = 1 / Math.max(gEff * totalM * 0.08, 1e-12);
      const gridHalfExtentAu = this.potentialExtent / Math.max(sceneScale, 1e-4);
      const soft = Math.max(softeningAu, gridHalfExtentAu * 0.045);

      for (let i = 0; i < posAttr.count; i++) {
        const xAu = posAttr.getX(i) / sceneScale;
        const zAu = posAttr.getZ(i) / sceneScale;
        const phi = evaluatePotentialAtPoint(bodies, xAu, 0, zAu, gEff, soft);
        const depth = Math.min(34, Math.log1p(Math.abs(phi) * scaleNorm) * 6.8);
        posAttr.setY(i, -depth);
        if (depth > maxDepth) maxDepth = depth;
      }
      posAttr.needsUpdate = true;
      this.potentialMat.uniforms.uMaxDepth.value = maxDepth;
    }

    // 6. Object-to-object Distance Measurement Caliper
    if (flags.distanceCaliper && selectedId && referenceId && selectedId !== referenceId) {
      const a = bodies.find((b) => b.id === selectedId);
      const b = bodies.find((b) => b.id === referenceId);
      const pa = visualPositions.get(selectedId);
      const pb = visualPositions.get(referenceId);
      if (a && b && pa && pb) {
        this.caliperLine.visible = true;
        this.caliperEndpoints.visible = true;
        const lp = this.caliperLine.geometry.attributes.position as THREE.BufferAttribute;
        lp.setXYZ(0, pa.x, pa.y, pa.z);
        lp.setXYZ(1, pb.x, pb.y, pb.z);
        lp.needsUpdate = true;

        const ep = this.caliperEndpoints.geometry.attributes.position as THREE.BufferAttribute;
        ep.setXYZ(0, pa.x, pa.y, pa.z);
        ep.setXYZ(1, pb.x, pb.y, pb.z);
        ep.needsUpdate = true;

        const mid = new THREE.Vector3().addVectors(pa, pb).multiplyScalar(0.5);
        mid.project(camera);
        const distAu = vecDist(a.position, b.position);
        const relVelKmS =
          Math.sqrt(
            (a.velocity.x - b.velocity.x) ** 2 +
              (a.velocity.y - b.velocity.y) ** 2 +
              (a.velocity.z - b.velocity.z) ** 2,
          ) * AU_DAY_TO_KM_S;
        const visible = mid.z < 1 && mid.z > -1;
        this.caliperMidpointScreen = {
          x: (mid.x * 0.5 + 0.5) * viewportW,
          y: (-mid.y * 0.5 + 0.5) * viewportH,
          text: `${distAu < 0.01 ? `${(distAu * 1.496e8).toFixed(0)} km` : `${distAu.toFixed(3)} AU`} • Δv ${relVelKmS.toFixed(2)} km/s`,
          visible,
        };
      } else {
        this.hideCaliper();
      }
    } else {
      this.hideCaliper();
    }
  }

  private hideCaliper(): void {
    this.caliperLine.visible = false;
    this.caliperEndpoints.visible = false;
    this.caliperMidpointScreen.visible = false;
  }

  private pruneMap(
    map: Map<string, THREE.Line>,
    group: THREE.Group,
    activeIds: Set<string>,
  ): void {
    for (const [id, line] of map) {
      if (!activeIds.has(id)) {
        group.remove(line);
        line.geometry.dispose();
        (line.material as THREE.Material).dispose();
        map.delete(id);
      }
    }
  }

  private pruneArrows(
    map: Map<string, THREE.ArrowHelper>,
    group: THREE.Group,
    activeIds: Set<string>,
  ): void {
    for (const [id, arrow] of map) {
      if (!activeIds.has(id)) {
        group.remove(arrow);
        map.delete(id);
      }
    }
  }

  dispose(): void {
    this.resetDynamicOverlays();
    this.potentialMesh.geometry.dispose();
    this.potentialMat.dispose();
    this.caliperLine.geometry.dispose();
    (this.caliperLine.material as THREE.Material).dispose();
    this.caliperEndpoints.geometry.dispose();
    (this.caliperEndpoints.material as THREE.Material).dispose();
  }
}
