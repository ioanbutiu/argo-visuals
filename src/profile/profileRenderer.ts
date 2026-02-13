import * as THREE from 'three';
import type { MeasurementPoint, ProfileData } from './types.ts';

export interface ProfileParams {
  pointSize: number;
  annotationScale: number;
  showAnnotations: boolean;
}

export const DEFAULT_PROFILE_PARAMS: ProfileParams = {
  pointSize: 3,
  annotationScale: 1.0,
  showAnnotations: true,
};

const MARGIN = { top: 60, bottom: 40, left: 80, right: 40 };

export class ProfileRenderer {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private renderer: THREE.WebGLRenderer;
  private params: ProfileParams;
  private width: number;
  private height: number;

  private measurements: MeasurementPoint[] = [];
  private maxPressure = 0;
  private minSalinity = 0;
  private maxSalinity = 0;
  private minTemp = 0;
  private maxTemp = 0;

  // Scene objects
  private gridGroup = new THREE.Group();
  private pointsMesh: THREE.Points | null = null;

  private annotationContainer: HTMLElement;
  private annotationEls: HTMLElement[] = [];

  constructor(canvas: HTMLCanvasElement, params: ProfileParams) {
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
    // Reverse to ascent order: deep → shallow
    this.measurements = [...data.measurements].reverse();
    this.maxPressure = data.maxPressure;

    // Compute salinity and temperature ranges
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
    this.render();
  }

  updateParams(params: Partial<ProfileParams>): void {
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
    this.render();
  }

  // --- Coordinate mapping ---

  private mapTempToY(temperature: number): number {
    const plotTop = MARGIN.top;
    const plotBottom = this.height - MARGIN.bottom;
    const range = this.maxTemp - this.minTemp || 1;
    // High temp at top, low temp at bottom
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

      // Color by depth: light blue (shallow) → dark blue (deep)
      const depthT = m.pressure / pressureRange;
      color.setHSL(0.58, 0.7, 0.7 - depthT * 0.5);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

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
    const scale = this.params.annotationScale;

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
        font-size: ${8 * scale}px;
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
    this.renderer.dispose();
  }
}
