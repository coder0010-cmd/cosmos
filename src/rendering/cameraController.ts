import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraMode, Vec3 } from '../core/types.ts';

/**
 * Dual-mode camera controller:
 * - Orbit mode: smooth damped OrbitControls with active object tracking & smooth fly-to transitions.
 * - Free mode: WASD/QE free-flight navigation with mouse-drag look.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;
  public mode: CameraMode = 'orbit';
  public trackingId: string | null = null;

  private domElement: HTMLElement;
  private keysPressed = new Set<string>();
  private lastTrackedPos = new THREE.Vector3();
  private hasLastTracked = false;

  // Smooth fly-to transition state
  private transitionActive = false;
  private transitionStart = 0;
  private transitionDurationMs = 750;
  private fromPos = new THREE.Vector3();
  private toPos = new THREE.Vector3();
  private fromTarget = new THREE.Vector3();
  private toTarget = new THREE.Vector3();

  // Free camera drag-look state
  private isFreeDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private yaw = 0;
  private pitch = 0;
  private virtualMove = { forward: 0, right: 0, up: 0 };

  private defaultPos = new THREE.Vector3(38, 42, 120);
  private defaultTarget = new THREE.Vector3(0, 0, 0);

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.domElement.style.touchAction = 'none';

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.65;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.85;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 5500;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Cancel active fly-to transition on manual user orbit interaction
    this.controls.addEventListener('start', () => {
      this.transitionActive = false;
    });

    this.bindEvents();
  }

  public setVirtualMove(forward: number, right: number, up: number): void {
    this.virtualMove.forward = forward;
    this.virtualMove.right = right;
    this.virtualMove.up = up;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    this.keysPressed.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysPressed.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.mode !== 'free' || e.button !== 0) return;
    this.isFreeDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.yaw = euler.y;
    this.pitch = euler.x;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.mode !== 'free' || !this.isFreeDragging) return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.yaw -= dx * 0.0038;
    this.pitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, this.pitch - dy * 0.0038));
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  };

  private onMouseUp = (): void => {
    this.isFreeDragging = false;
  };

  private onTouchStart = (e: TouchEvent): void => {
    if (this.mode !== 'free' || e.touches.length !== 1) return;
    this.isFreeDragging = true;
    this.lastMouseX = e.touches[0].clientX;
    this.lastMouseY = e.touches[0].clientY;
    const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.yaw = euler.y;
    this.pitch = euler.x;
  };

  private onTouchMove = (e: TouchEvent): void => {
    if (this.mode !== 'free' || !this.isFreeDragging || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - this.lastMouseX;
    const dy = e.touches[0].clientY - this.lastMouseY;
    this.lastMouseX = e.touches[0].clientX;
    this.lastMouseY = e.touches[0].clientY;
    this.yaw -= dx * 0.0046;
    this.pitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, this.pitch - dy * 0.0046));
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  };

  private onTouchEnd = (): void => {
    this.isFreeDragging = false;
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.domElement.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.domElement.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.domElement.addEventListener('touchmove', this.onTouchMove, { passive: true });
    window.addEventListener('touchend', this.onTouchEnd);
    window.addEventListener('touchcancel', this.onTouchEnd);
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.controls.enabled = mode === 'orbit';
    this.transitionActive = false;
    if (mode === 'orbit') {
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.controls.target.copy(this.camera.position).addScaledVector(forward, 45);
      this.controls.update();
    } else {
      const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.yaw = euler.y;
      this.pitch = euler.x;
    }
  }

  setDefaultView(pos: Vec3, target: Vec3, immediate = true): void {
    this.defaultPos.set(pos.x, pos.y, pos.z);
    this.defaultTarget.set(target.x, target.y, target.z);
    this.trackingId = null;
    this.hasLastTracked = false;
    if (immediate) {
      this.transitionActive = false;
      this.camera.position.copy(this.defaultPos);
      this.controls.target.copy(this.defaultTarget);
      this.controls.update();
    } else {
      this.flyTo(this.defaultPos, this.defaultTarget, 700);
    }
  }

  resetView(): void {
    this.trackingId = null;
    this.hasLastTracked = false;
    if (this.mode === 'free') {
      this.setMode('orbit');
    }
    this.flyTo(this.defaultPos, this.defaultTarget, 700);
  }

  focusOnObject(
    bodyId: string,
    worldPos: THREE.Vector3,
    visualRadius: number,
    track = true,
  ): void {
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    if (dir.lengthSq() < 1e-4) dir.set(0.4, 0.45, 0.85);
    dir.normalize();
    const viewDist = Math.max(visualRadius * 5.2, 6.5);
    const desiredCam = worldPos.clone().addScaledVector(dir, viewDist);
    // Keep camera slightly elevated above ecliptic plane for pleasant composition
    if (Math.abs(desiredCam.y - worldPos.y) < viewDist * 0.2) {
      desiredCam.y = worldPos.y + viewDist * 0.34;
    }
    this.trackingId = track ? bodyId : null;
    this.lastTrackedPos.copy(worldPos);
    this.hasLastTracked = track;
    this.flyTo(desiredCam, worldPos, 780);
  }

  zoomBy(factor: number): void {
    const offset = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const newLen = Math.max(
      this.controls.minDistance,
      Math.min(this.controls.maxDistance, offset.length() * factor),
    );
    offset.setLength(newLen);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  private flyTo(pos: THREE.Vector3, target: THREE.Vector3, durationMs = 750): void {
    this.transitionActive = true;
    this.transitionStart = performance.now();
    this.transitionDurationMs = durationMs;
    this.fromPos.copy(this.camera.position);
    this.toPos.copy(pos);
    this.fromTarget.copy(this.controls.target);
    this.toTarget.copy(target);
  }

  update(
    realDtSec: number,
    getBodyPos: (id: string) => THREE.Vector3 | null,
  ): void {
    // Handle smooth cubic ease-out camera transition
    if (this.transitionActive) {
      const now = performance.now();
      const tRaw = (now - this.transitionStart) / this.transitionDurationMs;
      const t = Math.min(1, Math.max(0, tRaw));
      const ease = 1 - Math.pow(1 - t, 3);

      // Update tracking target live while flying so moving planets aren't missed!
      if (this.trackingId) {
        const curPos = getBodyPos(this.trackingId);
        if (curPos && this.hasLastTracked) {
          const delta = curPos.clone().sub(this.lastTrackedPos);
          this.toPos.add(delta);
          this.toTarget.add(delta);
          this.lastTrackedPos.copy(curPos);
        }
      }

      this.camera.position.lerpVectors(this.fromPos, this.toPos, ease);
      this.controls.target.lerpVectors(this.fromTarget, this.toTarget, ease);
      this.controls.update();
      if (t >= 1) this.transitionActive = false;
      return;
    }

    if (this.mode === 'free') {
      const speed = (this.keysPressed.has('ShiftLeft') || this.keysPressed.has('ShiftRight') ? 160 : 52) * realDtSec;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const up = new THREE.Vector3(0, 1, 0);
      if (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp')) {
        this.camera.position.addScaledVector(forward, speed);
      }
      if (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown')) {
        this.camera.position.addScaledVector(forward, -speed);
      }
      if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) {
        this.camera.position.addScaledVector(right, speed);
      }
      if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) {
        this.camera.position.addScaledVector(right, -speed);
      }
      if (this.keysPressed.has('KeyE') || this.keysPressed.has('Space')) {
        this.camera.position.addScaledVector(up, speed);
      }
      if (this.keysPressed.has('KeyQ')) {
        this.camera.position.addScaledVector(up, -speed);
      }
      if (this.virtualMove.forward !== 0) {
        this.camera.position.addScaledVector(forward, speed * this.virtualMove.forward);
      }
      if (this.virtualMove.right !== 0) {
        this.camera.position.addScaledVector(right, speed * this.virtualMove.right);
      }
      if (this.virtualMove.up !== 0) {
        this.camera.position.addScaledVector(up, speed * this.virtualMove.up);
      }
      return;
    }

    // Orbit mode object tracking follows frame-by-frame motion delta cleanly
    if (this.trackingId) {
      const curPos = getBodyPos(this.trackingId);
      if (curPos) {
        if (this.hasLastTracked) {
          const dx = curPos.x - this.lastTrackedPos.x;
          const dy = curPos.y - this.lastTrackedPos.y;
          const dz = curPos.z - this.lastTrackedPos.z;
          this.camera.position.x += dx;
          this.camera.position.y += dy;
          this.camera.position.z += dz;
          this.controls.target.x += dx;
          this.controls.target.y += dy;
          this.controls.target.z += dz;
        }
        this.lastTrackedPos.copy(curPos);
        this.hasLastTracked = true;
      } else {
        this.trackingId = null;
        this.hasLastTracked = false;
      }
    }

    this.controls.update();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.domElement.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.domElement.removeEventListener('touchstart', this.onTouchStart);
    this.domElement.removeEventListener('touchmove', this.onTouchMove);
    window.removeEventListener('touchend', this.onTouchEnd);
    window.removeEventListener('touchcancel', this.onTouchEnd);
    this.controls.dispose();
  }
}
