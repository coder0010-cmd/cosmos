import type { IntegratorType, SimDiagnostics } from '../core/types.ts';
import { formatDurationDays, formatEnergy, formatMass, formatPercent, formatSpeedKmS } from '../core/utils.ts';
import { ICONS } from './icons.ts';

export class AnalyticsPanelView {
  private el: HTMLElement;
  private mounted = false;
  private onClose: () => void;

  constructor(el: HTMLElement, onClose: () => void) {
    this.el = el;
    this.onClose = onClose;
  }

  private mount(): void {
    this.el.innerHTML = `
      <div class="analytics-head">
        <span class="analytics-title">Scientific Telemetry & Energy</span>
        <button id="analytics-close" class="mini-icon-btn" title="Collapse Analytics">${ICONS.close}</button>
      </div>
      <div class="analytics-body">
        <div class="analytics-grid">
          <div class="kv-cell"><span class="kv-label">Objects</span><span id="an-count" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Total Mass</span><span id="an-mass" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Collisions</span><span id="an-col" class="kv-val amber">0</span></div>
          <div class="kv-cell"><span class="kv-label">Avg Vel</span><span id="an-vavg" class="kv-val teal">—</span></div>
          <div class="kv-cell"><span class="kv-label">Max Vel</span><span id="an-vmax" class="kv-val teal">—</span></div>
          <div class="kv-cell"><span class="kv-label">Integrator</span><span id="an-int" class="kv-val blue">—</span></div>
          <div class="kv-cell"><span class="kv-label">Sim Time</span><span id="an-time" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Time Step</span><span id="an-dt" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Energy Drift</span><span id="an-drift" class="kv-val">—</span></div>
        </div>
        <div class="kv-grid">
          <div class="kv-cell"><span class="kv-label">Kinetic Energy K</span><span id="an-ke" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Potential Energy U</span><span id="an-pe" class="kv-val">—</span></div>
          <div class="kv-cell"><span class="kv-label">Total Energy E</span><span id="an-te" class="kv-val blue">—</span></div>
          <div class="kv-cell"><span class="kv-label">FPS / Phys Hz</span><span id="an-perf" class="kv-val teal">—</span></div>
        </div>
        <div class="sparkline-wrap">
          <div class="section-label"><span>Relative Energy Drift (ΔE / |E₀|)</span><span id="an-spark-range" class="mono">—</span></div>
          <canvas id="an-sparkline" class="sparkline-canvas" width="366" height="54"></canvas>
        </div>
      </div>
    `;
    this.el.querySelector('#analytics-close')?.addEventListener('click', this.onClose);
    this.mounted = true;
  }

  update(
    diag: SimDiagnostics,
    integrator: IntegratorType,
    dtDays: number,
    driftLog: number[],
  ): void {
    if (!this.mounted) this.mount();
    const set = (id: string, text: string) => {
      const n = this.el.querySelector(`#${id}`);
      if (n) n.textContent = text;
    };

    set('an-count', String(diag.bodyCount));
    set('an-mass', formatMass(diag.totalMassSolar));
    set('an-col', String(diag.collisionCount));
    set('an-vavg', formatSpeedKmS(diag.avgVelocityKmS));
    set('an-vmax', formatSpeedKmS(diag.maxVelocityKmS));
    set('an-int', integrator.toUpperCase());
    set('an-time', formatDurationDays(diag.simTimeDays));
    set('an-dt', formatDurationDays(dtDays));

    const driftEl = this.el.querySelector('#an-drift') as HTMLElement;
    driftEl.textContent = formatPercent(diag.relativeEnergyDrift);
    const absDrift = Math.abs(diag.relativeEnergyDrift);
    driftEl.className = `kv-val ${absDrift < 1e-4 ? 'teal' : absDrift < 1e-2 ? 'amber' : 'coral'}`;

    set('an-ke', formatEnergy(diag.kineticEnergyJ));
    set('an-pe', formatEnergy(diag.potentialEnergyJ));
    set('an-te', formatEnergy(diag.totalEnergyJ));
    set('an-perf', `${Math.round(diag.fps)} FPS / ${Math.round(diag.physicsHz)} Hz`);

    this.drawSparkline(driftLog);
  }

  private drawSparkline(data: number[]): void {
    const canvas = this.el.querySelector('#an-sparkline') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle zero baseline
    ctx.strokeStyle = 'rgba(148, 178, 214, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    if (data.length < 2) return;
    let maxAbs = 1e-7;
    for (const v of data) maxAbs = Math.max(maxAbs, Math.abs(v));

    const rangeEl = this.el.querySelector('#an-spark-range');
    if (rangeEl) rangeEl.textContent = `±${(maxAbs * 100).toExponential(1)}%`;

    ctx.strokeStyle = '#4cb8a3';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = (i / (data.length - 1)) * w;
      const y = h / 2 - (data[i] / maxAbs) * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}
