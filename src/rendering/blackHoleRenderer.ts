import * as THREE from 'three';
import type { BlackHoleConfig } from '../core/types.ts';
import {
  createAccretionDiskMaterial,
  createLensingHaloMaterial,
} from './shaders/blackHoleShader.ts';

/**
 * Dedicated Black Hole visual subsystem.
 * Clearly documented real-time approximations:
 * - Pure black Event Horizon shadow sphere (r_s)
 * - Tilted differential Keplerian accretion disk with approximated Doppler beaming
 * - Billboarded Photon Ring & Einstein Lensing halo shell
 * - Subtle dashed ISCO (3 r_s) gravitational influence reference ring
 */
export class BlackHoleVisual {
  public readonly group = new THREE.Group();
  public readonly horizonMesh: THREE.Mesh;
  private diskMesh: THREE.Mesh;
  private diskMat: THREE.ShaderMaterial;
  private lensingMesh: THREE.Mesh;
  private lensingMat: THREE.ShaderMaterial;
  private iscoRing: THREE.LineLoop;
  private currentRadius = 1.5;
  private config: BlackHoleConfig;

  constructor(segments: number, config: BlackHoleConfig) {
    this.config = { ...config };

    // Event horizon pure black absorber sphere
    const sphereGeo = new THREE.SphereGeometry(1, segments, Math.max(16, Math.floor(segments * 0.75)));
    const horizonMat = new THREE.MeshBasicMaterial({ color: '#000000' });
    this.horizonMesh = new THREE.Mesh(sphereGeo, horizonMat);
    this.group.add(this.horizonMesh);

    // Accretion disk plane tilted slightly for sculptural legibility
    const diskGeo = new THREE.PlaneGeometry(2, 2, 1, 1);
    diskGeo.rotateX(-Math.PI / 2);
    this.diskMat = createAccretionDiskMaterial();
    this.diskMesh = new THREE.Mesh(diskGeo, this.diskMat);
    this.diskMesh.rotation.z = 0.16;
    this.diskMesh.rotation.x = 0.08;
    this.diskMesh.raycast = () => {};
    this.group.add(this.diskMesh);

    // Billboarded gravitational lensing halo & photon ring
    const lensGeo = new THREE.PlaneGeometry(2, 2);
    this.lensingMat = createLensingHaloMaterial();
    this.lensingMesh = new THREE.Mesh(lensGeo, this.lensingMat);
    this.lensingMesh.raycast = () => {};
    this.group.add(this.lensingMesh);

    // ISCO reference indicator ring (3 * r_s visual guide)
    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
    }
    const iscoGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const iscoMat = new THREE.LineBasicMaterial({
      color: '#e08d47',
      transparent: true,
      opacity: 0.38,
    });
    this.iscoRing = new THREE.LineLoop(iscoGeo, iscoMat);
    this.iscoRing.raycast = () => {};
    this.group.add(this.iscoRing);

    this.updateConfig(1.5, config);
  }

  updateConfig(visualRadius: number, config: BlackHoleConfig): void {
    this.config = { ...config };
    this.currentRadius = Math.max(0.6, visualRadius);
    this.horizonMesh.scale.setScalar(this.currentRadius);

    const diskOuterUnits = this.currentRadius * Math.max(3.5, Math.min(18, config.diskOuterRs * 0.65));
    const innerRatio = Math.max(0.14, Math.min(0.45, (this.currentRadius * 1.15) / diskOuterUnits));

    this.diskMesh.scale.setScalar(diskOuterUnits);
    this.diskMat.uniforms.uInnerRatio.value = innerRatio;
    this.diskMat.uniforms.uBrightness.value = config.diskBrightness;
    this.diskMat.uniforms.uSpin.value = config.spinVisual;

    // Photon ring fits right around r = 0.285 of lensing quad -> quad half-extent = visualRadius / 0.28
    const lensHalfExtent = this.currentRadius * 3.7;
    this.lensingMesh.scale.setScalar(lensHalfExtent);
    this.lensingMat.uniforms.uStrength.value = config.lensingStrength;

    this.iscoRing.scale.setScalar(this.currentRadius * 3.0);
  }

  updateFrame(elapsedSec: number, camera: THREE.Camera): void {
    this.diskMat.uniforms.uTime.value = elapsedSec;
    this.lensingMat.uniforms.uTime.value = elapsedSec;
    this.lensingMesh.quaternion.copy(camera.quaternion);
    this.iscoRing.visible = this.config.lensingStrength > 0.05;
  }
}
