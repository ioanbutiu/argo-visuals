import * as THREE from 'three';
import type { MeasurementPoint, ProfileData } from '../profile/types.ts';

export interface SonifyParams {
  pointSize: number;
  showAnnotations: boolean;
  sweepDuration: number;
  autoLoop: boolean;
}

export const DEFAULT_SONIFY_PARAMS: SonifyParams = {
  pointSize: 3,
  showAnnotations: true,
  sweepDuration: 15,
  autoLoop: true,
};

const MARGIN = { top: 60, bottom: 40, left: 80, right: 40 };

export class SonifyRenderer {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private renderer: THREE.WebGLRenderer;
  private params: SonifyParams;
  private width: number;
  private height: number;

  private measurements: MeasurementPoint[] = [];
  maxPressure = 0;
  minSalinity = 0;
  maxSalinity = 0;
  minTemp = 0;
  maxTemp = 0;

  private gridGroup = new THREE.Group();
  private pointsMesh: THREE.Points | null = null;
  private sweepLine: THREE.Line | null = null;
  private sweepLineMat: THREE.LineBasicMaterial | null = null;

  private annotationContainer: HTMLElement;
  private annotationEls: HTMLElement[] = [];

  // Animation state
  private playing = false;
  private sweepProgress = 0; // 0 = bottom (cold), 1 = top (warm)
  private lastFrameTime = 0;
  private animFrameId = 0;
  private triggered: Set<number> = new Set();

  // Colors for highlight
  private baseColors: Float32Array | null = null;

  onTrigger: ((m: MeasurementPoint) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, params: SonifyParams) {
    this.params = { ...params };
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.width, this.height);
    this.renderer.setClearColor(0x020208, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(
      0, this.width,
      0, this.height,
      -1, 1,
    );

    this.annotationContainer = document.getElementById('annotations')!;
    this.scene.add(this.gridGroup);
  }

  setData(data: ProfileData): void {
    this.measurements = [...data.measurements].reverse();
    this.maxPressure = data.maxPressure;

    let minS = Infinity, maxS = -Infinity;
    let minT = Infinity, maxT = -Infinity;
    for (const m of this.measurements) {
      if (m.salinity < minS) minS = m.salinity;
      if (m.salinity > maxS) maxS = m.salinity;
      if (m.temperature < minT) minT = m.temperature;
      if (m.temperature > maxT) maxT = m.temperature;
    }
    this.minSalinity = minS;
    this.maxSalinity = maxS;
    this.minTemp = minT;
    this.maxTemp = maxT;

    this.buildGrid();
    this.buildPoints();
    this.buildAnnotations();
    this.buildSweepLine();
    this.render();
  }

  updateParams(params: Partial<SonifyParams>): void {
    Object.assign(this.params, params);
    this.annotationContainer.style.display = this.params.showAnnotations
      ? 'block'
      : 'none';
    this.buildPoints();
    this.render();
  }

