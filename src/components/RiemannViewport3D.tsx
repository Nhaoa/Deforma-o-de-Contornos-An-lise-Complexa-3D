import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Play, Pause, RotateCcw, ChevronDown, ChevronUp, Eye } from 'lucide-react';
import { ContourAnalysis, PoleInfo } from '../math/complexEngine';
import { LiftedSceneData, SurfaceComponent } from '../math/surfaceBuilder';
import { ContourConfig } from '../math/contours';

export type CameraPreset = 'perspective' | 'front' | 'top';

interface RiemannViewport3DProps {
  sceneData: LiftedSceneData;
  analysis: ContourAnalysis;
  poles: PoleInfo[];
  contourConfig: ContourConfig;
  surfaceComponent: SurfaceComponent;
  isPlaying: boolean;
  progressT: number;
  supportsBridge: boolean;
  onTogglePlay: () => void;
  onProgressChange: (t: number) => void;
  onDeformationChange: (val: number) => void;
  onSurfaceComponentChange: (comp: SurfaceComponent) => void;
  onResetView: () => void;
  onStepProgressFromLoop: (nextT: number) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  perspective: { pos: [5.5, 4.15, 6.2], target: [0, 0.0, 0] },
  front: { pos: [0.1, 1.45, 7.6], target: [0, 0.0, 0] },
  top: { pos: [0.01, 8.6, 1.2], target: [0, -0.35, 0] },
};

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Procedurally creates a crisp high-resolution complex plane coordinate grid texture (zero external files).
 */
function createComplexPlaneTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, size, size);

  const extent = 3.2; // plane spans [-3.2, 3.2]
  const toPx = (v: number) => ((v + extent) / (2 * extent)) * size;

  // Minor grid lines (every 0.5)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
  ctx.lineWidth = 1.5;
  for (let v = -3; v <= 3; v += 0.5) {
    const p = toPx(v);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major grid lines (every 1.0)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  for (let v = -3; v <= 3; v += 1) {
    const p = toPx(v);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle concentric guide rings
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 1.5;
  for (const r of [1, 2]) {
    const rPx = (r / (2 * extent)) * size;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, rPx, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Principal axes (Re and Im)
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.stroke();

  // Axis labels & integer tick numbers
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const v of [-2, -1, 1, 2]) {
    ctx.fillText(String(v), toPx(v), size / 2 + 12);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const v of [-2, -1, 1, 2]) {
    const label = v === 1 ? 'i' : v === -1 ? '-i' : `${v}i`;
    ctx.fillText(label, size / 2 + 14, toPx(-v));
  }

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('Re(z)', size - 22, size / 2 - 14);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Im(z)', size / 2 + 18, 20);

  // Subtle outer rim
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function disposeObjectTree(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).geometry) {
      (child as THREE.Mesh).geometry.dispose();
    }
    const mat = (child as THREE.Mesh).material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

// Reusable scratch vectors outside animation loop (zero GC churn)
const _vBase = new THREE.Vector3();
const _vLifted = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();

export function RiemannViewport3D({
  sceneData,
  analysis,
  poles,
  contourConfig,
  surfaceComponent,
  isPlaying,
  progressT,
  supportsBridge,
  onTogglePlay,
  onProgressChange,
  onDeformationChange,
  onSurfaceComponentChange,
  onResetView,
  onStepProgressFromLoop,
}: RiemannViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [webglError, setWebglError] = useState(false);

  // Mutable refs so Three.js scene mounts once and never tears down on React state changes
  const isPlayingRef = useRef(isPlaying);
  const progressRef = useRef(progressT);
  const sceneDataRef = useRef(sceneData);
  const onStepRef = useRef(onStepProgressFromLoop);

  isPlayingRef.current = isPlaying;
  progressRef.current = progressT;
  sceneDataRef.current = sceneData;
  onStepRef.current = onStepProgressFromLoop;

  // Imperative scene handle for updating geometry & camera transitions without re-mounting WebGLRenderer
  const engineRef = useRef<{
    rebuildDynamicGeometry: (
      data: LiftedSceneData,
      analysis: ContourAnalysis,
      poles: PoleInfo[],
      config: ContourConfig
    ) => void;
    updateTracerAt: (t: number) => void;
    setCameraPreset: (preset: CameraPreset) => void;
    requestRender: () => void;
    startLoopIfPlaying: () => void;
  } | null>(null);

  // Keyboard shortcut H to toggle Cinema Mode (collapse/expand dock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      } else if (e.key === ' ') {
        e.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onTogglePlay]);

  // Initialize Three.js WebGLRenderer & Scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x070a12, 1);

    const width = Math.max(300, container.clientWidth);
    const height = Math.max(300, container.clientHeight);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070a12);
    scene.fog = new THREE.FogExp2(0x070a12, 0.032);

    // Studio environment reflection (mandatory for metallic/clearcoat depth on all devices)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(...CAMERA_PRESETS.perspective.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.perspective.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 3.2;
    controls.maxDistance = 16;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.update();

    // Balanced 3-point warm/cool studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.45);
    keyLight.position.set(5.5, 9.0, 6.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-6.0, 4.5, -5.5);
    scene.add(rimLight);

    // Base complex plane z-plane with procedural high-anisotropy coordinate grid
    const baseGroup = new THREE.Group();
    const planeTex = createComplexPlaneTexture(renderer.capabilities.getMaxAnisotropy());
    const planeGeo = new THREE.PlaneGeometry(6.4, 6.4);
    const planeMat = new THREE.MeshStandardMaterial({
      map: planeTex,
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const basePlaneMesh = new THREE.Mesh(planeGeo, planeMat);
    basePlaneMesh.rotation.x = -Math.PI / 2;
    basePlaneMesh.position.y = -1.75;
    basePlaneMesh.receiveShadow = !isSoftwareGl;
    baseGroup.add(basePlaneMesh);

    // Grounded subtle rim frame under the complex plane
    const frameGeo = new THREE.BoxGeometry(6.52, 0.08, 6.52);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x111a2e,
      roughness: 0.45,
      metalness: 0.55,
    });
    const baseFrameMesh = new THREE.Mesh(frameGeo, frameMat);
    baseFrameMesh.position.y = -1.8;
    baseGroup.add(baseFrameMesh);
    scene.add(baseGroup);

    // Dynamic group (Riemann surface, base contour tube, lifted tube, pole pillars, jump column)
    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    // Persistent animated tracer assembly (base dot, lifted dot, vertical projection connector)
    const tracerGroup = new THREE.Group();

    const baseDotGeo = new THREE.SphereGeometry(0.105, 20, 20);
    const baseDotMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xfacc15,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
    });
    const baseDot = new THREE.Mesh(baseDotGeo, baseDotMat);
    tracerGroup.add(baseDot);

    const liftedDotGeo = new THREE.SphereGeometry(0.115, 20, 20);
    const liftedDotMat = new THREE.MeshStandardMaterial({
      color: 0xf9a8d4,
      emissive: 0xec4899,
      emissiveIntensity: 0.95,
      roughness: 0.18,
      metalness: 0.15,
    });
    const liftedDot = new THREE.Mesh(liftedDotGeo, liftedDotMat);
    tracerGroup.add(liftedDot);

    // Vertical projection line connecting base dot to lifted dot
    const projGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -1.6, 0),
      new THREE.Vector3(0, 1.0, 0),
    ]);
    const projMat = new THREE.LineDashedMaterial({
      color: 0xf8fafc,
      dashSize: 0.14,
      gapSize: 0.09,
      transparent: true,
      opacity: 0.9,
    });
    const projLine = new THREE.Line(projGeo, projMat);
    projLine.computeLineDistances();
    tracerGroup.add(projLine);
    scene.add(tracerGroup);

    // Camera preset transition state
    let cameraAnimating = false;
    let disposed = false;
    let frameId = 0;
    let loopActive = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTickMs = performance.now();
    let lastHudSyncMs = 0;

    controls.addEventListener('start', () => {
      cameraAnimating = false;
    });

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 6);
      } else {
        frameId = window.setTimeout(cb, 90);
      }
    }

    function updateTracerAt(t: number) {
      const data = sceneDataRef.current;
      const basePts = data.baseCurvePoints;
      const liftPts = data.liftedCurvePoints;
      const n = basePts.length - 1;
      if (n <= 0) return;

      const clamped = ((t % 1) + 1) % 1;
      const scaled = clamped * n;
      const idx = Math.min(n - 1, Math.floor(scaled));
      const frac = scaled - idx;

      const b0 = basePts[idx];
      const b1 = basePts[idx + 1];
      _vBase.set(
        b0[0] + (b1[0] - b0[0]) * frac,
        b0[1] + (b1[1] - b0[1]) * frac,
        b0[2] + (b1[2] - b0[2]) * frac
      );

      const l0 = liftPts[idx];
      const l1 = liftPts[idx + 1];
      _vLifted.set(
        l0[0] + (l1[0] - l0[0]) * frac,
        l0[1] + (l1[1] - l0[1]) * frac,
        l0[2] + (l1[2] - l0[2]) * frac
      );

      baseDot.position.copy(_vBase);
      liftedDot.position.copy(_vLifted);

      const posAttr = projGeo.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, _vBase.x, _vBase.y, _vBase.z);
      posAttr.setXYZ(1, _vLifted.x, _vLifted.y, _vLifted.z);
      posAttr.needsUpdate = true;
      projLine.computeLineDistances();
    }

    function requestRender() {
      if (disposed || loopActive) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        if (cameraAnimating) {
          const dt = 0.032;
          const alpha = 1 - Math.exp(-7 * dt);
          camera.position.lerp(_camGoal, alpha);
          controls.target.lerp(_targetGoal, alpha);
          if (
            camera.position.distanceTo(_camGoal) < 0.03 &&
            controls.target.distanceTo(_targetGoal) < 0.03
          ) {
            camera.position.copy(_camGoal);
            controls.target.copy(_targetGoal);
            cameraAnimating = false;
          } else {
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed && !loopActive) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function tick() {
      if (disposed) return;
      if (!isPlayingRef.current && !cameraAnimating) {
        loopActive = false;
        return;
      }
      loopActive = true;

      const now = performance.now();
      const dt = Math.min(0.12, Math.max(0.001, (now - lastTickMs) / 1000));
      lastTickMs = now;

      if (isPlayingRef.current) {
        // Complete one smooth full contour tour every ~7.5 seconds
        const nextT = (progressRef.current + dt / 7.5) % 1;
        progressRef.current = nextT;
        updateTracerAt(nextT);
        // Throttle React HUD sync to ~10 Hz (never 60 Hz setState!)
        if (now - lastHudSyncMs > 105) {
          lastHudSyncMs = now;
          onStepRef.current(nextT);
        }
      }

      if (cameraAnimating) {
        const alpha = 1 - Math.exp(-7 * dt);
        camera.position.lerp(_camGoal, alpha);
        controls.target.lerp(_targetGoal, alpha);
        if (
          camera.position.distanceTo(_camGoal) < 0.03 &&
          controls.target.distanceTo(_targetGoal) < 0.03
        ) {
          camera.position.copy(_camGoal);
          controls.target.copy(_targetGoal);
          cameraAnimating = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    function startLoopIfPlaying() {
      if (disposed) return;
      if ((isPlayingRef.current || cameraAnimating) && !loopActive) {
        lastTickMs = performance.now();
        tick();
      } else if (!isPlayingRef.current && !cameraAnimating) {
        requestRender();
      }
    }

    controls.addEventListener('change', () => {
      if (!loopActive) requestRender();
    });

    function buildCurveTube(
      points: THREE.Vector3[],
      radius: number,
      colorHex: number,
      emissiveHex: number,
      emissiveIntensity = 0.55
    ): THREE.Mesh | null {
      if (points.length < 2) return null;
      const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.25);
      const tubularSegs = Math.min(220, Math.max(24, points.length));
      const geo = new THREE.TubeGeometry(curve, tubularSegs, radius, 10, false);
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: emissiveHex,
        emissiveIntensity,
        roughness: 0.25,
        metalness: 0.12,
      });
      return new THREE.Mesh(geo, mat);
    }

    function rebuildDynamicGeometry(
      data: LiftedSceneData,
      currAnalysis: ContourAnalysis,
      currPoles: PoleInfo[],
      config: ContourConfig
    ) {
      // Dispose previous dynamic children cleanly
      while (dynamicGroup.children.length > 0) {
        const child = dynamicGroup.children[0];
        dynamicGroup.remove(child);
        disposeObjectTree(child);
      }

      // 1. Translucent Luminous Blue Riemann Surface
      const surfGeo = new THREE.BufferGeometry();
      surfGeo.setAttribute('position', new THREE.BufferAttribute(data.surfaceMesh.positions, 3));
      surfGeo.setAttribute('color', new THREE.BufferAttribute(data.surfaceMesh.colors, 3));
      surfGeo.setIndex(new THREE.BufferAttribute(data.surfaceMesh.indices, 1));
      surfGeo.computeVertexNormals();

      const surfMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        roughness: 0.38,
        metalness: 0.06,
        envMapIntensity: 0.32,
        emissive: new THREE.Color(0x0b2a6e),
        emissiveIntensity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const surfMesh = new THREE.Mesh(surfGeo, surfMat);
      surfMesh.renderOrder = 2;
      dynamicGroup.add(surfMesh);

      // Subtle structural surface contour sheen (low-opacity sapphire wireframe overlay)
      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x60a5fa,
        wireframe: true,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
      });
      const wireMesh = new THREE.Mesh(surfGeo.clone(), wireMat);
      wireMesh.renderOrder = 3;
      dynamicGroup.add(wireMesh);

      // 2. Base Complex Plane Contour C (Yellow, with Cyan/Coral Bridge highlight in Bridge Mode!)
      const showBridgeHighlight = config.mode === 'bridge' && config.deformation > 0.52;
      if (!showBridgeHighlight) {
        const baseVecs = data.baseCurvePoints.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
        const tube = buildCurveTube(baseVecs, 0.042, 0xfacc15, 0xeab308, 0.65);
        if (tube) {
          tube.renderOrder = 5;
          dynamicGroup.add(tube);
        }
      } else {
        // Split base curve into contiguous runs by kind (loops = yellow, bridgeForward = cyan, bridgeBackward = coral)
        const runs: Array<{ kind: string; pts: THREE.Vector3[] }> = [];
        for (let i = 0; i < currAnalysis.samples.length; i++) {
          const kind = currAnalysis.samples[i].kind;
          const p = data.baseCurvePoints[i];
          const v = new THREE.Vector3(p[0], p[1], p[2]);
          if (runs.length === 0 || runs[runs.length - 1].kind !== kind) {
            const prevPt = runs.length > 0 ? runs[runs.length - 1].pts[runs[runs.length - 1].pts.length - 1] : null;
            runs.push({ kind, pts: prevPt ? [prevPt.clone(), v] : [v] });
          } else {
            runs[runs.length - 1].pts.push(v);
          }
        }
        for (const run of runs) {
          const isFwd = run.kind === 'bridgeForward';
          const isBwd = run.kind === 'bridgeBackward';
          const col = isFwd ? 0x38bdf8 : isBwd ? 0xfb7185 : 0xfacc15;
          const em = isFwd ? 0x0284c7 : isBwd ? 0xe11d48 : 0xeab308;
          const tube = buildCurveTube(run.pts, isFwd || isBwd ? 0.046 : 0.04, col, em, 0.72);
          if (tube) {
            tube.renderOrder = 5;
            dynamicGroup.add(tube);
          }
        }
      }

      // 3. Lifted Pink/Magenta Curve on the Primitive Surface
      const liftVecs = data.liftedCurvePoints.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const liftedTube = buildCurveTube(liftVecs, 0.046, 0xf472b6, 0xec4899, 0.75);
      if (liftedTube) {
        liftedTube.renderOrder = 6;
        dynamicGroup.add(liftedTube);
      }

      // 4. Vertical Height-Jump Column between F(0) and F(1) above z(0) = z(1)
      const startPt = data.liftedCurvePoints[0];
      const endPt = data.liftedCurvePoints[data.liftedCurvePoints.length - 1];
      if (startPt && endPt) {
        const jumpDy = Math.abs(endPt[1] - startPt[1]);
        const capGeo = new THREE.SphereGeometry(0.08, 16, 16);
        const startCapMat = new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xfacc15,
          emissiveIntensity: 0.7,
          roughness: 0.25,
        });
        const startCap = new THREE.Mesh(capGeo, startCapMat);
        startCap.position.set(startPt[0], startPt[1], startPt[2]);
        startCap.renderOrder = 7;
        dynamicGroup.add(startCap);

        if (jumpDy > 0.08) {
          const endCapMat = new THREE.MeshStandardMaterial({
            color: 0x7dd3fc,
            emissive: 0x38bdf8,
            emissiveIntensity: 0.85,
            roughness: 0.2,
          });
          const endCap = new THREE.Mesh(capGeo.clone(), endCapMat);
          endCap.position.set(endPt[0], endPt[1], endPt[2]);
          endCap.renderOrder = 7;
          dynamicGroup.add(endCap);

          // Glowing vertical jump bar illustrating \Delta F = \oint f(z) dz
          const barGeo = new THREE.CylinderGeometry(0.026, 0.026, jumpDy, 12);
          const barMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0ea5e9,
            emissiveIntensity: 0.9,
            roughness: 0.2,
          });
          const barMesh = new THREE.Mesh(barGeo, barMat);
          barMesh.position.set(startPt[0], (startPt[1] + endPt[1]) * 0.5, startPt[2]);
          barMesh.renderOrder = 7;
          dynamicGroup.add(barMesh);
        }
      }

      // 5. Composite 3-part Procedural Pole Pillars (Base ring + vertical axis rod + glowing beacon)
      for (const pole of currPoles) {
        const poleGroup = new THREE.Group();
        const px = pole.z.re;
        const pz = -pole.z.im;
        const rodHeight = 4.35;

        // Part 1: Grounded glowing ring on the complex base plane
        const ringGeo = new THREE.TorusGeometry(0.15, 0.028, 12, 28);
        const ringMat = new THREE.MeshStandardMaterial({
          color: 0xfb7185,
          emissive: 0xf43f5e,
          emissiveIntensity: 0.85,
          roughness: 0.25,
          metalness: 0.2,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(px, data.basePlaneY + 0.035, pz);
        poleGroup.add(ring);

        // Part 2: Metallic vertical singularity axis piercing the Riemann sheets
        const rodGeo = new THREE.CylinderGeometry(0.022, 0.022, rodHeight, 12);
        const rodMat = new THREE.MeshStandardMaterial({
          color: 0xfda4af,
          emissive: 0xe11d48,
          emissiveIntensity: 0.45,
          roughness: 0.35,
          metalness: 0.65,
          transparent: true,
          opacity: 0.82,
        });
        const rod = new THREE.Mesh(rodGeo, rodMat);
        rod.position.set(px, data.basePlaneY + rodHeight * 0.5, pz);
        poleGroup.add(rod);

        // Part 3: Center pole core beacon on the plane
        const coreGeo = new THREE.SphereGeometry(0.068, 16, 16);
        const coreMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xf43f5e,
          emissiveIntensity: 1.0,
          roughness: 0.15,
        });
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.position.set(px, data.basePlaneY + 0.055, pz);
        poleGroup.add(core);

        dynamicGroup.add(poleGroup);
      }

      updateTracerAt(progressRef.current);
      if (!loopActive) requestRender();
    }

    // Handle WebGL context loss gracefully
    const onContextLost = (e: Event) => {
      e.preventDefault();
      loopActive = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };
    const onContextRestored = () => {
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // ResizeObserver for crisp responsive sizing
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const w = Math.max(240, Math.floor(entry.contentRect.width));
      const h = Math.max(240, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      if (!loopActive) requestRender();
    });
    resizeObserver.observe(container);

    engineRef.current = {
      rebuildDynamicGeometry,
      updateTracerAt,
      setCameraPreset: (preset: CameraPreset) => {
        const cfg = CAMERA_PRESETS[preset];
        _camGoal.set(...cfg.pos);
        _targetGoal.set(...cfg.target);
        cameraAnimating = true;
        if (!loopActive) {
          requestRender();
        }
      },
      requestRender,
      startLoopIfPlaying,
    };

    // Initial geometry build + shader warm-up on GPUs
    rebuildDynamicGeometry(sceneDataRef.current, analysis, poles, contourConfig);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    startLoopIfPlaying();

    return () => {
      disposed = true;
      loopActive = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      disposeObjectTree(dynamicGroup);
      disposeObjectTree(baseGroup);
      disposeObjectTree(tracerGroup);
      planeTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
    // Mount WebGLRenderer & Scene ONCE — dynamic updates run through engineRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update 3D geometry whenever function, surface, or contour changes
  useEffect(() => {
    engineRef.current?.rebuildDynamicGeometry(sceneData, analysis, poles, contourConfig);
  }, [sceneData, analysis, poles, contourConfig]);

  // Sync manual scrubber changes into 3D tracer immediately
  useEffect(() => {
    engineRef.current?.updateTracerAt(progressT);
    engineRef.current?.requestRender();
  }, [progressT]);

  // Start/stop animation loop cleanly when Play/Pause toggles
  useEffect(() => {
    engineRef.current?.startLoopIfPlaying();
  }, [isPlaying]);

  const handleCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    engineRef.current?.setCameraPreset(preset);
  };

  return (
    <section
      aria-label="Visualização 3D da superfície da primitiva"
      className="relative w-full h-full min-h-[430px] bg-[#070A12] overflow-hidden select-none"
      data-testid="viewport-3d"
    >
      {/* Isolated WebGL canvas mount point */}
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0B101D]">
          <p className="font-display text-2xl font-semibold text-slate-100">
            Visualização 3D indisponível neste navegador
          </p>
          <p className="mt-2 text-lg text-slate-300 max-w-md">
            O plano complexo 2D interativo e o cálculo exato das integrais continuam totalmente funcionais ao lado.
          </p>
        </div>
      )}

      {/* Subtle top-left legend (unboxed clean inline text, zero pill clutter, zero backdrop-blur) */}
      <div className="pointer-events-none absolute top-4 left-5 z-10 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm font-medium text-slate-200 bg-[#070A12]/85 px-3.5 py-2 rounded-lg border border-slate-800/80">
        <span className="inline-flex items-center gap-2">
          <span className="inline-block w-3.5 h-1 rounded bg-[#FACC15]" aria-hidden="true" />
          Curva C (plano)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block w-3.5 h-1 rounded bg-[#F472B6]" aria-hidden="true" />
          Primitiva F(z)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block w-3.5 h-1 rounded bg-[#38BDF8]" aria-hidden="true" />
          Salto vertical
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-[#FB7185]" aria-hidden="true" />
          Polos
        </span>
      </div>

      {/* Collapsible Unified Bottom Control Dock (Zero Viewport Occlusion, solid rgba — NO backdrop-blur!) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(94%,820px)] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          aria-expanded={dockOpen}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-[#0D1424]/95 border border-slate-700/80 text-sm font-semibold text-slate-200 hover:text-white hover:border-slate-500 transition-colors cursor-pointer whitespace-nowrap"
        >
          {dockOpen ? (
            <>
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
              Ocultar controles 3D
            </>
          ) : (
            <>
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
              Mostrar controles 3D
            </>
          )}
        </button>

        {dockOpen && (
          <div className="pointer-events-auto w-full rounded-xl bg-[#0C1222]/96 border border-slate-700/85 px-4 py-3 shadow-2xl">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              {/* Play / Pause Button */}
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pausar animação' : 'Reproduzir animação'}
                className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#FACC15] text-[#070A12] font-bold text-sm sm:text-base hover:bg-[#FDE047] transition-colors cursor-pointer whitespace-nowrap"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-4 h-4" aria-hidden="true" />
                    Pausar
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" aria-hidden="true" />
                    Animar
                  </>
                )}
              </button>

              {/* Progress t Slider */}
              <div className="flex-1 min-w-[140px]">
                <div className="flex items-center justify-between gap-2 text-xs sm:text-sm text-slate-300 mb-1">
                  <label htmlFor="slider-progress-t" className="font-semibold whitespace-nowrap">
                    Percurso t
                  </label>
                  <span className="font-mono-tabular text-sky-300 font-semibold whitespace-nowrap">
                    {Math.round(progressT * 100)}%
                  </span>
                </div>
                <input
                  id="slider-progress-t"
                  type="range"
                  min={0}
                  max={1}
                  step={0.005}
                  value={progressT}
                  onChange={(e) => onProgressChange(parseFloat(e.target.value))}
                  className="math-slider math-slider-pink"
                />
              </div>

              {/* Deformation / Bridge Pinch Slider */}
              <div className="flex-1 min-w-[160px]">
                <div className="flex items-center justify-between gap-2 text-xs sm:text-sm text-slate-300 mb-1">
                  <label htmlFor="slider-deformation-dock" className="font-semibold truncate">
                    {contourConfig.mode === 'bridge' ? 'Estrangular ponte' : 'Deformar C'}
                  </label>
                  <span className="font-mono-tabular text-amber-300 font-semibold whitespace-nowrap">
                    {Math.round(contourConfig.deformation * 100)}%
                  </span>
                </div>
                <input
                  id="slider-deformation-dock"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={contourConfig.deformation}
                  onChange={(e) => onDeformationChange(parseFloat(e.target.value))}
                  className="math-slider"
                />
              </div>

              {/* Camera & Surface Part Controls */}
              <div className="shrink-0 flex items-center gap-1.5 ml-auto">
                <div className="inline-flex items-center rounded-lg bg-[#070A12] p-0.5 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => onSurfaceComponentChange('imag')}
                    aria-pressed={surfaceComponent === 'imag'}
                    className={`px-2.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      surfaceComponent === 'imag'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Im(F)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSurfaceComponentChange('real')}
                    aria-pressed={surfaceComponent === 'real'}
                    className={`px-2.5 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      surfaceComponent === 'real'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Re(F)
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const order: CameraPreset[] = ['perspective', 'front', 'top'];
                    const next = order[(order.indexOf(cameraPreset) + 1) % order.length];
                    handleCameraPreset(next);
                  }}
                  aria-label="Alternar ângulo da câmera 3D"
                  title="Alternar ângulo da câmera (Perspectiva / Frontal / Topo)"
                  className="p-2 rounded-lg bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white transition-colors cursor-pointer"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleCameraPreset('perspective');
                    onResetView();
                  }}
                  aria-label="Restaurar visualização padrão"
                  title="Restaurar posição e câmera"
                  className="p-2 rounded-lg bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {supportsBridge && contourConfig.mode === 'bridge' && contourConfig.deformation > 0.72 && (
              <p className="mt-2 pt-2 border-t border-slate-800/90 text-sm text-sky-200 flex items-center justify-between gap-2">
                <span>
                  A ponte é percorrida na <strong className="text-sky-300">ida (azul)</strong> e na{' '}
                  <strong className="text-rose-300">volta (coral)</strong> — suas contribuições se cancelam!
                </span>
                <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap hidden sm:inline">
                  Arraste para girar o 3D
                </span>
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
