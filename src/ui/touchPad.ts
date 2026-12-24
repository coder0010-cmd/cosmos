/**
 * Compact touch virtual D-pad for Free-Fly camera navigation on phones and tablets.
 * Shown only when cameraMode === 'free' and viewport is touch/mobile.
 */
export class TouchPadView {
  private el: HTMLElement;
  private onMove: (forward: number, right: number, up: number) => void;
  private mounted = false;
  private state = { f: 0, r: 0, u: 0 };

  constructor(el: HTMLElement, onMove: (forward: number, right: number, up: number) => void) {
    this.el = el;
    this.onMove = onMove;
  }

  private mount(): void {
    this.el.innerHTML = `
      <button class="pad-btn" data-dir="down" title="Descend" aria-label="Move Down">↓</button>
      <button class="pad-btn" data-dir="fwd" title="Forward" aria-label="Move Forward">▲</button>
      <button class="pad-btn" data-dir="up" title="Ascend" aria-label="Move Up">↑</button>
      <button class="pad-btn" data-dir="left" title="Strafe Left" aria-label="Strafe Left">◀</button>
      <button class="pad-btn" data-dir="back" title="Backward" aria-label="Move Backward">▼</button>
      <button class="pad-btn" data-dir="right" title="Strafe Right" aria-label="Strafe Right">▶</button>
    `;
    // Make it a compact 3x2 grid cleanly
    this.el.style.gridTemplateRows = 'repeat(2, 40px)';

    const setDir = (dir: string, active: boolean) => {
      const val = active ? 1 : 0;
      if (dir === 'fwd') this.state.f = val;
      if (dir === 'back') this.state.f = active ? -1 : 0;
      if (dir === 'right') this.state.r = val;
      if (dir === 'left') this.state.r = active ? -1 : 0;
      if (dir === 'up') this.state.u = val;
      if (dir === 'down') this.state.u = active ? -1 : 0;
      this.onMove(this.state.f, this.state.r, this.state.u);
    };

    this.el.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((btn) => {
      const dir = btn.dataset.dir!;
      const start = (e: Event) => {
        e.preventDefault();
        btn.classList.add('active');
        setDir(dir, true);
      };
      const end = () => {
        btn.classList.remove('active');
        setDir(dir, false);
      };
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', end);
      btn.addEventListener('pointerleave', end);
    });

    this.mounted = true;
  }

  setVisible(visible: boolean): void {
    if (visible && !this.mounted) this.mount();
    this.el.hidden = !visible;
    if (!visible) {
      this.state = { f: 0, r: 0, u: 0 };
      this.onMove(0, 0, 0);
    }
  }
}
