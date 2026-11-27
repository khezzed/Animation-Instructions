import * as THREE from 'three';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import { buildTier1Red } from './tier1Red';
import { buildTier2Orange } from './tier2Orange';
import { buildTier3Yellow } from './tier3Yellow';
import { buildTier4Green } from './tier4Green';
import { buildTier5BluePond } from './tier5BluePond';
import { buildTier6Indigo } from './tier6Indigo';
import { buildTier7Violet } from './tier7Violet';

export {
  buildTier1Red,
  buildTier2Orange,
  buildTier3Yellow,
  buildTier4Green,
  buildTier5BluePond,
  buildTier6Indigo,
  buildTier7Violet,
};

/**
 * Builds all 7 tiers of hand-drawn botanical props, mushrooms, giant bouncing sunflowers,
 * uncurling ferns, pebble-rimmed blue pond, individually blooming indigo bellflowers,
 * and violet lupine clusters across the semicircular amphitheater.
 */
export function buildFlora(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'flora-root';

  const tierModules: SceneModuleHandle[] = [
    buildTier1Red(ctx),
    buildTier2Orange(ctx),
    buildTier3Yellow(ctx),
    buildTier4Green(ctx),
    buildTier5BluePond(ctx),
    buildTier6Indigo(ctx),
    buildTier7Violet(ctx),
  ];

  for (const mod of tierModules) {
    group.add(mod.group);
  }

  return {
    group,
    update(state: AnimationState) {
      for (const mod of tierModules) {
        mod.update(state);
      }
    },
  };
}
