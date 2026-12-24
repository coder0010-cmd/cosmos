import { PHYSICS_DISCLOSURES } from '../core/constants.ts';
import type { SavedEntryMeta } from '../core/types.ts';
import { escapeHtml, ICONS } from './icons.ts';

export class ModalManager {
  private root: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
  }

  close(): void {
    this.root.hidden = true;
    this.root.innerHTML = '';
  }

  openSaveLoad(params: {
    defaultName: string;
    savedList: SavedEntryMeta[];
    onSaveLocal: (name: string) => Promise<void>;
    onLoadLocal: (id: string) => Promise<void>;
    onDeleteLocal: (id: string) => Promise<void>;
    onExportJson: (name: string) => void;
    onImportJson: (text: string) => { ok: boolean; error?: string };
    onResetScenario: () => void;
  }): void {
    const renderSavedRows = (list: SavedEntryMeta[]) =>
      list.length === 0
        ? `<div class="empty-state">No saved universes yet. Save the current simulation below or export JSON.</div>`
        : list
            .map(
              (s) => `
          <div class="saved-row">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:600;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(s.name)}</div>
              <div class="mono" style="font-size:10.5px;color:var(--text-muted);">${s.bodyCount} bodies · ${new Date(s.savedAtIso).toLocaleString()} · ${s.storage}</div>
            </div>
            <div style="display:flex;gap:5px;">
              <button class="btn sm primary" data-load-id="${escapeHtml(s.id)}">Load</button>
              <button class="btn sm danger" data-del-id="${escapeHtml(s.id)}">${ICONS.trash}</button>
            </div>
          </div>`,
            )
            .join('');

    this.root.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Save and Load Simulation">
        <div class="modal-head">
          <h2>Save, Load &amp; JSON Export</h2>
          <button id="modal-close" class="mini-icon-btn" aria-label="Close modal">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <div class="section">
            <div class="section-label"><span>Save Current Universe</span></div>
            <div style="display:flex;gap:8px;">
              <input id="save-name-input" class="input" type="text" value="${escapeHtml(params.defaultName)}" placeholder="Universe name..." />
              <button id="btn-save-local" class="btn primary">Save Locally</button>
              <button id="btn-export-json" class="btn">Export JSON</button>
            </div>
          </div>

          <div class="section">
            <div class="section-label"><span>Import Validated JSON</span></div>
            <div style="display:flex;gap:8px;align-items:center;">
              <input id="import-file-input" class="input" type="file" accept=".json,application/json" style="padding:4px;" />
              <button id="btn-reset-orig" class="btn sm">Reset Scenario</button>
            </div>
            <div id="import-error" style="color:var(--accent-coral);font-size:11.5px;" hidden></div>
          </div>

          <div class="section">
            <div class="section-label"><span>Saved Configurations (${params.savedList.length})</span></div>
            <div id="saved-list" class="saved-list">${renderSavedRows(params.savedList)}</div>
          </div>
        </div>
      </div>
    `;

    this.root.hidden = false;
    this.root.querySelector('#modal-close')?.addEventListener('click', () => this.close());

    this.root.querySelector('#btn-save-local')?.addEventListener('click', async () => {
      const name = (this.root.querySelector('#save-name-input') as HTMLInputElement).value.trim() || params.defaultName;
      await params.onSaveLocal(name);
      this.close();
    });

    this.root.querySelector('#btn-export-json')?.addEventListener('click', () => {
      const name = (this.root.querySelector('#save-name-input') as HTMLInputElement).value.trim() || params.defaultName;
      params.onExportJson(name);
    });

    this.root.querySelector('#btn-reset-orig')?.addEventListener('click', () => {
      params.onResetScenario();
      this.close();
    });

    const errEl = this.root.querySelector('#import-error') as HTMLElement;
    this.root.querySelector('#import-file-input')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      errEl.hidden = true;
      try {
        const text = await file.text();
        const res = params.onImportJson(text);
        if (!res.ok) {
          errEl.textContent = res.error ?? 'Import failed validation.';
          errEl.hidden = false;
        } else {
          this.close();
        }
      } catch {
        errEl.textContent = 'Could not read the selected file.';
        errEl.hidden = false;
      }
    });

    this.root.querySelectorAll('[data-load-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await params.onLoadLocal((btn as HTMLElement).dataset.loadId!);
        this.close();
      });
    });

    this.root.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = (btn as HTMLElement).dataset.delId!;
        await params.onDeleteLocal(id);
        this.close();
      });
    });
  }

  openScienceInfo(activeScenarioNote: string): void {
    this.root.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Physics Model and Keyboard Shortcuts">
        <div class="modal-head">
          <h2>Physics Model &amp; Controls</h2>
          <button id="modal-close" class="mini-icon-btn" aria-label="Close modal">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <div class="section">
            <div class="section-label"><span>Active Scenario Note</span></div>
            <div class="science-note info">${escapeHtml(activeScenarioNote)}</div>
          </div>
          <div class="section">
            <div class="section-label"><span>Exact Simulation vs. Approximations</span></div>
            <div class="kv-cell full" style="gap:5px;white-space:normal;">
              <span class="kv-label">Internal Units (Double-Precision Float64)</span>
              <span style="font-size:11.5px;color:var(--text-secondary);">Length: AU (1.496×10¹¹ m) · Mass: M☉ (1.988×10³⁰ kg) · Time: Julian Day (86,400 s). Newtonian G = k² ≈ 2.959122×10⁻⁴ AU³·M☉⁻¹·d⁻².</span>
            </div>
            <div class="science-note">${escapeHtml(PHYSICS_DISCLOSURES.visualScaling)}</div>
            <div class="science-note">${escapeHtml(PHYSICS_DISCLOSURES.blackHole)}</div>
            <div class="science-note info">${escapeHtml(PHYSICS_DISCLOSURES.temperature)}</div>
          </div>
          <div class="section">
            <div class="section-label"><span>Keyboard &amp; Mouse Controls</span></div>
            <div class="kv-grid" style="font-size:11.5px;">
              <div><span class="kbd">Space</span> Play / Pause</div>
              <div><span class="kbd">R</span> Reset Camera</div>
              <div><span class="kbd">Click</span> Select Body</div>
              <div><span class="kbd">Dbl-Click</span> Focus &amp; Track</div>
              <div><span class="kbd">Right Drag</span> Pan (Orbit)</div>
              <div><span class="kbd">WASD / QE</span> Free Camera</div>
            </div>
          </div>
          <div style="padding-top:8px;border-top:1px solid var(--border-subtle);text-align:center;font-size:11px;color:var(--text-muted);letter-spacing:0.03em;">
            Built by Abhishek
          </div>
        </div>
      </div>
    `;
    this.root.hidden = false;
    this.root.querySelector('#modal-close')?.addEventListener('click', () => this.close());
  }
}
