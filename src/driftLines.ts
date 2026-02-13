import * as THREE from 'three';
import type { ArgoFloat } from './types.ts';

export interface DriftParams {
  trailLength: number;
  speed: number;
  curl: number;
  fade: number;
  lineWidth: number;
  spread: number;
  noiseScale: number;
  colorShift: number;
}

export const DEFAULT_PARAMS: DriftParams = {
  trailLength: 100,
  speed: 0.6,
  curl: 2.0,
  fade: 0.92,
  lineWidth: 1.5,
  spread: 1.0,
  noiseScale: 0.004,
  colorShift: 0.08,
};

// --- Noise utilities ---

// Permutation table for improved Perlin-style noise
const PERM = new Uint8Array(512);
{
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  // Fisher-Yates shuffle with fixed seed
  let seed = 42;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}

function grad2D(hash: number, x: number, y: number): number {
  const h = hash & 3;
  const u = h < 2 ? x : -x;
  const v = h === 0 || h === 3 ? y : -y;
  return u + v;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function noise2D(x: number, y: number): number {
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const u = fade(xf);
  const v = fade(yf);

  const aa = PERM[PERM[X] + Y];
  const ab = PERM[PERM[X] + Y + 1];
  const ba = PERM[PERM[X + 1] + Y];
  const bb = PERM[PERM[X + 1] + Y + 1];

  const x1 = grad2D(aa, xf, yf) * (1 - u) + grad2D(ba, xf - 1, yf) * u;
  const x2 = grad2D(ab, xf, yf - 1) * (1 - u) + grad2D(bb, xf - 1, yf - 1) * u;

  return x1 * (1 - v) + x2 * v;
}

// Fractal Brownian Motion
function fbm(x: number, y: number, octaves: number): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2D(x * freq, y * freq);
    amp *= 0.5;
    freq *= 2.0;
  }
  return val;
}

// Curl noise from scalar field — divergence-free 2D velocity
function curlNoise(x: number, y: number, scale: number, time: number): [number, number] {
  const eps = 0.1;
  const sx = x * scale + time;
  const sy = y * scale + time;

  const dndx = fbm(sx + eps, sy, 3) - fbm(sx - eps, sy, 3);
  const dndy = fbm(sx, sy + eps, 3) - fbm(sx, sy - eps, 3);

  // Rotate 90 degrees for curl
  return [-dndy / (2 * eps), dndx / (2 * eps)];
}

// --- Drift line state ---

interface DriftLine {
  /** Ring buffer of positions: [x0, y0, x1, y1, ...] */
  ring: Float32Array;
  /** Current write index (wraps around) */
  head: number;
  /** Number of active points */
  count: number;
  /** Velocity */
  vx: number;
  vy: number;
  /** Base hue (0-1) */
  hue: number;
}

// --- Renderer ---

export class DriftLineRenderer {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private renderer: THREE.WebGLRenderer;
  private lines: DriftLine[] = [];
  private lineMeshes: THREE.Line[] = [];
  private params: DriftParams;
  private time = 0;
  private width: number;
  private height: number;
  private animationId = 0;
  private maxTrail: number;

  constructor(canvas: HTMLCanvasElement, params: DriftParams) {
    this.params = { ...params };
    this.maxTrail = 300; // max possible trail length (allocate once)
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
  }

