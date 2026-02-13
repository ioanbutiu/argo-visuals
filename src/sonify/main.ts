import '../style.css';
import '../profile/profile.css';
import { Pane } from 'tweakpane';
import { fetchProfileData } from '../profile/profileApi.ts';
import { SonifyAudio } from './audio.ts';
import { SonifyRenderer, DEFAULT_SONIFY_PARAMS } from './sonifyRenderer.ts';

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
  const params = { ...DEFAULT_SONIFY_PARAMS };
  const audioParams = {
    masterVolume: 0.5,
    pitchMin: 200,
    pitchMax: 800,
  };

  const urlParams = new URLSearchParams(window.location.search);
  const profileId = urlParams.get('id');
  if (!profileId) {
    showError('No profile ID specified. Use ?id=<profile_id> (e.g. ?id=2902885_031)');
    return;
  }

  const audio = new SonifyAudio();
  const renderer = new SonifyRenderer(canvas, params);

  // --- Tweakpane ---
  const pane = new Pane({ title: 'Sonification' });

  // Play/Pause button
  const playBtn = pane.addButton({ title: 'Play' });
  playBtn.on('click', async () => {
    await audio.resume();
    if (renderer.isPlaying) {
      renderer.pause();
      playBtn.title = 'Play';
    } else {
      renderer.play();
      playBtn.title = 'Pause';
    }
  });

  const resetBtn = pane.addButton({ title: 'Reset' });
  resetBtn.on('click', () => {
    renderer.pause();
    renderer.reset();
    playBtn.title = 'Play';
  });

  const sweep = pane.addFolder({ title: 'Sweep' });
  sweep.addBinding(params, 'sweepDuration', {
    min: 5,
    max: 30,
    step: 1,
    label: 'duration (s)',
  });
  sweep.addBinding(params, 'autoLoop', { label: 'auto-loop' });

  const audioFolder = pane.addFolder({ title: 'Audio' });
  audioFolder.addBinding(audioParams, 'masterVolume', {
    min: 0,
    max: 1,
    step: 0.05,
    label: 'volume',
  });
  audioFolder.addBinding(audioParams, 'pitchMin', {
    min: 100,
    max: 500,
    step: 10,
    label: 'pitch min (Hz)',
  });
  audioFolder.addBinding(audioParams, 'pitchMax', {
    min: 400,
    max: 1200,
    step: 10,
    label: 'pitch max (Hz)',
  });

  const appearance = pane.addFolder({ title: 'Appearance' });
  appearance.addBinding(params, 'pointSize', {
    min: 1,
    max: 10,
    step: 1,
    label: 'point size',
  });
  appearance.addBinding(params, 'showAnnotations', { label: 'annotations' });

  pane.on('change', () => {
    audio.masterGain = audioParams.masterVolume;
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
      `<span class="meta-depth">0 \u2013 ${profileData.maxPressure.toFixed(0)} dbar</span>`;

    renderer.setData(profileData);

    // Wire sonification trigger
    renderer.onTrigger = (m) => {
      const salRange = renderer.maxSalinity - renderer.minSalinity || 1;
      const tempRange = renderer.maxTemp - renderer.minTemp || 1;
      const maxPressure = renderer.maxPressure || 1;
      const pitchRange = audioParams.pitchMax - audioParams.pitchMin;

      const pan = ((m.salinity - renderer.minSalinity) / salRange) * 2 - 1;
      const freq = audioParams.pitchMin + ((m.temperature - renderer.minTemp) / tempRange) * pitchRange;
      const gain = 0.3 + (m.pressure / maxPressure) * 0.5;
      const decay = 0.3 + (m.pressure / maxPressure) * 0.5;

      audio.playNote(pan, freq, gain, decay);
    };
  } catch (err) {
    showError(
      `Failed to load profile: ${err instanceof Error ? err.message : err}`,
    );
  } finally {
    hideLoading();
  }
}

main();
