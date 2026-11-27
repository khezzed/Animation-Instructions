import * as THREE from 'three';
import type { AnimationState } from './types';
import { ANCHORS, tierPos } from './constants';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const u = clamp01((x - e0) / (e1 - e0));
  return u * u * (3 - 2 * u);
}

export interface CameraRig {
  camera: THREE.PerspectiveCamera;
  update(state: AnimationState): void;
  getShotName(t: number): string;
}

// Reusable scratch vectors (zero per-frame GC churn)
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();
const _tgtA = new THREE.Vector3();
const _tgtB = new THREE.Vector3();
const _finalPos = new THREE.Vector3();
const _finalTgt = new THREE.Vector3();

// Exact Beat 1 / Beat 12c Wide Establishing Pose (00:00 === 00:35 === 00:36!)
// Elevated ~22.6-deg pitch naturally foreshortens the front cutaway skirt & opens all 7 ROYGBIV terrace bands (ref_00!)
const WIDE_CAM_POS = new THREE.Vector3(0, 25.8, 33.4);
const WIDE_CAM_TGT = new THREE.Vector3(0, 9.8, -5.0);
const WIDE_CAM_FOV = 44;

/**
 * Exact 12-beat camera choreography matching EVERY single frame of ref_contact_sheet.png
 * (ref_00..ref_35): intentional cinematic cuts between hero moments, silky motion within shots,
 * and guaranteed identical framing at t=0.0 and t=36.0!
 */
