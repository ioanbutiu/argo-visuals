import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export class FloatModel {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private model: THREE.Group | null = null;
  private animFrameId = 0;

  constructor(container: HTMLElement) {
    const width = container.clientWidth;
    const height = container.clientHeight;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0x000000, 0);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 100);

    // Lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    this.scene.add(ambient);

    const key = new THREE.DirectionalLight(0xffffff, 1.0);
    key.position.set(2, 3, 2);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x8899bb, 0.4);
    fill.position.set(-2, 1, -1);
    this.scene.add(fill);

    this.load();
  }

  private load(): void {
    const loader = new GLTFLoader();
    loader.load('/deep-arvor.glb', (gltf) => {
      this.model = gltf.scene;

      // Center model at origin
      const box = new THREE.Box3().setFromObject(this.model);
      const center = box.getCenter(new THREE.Vector3());
      this.model.position.sub(center);

      // Tilt off-axis so the rotation reads clearly
      this.model.rotation.x = 0.25;
      this.model.rotation.z = 0.15;

      this.scene.add(this.model);

      // Compute bounding sphere after tilt and fit camera to it
      const sphere = new THREE.Box3().setFromObject(this.model)
        .getBoundingSphere(new THREE.Sphere());
      const fovRad = this.camera.fov * Math.PI / 180;
      const aspect = this.camera.aspect;
      // Distance needed so the sphere fits vertically and horizontally
      const distV = sphere.radius / Math.sin(fovRad / 2);
      const distH = sphere.radius / Math.sin(Math.atan(Math.tan(fovRad / 2) * aspect));
      const dist = Math.max(distV, distH) * 1.05; // 5% margin

      this.camera.position.set(0, 0, dist);
      this.camera.lookAt(0, 0, 0);

      this.animate();
    });
  }

  private animate(): void {
    this.animFrameId = requestAnimationFrame(() => this.animate());

    if (this.model) {
      this.model.rotation.y += 0.005;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
    }
    this.renderer.dispose();
  }
}
