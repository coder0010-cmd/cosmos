import { formatDurationDays } from '../core/utils.ts';
import { ICONS } from './icons.ts';

export interface TimelineState {
  playing: boolean;
  simTimeDays: number;
  speedMultiplier: number;
  dtDays: number;
  historyIndex: number;
  historyCount: number;
  canStepBack: boolean;
}

export interface TimelineCallbacks {
  onTogglePlay: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onReset: () => void;
  onSpeedChange: (multiplier: number) => void;
  onSeekHistory: (index: number) => void;
}

const SPEED_STOPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100];

export class TimelineBarView {
  private el: HTMLElement;
  private cb: TimelineCallbacks;
  private mounted = false;

  constructor(el: HTMLElement, cb: TimelineCallbacks) {
    this.el = el;
    this.cb = cb;
  }

  private mount(): void {
    this.el.innerHTML = `
      <div class="timeline-controls">
        <button id="tl-step-back" class="btn icon-only" title="Step Backward (History Snapshot)" aria-label="Step Backward">${ICONS.stepBack}</button>
        <button id="tl-play" class="btn primary icon-only" title="Play / Pause (Space)" aria-label="Play or Pause"></button>
        <button id="tl-step-fwd" class="btn icon-only" title="Step Forward (1 physics step)" aria-label="Step Forward">${ICONS.stepFwd}</button>
        <button id="tl-reset" class="btn icon-only" title="Reset Scenario" aria-label="Reset Scenario">${ICONS.reset}</button>
      </div>

      <div class="timeline-divider"></div>

      <div class="timeline-speed">
        <button id="tl-slower" class="btn sm" title="Slow Down">−</button>
        <div style="display:flex;flex-direction:column;gap:2px;min-width:92px;">
          <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-muted);">
            <span>SPEED</span>
            <span id="tl-speed-label" class="mono" style="color:var(--text-primary);">1.0×</span>
          </div>
          <input id="tl-speed-slider" class="range-input" type="range" min="0" max="${SPEED_STOPS.length - 1}" step="1" value="4" aria-label="Simulation speed multiplier" />
        </div>
        <button id="tl-faster" class="btn sm" title="Speed Up">+</button>
      </div>

      <div class="timeline-divider hide-narrow"></div>

      <div class="timeline-scrub hide-narrow" title="Scrub recorded simulation history">
        <span style="font-size:9.5px;color:var(--text-muted);text-transform:uppercase;">Hist</span>
        <input id="tl-history-slider" class="range-input" type="range" min="0" max="0" step="1" value="0" aria-label="History timeline scrubber" />
      </div>

      <div class="timeline-divider"></div>

      <div class="timeline-readout">
        <span class="timeline-readout-label">Elapsed Time</span>
        <span id="tl-time-val" class="timeline-readout-val">0.0 d</span>
      </div>
      <div class="timeline-readout hide-narrow" style="min-width:76px;">
        <span class="timeline-readout-label">Step (dt)</span>
        <span id="tl-dt-val" class="timeline-readout-val" style="font-size:11.5px;color:var(--text-secondary);">0.05 d</span>
      </div>
    `;

    this.el.querySelector('#tl-play')?.addEventListener('click', this.cb.onTogglePlay);
    this.el.querySelector('#tl-step-back')?.addEventListener('click', this.cb.onStepBack);
    this.el.querySelector('#tl-step-fwd')?.addEventListener('click', this.cb.onStepForward);
    this.el.querySelector('#tl-reset')?.addEventListener('click', this.cb.onReset);

    const slider = this.el.querySelector('#tl-speed-slider') as HTMLInputElement;
    slider.addEventListener('input', () => {
      const idx = Math.max(0, Math.min(SPEED_STOPS.length - 1, Number(slider.value)));
      this.cb.onSpeedChange(SPEED_STOPS[idx]);
    });

    this.el.querySelector('#tl-slower')?.addEventListener('click', () => {
      const idx = Math.max(0, Number(slider.value) - 1);
      slider.value = String(idx);
      this.cb.onSpeedChange(SPEED_STOPS[idx]);
    });
    this.el.querySelector('#tl-faster')?.addEventListener('click', () => {
      const idx = Math.min(SPEED_STOPS.length - 1, Number(slider.value) + 1);
      slider.value = String(idx);
      this.cb.onSpeedChange(SPEED_STOPS[idx]);
    });

    const histSlider = this.el.querySelector('#tl-history-slider') as HTMLInputElement;
    histSlider.addEventListener('input', () => {
      this.cb.onSeekHistory(Number(histSlider.value));
    });

    this.mounted = true;
  }

  update(state: TimelineState): void {
    if (!this.mounted) this.mount();

    const playBtn = this.el.querySelector('#tl-play')!;
    playBtn.innerHTML = state.playing ? ICONS.pause : ICONS.play;
    playBtn.classList.toggle('primary', state.playing);

    const backBtn = this.el.querySelector('#tl-step-back') as HTMLButtonElement;
    backBtn.disabled = !state.canStepBack;

    const speedLabel = this.el.querySelector('#tl-speed-label')!;
    speedLabel.textContent = `${state.speedMultiplier >= 10 ? state.speedMultiplier.toFixed(0) : state.speedMultiplier}×`;

    const speedSlider = this.el.querySelector('#tl-speed-slider') as HTMLInputElement;
    let closestIdx = 4;
    let bestDiff = Infinity;
    SPEED_STOPS.forEach((v, i) => {
      const d = Math.abs(v - state.speedMultiplier);
      if (d < bestDiff) {
        bestDiff = d;
        closestIdx = i;
      }
    });
    if (document.activeElement !== speedSlider) speedSlider.value = String(closestIdx);

    const histSlider = this.el.querySelector('#tl-history-slider') as HTMLInputElement;
    histSlider.max = String(Math.max(0, state.historyCount - 1));
    if (document.activeElement !== histSlider) histSlider.value = String(state.historyIndex);
    histSlider.disabled = state.historyCount <= 1;

    this.el.querySelector('#tl-time-val')!.textContent = formatDurationDays(state.simTimeDays);
    this.el.querySelector('#tl-dt-val')!.textContent = formatDurationDays(state.dtDays);
  }
}