  seed(floats: ArgoFloat[]): void {
    // Dispose old meshes
    for (const mesh of this.lineMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.lineMeshes = [];
    this.lines = [];

    for (const f of floats) {
      const nx = (f.lon + 180) / 360;
      const ny = (f.lat + 90) / 180;
      const x = nx * this.width * this.params.spread;
      const y = ny * this.height * this.params.spread;

      const ring = new Float32Array(this.maxTrail * 2);
      ring[0] = x;
      ring[1] = y;

      const line: DriftLine = {
        ring,
        head: 0,
        count: 1,
        vx: (Math.random() - 0.5) * 0.3,
        vy: (Math.random() - 0.5) * 0.3,
        hue: nx * 0.2 + ny * 0.15 + Math.random() * 0.05,
      };
      this.lines.push(line);

      // Pre-allocate geometry with max buffer size
      const positions = new Float32Array(this.maxTrail * 3);
      const colors = new Float32Array(this.maxTrail * 3);

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.setDrawRange(0, 0);

      const material = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.75,
        linewidth: this.params.lineWidth,
      });

      const mesh = new THREE.Line(geometry, material);
      this.scene.add(mesh);
      this.lineMeshes.push(mesh);
    }
  }

  updateParams(params: Partial<DriftParams>): void {
    Object.assign(this.params, params);
  }

  start(): void {
    const animate = () => {
      this.animationId = requestAnimationFrame(animate);
      this.step();
      this.render();
    };
    animate();
  }

  stop(): void {
    cancelAnimationFrame(this.animationId);
  }

  resize(): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.renderer.setSize(this.width, this.height);
    this.camera.right = this.width;
    this.camera.top = this.height;
    this.camera.updateProjectionMatrix();
  }

  private step(): void {
    this.time += 0.004;
    const { speed, curl, noiseScale, trailLength } = this.params;
    const maxPts = Math.min(trailLength, this.maxTrail);

    for (const line of this.lines) {
      // Read current head position
      const hx = line.ring[line.head * 2];
      const hy = line.ring[line.head * 2 + 1];

      // Compute curl noise velocity
      const [cnx, cny] = curlNoise(hx, hy, noiseScale, this.time);

      line.vx += cnx * curl * 0.15;
      line.vy += cny * curl * 0.15;

      // Dampen
      line.vx *= 0.97;
      line.vy *= 0.97;

      // New position
      let nx = hx + line.vx * speed;
      let ny = hy + line.vy * speed;

      // Wrap around screen edges
      if (nx < 0) nx += this.width;
      else if (nx > this.width) nx -= this.width;
      if (ny < 0) ny += this.height;
      else if (ny > this.height) ny -= this.height;

      // Advance head in ring buffer
      const newHead = (line.head + 1) % this.maxTrail;
      line.ring[newHead * 2] = nx;
      line.ring[newHead * 2 + 1] = ny;
      line.head = newHead;

      if (line.count < maxPts) {
        line.count++;
      }
    }
  }

  private render(): void {
    const { trailLength, fade: fadePow, colorShift } = this.params;
    const maxPts = Math.min(trailLength, this.maxTrail);
    const color = new THREE.Color();

    for (let li = 0; li < this.lines.length; li++) {
      const line = this.lines[li];
      const mesh = this.lineMeshes[li];
      const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const colAttr = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const colArr = colAttr.array as Float32Array;

      const count = Math.min(line.count, maxPts);

      // Read points from ring buffer, oldest to newest
      for (let i = 0; i < count; i++) {
        // Index into ring: oldest point first
        const ringIdx = ((line.head - count + 1 + i + this.maxTrail) % this.maxTrail);
        const px = line.ring[ringIdx * 2];
        const py = line.ring[ringIdx * 2 + 1];

        posArr[i * 3] = px;
        posArr[i * 3 + 1] = py;
        posArr[i * 3 + 2] = 0;

        // Fade: oldest points are dim, newest are bright
        const t = i / (count - 1 || 1);
        const alpha = Math.pow(t, 1.0 / (1.0 - fadePow + 0.01));

        // Hue shifts slightly along the trail
        const hue = (line.hue + i * colorShift * 0.003 + this.time * 0.5) % 1.0;
        color.setHSL(hue, 0.6, 0.15 + alpha * 0.45);

        colArr[i * 3] = color.r;
        colArr[i * 3 + 1] = color.g;
        colArr[i * 3 + 2] = color.b;
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      mesh.geometry.setDrawRange(0, count);
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.stop();
    for (const mesh of this.lineMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.renderer.dispose();
  }
}
