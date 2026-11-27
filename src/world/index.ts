import * as THREE from 'three';
import type { AnimationState, BuildContext, SceneModuleHandle } from '../types';
import { buildAmphitheater } from './amphitheater';
import { buildTracks } from './tracks';
import { buildWellMechanism } from './wellMechanism';
import { buildSkyElements } from './skyElements';

/**
 * Master factory for all 3D environment architecture, tracks, central well mechanism, and sky props.
 */
export function buildWorld(ctx: BuildContext): SceneModuleHandle {
  const group = new THREE.Group();
  group.name = 'worldRoot';

  const amphitheater = buildAmphitheater(ctx);
  const tracks = buildTracks(ctx);
  const wellMechanism = buildWellMechanism(ctx);
  const skyElements = buildSkyElements(ctx);

  group.add(amphitheater);
  group.add(tracks);
  group.add(wellMechanism.group);
  group.add(skyElements.group);

  function update(state: AnimationState): void {
    wellMechanism.update(state);
    skyElements.update(state);
  }

  return { group, update };
}
