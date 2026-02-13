import '../style.css';
import '../profile/profile.css';
import './float.css';
import { fetchFloatData } from './floatApi.ts';
import { FloatRenderer, DEFAULT_FLOAT_PARAMS, getCycleHexColor } from './floatRenderer.ts';
import { FloatMap } from './floatMap.ts';
import { FloatModel } from './floatModel.ts';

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
  const params = { ...DEFAULT_FLOAT_PARAMS };

  const urlParams = new URLSearchParams(window.location.search);
  const platform = urlParams.get('platform');
  if (!platform) {
    showError('No platform specified. Use ?platform=<WMO> (e.g. ?platform=6903267)');
    return;
  }

  const renderer = new FloatRenderer(canvas, params);
  const minimap = new FloatMap(document.getElementById('minimap')!);
  new FloatModel(document.getElementById('float-model')!);

  window.addEventListener('resize', () => renderer.resize());

  showLoading();
  try {
    const floatData = await fetchFloatData(platform);

    // Metadata bar
    const meta = document.getElementById('metadata')!;
    const firstDate = new Date(floatData.cycles[0].timestamp);
    const lastDate = new Date(floatData.cycles[floatData.cycles.length - 1].timestamp);
    const fmtDate = (d: Date) =>
      d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    meta.innerHTML =
      `<span class="meta-id">WMO ${floatData.platform}</span>` +
      `<span class="meta-sep">&middot;</span>` +
      `<span class="meta-date">${fmtDate(firstDate)} \u2013 ${fmtDate(lastDate)}</span>` +
      `<span class="meta-sep">&middot;</span>` +
      `<span class="meta-depth">${floatData.cycles.length} cycles \u00B7 ${floatData.maxPressure.toFixed(0)} dbar max</span>`;

    // Legend — clickable items toggle cycle highlight
    const legend = document.getElementById('legend')!;
    const total = floatData.cycles.length;
    legend.innerHTML = floatData.cycles
      .map((c, i) => {
        const color = getCycleHexColor(i, total);
        const date = new Date(c.timestamp).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        });
        return `<div class="legend-item" data-cycle="${i}">
          <span class="legend-swatch" style="background: ${color}"></span>
          <span class="legend-label">${c.id}</span>
          <span class="legend-date">${date}</span>
        </div>`;
      })
      .join('');

    function updateLegendState(): void {
      legend.querySelectorAll('.legend-item').forEach((el) => {
        const idx = Number((el as HTMLElement).dataset.cycle);
        el.classList.toggle('active', params.highlightCycle === idx);
        el.classList.toggle(
          'dimmed',
          params.highlightCycle !== -1 && params.highlightCycle !== idx,
        );
      });
    }

    legend.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement).closest('.legend-item') as HTMLElement | null;
      if (!item) return;
      const idx = Number(item.dataset.cycle);
      // Toggle: click same cycle again → show all
      params.highlightCycle = params.highlightCycle === idx ? -1 : idx;
      renderer.updateParams(params);
      minimap.updateHighlight(params.highlightCycle);
      updateLegendState();
    });

    updateLegendState();

    renderer.setData(floatData);
    minimap.setData(floatData, params.highlightCycle);
  } catch (err) {
    showError(
      `Failed to load float: ${err instanceof Error ? err.message : err}`,
    );
  } finally {
    hideLoading();
  }
}

main();
