import * as THREE from 'three';
import type { FloatData } from './floatApi.ts';

export interface FloatParams {
  pointSize: number;
  showAnnotations: boolean;
  highlightCycle: number; // -1 = show all equally
}

export const DEFAULT_FLOAT_PARAMS: FloatParams = {
  pointSize: 3,
  showAnnotations: true,
  highlightCycle: -1,
};

const MARGIN = { top: 60, bottom: 40, left: 80, right: 40 };

// Generate distinct cycle colors as shades of blue (light → dark)
function getCycleColor(index: number, total: number): THREE.Color {
  const t = total > 1 ? index / (total - 1) : 0;
  // Hue stays in blue range (0.55–0.62), lightness varies from bright to deep
  const hue = 0.55 + t * 0.07;
  const lightness = 0.75 - t * 0.4;
  return new THREE.Color().setHSL(hue, 0.7, lightness);
}

export function getCycleHexColor(index: number, total: number): string {
  return '#' + getCycleColor(index, total).getHexString();
}

export class FloatRenderer {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private renderer: THREE.WebGLRenderer;
  private params: FloatParams;
  private width: number;
  private height: number;

  private data: FloatData | null = null;
  private minSalinity = 0;
  private maxSalinity = 0;
  private minTemp = 0;
  private maxTemp = 0;

  private gridGroup = new THREE.Group();
  private cycleMeshes: THREE.Points[] = [];

  private annotationContainer: HTMLElement;
  private annotationEls: HTMLElement[] = [];

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, params: FloatParams) {
    this.params = { ...params };
    this.canvas = canvas;
    this.width = canvas.clientWidth;
    this.height = canvas.clientHeight;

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

  setData(data: FloatData): void {
    this.data = data;

    // Compute global ranges across all cycles
    let minS = Infinity, maxS = -Infinity;
    let minT = Infinity, maxT = -Infinity;
    for (const cycle of data.cycles) {
      for (const m of cycle.measurements) {
        if (m.salinity < minS) minS = m.salinity;
        if (m.salinity > maxS) maxS = m.salinity;
        if (m.temperature < minT) minT = m.temperature;
        if (m.temperature > maxT) maxT = m.temperature;
      }
    }
    this.minSalinity = minS;
    this.maxSalinity = maxS;
    this.minTemp = minT;
    this.maxTemp = maxT;

    this.buildGrid();
    this.buildPoints();
    this.buildAnnotations();
    this.render();
  }

  updateParams(params: Partial<FloatParams>): void {
    Object.assign(this.params, params);
    this.annotationContainer.style.display = this.params.showAnnotations
      ? 'block'
      : 'none';
    this.buildPoints();
    this.buildAnnotations();
    this.render();
  }

  resize(): void {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.renderer.setSize(this.width, this.height);
    this.camera.right = this.width;
    this.camera.top = this.height;
    this.camera.updateProjectionMatrix();
    this.buildGrid();
    this.buildPoints();
    this.buildAnnotations();
    this.render();
  }

  // --- Coordinate mapping ---

  private mapTempToY(temperature: number): number {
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

    if (!this.data) return;

    const gridColor = 0x2a3a4a;
    const labelColor = 'rgba(255, 255, 255, 0.3)';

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
        opacity: 0.8,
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
        font-family: 'Iosevka', monospace;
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
        opacity: 0.8,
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
        font-family: 'Iosevka', monospace;
        pointer-events: none;
      `;
      this.annotationContainer.appendChild(label);
    }
  }

  // --- Points (one mesh per cycle) ---

  private buildPoints(): void {
    for (const mesh of this.cycleMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.cycleMeshes = [];

    if (!this.data) return;

    const total = this.data.cycles.length;
    const highlight = this.params.highlightCycle;

    for (let ci = 0; ci < total; ci++) {
      // Hide non-highlighted cycles entirely
      if (highlight !== -1 && highlight !== ci) continue;

      const cycle = this.data.cycles[ci];
      const n = cycle.measurements.length;
      if (n === 0) continue;

      const positions = new Float32Array(n * 3);
      const colors = new Float32Array(n * 3);
      const cycleColor = getCycleColor(ci, total);

      for (let i = 0; i < n; i++) {
        const m = cycle.measurements[i];
        const x = this.mapSalinityToX(m.salinity);
        const y = this.mapTempToY(m.temperature);

        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = 0;

        colors[i * 3] = cycleColor.r;
        colors[i * 3 + 1] = cycleColor.g;
        colors[i * 3 + 2] = cycleColor.b;
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      const material = new THREE.PointsMaterial({
        size: this.params.pointSize,
        vertexColors: true,
        sizeAttenuation: false,
      });

      const mesh = new THREE.Points(geometry, material);
      this.scene.add(mesh);
      this.cycleMeshes.push(mesh);
    }
  }

  // --- Annotations ---

  private buildAnnotations(): void {
    for (const el of this.annotationEls) {
      el.remove();
    }
    this.annotationEls = [];

    if (!this.data) return;

    const highlight = this.params.highlightCycle;
    const total = this.data.cycles.length;

    for (let ci = 0; ci < total; ci++) {
      // Only show annotations for highlighted cycle, or all if no highlight
      if (highlight !== -1 && highlight !== ci) continue;

      const cycle = this.data.cycles[ci];
      const n = cycle.measurements.length;

      for (let i = 0; i < n; i++) {
        if (i % 20 !== 0) continue;
        const m = cycle.measurements[i];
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
          font-family: 'Iosevka', monospace;
          white-space: nowrap;
          pointer-events: none;
          opacity: 0.8;
        `;
        this.annotationContainer.appendChild(el);
        this.annotationEls.push(el);
      }
    }
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const el of this.annotationEls) {
      el.remove();
    }
    this.annotationContainer
      .querySelectorAll('.grid-label')
      .forEach((el) => el.remove());
    for (const mesh of this.cycleMeshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.renderer.dispose();
  }
}
