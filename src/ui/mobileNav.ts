import { ICONS } from './icons.ts';

export type MobileNavAction = 'explorer' | 'scenarios' | 'inspector' | 'sandbox' | 'analytics';

export interface MobileNavState {
  active: MobileNavAction | null;
}

export class MobileNavView {
  private el: HTMLElement;
  private onSelect: (action: MobileNavAction) => void;
  private mounted = false;

  constructor(el: HTMLElement, onSelect: (action: MobileNavAction) => void) {
    this.el = el;
    this.onSelect = onSelect;
  }

  private mount(): void {
    const items: Array<{ id: MobileNavAction; label: string; icon: string }> = [
      { id: 'explorer', label: 'Explorer', icon: ICONS.target },
      { id: 'scenarios', label: 'Scenarios', icon: ICONS.orbitLogo },
      { id: 'inspector', label: 'Inspect', icon: ICONS.info },
      { id: 'sandbox', label: 'Sandbox', icon: ICONS.panelRight },
      { id: 'analytics', label: 'Stats', icon: ICONS.chart },
    ];

    this.el.innerHTML = items
      .map(
        (item) => `
      <button class="mobile-nav-btn" data-mobile-nav="${item.id}" aria-label="${item.label}">
        ${item.icon}
        <span>${item.label}</span>
      </button>`,
      )
      .join('');

    this.el.querySelectorAll('[data-mobile-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onSelect((btn as HTMLElement).dataset.mobileNav as MobileNavAction);
      });
    });

    this.mounted = true;
  }

  update(state: MobileNavState): void {
    if (!this.mounted) this.mount();
    this.el.querySelectorAll('[data-mobile-nav]').forEach((btn) => {
      const id = (btn as HTMLElement).dataset.mobileNav;
      btn.classList.toggle('active', id === state.active);
    });
  }
}
