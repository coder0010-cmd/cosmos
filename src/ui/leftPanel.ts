import type { BodyClassification, CelestialBody, ScenarioDefinition } from '../core/types.ts';
import { formatClassName, formatMass } from '../core/utils.ts';
import { escapeHtml, ICONS } from './icons.ts';

export type LeftTab = 'explorer' | 'scenarios';

export interface LeftPanelState {
  tab: LeftTab;
  bodies: CelestialBody[];
  selectedId: string | null;
  activeScenarioId: string;
  scenarios: ScenarioDefinition[];
  bookmarks: string[];
  recents: string[];
  searchQuery: string;
  classFilter: BodyClassification | 'all';
}

export interface LeftPanelCallbacks {
  onChangeTab: (tab: LeftTab) => void;
  onSearch: (q: string) => void;
  onFilterClass: (cls: BodyClassification | 'all') => void;
  onSelectBody: (id: string) => void;
  onFocusBody: (id: string) => void;
  onToggleBookmark: (id: string) => void;
  onSelectScenario: (scenarioId: string) => void;
}

const FILTER_OPTIONS: Array<{ key: BodyClassification | 'all'; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'star', label: 'Stars' },
  { key: 'black_hole', label: 'BH' },
  { key: 'planet', label: 'Planets' },
  { key: 'dwarf_planet', label: 'Dwarfs' },
  { key: 'moon', label: 'Moons' },
  { key: 'asteroid', label: 'Asteroids' },
  { key: 'comet', label: 'Comets' },
];

export class LeftPanelView {
  private el: HTMLElement;
  private cb: LeftPanelCallbacks;

  constructor(el: HTMLElement, cb: LeftPanelCallbacks) {
    this.el = el;
    this.cb = cb;
  }