  resize(): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.renderer.setSize(this.width, this.height);
    this.camera.right = this.width;
    this.camera.top = this.height;
    this.camera.updateProjectionMatrix();
    this.buildGrid();
    this.buildPoints();
    this.buildAnnotations();
    this.buildSweepLine();
    this.render();
  }

  // --- Coordinate mapping (public for main.ts parameter computation) ---

  mapTempToY(temperature: number): number {
    const plotTop = MARGIN.top;
    const plotBottom = this.height - MARGIN.bottom;
    const range = this.maxTemp - this.minTemp || 1;
    return plotTop + (1 - (temperature - this.minTemp) / range) * (plotBottom - plotTop);
  }

  private mapSalinityToX(salinity: number): number {
    const plotLeft = MARGIN.left;
    const plotRight = this.width - MARGIN.right;
    const range = this.maxSalinity - this.minSalinity || 1;
    return plotLeft + ((salinity - this.minSalinity) / range) * (plotRight - plotLeft);
  }

  // --- Sweep line ---

  private buildSweepLine(): void {
    if (this.sweepLine) {
      this.scene.remove(this.sweepLine);
      this.sweepLine.geometry.dispose();
      this.sweepLineMat!.dispose();
    }

    const y = this.getSweepY();
    const pts = [
      new THREE.Vector3(MARGIN.left, y, 0),
      new THREE.Vector3(this.width - MARGIN.right, y, 0),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    this.sweepLineMat = new THREE.LineBasicMaterial({
      color: 0xff9100,
      transparent: true,
      opacity: 0.8,
    });
    this.sweepLine = new THREE.Line(geo, this.sweepLineMat);
    this.scene.add(this.sweepLine);
  }

  private getSweepY(): number {
    const plotTop = MARGIN.top;
    const plotBottom = this.height - MARGIN.bottom;
    // progress 0 = bottom (cold), 1 = top (warm)
    return plotBottom - this.sweepProgress * (plotBottom - plotTop);
  }

  private updateSweepLinePosition(): void {
    if (!this.sweepLine) return;
    const y = this.getSweepY();
    const positions = this.sweepLine.geometry.attributes.position as THREE.BufferAttribute;
    positions.setY(0, y);
    positions.setY(1, y);
    positions.needsUpdate = true;
  }

  // --- Playback control ---

  play(): void {
    if (this.playing) return;
    this.playing = true;
    this.lastFrameTime = performance.now();
    this.animFrameId = requestAnimationFrame((t) => this.animationLoop(t));
  }

  pause(): void {
    this.playing = false;
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = 0;
    }
  }

  reset(): void {
    this.sweepProgress = 0;
    this.triggered.clear();
    this.restoreBaseColors();
    this.updateSweepLinePosition();
    this.render();
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  private animationLoop(now: number): void {
    if (!this.playing) return;

    const dt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;

    const prevProgress = this.sweepProgress;
    this.sweepProgress += dt / this.params.sweepDuration;

    if (this.sweepProgress >= 1) {
      this.sweepProgress = 1;
      this.checkIntersections(prevProgress, this.sweepProgress);
      this.updateSweepLinePosition();
      this.render();

      if (this.params.autoLoop) {
        this.sweepProgress = 0;
        this.triggered.clear();
        this.restoreBaseColors();
      } else {
        this.playing = false;
      }
    } else {
      this.checkIntersections(prevProgress, this.sweepProgress);
      this.updateSweepLinePosition();
    }

    this.render();

    if (this.playing) {
      this.animFrameId = requestAnimationFrame((t) => this.animationLoop(t));
    }
  }

  private checkIntersections(prevProgress: number, currentProgress: number): void {
    const plotTop = MARGIN.top;
    const plotBottom = this.height - MARGIN.bottom;
    const plotHeight = plotBottom - plotTop;

    // Sweep Y goes from bottom to top: prevY > currentY
    const prevY = plotBottom - prevProgress * plotHeight;
    const currentY = plotBottom - currentProgress * plotHeight;

    for (let i = 0; i < this.measurements.length; i++) {
      if (this.triggered.has(i)) continue;

      const m = this.measurements[i];
      const pointY = this.mapTempToY(m.temperature);

      // Point is crossed when sweep moves from below to above (Y decreases)
      if (pointY <= prevY && pointY >= currentY) {
        this.triggered.add(i);
        this.highlightPoint(i);
        if (this.onTrigger) {
          this.onTrigger(m);
        }
      }
    }
  }

  private highlightPoint(index: number): void {
    if (!this.pointsMesh) return;

    const colors = this.pointsMesh.geometry.attributes.color as THREE.BufferAttribute;
    // Flash white
    colors.setXYZ(index, 1, 1, 1);
    colors.needsUpdate = true;

    // Fade back after 200ms
    setTimeout(() => {
      if (!this.baseColors || !this.pointsMesh) return;
      colors.setXYZ(
        index,
        this.baseColors[index * 3],
        this.baseColors[index * 3 + 1],
        this.baseColors[index * 3 + 2],
      );
      colors.needsUpdate = true;
      this.render();
    }, 200);
  }

  private restoreBaseColors(): void {
    if (!this.pointsMesh || !this.baseColors) return;
    const colors = this.pointsMesh.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < this.baseColors.length; i++) {
      (colors.array as Float32Array)[i] = this.baseColors[i];
    }
    colors.needsUpdate = true;
  }

  // --- Grid ---

  private buildGrid(): void {
    while (this.gridGroup.children.length > 0) {
      const child = this.gridGroup.children[0];
      this.gridGroup.remove(child);
      if (child instanceof THREE.Line) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }

    if (this.measurements.length === 0) return;

    const gridColor = 0x1a2a3a;
    const labelColor = 'rgba(100, 140, 180, 0.6)';

    this.annotationContainer
      .querySelectorAll('.grid-label')
      .forEach((el) => el.remove());

    // Horizontal grid lines: temperature
    const tRange = this.maxTemp - this.minTemp;
    const tInterval = tRange > 20 ? 5 : tRange > 10 ? 2 : tRange > 4 ? 1 : 0.5;
    const tStart = Math.ceil(this.minTemp / tInterval) * tInterval;
    for (let t = tStart; t <= this.maxTemp; t += tInterval) {
      const y = this.mapTempToY(t);
      const pts = [
        new THREE.Vector3(MARGIN.left, y, 0),
        new THREE.Vector3(this.width - MARGIN.right, y, 0),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: gridColor,
        transparent: true,
        opacity: 0.5,
      });
      this.gridGroup.add(new THREE.Line(geo, mat));

      const label = document.createElement('div');
      label.className = 'grid-label';
      label.textContent = `${t.toFixed(1)}\u00B0C`;
      label.style.cssText = `
        position: absolute;
        left: 4px;
        top: ${y}px;
        transform: translateY(-50%);
        font-size: 10px;
        color: ${labelColor};
        font-family: 'SF Mono', 'Fira Code', monospace;
        pointer-events: none;
      `;
      this.annotationContainer.appendChild(label);
    }

    // Vertical grid lines: salinity
    const sRange = this.maxSalinity - this.minSalinity;
    const sInterval = sRange > 2 ? 0.5 : sRange > 0.5 ? 0.1 : 0.05;
    const sStart = Math.ceil(this.minSalinity / sInterval) * sInterval;
    for (let s = sStart; s <= this.maxSalinity; s += sInterval) {
      const x = this.mapSalinityToX(s);
      const pts = [
        new THREE.Vector3(x, MARGIN.top, 0),
        new THREE.Vector3(x, this.height - MARGIN.bottom, 0),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: gridColor,
        transparent: true,
        opacity: 0.5,
      });
      this.gridGroup.add(new THREE.Line(geo, mat));

      const label = document.createElement('div');
      label.className = 'grid-label';
      label.textContent = `${s.toFixed(2)} PSU`;
      label.style.cssText = `
        position: absolute;
        left: ${x}px;
        bottom: 8px;
        transform: translateX(-50%);
        font-size: 10px;
        color: ${labelColor};
        font-family: 'SF Mono', 'Fira Code', monospace;
        pointer-events: none;
      `;
      this.annotationContainer.appendChild(label);
    }
  }

  // --- Measurement points ---

  private buildPoints(): void {
    if (this.pointsMesh) {
      this.scene.remove(this.pointsMesh);
      this.pointsMesh.geometry.dispose();
      (this.pointsMesh.material as THREE.Material).dispose();
      this.pointsMesh = null;
    }

    const n = this.measurements.length;
    if (n === 0) return;

    const positions = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const color = new THREE.Color();

    const pressureRange = this.maxPressure || 1;

    for (let i = 0; i < n; i++) {
      const m = this.measurements[i];
      const x = this.mapSalinityToX(m.salinity);
      const y = this.mapTempToY(m.temperature);

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = 0;

      const depthT = m.pressure / pressureRange;
      color.setHSL(0.58, 0.7, 0.7 - depthT * 0.5);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

    // Store base colors for highlight restore
    this.baseColors = new Float32Array(colors);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: this.params.pointSize,
      vertexColors: true,
      sizeAttenuation: false,
    });

    this.pointsMesh = new THREE.Points(geometry, material);
    this.scene.add(this.pointsMesh);
  }

  // --- Annotations ---

  private buildAnnotations(): void {
    for (const el of this.annotationEls) {
      el.remove();
    }
    this.annotationEls = [];

    const n = this.measurements.length;

    for (let i = 0; i < n; i++) {
      if (i % 20 !== 0) continue;
      const m = this.measurements[i];
      const x = this.mapSalinityToX(m.salinity);
      const y = this.mapTempToY(m.temperature);

      const el = document.createElement('div');
      el.className = 'measurement-annotation';
      el.innerHTML = `<span class="ann-pressure">${m.pressure.toFixed(0)} dbar</span>`;
      el.style.cssText = `
        position: absolute;
        left: ${x}px;
        top: ${y}px;
        transform: translate(10px, -50%);
        font-size: 8px;
        font-family: 'SF Mono', 'Fira Code', monospace;
        white-space: nowrap;
        pointer-events: none;
        opacity: 0.8;
      `;
      this.annotationContainer.appendChild(el);
      this.annotationEls.push(el);
    }
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.pause();
    for (const el of this.annotationEls) {
      el.remove();
    }
    this.annotationContainer
      .querySelectorAll('.grid-label')
      .forEach((el) => el.remove());
    if (this.pointsMesh) {
      this.pointsMesh.geometry.dispose();
      (this.pointsMesh.material as THREE.Material).dispose();
    }
    if (this.sweepLine) {
      this.sweepLine.geometry.dispose();
      this.sweepLineMat!.dispose();
    }
    this.renderer.dispose();
  }
}
