import type { CelestialBody, HistorySnapshot } from '../core/types.ts';
import { cloneVec3 } from '../core/utils.ts';

/**
 * Bounded state-history buffer enabling reliable Step Backward and timeline scrubbing.
 */
export class SimulationHistory {
  private snapshots: HistorySnapshot[] = [];
  private cursor = -1;
  private maxEntries: number;

  constructor(maxEntries = 240) {
    this.maxEntries = maxEntries;
  }

  static capture(
    bodies: CelestialBody[],
    simTimeDays: number,
    collisionCount: number,
    initialEnergyJ: number,
  ): HistorySnapshot {
    return {
      simTimeDays,
      collisionCount,
      initialEnergyJ,
      bodies: bodies.map((b) => ({
        id: b.id,
        name: b.name,
        classification: b.classification,
        mass: b.mass,
        radiusKm: b.radiusKm,
        position: cloneVec3(b.position),
        velocity: cloneVec3(b.velocity),
        acceleration: cloneVec3(b.acceleration),
        color: b.color,
        textureStyle: b.textureStyle,
        secondaryColor: b.secondaryColor,
        rings: b.rings ? { ...b.rings } : undefined,
        atmosphereColor: b.atmosphereColor,
        atmosphereOpacity: b.atmosphereOpacity,
        albedo: b.albedo,
        luminositySolar: b.luminositySolar,
        fixedTemperatureK: b.fixedTemperatureK,
        parentId: b.parentId,
        visualRadiusOverride: b.visualRadiusOverride,
        blackHole: b.blackHole ? { ...b.blackHole } : undefined,
        description: b.description,
        rotationPeriodHr: b.rotationPeriodHr,
        axialTiltDeg: b.axialTiltDeg,
      })),
    };
  }

  push(snapshot: HistorySnapshot): void {
    // Discard redo branch if user stepped backward and then resumed simulation
    if (this.cursor < this.snapshots.length - 1) {
      this.snapshots.length = this.cursor + 1;
    }
    this.snapshots.push(snapshot);
    if (this.snapshots.length > this.maxEntries) {
      this.snapshots.shift();
    }
    this.cursor = this.snapshots.length - 1;
  }

  stepBackward(): HistorySnapshot | null {
    if (this.cursor <= 0) return null;
    this.cursor -= 1;
    return this.snapshots[this.cursor];
  }

  stepForwardHistory(): HistorySnapshot | null {
    if (this.cursor >= this.snapshots.length - 1) return null;
    this.cursor += 1;
    return this.snapshots[this.cursor];
  }

  seek(index: number): HistorySnapshot | null {
    if (this.snapshots.length === 0) return null;
    const clamped = Math.max(0, Math.min(this.snapshots.length - 1, index));
    this.cursor = clamped;
    return this.snapshots[this.cursor];
  }

  getInfo(): { index: number; count: number; canStepBack: boolean; canStepForward: boolean } {
    return {
      index: Math.max(0, this.cursor),
      count: this.snapshots.length,
      canStepBack: this.cursor > 0,
      canStepForward: this.cursor < this.snapshots.length - 1,
    };
  }

  clear(): void {
    this.snapshots = [];
    this.cursor = -1;
  }
}
