import * as THREE from 'three';
import type { AnimationState, BuildContext, SceneModuleHandle } from './types';
import { LOOP_DURATION, PALETTE } from './constants';
import { evaluateChoreography } from './choreography';
import { createCameraRig } from './camera';
import { buildOrb } from './orb';
import { createShaderSystem, PaperOutlineComposer } from './shaders/index';
import { buildWorld } from './world/index';
import { buildFlora } from './flora/index';
import { buildCharacters } from './characters/index';

declare global {
  interface Window {
    __ready?: boolean;
    __setTime?: (seconds: number) => void;
    __getDebugState?: () => Record<string, unknown>;
  }
}

function init(): void {
  const canvas = document.getElementById('canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #canvas element in index.html');
  }

  const params = new URLSearchParams(window.location.search);
  const captureMode = params.get('capture') === '1';

  const size = Math.max(1, Math.min(window.innerWidth, window.innerHeight));
  const pixelRatio = captureMode ? 1 : Math.min(window.devicePixelRatio || 1, 2);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(size, size, false);
  renderer.setClearColor(new THREE.Color(PALETTE.paperCream), 1.0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.paperCream);

  // Subtle warm directional + hemisphere lighting (used by shader light vectors & any helper meshes)
  const hemiLight = new THREE.HemisphereLight('#fffaf0', '#cfc4b0', 0.9);
  scene.add(hemiLight);
  const sunLight = new THREE.DirectionalLight('#fff4dd', 1.15);
  sunLight.position.set(14, 24, 18);
  scene.add(sunLight);

  // Camera rig
  const cameraRig = createCameraRig();
  const { camera } = cameraRig;

  // Shader system & shared BuildContext
  const shaderSystem = createShaderSystem();
  const ctx: BuildContext = {
    scene,
    shaderSystem,
    createPencilMaterial: (opts) => shaderSystem.createPencilMaterial(opts),
    allocatePartId: () => shaderSystem.allocatePartId(),
    tagPartId: (obj, id) => shaderSystem.tagPartId(obj, id),
  };

  // Assemble all modular scene subsystems
  const modules: SceneModuleHandle[] = [
    buildWorld(ctx),
    buildFlora(ctx),
    buildCharacters(ctx),
    buildOrb(ctx),
  ];

  for (const mod of modules) {
    scene.add(mod.group);
  }

  // Hand-inked wobbly outlines & unified watercolor paper tooth post-pass
  const composer = new PaperOutlineComposer(
    renderer,
    scene,
    camera,
    Math.round(size * pixelRatio),
    Math.round(size * pixelRatio),
    { shaderSystem },
  );

  let lastState: AnimationState = evaluateChoreography(0);
  let lastShotName = cameraRig.getShotName(0);

  function renderAtTime(seconds: number): void {
    const state = evaluateChoreography(seconds);
    lastState = state;
    lastShotName = cameraRig.getShotName(state.t);

    // Update camera first so view-dependent shaders & billboards have exact transforms
    cameraRig.update(state);
    camera.updateMatrixWorld(true);

    // Update all scene subsystems
    for (const mod of modules) {
      mod.update(state);
    }

    // Update shared shader uniforms (color wave, boil frame, tier progress, fog)
    shaderSystem.update(state, camera);

    // Composite beauty + hand-drawn wobbly ink outlines + unified paper grain
    composer.render(state);
  }

  function handleResize(): void {
    const nextSize = Math.max(1, Math.min(window.innerWidth, window.innerHeight));
    const pr = captureMode ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(nextSize, nextSize, false);
    camera.aspect = 1.0;
    camera.updateProjectionMatrix();
    composer.setSize(Math.round(nextSize * pr), Math.round(nextSize * pr));
    renderAtTime(lastState.t);
  }

  window.addEventListener('resize', handleResize);

  // Deterministic headless capture API
  window.__setTime = (seconds: number) => {
    renderAtTime(seconds);
  };

  window.__getDebugState = () => ({
    t: lastState.t,
    phase: lastState.phase,
    shot: lastShotName,
    globalSaturation: lastState.globalSaturation,
    tierProgress: [...lastState.tierProgress],
    bellflowerProgress: [...lastState.bellflowerProgress],
    orbVisible: lastState.orbVisible,
    orbColorCount: lastState.orbColorCount,
    orbPos: lastState.orbPos.toArray(),
    cameraPos: camera.position.toArray(),
    cameraFov: camera.fov,
    cloudPos: lastState.cloudPos.toArray(),
    rainbowStart: lastState.rainbowStart,
    rainbowEnd: lastState.rainbowEnd,
    sunScale: lastState.sunScale,
    pumpkinY: lastState.pumpkinY,
    launchStreakProgress: lastState.launchStreakProgress,
  });

  // Render exact t = 0.0 frame before signaling ready
  renderAtTime(0.0);
  window.__ready = true;

  // Interactive playback loop when not in deterministic capture mode
  if (!captureMode) {
    let startMs = performance.now();
    const tick = (nowMs: number) => {
      const elapsedSec = ((nowMs - startMs) / 1000) % LOOP_DURATION;
      renderAtTime(elapsedSec);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

init();
