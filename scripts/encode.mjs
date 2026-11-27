import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { synthesizeAudio } from './synth-audio.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUTPUT_ROOT = path.join(PROJECT_ROOT, 'output');

const FINAL_FRAMES_DIR = path.join(OUTPUT_ROOT, 'final_frames');
const AUDIO_WAV_PATH = path.join(OUTPUT_ROOT, 'audio.wav');
const FINAL_MP4_PATH = path.join(OUTPUT_ROOT, 'final.mp4');
const FINAL_CONTACT_SHEET = path.join(OUTPUT_ROOT, 'final_contact_sheet.png');
const FINAL_SIDE_BY_SIDE = path.join(OUTPUT_ROOT, 'final_side_by_side.png');
const REF_CONTACT_SHEET = path.join(PROJECT_ROOT, 'ref_contact_sheet.png');

const EXPECTED_FRAMES = 1080;
const FONT_PATH = 'C\\:/Windows/Fonts/arialbd.ttf';

function runCmd(cmd, args, label) {
  const res = spawnSync(cmd, args, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  if (res.error) {
    throw new Error(`${label} failed to spawn: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`${label} exited with code ${res.status}:\n${res.stderr || res.stdout}`);
  }
  return res;
}

function verifyAllFramesExist() {
  if (!fs.existsSync(FINAL_FRAMES_DIR)) {
    throw new Error(`Missing final frames directory: ${FINAL_FRAMES_DIR}. Run scripts/capture.mjs --mode=final first.`);
  }
  let missing = 0;
  let firstMissing = null;
  for (let i = 0; i < EXPECTED_FRAMES; i++) {
    const p = path.join(FINAL_FRAMES_DIR, `frame_${String(i).padStart(4, '0')}.png`);
    if (!fs.existsSync(p) || fs.statSync(p).size < 1024) {
      missing++;
      if (!firstMissing) firstMissing = p;
    }
  }
  if (missing > 0) {
    throw new Error(`Missing or invalid final frames: ${missing}/${EXPECTED_FRAMES} (first missing: ${firstMissing})`);
  }
  console.log(`[encode] Verified all ${EXPECTED_FRAMES} final PNG frames in ${FINAL_FRAMES_DIR}`);
}

function main() {
  fs.mkdirSync(OUTPUT_ROOT, { recursive: true });

  // 1) Verify frames exist
  verifyAllFramesExist();

  // 2) Synthesize procedural 36.0s 48kHz stereo soundtrack
  console.log('[encode] Synthesizing procedural soundtrack...');
  const audioInfo = synthesizeAudio(AUDIO_WAV_PATH);
  console.log('[encode] Audio ready:', JSON.stringify(audioInfo));

  // 3) Encode high-quality H.264 MP4 + AAC 192k stereo audio
  console.log('[encode] Encoding output/final.mp4 (1080x1080 @ 30fps, libx264 crf=16 slow, AAC 192k)...');
  runCmd(
    'ffmpeg',
    [
      '-y',
      '-framerate', '30',
      '-start_number', '0',
      '-i', path.join(FINAL_FRAMES_DIR, 'frame_%04d.png'),
      '-i', AUDIO_WAV_PATH,
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-crf', '16',
      '-preset', 'slow',
      '-movflags', '+faststart',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '48000',
      '-ac', '2',
      '-shortest',
      FINAL_MP4_PATH,
    ],
    'ffmpeg-encode'
  );

  // 4) Generate labeled 6x6 @ 1fps (exact integer seconds t=0,1..35 = n=0,30..1050) directly from output/final.mp4
  console.log('[encode] Generating 6x6 contact sheet from output/final.mp4...');
  const vf = [
    "select='not(mod(n\\,30))'",
    'setpts=N/TB',
    'scale=360:360:flags=lanczos',
    'drawbox=x=0:y=0:w=96:h=30:color=0x282624@0.82:t=fill',
    `drawtext=fontfile='${FONT_PATH}':text='00\\:%{eif\\:n\\:d\\:2}':x=10:y=6:fontsize=19:fontcolor=white`,
    'tile=6x6',
  ].join(',');

  runCmd(
    'ffmpeg',
    [
      '-y',
      '-i', FINAL_MP4_PATH,
      '-vf', vf,
      '-fps_mode', 'passthrough',
      '-frames:v', '1',
      '-update', '1',
      FINAL_CONTACT_SHEET,
    ],
    'ffmpeg-final-contact-sheet'
  );

  // 5) Also generate side-by-side vs ref_contact_sheet.png for easy Pass 4 review
  if (fs.existsSync(REF_CONTACT_SHEET)) {
    const filterComplex = [
      '[0:v]scale=1080:1080:flags=lanczos,pad=1080:1120:0:40:color=0x282624,' +
        `drawtext=fontfile='${FONT_PATH}':text='REFERENCE (ref_contact_sheet.png)':x=20:y=10:fontsize=22:fontcolor=white[left]`,
      '[1:v]scale=1080:1080:flags=lanczos,pad=1080:1120:0:40:color=0x282624,' +
        `drawtext=fontfile='${FONT_PATH}':text='FINAL ENCODED MP4 (final.mp4)':x=20:y=10:fontsize=22:fontcolor=white[right]`,
      'color=c=0x1e1c1a:s=8x1120:d=1[div]',
      '[left][div][right]hstack=inputs=3[out]',
    ].join(';');

    runCmd(
      'ffmpeg',
      [
        '-y',
        '-i', REF_CONTACT_SHEET,
        '-i', FINAL_CONTACT_SHEET,
        '-filter_complex', filterComplex,
        '-map', '[out]',
        '-frames:v', '1',
        FINAL_SIDE_BY_SIDE,
      ],
      'ffmpeg-final-side-by-side'
    );
  }

  // 6) Verify output/final.mp4 via ffprobe
  const probe = runCmd(
    'ffprobe',
    [
      '-v', 'error',
      '-show_entries', 'format=duration,size,bit_rate:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels,nb_frames',
      '-of', 'json',
      FINAL_MP4_PATH,
    ],
    'ffprobe-verify'
  );
  const parsed = JSON.parse(probe.stdout);
  console.log('[encode] ffprobe verification:', JSON.stringify(parsed, null, 2));
  console.log('[encode] COMPLETE:');
  console.log(`  MP4           : ${FINAL_MP4_PATH}`);
  console.log(`  Audio WAV     : ${AUDIO_WAV_PATH}`);
  console.log(`  Contact sheet : ${FINAL_CONTACT_SHEET}`);
  if (fs.existsSync(FINAL_SIDE_BY_SIDE)) {
    console.log(`  Side-by-side  : ${FINAL_SIDE_BY_SIDE}`);
  }
}

main();