export function createCameraRig(): CameraRig {
  const camera = new THREE.PerspectiveCamera(WIDE_CAM_FOV, 1.0, 0.15, 160);
  camera.position.copy(WIDE_CAM_POS);
  camera.lookAt(WIDE_CAM_TGT);

  function getShotName(t: number): string {
    if (t < 1.55) return '01_establishing_wide';
    if (t < 3.60) return '02_cloud_droplet_birth';
    if (t < 7.45) return '03_tier1_toadstools_tulips';
    if (t < 8.58) return '04_tier1_to_tier2_uturn';
    if (t < 12.50) return '05_tier2_fox_wakeup';
    if (t < 13.75) return '06_tier3_bouncing_sunflowers';
    if (t < 16.48) return '07_tier3_daisies_uturn';
    if (t < 18.42) return '08a_tier4_ferns_frog_gulp';
    if (t < 19.58) return '08b_frog_squint_closeup';
    if (t < 20.55) return '08c_frog_spit_wide';
    if (t < 23.40) return '09a_tier5_pond_fish_breach';
    if (t < 24.62) return '09b_tier5_trestle_chute';
    if (t < 27.60) return '10_tier6_bellflowers_mole';
    if (t < 29.48) return '11a_tier7_purple_snail';
    if (t < 31.38) return '11b_well_spout_gate_drop';
    if (t < 32.68) return '12a_well_pumpkin_catapult';
    if (t < 33.76) return '12b_cloud_seven_dots';
    return '12c_finale_rainbow_wide';
  }

  function update(state: AnimationState): void {
    const t = state.t;
    let fov = 38;

    // -------------------------------------------------------------------------
    // BEAT 1 (00:00 - 00:01.55): Wide Establishing Shot (ref_00, ref_01)
    // -------------------------------------------------------------------------
    if (t < 1.55) {
      _finalPos.copy(WIDE_CAM_POS);
      _finalTgt.copy(WIDE_CAM_TGT);
      fov = WIDE_CAM_FOV;
    }

    // -------------------------------------------------------------------------
    // BEAT 2 (00:01.55 - 00:03.60): Tight Raincloud Underside & Falling Droplet (ref_02, ref_03)
    // -------------------------------------------------------------------------
    else if (t < 3.60) {
      const u = smoothstep(1.55, 3.55, t);
      const cx = ANCHORS.cloudCenterRain.x + 0.1;
      const cz = ANCHORS.cloudCenterRain.z;
      // Cloud belly drops ~15% lower into upper frame at t=2.0 (ref_02!), then tracks down smoothly at t=3.0 (ref_03!)
      _posA.set(cx - 0.15, 14.42, cz + 5.75);
      _tgtA.set(cx + 0.05, 14.52, cz + 0.3);
      _posB.set(cx - 0.05, 12.95, cz + 5.85);
      _tgtB.set(cx + 0.05, 12.75, cz + 0.3);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = 35;
    }

    // -------------------------------------------------------------------------
    // BEAT 3 (00:03.60 - 00:07.45): Tier 1 Red Toadstools -> Smooth Pan Left Past Tulips (ref_04..07)
    // -------------------------------------------------------------------------
    else if (t < 7.45) {
      const startLook = tierPos(11.6, 0.435 * Math.PI, 10.22);
      const startCam = tierPos(5.75, 0.435 * Math.PI, 10.35);

      // Smooth independent pan from toadstools onto tulip row so orb visibly rolls right->left between 00:06 & 00:07 (ref_06..07!)
      const panIn = smoothstep(5.10, 5.75, t);
      const tulipDrift = smoothstep(5.75, 7.40, t);
      const tulipTheta = lerp(0.565 * Math.PI, 0.618 * Math.PI, tulipDrift);
      const trackLook = tierPos(11.55, tulipTheta, 9.75);
      const trackCam = tierPos(6.55, tulipTheta - 0.015 * Math.PI, 9.85);

      _finalPos.lerpVectors(startCam, trackCam, panIn);
      _finalTgt.lerpVectors(startLook, trackLook, panIn);
      fov = lerp(40, 37, panIn);
    }

    // -------------------------------------------------------------------------
    // BEAT 4 (00:07.45 - 00:08.58): High 3/4 Top-Down on Tier 1->2 Wooden U-Turn (ref_08!)
    // -------------------------------------------------------------------------
    else if (t < 8.58) {
      const u = smoothstep(7.45, 8.55, t);
      const uturnFocus = tierPos(10.62, 0.668 * Math.PI, 8.28);
      _posA.set(uturnFocus.x + 0.65, uturnFocus.y + 3.45, uturnFocus.z + 3.35);
      _posB.set(uturnFocus.x + 0.82, uturnFocus.y + 3.25, uturnFocus.z + 3.50);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.copy(uturnFocus);
      fov = 42;
    }

    // -------------------------------------------------------------------------
    // BEAT 5 (00:08.58 - 00:12.50): Tier 2 Mushrooms -> Push-In Hero Sleeping/Waking Fox (ref_09..12!)
    // -------------------------------------------------------------------------
    else if (t < 12.50) {
      const pushU = smoothstep(8.75, 10.15, t);
      const wideCam = tierPos(5.4, 0.555 * Math.PI, 9.35);
      const wideTgt = tierPos(10.2, 0.535 * Math.PI, 8.20);
      const heroCam = tierPos(6.15, 0.508 * Math.PI, 9.18);
      const heroTgt = tierPos(10.25, 0.495 * Math.PI, 8.38);
      _finalPos.lerpVectors(wideCam, heroCam, pushU);
      _finalTgt.lerpVectors(wideTgt, heroTgt, pushU);
      const flickTilt = smoothstep(11.3, 12.1, t) * 0.25;
      _finalTgt.y += flickTilt;
      fov = lerp(37, 34, pushU);
    }

    // -------------------------------------------------------------------------
    // BEAT 6 (00:12.50 - 00:13.75): 3 Stair-Stepped Giant Bouncing Sunflowers (ref_13!)
    // -------------------------------------------------------------------------
    else if (t < 13.75) {
      const u = smoothstep(12.50, 13.70, t);
      // Raised +0.35 Y so monochrome frog eyeballs disappear cleanly below bottom-left of hero_13!
      const sfMid = ANCHORS.sunflowerBases[1];
      _posA.set(sfMid.x + 0.30, 8.58, sfMid.z + 5.72);
      _posB.set(sfMid.x - 0.20, 8.42, sfMid.z + 5.72);
      _tgtA.set(sfMid.x + 0.20, 8.36, sfMid.z);
      _tgtB.set(sfMid.x - 0.25, 8.18, sfMid.z);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = 40;
    }

    // -------------------------------------------------------------------------
    // BEAT 7 (00:13.75 - 00:16.48): Diagonal Sweep Along Tier 3 Daisies -> Tier 3->4 Left U-Turn (ref_14..16!)
    // -------------------------------------------------------------------------
    else if (t < 16.48) {
      const u = smoothstep(13.75, 16.35, t);
      // Shifted slightly right at start for generous orb margin on ref_14 while keeping diagonal sweep to U-turn!
      const camStart = tierPos(4.75, 0.455 * Math.PI, 9.18);
      const tgtStart = tierPos(8.62, 0.568 * Math.PI, 6.88);
      const camEnd = tierPos(4.15, 0.665 * Math.PI, 8.15);
      const tgtEnd = tierPos(7.72, 0.688 * Math.PI, 5.98);
      _finalPos.lerpVectors(camStart, camEnd, u);
      _finalTgt.lerpVectors(tgtStart, tgtEnd, u);
      fov = lerp(44, 41, u);
    }

    // -------------------------------------------------------------------------
    // BEAT 8a (00:16.48 - 00:18.42): Tier 4 Ferns, Whole Frog & Uncolored Pond Below-Left (ref_17, ref_18!)
    // -------------------------------------------------------------------------
    else if (t < 18.42) {
      const u = smoothstep(16.48, 18.25, t);
      // Pulled back ~25% & aimed slightly left-down so ref_17 fits orb+frog and hero_18 frames frog+ferns+monochrome pond!
      const camStart = tierPos(2.35, 0.570 * Math.PI, 8.18);
      const tgtStart = tierPos(6.85, 0.538 * Math.PI, 5.52);
      const camEnd = tierPos(2.45, 0.550 * Math.PI, 7.92);
      const tgtEnd = tierPos(6.85, 0.518 * Math.PI, 5.55);
      _finalPos.lerpVectors(camStart, camEnd, u);
      _finalTgt.lerpVectors(tgtStart, tgtEnd, u);
      fov = lerp(44, 42, u);
    }

    // -------------------------------------------------------------------------
    // BEAT 8b (00:18.42 - 00:19.58): Tight Hero Close-Up Frog Cheek Puff & Squint (ref_19!)
    // -------------------------------------------------------------------------
    else if (t < 19.58) {
      const u = smoothstep(18.42, 19.50, t);
      const fp = ANCHORS.frogPad;
      _posA.set(fp.x - 1.35, fp.y + 1.55, fp.z + 2.85);
      _posB.set(fp.x - 1.15, fp.y + 1.48, fp.z + 2.55);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.set(fp.x - 0.12, fp.y + 0.92, fp.z + 0.05);
      fov = 34;
    }

    // -------------------------------------------------------------------------
    // BEAT 8c (00:19.58 - 00:20.55): Pull-Back Wider-Left Frog Spit High Arc (ref_20!)
    // -------------------------------------------------------------------------
    else if (t < 20.55) {
      const u = smoothstep(19.58, 20.50, t);
      const camStart = tierPos(1.55, 0.575 * Math.PI, 8.20);
      const tgtStart = tierPos(6.60, 0.528 * Math.PI, 6.45);
      const camEnd = tierPos(1.45, 0.560 * Math.PI, 8.15);
      const tgtEnd = tierPos(6.55, 0.525 * Math.PI, 6.68);
      _finalPos.lerpVectors(camStart, camEnd, u);
      _finalTgt.lerpVectors(tgtStart, tgtEnd, u);
      fov = 50;
    }

    // -------------------------------------------------------------------------
    // BEAT 9a (00:20.55 - 00:23.40): Tier 5 Pebble Pond Splash & Breaching Blue Fish (ref_21..23!)
    // -------------------------------------------------------------------------
    else if (t < 23.40) {
      const u = smoothstep(21.25, 23.25, t);
      const camStart = tierPos(1.75, 0.468 * Math.PI, 6.42);
      const tgtStart = tierPos(5.85, 0.470 * Math.PI, 5.18);
      const camEnd = tierPos(1.95, 0.535 * Math.PI, 6.22);
      const tgtEnd = tierPos(5.85, 0.520 * Math.PI, 4.78);
      _finalPos.lerpVectors(camStart, camEnd, u);
      _finalTgt.lerpVectors(tgtStart, tgtEnd, u);
      fov = lerp(43, 39, u);
    }

    // -------------------------------------------------------------------------
    // BEAT 9b (00:23.40 - 00:24.62): Curved Elevated Wooden Trestle Chute — Clean Left-Front Sightline (ref_24!)
    // -------------------------------------------------------------------------
    else if (t < 24.62) {
      const u = smoothstep(23.40, 24.58, t);
      // Positioned cleanly to the LEFT-FRONT of the Tier 5->6 trestle chute (x~-4.85, >2.5u clear of left gantry post at x=-2.35!),
      // looking diagonally right-back along the sweeping chute, A-frame legs, blue pond, and green ferns (exact match to ref_24!)
      _posA.set(-4.85, 5.75, -0.85);
      _posB.set(-4.95, 5.45, -0.75);
      _tgtA.set(-2.55, 3.65, -4.15);
      _tgtB.set(-2.65, 3.42, -4.10);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = 44;
    }

    // -------------------------------------------------------------------------
    // BEAT 10 (00:24.62 - 00:27.60): 5 Drooping Indigo Bellflowers -> Popping Mole Mound (ref_25..27!)
    // -------------------------------------------------------------------------
    else if (t < 27.60) {
      // Positioned cleanly INSIDE gantry z (z=-1.35..-1.55, zero gantry post occlusion!) and high (y=5.18..4.85)
      // so ZERO snail eyeballs ever enter frame_25/hero_26, all 5 bellflowers fit cleanly, and hero_27 breathes nicely!
      const u = smoothstep(24.75, 27.25, t);
      _posA.set(-0.62, 5.18, -1.35);
      _tgtA.set(-0.62, 3.88, -4.35);
      _posB.set(0.95, 4.82, -1.52);
      _tgtB.set(1.06, 3.55, -4.08);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = lerp(47, 40, u);
    }

    // -------------------------------------------------------------------------
    // BEAT 11a (00:27.60 - 00:29.48): Hero Giant Purple Snail Spiral Chute (ref_28, ref_29!)
    // -------------------------------------------------------------------------
    else if (t < 29.48) {
      const u = smoothstep(27.60, 29.40, t);
      const sp = ANCHORS.snailPos;
      // Pulled slightly back & left so BOTH giant goofy eyeballs have generous left margin (ref_28, ref_29!)
      _posA.set(sp.x - 1.72, sp.y + 2.22, sp.z + 3.58);
      _posB.set(sp.x - 1.88, sp.y + 2.08, sp.z + 3.65);
      _tgtA.set(sp.x - 0.58, sp.y + 1.05, sp.z - 0.05);
      _tgtB.set(sp.x - 0.68, sp.y + 0.94, sp.z - 0.05);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = 42;
    }

    // -------------------------------------------------------------------------
    // BEAT 11b (00:29.48 - 00:31.38): Well Spout Gate & Seesaw Dish Overhead Angle (ref_30, ref_31!)
    // -------------------------------------------------------------------------
    else if (t < 31.38) {
      const u = smoothstep(29.48, 31.30, t);
      // Generous headroom so orb rolling along Tier 7 well-rim track is 100% inside frame_30 & mid-drop in frame_31!
      _posA.set(-0.22, 3.72, 2.92);
      _posB.set(-0.28, 3.58, 2.98);
      _tgtA.set(-1.12, 1.24, -0.84);
      _tgtB.set(-1.14, 1.02, -0.82);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = 45;
    }

    // -------------------------------------------------------------------------
    // BEAT 12a (00:31.38 - 00:32.68): Open Brick Well, Pumpkin Drop & Vertical Rainbow Streak (ref_32!)
    // -------------------------------------------------------------------------
    else if (t < 32.68) {
      const u = smoothstep(31.38, 32.60, t);
      _posA.set(0.0, 3.65, 7.65);
      _posB.set(0.0, 3.85, 7.85);
      _tgtA.set(0.0, 2.35, -1.2);
      _tgtB.set(0.0, 2.70, -1.2);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = 44;
    }

    // -------------------------------------------------------------------------
    // BEAT 12b (00:32.68 - 00:33.76): High Finale Cloud with 7 ROYGBIV Crayon Dots + Well Gantry Below (ref_33!)
    // -------------------------------------------------------------------------
    else if (t < 33.76) {
      const u = smoothstep(32.68, 33.70, t);
      // Giant smooth cloud fills upper ~55% while revealing vibrant tiers + wooden well gantry below (ref_33!)
      _posA.set(0.0, 18.6, 14.6);
      _posB.set(0.0, 18.8, 15.0);
      _tgtA.set(0.0, 8.8, -6.4);
      _tgtB.set(0.0, 9.0, -6.6);
      _finalPos.lerpVectors(_posA, _posB, u);
      _finalTgt.lerpVectors(_tgtA, _tgtB, u);
      fov = 48;
    }

    // -------------------------------------------------------------------------
    // BEAT 12c (00:33.76 - 00:36.00): Exact Establishing Wide Match (ref_34, ref_35 -> ref_00!)
    // -------------------------------------------------------------------------
    else {
      _finalPos.copy(WIDE_CAM_POS);
      _finalTgt.copy(WIDE_CAM_TGT);
      fov = WIDE_CAM_FOV;
    }

    camera.position.copy(_finalPos);
    camera.lookAt(_finalTgt);
    if (Math.abs(camera.fov - fov) > 0.001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  return { camera, update, getShotName };
}
