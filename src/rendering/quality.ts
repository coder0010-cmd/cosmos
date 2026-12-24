import type { QualityPreset } from '../core/types.ts';

export interface QualityConfig {
  preset: QualityPreset;
  pixelRatioMax: number;
  sphereSegments: number;
  textureSize: number;
  starfieldCount: number;
  nebulaCount: number;
  asteroidMultiplier: number;
  swarmMultiplier: number;
  maxTrailSegments: number;
  antialias: boolean;
  ringSegments: number;
  potentialGridDivisions: number;
  shadowsEnabled: boolean;
}

export const QUALITY_PRESETS: Record<QualityPreset, QualityConfig> = {
  low: {
    preset: 'low',
    pixelRatioMax: 1.0,
    sphereSegments: 24,
    textureSize: 256,
    starfieldCount: 2200,
    nebulaCount: 4,
    asteroidMultiplier: 0.35,
    swarmMultiplier: 0.35,
    maxTrailSegments: 120,
    antialias: false,
    ringSegments: 48,
    potentialGridDivisions: 34,
    shadowsEnabled: false,
  },
  balanced: {
    preset: 'balanced',
    pixelRatioMax: 1.5,
    sphereSegments: 40,
    textureSize: 512,
    starfieldCount: 5000,
    nebulaCount: 8,
    asteroidMultiplier: 0.75,
    swarmMultiplier: 0.7,
    maxTrailSegments: 260,
    antialias: true,
    ringSegments: 72,
    potentialGridDivisions: 52,
    shadowsEnabled: false,
  },
  high: {
    preset: 'high',
    pixelRatioMax: 2.0,
    sphereSegments: 64,
    textureSize: 1024,
    starfieldCount: 9500,
    nebulaCount: 14,
    asteroidMultiplier: 1.0,
    swarmMultiplier: 1.0,
    maxTrailSegments: 420,
    antialias: true,
    ringSegments: 112,
    potentialGridDivisions: 72,
    shadowsEnabled: false,
  },
};

/**
 * Lightweight adaptive FPS monitor to gracefully advise or step down quality on constrained GPUs.
 */
export class AdaptiveQualityMonitor {
  private frameTimes: number[] = [];
  private lastWarningMs = 0;
  public currentFps = 60;
  public lowFpsDetected = false;

  recordFrame(deltaSec: number): boolean {
    if (deltaSec <= 0 || deltaSec > 1) return false;
    this.frameTimes.push(deltaSec);
    if (this.frameTimes.length > 45) this.frameTimes.shift();

    const sum = this.frameTimes.reduce((a, b) => a + b, 0);
    this.currentFps = this.frameTimes.length / Math.max(sum, 1e-4);

    if (this.frameTimes.length >= 35 && this.currentFps < 22) {
      const now = performance.now();
      if (now - this.lastWarningMs > 12000) {
        this.lastWarningMs = now;
        this.lowFpsDetected = true;
        return true;
      }
    } else if (this.currentFps > 32) {
      this.lowFpsDetected = false;
    }
    return false;
  }

  reset(): void {
    this.frameTimes = [];
    this.lowFpsDetected = false;
  }
}
