import './style.css';
import { Pane } from 'tweakpane';
import type { ArgoFloat } from './types.ts';
import { getFloatType } from './types.ts';
import { fetchRecentFloats } from './api.ts';
import { DriftLineRenderer, DEFAULT_PARAMS } from './driftLines.ts';

function showLoading(): void {
  document.getElementById('loading')!.classList.remove('hidden');
}

function hideLoading(): void {
  document.getElementById('loading')!.classList.add('hidden');
}

function showError(message: string): void {
  const el = document.getElementById('error-message')!;
  el.textContent = message;
  el.classList.remove('hidden');
}

async function main(): Promise<void> {
  const canvas = document.getElementById('canvas') as HTMLCanvasElement;
  const params = { ...DEFAULT_PARAMS };

  // --- Tweakpane ---
  const pane = new Pane({ title: 'Argo Drift' });

  const movement = pane.addFolder({ title: 'Movement' });
  movement.addBinding(params, 'speed', { min: 0.01, max: 2.0, step: 0.01 });
  movement.addBinding(params, 'curl', { min: 0, max: 5, step: 0.1 });
  movement.addBinding(params, 'noiseScale', { min: 0.0005, max: 0.02, step: 0.0005 });

  const appearance = pane.addFolder({ title: 'Appearance' });
  appearance.addBinding(params, 'trailLength', { min: 10, max: 300, step: 1 });
  appearance.addBinding(params, 'fade', { min: 0.5, max: 0.99, step: 0.01 });
  appearance.addBinding(params, 'lineWidth', { min: 0.5, max: 5, step: 0.1 });
  appearance.addBinding(params, 'colorShift', { min: 0, max: 1, step: 0.01 });
  appearance.addBinding(params, 'spread', { min: 0.5, max: 2.0, step: 0.05 });

  // --- Renderer ---
  const drift = new DriftLineRenderer(canvas, params);

  // Sync tweakpane changes into the renderer
  pane.on('change', () => {
    drift.updateParams(params);
  });

  window.addEventListener('resize', () => drift.resize());

  // --- Load data ---
  showLoading();
  try {
    const allFloats: ArgoFloat[] = await fetchRecentFloats(10);

    // Filter to deep floats only
    const deepFloats = allFloats.filter(
      (f) => getFloatType(f.sources) === 'argo_deep',
    );

    pane.addBlade({
      view: 'separator',
    });
    pane.addBinding(
      { floats: `${deepFloats.length} deep / ${allFloats.length} total` },
      'floats',
      { readonly: true, label: 'data' },
    );

    drift.seed(deepFloats);
    drift.start();
  } catch (err) {
    showError(`Failed to load float data: ${err instanceof Error ? err.message : err}`);
  } finally {
    hideLoading();
  }
}

main();
