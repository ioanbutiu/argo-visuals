import '../style.css';
import './profile.css';
import { Pane } from 'tweakpane';
import { fetchProfileData } from './profileApi.ts';
import { ProfileRenderer, DEFAULT_PROFILE_PARAMS } from './profileRenderer.ts';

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
  const params = { ...DEFAULT_PROFILE_PARAMS };

  // Read profile ID from URL query param
  const urlParams = new URLSearchParams(window.location.search);
  const profileId = urlParams.get('id');
  if (!profileId) {
    showError('No profile ID specified. Use ?id=<profile_id> (e.g. ?id=2902885_031)');
    return;
  }

  // --- Tweakpane ---
  const pane = new Pane({ title: 'Profile View' });

  const appearance = pane.addFolder({ title: 'Appearance' });
  appearance.addBinding(params, 'pointSize', {
    min: 1,
    max: 10,
    step: 1,
    label: 'point size',
  });

  const annotations = pane.addFolder({ title: 'Annotations' });
  annotations.addBinding(params, 'showAnnotations', { label: 'show' });
  annotations.addBinding(params, 'annotationScale', {
    min: 0.5,
    max: 2.0,
    step: 0.1,
    label: 'scale',
  });

  // --- Renderer ---
  const renderer = new ProfileRenderer(canvas, params);

  pane.on('change', () => {
    renderer.updateParams(params);
  });

  window.addEventListener('resize', () => renderer.resize());

  // --- Load data ---
  showLoading();
  try {
    const profileData = await fetchProfileData(profileId);

    pane.addBlade({ view: 'separator' });
    pane.addBinding(
      { points: `${profileData.measurements.length} measurements` },
      'points',
      { readonly: true, label: 'data' },
    );
    pane.addBinding(
      { depth: `${profileData.maxPressure.toFixed(0)} dbar` },
      'depth',
      { readonly: true, label: 'max depth' },
    );

    console.log('Parsed profile data:', profileData);

    // Populate metadata header
    const meta = document.getElementById('metadata')!;
    const date = new Date(profileData.timestamp);
    const latDir = profileData.lat >= 0 ? 'N' : 'S';
    const lonDir = profileData.lon >= 0 ? 'E' : 'W';
    meta.innerHTML =
      `<span class="meta-id">${profileData.id}</span>` +
      `<span class="meta-sep">&middot;</span>` +
      `<span class="meta-loc">${Math.abs(profileData.lat).toFixed(2)}\u00B0${latDir}, ${Math.abs(profileData.lon).toFixed(2)}\u00B0${lonDir}</span>` +
      `<span class="meta-sep">&middot;</span>` +
      `<span class="meta-date">${date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</span>` +
      `<span class="meta-sep">&middot;</span>` +
      `<span class="meta-depth">0 – ${profileData.maxPressure.toFixed(0)} dbar</span>`;

    renderer.setData(profileData);
  } catch (err) {
    showError(
      `Failed to load profile: ${err instanceof Error ? err.message : err}`,
    );
  } finally {
    hideLoading();
  }
}

main();
