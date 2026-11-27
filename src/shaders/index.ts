import * as THREE from 'three';
import type {
  AnimationState,
  ColorWaveState,
  PencilMaterialOptions,
  ShaderSystem,
  WaterMaterialOptions,
} from '../types';
import {
  STYLE_KIT_BOIL_FPS,
  STYLE_KIT_BOIL_LOOP_FRAMES,
  STYLE_KIT_CONFIG,
  STYLE_KIT_GLSL_COMMON,
  STYLE_KIT_OUTLINE_WEIGHTS,
  computeStyleKitBoilFrame,
  createSharedShaderUniforms,
  getColorWaveStateFromShared,
  syncSharedShaderUniforms,
  type PencilMaterialMeta,
  type SharedShaderUniforms,
  type StyleKit,
  type StyleKitOutlinePreset,
  type StyleKitPresetKind,
} from './styleKit';
import {
  createInkLineMaterial,
  createPencilMaterial,
  setPencilMaterialColorProgress,
} from './paperPencilMaterial';
import {
  createCloudMaterial,
  createLaunchStreakMaterial,
  createPaperSkyMaterial,
  createRainbowMaterial,
  createRainMaterial,
  createSunMaterial,
} from './skyShaders';
import { createWaterMaterial } from './waterShader';
import { PaperOutlineComposer, type PaperOutlineComposerOptions } from './outlinePass';

export {
  STYLE_KIT_BOIL_FPS,
  STYLE_KIT_BOIL_LOOP_FRAMES,
  STYLE_KIT_CONFIG,
  STYLE_KIT_GLSL_COMMON,
  STYLE_KIT_OUTLINE_WEIGHTS,
  computeStyleKitBoilFrame,
  PaperOutlineComposer,
  createPencilMaterial,
  createInkLineMaterial,
  createWaterMaterial,
  createPaperSkyMaterial,
  createRainbowMaterial,
  createSunMaterial,
  createCloudMaterial,
  createRainMaterial,
  createLaunchStreakMaterial,
  createSharedShaderUniforms,
};

export type {
  PaperOutlineComposerOptions,
  PencilMaterialMeta,
  SharedShaderUniforms,
  StyleKit,
  StyleKitOutlinePreset,
  StyleKitPresetKind,
};

interface InternalStyleKit extends StyleKit {
  _sharedUniforms: SharedShaderUniforms;
}

const PRESET_DEFAULTS: Record<StyleKitPresetKind, Partial<PencilMaterialOptions>> = {
  character: {
    hatchScale: 1.85,
    hatchStrength: 0.72,
    pigmentRoughness: 0.60,
    grainStrength: 0.90,
    outlineWeight: STYLE_KIT_OUTLINE_WEIGHTS.character,
  },
  flora: {
    surfacePattern: 'foliage',
    hatchScale: 1.95,
    hatchStrength: 0.74,
    pigmentRoughness: 0.58,
    grainStrength: 0.88,
    outlineWeight: STYLE_KIT_OUTLINE_WEIGHTS.flora,
  },
  wood: {
    surfacePattern: 'wood',
    hatchScale: 1.55,
    hatchStrength: 0.70,
    pigmentRoughness: 0.62,
    grainStrength: 0.92,
    outlineWeight: STYLE_KIT_OUTLINE_WEIGHTS.architecture,
  },
  brick: {
    surfacePattern: 'brick',
    hatchScale: 1.35,
    hatchStrength: 0.58,
    pigmentRoughness: 0.55,
    grainStrength: 0.82,
    outlineWeight: STYLE_KIT_OUTLINE_WEIGHTS.architecture,
  },
  earth: {
    surfacePattern: 'earth',
    hatchScale: 1.45,
    hatchStrength: 0.76,
    pigmentRoughness: 0.72,
    grainStrength: 0.96,
    outlineWeight: STYLE_KIT_OUTLINE_WEIGHTS.architecture,
  },
  water: {
    surfacePattern: 'water',
    hatchScale: 1.50,
    hatchStrength: 0.55,
    pigmentRoughness: 0.50,
    grainStrength: 0.82,
    outlineWeight: STYLE_KIT_OUTLINE_WEIGHTS.none,
  },
  ink: {
    hatchScale: 3.2,
    hatchStrength: 0.35,
    pigmentRoughness: 0.35,
    grainStrength: 0.45,
    outlineWeight: STYLE_KIT_OUTLINE_WEIGHTS.none,
    alwaysColored: true,
  },
};

/**
 * Creates the single shared hand-drawn colored-pencil StyleKit backing ALL materials,
 * 8fps periodic line boil, warm cream paper bleed-through, progressive color awakening,
 * and irregular hand-inked outline weights.
 */
export function createStyleKit(): StyleKit {
  const shared = createSharedShaderUniforms();
  let nextPartId = 1;

  const allocatePartId = (): number => {
    const id = nextPartId;
    nextPartId = nextPartId >= 31990 ? 1 : nextPartId + 1;
    return id;
  };

  const tagPartId = (obj: THREE.Object3D, id?: number): number => {
    const assigned = id !== undefined && id > 0 ? Math.floor(id) : allocatePartId();
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.userData.partId = assigned;
      }
    });
    obj.userData.partId = assigned;
    return assigned;
  };

  const kit: InternalStyleKit = {
    config: STYLE_KIT_CONFIG,
    sharedUniforms: shared,
    _sharedUniforms: shared,

    update(state: AnimationState, _camera?: THREE.Camera): void {
      syncSharedShaderUniforms(shared, state);
    },

    getColorWaveState(): ColorWaveState {
      return getColorWaveStateFromShared(shared);
    },

    createPencilMaterial(options: PencilMaterialOptions): THREE.ShaderMaterial {
      return createPencilMaterial(options, shared, options.partId ?? 0);
    },

    createPresetMaterial(
      kind: StyleKitPresetKind,
      options: PencilMaterialOptions,
    ): THREE.ShaderMaterial {
      const defaults = PRESET_DEFAULTS[kind];
      return createPencilMaterial(
        {
          ...defaults,
          ...options,
        },
        shared,
        options.partId ?? 0,
      );
    },

    createInkLineMaterial(options) {
      return createInkLineMaterial(shared, options);
    },

    createWaterMaterial(options?: WaterMaterialOptions): THREE.ShaderMaterial {
      return createWaterMaterial(options, shared);
    },

    createPaperSkyMaterial(): THREE.ShaderMaterial {
      return createPaperSkyMaterial(shared);
    },

    createRainbowMaterial(): THREE.ShaderMaterial {
      return createRainbowMaterial(shared);
    },

    createSunMaterial(): THREE.ShaderMaterial {
      return createSunMaterial(shared);
    },

    createCloudMaterial(): THREE.ShaderMaterial {
      return createCloudMaterial(shared);
    },

    createRainMaterial(): THREE.ShaderMaterial {
      return createRainMaterial(shared);
    },

    createLaunchStreakMaterial(): THREE.ShaderMaterial {
      return createLaunchStreakMaterial(shared);
    },

    setMaterialColorProgress(mat: THREE.Material, progress: number): void {
      setPencilMaterialColorProgress(mat, progress);
    },

    allocatePartId,
    tagPartId,
  };

  return kit;
}

/**
 * Backward-compatible ShaderSystem factory backed directly by the single shared StyleKit!
 */
export function createShaderSystem(): ShaderSystem {
  return createStyleKit();
}
