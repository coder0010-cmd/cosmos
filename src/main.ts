import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/mobile.css';
import { CosmosApp } from './ui/uiController.ts';

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (location.protocol !== 'https:' && !isLocal) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal; app still functions fully without SW
    });
  });
}

function bootstrap(): void {
  const fallback = document.getElementById('webgl-fallback')!;
  if (!isWebGLAvailable()) {
    fallback.hidden = false;
    fallback.innerHTML = `
      <div style="max-width:440px;">
        <h2 style="margin:0 0 8px;">WebGL Unavailable</h2>
        <p style="color:#a2b4cb;line-height:1.5;">
          PROJECT COSMOS requires WebGL to render the 3D universe. Please enable hardware acceleration or use a modern WebGL-capable browser.
        </p>
      </div>
    `;
    return;
  }

  try {
    const app = new CosmosApp();
    window.addEventListener('beforeunload', () => app.dispose());
    // Expose safe diagnostic hook for automated testing/inspection
    (window as unknown as Record<string, unknown>).__COSMOS__ = app;
    registerServiceWorker();
  } catch (err) {
    console.error('COSMOS failed to initialize:', err);
    fallback.hidden = false;
    fallback.innerHTML = `
      <div style="max-width:480px;">
        <h2 style="margin:0 0 8px;color:#df6f64;">Initialization Error</h2>
        <p style="color:#a2b4cb;line-height:1.5;">${(err as Error).message}</p>
      </div>
    `;
  }
}

bootstrap();