  render(state: LeftPanelState): void {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.bodies.filter((b) => {
      if (state.classFilter !== 'all' && b.classification !== state.classFilter) return false;
      if (q && !b.name.toLowerCase().includes(q) && !b.classification.includes(q)) return false;
      return true;
    });

    const bookmarkedBodies = state.bookmarks
      .map((id) => state.bodies.find((b) => b.id === id))
      .filter((b): b is CelestialBody => Boolean(b));

    const recentBodies = state.recents
      .map((id) => state.bodies.find((b) => b.id === id))
      .filter((b): b is CelestialBody => Boolean(b))
      .slice(0, 4);

    const renderBodyRow = (b: CelestialBody) => {
      const isSel = b.id === state.selectedId;
      const isBm = state.bookmarks.includes(b.id);
      return `
        <div class="body-item ${isSel ? 'selected' : ''}" data-body-select="${escapeHtml(b.id)}" role="button" tabindex="0">
          <span class="body-swatch" style="background:${escapeHtml(b.color)};${b.classification === 'black_hole' ? 'border:1px solid #e08d47;background:#000;' : ''}"></span>
          <div class="body-item-info">
            <span class="body-item-name">${escapeHtml(b.name)}</span>
            <span class="body-item-meta mono">${escapeHtml(formatClassName(b.classification))} · ${escapeHtml(formatMass(b.mass))}</span>
          </div>
          <div class="body-item-actions">
            <button class="mini-icon-btn ${isBm ? 'bookmarked' : ''}" data-body-bm="${escapeHtml(b.id)}" title="${isBm ? 'Remove Bookmark' : 'Bookmark Object'}">${isBm ? ICONS.starFilled : ICONS.starOutline}</button>
            <button class="mini-icon-btn" data-body-focus="${escapeHtml(b.id)}" title="Focus & Track Camera">${ICONS.target}</button>
          </div>
        </div>`;
    };

    const explorerHtml = `
      <div class="section">
        <input id="explorer-search" class="input" type="search" placeholder="Search objects..." value="${escapeHtml(state.searchQuery)}" aria-label="Search celestial objects" />
        <div class="chip-row">
          ${FILTER_OPTIONS.map(
            (opt) =>
              `<button class="filter-chip ${state.classFilter === opt.key ? 'active' : ''}" data-filter-cls="${opt.key}">${opt.label}</button>`,
          ).join('')}
        </div>
      </div>

      ${
        bookmarkedBodies.length > 0 && !q
          ? `<div class="section">
              <div class="section-label"><span>Bookmarks</span><span>${bookmarkedBodies.length}</span></div>
              <div class="body-list">${bookmarkedBodies.map(renderBodyRow).join('')}</div>
            </div>`
          : ''
      }

      ${
        recentBodies.length > 0 && !q && state.classFilter === 'all'
          ? `<div class="section">
              <div class="section-label"><span>Recent</span></div>
              <div class="chip-row">
                ${recentBodies
                  .map(
                    (b) =>
                      `<button class="filter-chip ${b.id === state.selectedId ? 'active' : ''}" data-body-select="${escapeHtml(b.id)}">${escapeHtml(b.name)}</button>`,
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div class="section">
        <div class="section-label">
          <span>Object Directory</span>
          <span class="mono">${filtered.length} / ${state.bodies.length}</span>
        </div>
        <div class="body-list">
          ${
            filtered.length > 0
              ? filtered.map(renderBodyRow).join('')
              : `<div class="empty-state">No celestial objects match this filter.</div>`
          }
        </div>
      </div>
    `;

    const scenariosHtml = `
      <div class="section">
        <div class="section-label"><span>Prebuilt Scenarios</span><span>${state.scenarios.length}</span></div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${state.scenarios
            .map(
              (sc) => `
            <button class="scenario-card ${sc.id === state.activeScenarioId ? 'active' : ''}" data-scenario-id="${escapeHtml(sc.id)}">
              <div class="scenario-card-head">
                <span class="scenario-title">${escapeHtml(sc.name)}</span>
                <span class="scenario-cat">${escapeHtml(sc.category)}</span>
              </div>
              <span class="scenario-sub">${escapeHtml(sc.subtitle)}</span>
            </button>`,
            )
            .join('')}
        </div>
      </div>
    `;

    this.el.innerHTML = `
      <div class="panel-tabs">
        <button class="panel-tab ${state.tab === 'explorer' ? 'active' : ''}" data-left-tab="explorer">Explorer</button>
        <button class="panel-tab ${state.tab === 'scenarios' ? 'active' : ''}" data-left-tab="scenarios">Scenarios</button>
      </div>
      <div class="panel-body">
        ${state.tab === 'explorer' ? explorerHtml : scenariosHtml}
      </div>
    `;

    this.el.querySelectorAll('[data-left-tab]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.cb.onChangeTab((btn as HTMLElement).dataset.leftTab as LeftTab),
      );
    });

    const searchInput = this.el.querySelector('#explorer-search') as HTMLInputElement | null;
    if (searchInput) {
      searchInput.addEventListener('input', () => this.cb.onSearch(searchInput.value));
    }

    this.el.querySelectorAll('[data-filter-cls]').forEach((chip) => {
      chip.addEventListener('click', () =>
        this.cb.onFilterClass((chip as HTMLElement).dataset.filterCls as BodyClassification | 'all'),
      );
    });

    this.el.querySelectorAll('[data-body-bm]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onToggleBookmark((btn as HTMLElement).dataset.bodyBm!);
      });
    });

    this.el.querySelectorAll('[data-body-focus]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onFocusBody((btn as HTMLElement).dataset.bodyFocus!);
      });
    });

    this.el.querySelectorAll('[data-body-select]').forEach((row) => {
      row.addEventListener('click', () => {
        this.cb.onSelectBody((row as HTMLElement).dataset.bodySelect!);
      });
      row.addEventListener('dblclick', () => {
        this.cb.onFocusBody((row as HTMLElement).dataset.bodySelect!);
      });
    });

    this.el.querySelectorAll('[data-scenario-id]').forEach((card) => {
      card.addEventListener('click', () => {
        this.cb.onSelectScenario((card as HTMLElement).dataset.scenarioId!);
      });
    });
  }
}
