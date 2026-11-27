import * as THREE from 'three';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import { buildFox } from './fox';
import { buildFrog } from './frog';
import { buildFish } from './fish';
import { buildMole } from './mole';
import { buildSnail } from './snail';

/**
 * Builds and integrates all 5 storybook hero characters:
 * - Tier 2: Sleeping / Waking Orange Fox (src/characters/fox.ts)
 * - Tier 4: Giant Plump Green Frog (src/characters/frog.ts)
 * - Tier 5: Breaching Textured Blue Fish (src/characters/fish.ts)
 * - Tier 6: Popping Mole & Dirt Mound (src/characters/mole.ts)
 * - Tier 7: Giant Purple Snail with Spiral Chute Shell (src/characters/snail.ts)
 */
export function buildCharacters(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'StorybookCharacters';

  const fox = buildFox(ctx);
  const frog = buildFrog(ctx);
  const fish = buildFish(ctx);
  const mole = buildMole(ctx);
  const snail = buildSnail(ctx);

  const handles: SceneModuleHandle[] = [fox, frog, fish, mole, snail];
  for (const h of handles) {
    group.add(h.group);
  }

  return {
    group,
    update(state: AnimationState): void {
      for (const h of handles) {
        h.update(state);
      }
    },
  };
}

export { buildFox, buildFrog, buildFish, buildMole, buildSnail };
