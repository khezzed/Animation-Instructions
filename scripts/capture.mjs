import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUTPUT_ROOT = path.join(PROJECT_ROOT, 'output');
const REF_CONTACT_SHEET = path.join(PROJECT_ROOT, 'ref_contact_sheet.png');

const AUDIT_HERO_TIMES = [0, 4, 8, 10, 12, 13, 18, 19, 22, 26, 27, 28, 32, 33, 35.99];
const FONT_PATH = 'C\\:/Windows/Fonts/arialbd.ttf';

function parseArgs(argv) {
  const args = {
    mode: 'audit',
    pass: '1',
    workers: 4,
    forceSwiftShader: false,
    selfTest: false,
  };
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) args.mode = arg.slice('--mode='.length);
    else if (arg.startsWith('--pass=')) args.pass = arg.slice('--pass='.length);
    else if (arg.startsWith('--workers=')) args.workers = Math.max(1, parseInt(arg.slice('--workers='.length), 10) || 4);
    else if (arg === '--swiftshader') args.forceSwiftShader = true;
    else if (arg === '--self-test') args.selfTest = true;
  }
  return args;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function formatHeroFilename(t) {
  if (Number.isInteger(t)) {
    return `hero_${String(t).padStart(2, '0')}.png`;
  }
  const fixed = t.toFixed(2).replace('.', '_');
  const [whole, frac] = fixed.split('_');
  return `hero_${whole.padStart(2, '0')}_${frac}.png`;
}

function runFfmpeg(args, label = 'ffmpeg') {
  const res = spawnSync('ffmpeg', args, {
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

/**
 * Checks whether a captured PNG image is blank/black/uniform by sampling its
 * luminance statistics via FFmpeg. Fails fast if the WebGL canvas rendered blank.
 */
function verifyNonBlankImage(imagePath) {
  const stat = fs.statSync(imagePath);
  if (stat.size < 1024) {
    throw new Error(`Captured frame ${imagePath} is suspiciously small (${stat.size} bytes)`);
  }
  const res = spawnSync(
    'ffmpeg',
    [
      '-v', 'error',
      '-i', imagePath,
      '-vf', 'scale=64:64:flags=area',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgb24',
      '-',
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );
  if (res.status !== 0 || !res.stdout || res.stdout.length === 0) {
    throw new Error(`Failed to decode PNG for blank check: ${imagePath}`);
  }
  const data = res.stdout;
  let sum = 0;
  let sumSq = 0;
  let minVal = 255;
  let maxVal = 0;
  const n = data.length;
  for (let i = 0; i < n; i++) {
    const v = data[i];
    sum += v;
    sumSq += v * v;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const mean = sum / n;
  const variance = sumSq / n - mean * mean;
  const stdDev = Math.sqrt(Math.max(0, variance));
  if (maxVal < 5) {
    throw new Error(`Frame ${imagePath} is pure black (max channel=${maxVal})`);
  }
  if (stdDev < 0.8) {
    throw new Error(`Frame ${imagePath} is uniform/blank (mean=${mean.toFixed(1)}, stdDev=${stdDev.toFixed(2)})`);
  }
  return { mean, stdDev, minVal, maxVal };
}

async function probeWebGL2(browser) {
  const context = await browser.newContext({ viewport: { width: 128, height: 128 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  try {
    const info = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true });
      if (!gl) return { ok: false, reason: 'webgl2 context returned null' };
      gl.viewport(0, 0, 64, 64);
      gl.clearColor(0.25, 0.5, 0.75, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const px = new Uint8Array(4);
      gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
      const readbackOk = px[0] > 40 && px[1] > 100 && px[2] > 160 && px[3] === 255;
      return {
        ok: readbackOk,
        renderer: String(renderer),
        vendor: String(vendor),
        pixel: Array.from(px),
      };
    });
    return info;
  } finally {
    await context.close();
  }
}

async function launchWebGL2Browser(forceSwiftShader = false) {
  const candidates = forceSwiftShader
    ? [
        {
          name: 'ANGLE-SwiftShader',
          args: [
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--disable-dev-shm-usage',
          ],
        },
      ]
    : [
        {
          name: 'ANGLE-Vulkan',
          args: [
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            '--use-gl=angle',
            '--use-angle=vulkan',
            '--enable-unsafe-swiftshader',
            '--disable-dev-shm-usage',
          ],
        },
        {
          name: 'ANGLE-GL',
          args: [
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            '--use-gl=angle',
            '--use-angle=gl',
            '--enable-unsafe-swiftshader',
            '--disable-dev-shm-usage',
          ],
        },
        {
          name: 'ANGLE-D3D11',
          args: [
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            '--use-gl=angle',
            '--enable-unsafe-swiftshader',
            '--disable-dev-shm-usage',
          ],
        },
        {
          name: 'ANGLE-SwiftShader',
          args: [
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--disable-dev-shm-usage',
          ],
        },
      ];

  const errors = [];
  for (const candidate of candidates) {
    let browser;
    try {
      browser = await chromium.launch({
        headless: true,
        args: candidate.args,
      });
      const probe = await probeWebGL2(browser);
      if (probe.ok) {
        console.log(`[capture] WebGL2 backend OK (${candidate.name}): ${probe.renderer}`);
        return { browser, backend: candidate.name, renderer: probe.renderer };
      }
      errors.push(`${candidate.name}: probe failed (${JSON.stringify(probe)})`);
      await browser.close();
    } catch (err) {
      errors.push(`${candidate.name}: ${err instanceof Error ? err.message : String(err)}`);
      if (browser) {
        await browser.close().catch(() => {});
      }
    }
  }
  throw new Error(`Unable to launch Chromium with working WebGL2:\n${errors.join('\n')}`);
}

async function openReadyPage(browser, url, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const pageErrors = [];
  const consoleErrors = [];

  page.on('pageerror', (err) => {
    const msg = err?.stack || err?.message || String(err);
    pageErrors.push(msg);
    console.error(`[pageerror] ${msg}`);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      consoleErrors.push(text);
      console.error(`[console.error] ${text}`);
    }
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // Wait for window.__ready === true while failing fast on pageerror
  const start = Date.now();
  const timeoutMs = 60000;
  while (Date.now() - start < timeoutMs) {
    if (pageErrors.length > 0) {
      await context.close();
      throw new Error(`Page threw uncaught error during init:\n${pageErrors.join('\n')}`);
    }
    if (consoleErrors.length > 0) {
      await context.close();
      throw new Error(`Console error during init:\n${consoleErrors.join('\n')}`);
    }
    const ready = await page.evaluate(() => Boolean(window.__ready === true));
    if (ready) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  const isReady = await page.evaluate(() => Boolean(window.__ready === true));
  if (!isReady) {
    await context.close();
    throw new Error(`Timed out after ${timeoutMs}ms waiting for window.__ready === true`);
  }

  const hasSetTime = await page.evaluate(() => typeof window.__setTime === 'function');
  if (!hasSetTime) {
    await context.close();
    throw new Error('window.__setTime(seconds) function is missing on window');
  }

  const assertHealthy = (contextLabel) => {
    if (pageErrors.length > 0) {
      throw new Error(`Page error during ${contextLabel}:\n${pageErrors.join('\n')}`);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`Console error during ${contextLabel}:\n${consoleErrors.join('\n')}`);
    }
  };

  return { context, page, assertHealthy };
}

async function renderFrame(page, assertHealthy, timeSec, outPath) {
  await page.evaluate(async (t) => {
    await window.__setTime(t);
  }, timeSec);
  assertHealthy(`__setTime(${timeSec})`);
  await page.screenshot({ path: outPath, type: 'png' });
  assertHealthy(`screenshot(${timeSec})`);
}

function buildContactSheet(framePattern, outPath) {
  const vf = [
    'scale=360:360:flags=lanczos',
    'drawbox=x=0:y=0:w=96:h=30:color=0x282624@0.82:t=fill',
    `drawtext=fontfile='${FONT_PATH}':text='00\\:%{eif\\:n\\:d\\:2}':x=10:y=6:fontsize=19:fontcolor=white`,
    'tile=6x6',
  ].join(',');

  runFfmpeg(
    [
      '-y',
      '-framerate', '1',
      '-start_number', '0',
      '-i', framePattern,
      '-vf', vf,
      '-frames:v', '1',
      outPath,
    ],
    'contact-sheet'
  );
}

function buildSideBySide(refPath, oursPath, outPath, rightLabel) {
  if (!fs.existsSync(refPath)) {
    throw new Error(`Reference contact sheet not found: ${refPath}`);
  }
  const filterComplex = [
    '[0:v]scale=1080:1080:flags=lanczos,pad=1080:1120:0:40:color=0x282624,' +
      `drawtext=fontfile='${FONT_PATH}':text='REFERENCE (ref_contact_sheet.png)':x=20:y=10:fontsize=22:fontcolor=white[left]`,
    '[1:v]scale=1080:1080:flags=lanczos,pad=1080:1120:0:40:color=0x282624,' +
      `drawtext=fontfile='${FONT_PATH}':text='${rightLabel}':x=20:y=10:fontsize=22:fontcolor=white[right]`,
    'color=c=0x1e1c1a:s=8x1120:d=1[div]',
    '[left][div][right]hstack=inputs=3[out]',
  ].join(';');

  runFfmpeg(
    [
      '-y',
      '-i', refPath,
      '-i', oursPath,
      '-filter_complex', filterComplex,
      '-map', '[out]',
      '-frames:v', '1',
      outPath,
    ],
    'side-by-side'
  );
}

function buildLoopCheck(t00Path, t36Path, outPath) {
  // Compute PSNR/SSIM metrics between t=0 and t=36
  const metricRes = spawnSync(
    'ffmpeg',
    [
      '-i', t00Path,
      '-i', t36Path,
      '-lavfi', '[0:v][1:v]ssim;[0:v][1:v]psnr',
      '-f', 'null',
      '-',
    ],
    { encoding: 'utf8' }
  );
  const metricLog = (metricRes.stderr || '')
    .split(/\r?\n/)
    .filter((l) => l.includes('SSIM') || l.includes('PSNR'))
    .join('\n');

  const filterComplex = [
    '[0:v]scale=720:720:flags=lanczos,pad=720:760:0:40:color=0x282624,' +
      `drawtext=fontfile='${FONT_PATH}':text='LOOP START t=0.00s':x=16:y=10:fontsize=22:fontcolor=white[a]`,
    '[1:v]scale=720:720:flags=lanczos,pad=720:760:0:40:color=0x282624,' +
      `drawtext=fontfile='${FONT_PATH}':text='LOOP END t=36.00s':x=16:y=10:fontsize=22:fontcolor=white[b]`,
    '[0:v][1:v]blend=all_mode=difference,lutrgb=r=val*5:g=val*5:b=val*5,scale=720:720:flags=lanczos,pad=720:760:0:40:color=0x282624,' +
      `drawtext=fontfile='${FONT_PATH}':text='ABS DIFF x5 (black = identical)':x=16:y=10:fontsize=22:fontcolor=white[d]`,
    'color=c=0x1e1c1a:s=6x760:d=1[s1]',
    'color=c=0x1e1c1a:s=6x760:d=1[s2]',
    '[a][s1][b][s2][d]hstack=inputs=5[out]',
  ].join(';');

  runFfmpeg(
    [
      '-y',
      '-i', t00Path,
      '-i', t36Path,
      '-filter_complex', filterComplex,
      '-map', '[out]',
      '-frames:v', '1',
      outPath,
    ],
    'loop-check'
  );

  return metricLog;
}

async function runAuditMode(browser, url, passId) {
  const passDir = path.join(OUTPUT_ROOT, `pass_${passId}`);
  const framesDir = path.join(passDir, 'frames');
  const heroesDir = path.join(passDir, 'heroes');
  ensureDir(framesDir);
  ensureDir(heroesDir);

  console.log(`[capture] Audit Pass ${passId}: rendering 36 frames @ 540x540...`);
  const tStart = Date.now();

  // 1) 36 audit frames @ 540x540
  {
    const { context, page, assertHealthy } = await openReadyPage(browser, url, 540, 540);
    try {
      for (let i = 0; i < 36; i++) {
        const framePath = path.join(framesDir, `frame_${String(i).padStart(2, '0')}.png`);
        await renderFrame(page, assertHealthy, i, framePath);
        if (i === 0) {
          const stats = verifyNonBlankImage(framePath);
          console.log(`[capture] Frame 00 blank-check OK (mean=${stats.mean.toFixed(1)}, std=${stats.stdDev.toFixed(1)})`);
        }
      }
    } finally {
      await context.close();
    }
  }

  // 2) High-res 1080x1080 hero close-ups
  console.log(`[capture] Audit Pass ${passId}: rendering ${AUDIT_HERO_TIMES.length} hero frames @ 1080x1080...`);
  const heroPaths = [];
  {
    const { context, page, assertHealthy } = await openReadyPage(browser, url, 1080, 1080);
    try {
      for (const t of AUDIT_HERO_TIMES) {
        const heroPath = path.join(heroesDir, formatHeroFilename(t));
        await renderFrame(page, assertHealthy, t, heroPath);
        heroPaths.push(heroPath);
      }
      verifyNonBlankImage(heroPaths[0]);
    } finally {
      await context.close();
    }
  }

  // 3) Contact sheet + Side-by-side
  const contactSheetPath = path.join(OUTPUT_ROOT, `pass_${passId}_contact_sheet.png`);
  const sideBySidePath = path.join(OUTPUT_ROOT, `pass_${passId}_side_by_side.png`);
  buildContactSheet(path.join(framesDir, 'frame_%02d.png'), contactSheetPath);
  buildSideBySide(REF_CONTACT_SHEET, contactSheetPath, sideBySidePath, `OURS (Pass ${passId})`);

  const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
  console.log(`[capture] Audit Pass ${passId} complete in ${elapsedSec}s`);
  console.log(`  Contact sheet: ${contactSheetPath}`);
  console.log(`  Side-by-side : ${sideBySidePath}`);
  console.log(`  Frames dir   : ${framesDir}`);
  console.log(`  Heroes dir   : ${heroesDir} (${heroPaths.length} files)`);
}

async function runFinalMode(browser, url, workerCount) {
  const finalFramesDir = path.join(OUTPUT_ROOT, 'final_frames');
  ensureDir(finalFramesDir);

  const TOTAL_FRAMES = 1080; // 36.0s @ 30fps (t = 0/30 .. 1079/30)
  const effectiveWorkers = Math.min(workerCount, 8);
  console.log(`[capture] Final render: ${TOTAL_FRAMES} frames @ 1080x1080 (30fps) using ${effectiveWorkers} worker tabs...`);
  const tStart = Date.now();

  let completed = 0;
  let firstChecked = false;
  let nextIndex = 0;

  const workerFn = async (workerId) => {
    const { context, page, assertHealthy } = await openReadyPage(browser, url, 1080, 1080);
    try {
      while (true) {
        const idx = nextIndex++;
        if (idx >= TOTAL_FRAMES) break;
        const t = idx / 30;
        const framePath = path.join(finalFramesDir, `frame_${String(idx).padStart(4, '0')}.png`);
        await renderFrame(page, assertHealthy, t, framePath);
        if (!firstChecked && idx === 0) {
          firstChecked = true;
          const stats = verifyNonBlankImage(framePath);
          console.log(`[capture] Final frame 0000 blank-check OK (mean=${stats.mean.toFixed(1)}, std=${stats.stdDev.toFixed(1)})`);
        }
        completed++;
        if (completed % 90 === 0 || completed === TOTAL_FRAMES) {
          const elapsed = (Date.now() - tStart) / 1000;
          const fps = (completed / Math.max(0.01, elapsed)).toFixed(2);
          console.log(`[capture] Progress: ${completed}/${TOTAL_FRAMES} frames (${((completed / TOTAL_FRAMES) * 100).toFixed(1)}%, ${fps} fps)`);
        }
      }
    } finally {
      await context.close();
    }
  };

  await Promise.all(Array.from({ length: effectiveWorkers }, (_, i) => workerFn(i)));

  // Seamless loop verification: t=0.0 vs t=36.0
  console.log('[capture] Rendering seamless loop check frames (t=0.0 vs t=36.0)...');
  const loopT00 = path.join(OUTPUT_ROOT, 'loop_t00.png');
  const loopT36 = path.join(OUTPUT_ROOT, 'loop_t36.png');
  const loopCheck = path.join(OUTPUT_ROOT, 'loop_check.png');
  {
    const { context, page, assertHealthy } = await openReadyPage(browser, url, 1080, 1080);
    try {
      await renderFrame(page, assertHealthy, 0.0, loopT00);
      await renderFrame(page, assertHealthy, 36.0, loopT36);
    } finally {
      await context.close();
    }
  }
  const metrics = buildLoopCheck(loopT00, loopT36, loopCheck);

  const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
  console.log(`[capture] Final 1080-frame render complete in ${elapsedSec}s`);
  console.log(`  Final frames : ${finalFramesDir}`);
  console.log(`  Loop t=0.0   : ${loopT00}`);
  console.log(`  Loop t=36.0  : ${loopT36}`);
  console.log(`  Loop check   : ${loopCheck}`);
  if (metrics) {
    console.log(`[capture] Loop similarity metrics:\n${metrics}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  ensureDir(OUTPUT_ROOT);

  if (args.selfTest) {
    const { browser, backend, renderer } = await launchWebGL2Browser(args.forceSwiftShader);
    await browser.close();
    console.log(`[capture] Self-test PASSED: backend=${backend}, renderer=${renderer}`);
    return;
  }

  // Start local Vite server programmatically on an OS-assigned free port
  const viteServer = await createServer({
    root: PROJECT_ROOT,
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
    },
    logLevel: 'error',
  });
  await viteServer.listen();

  const address = viteServer.httpServer?.address();
  if (!address || typeof address === 'string') {
    await viteServer.close();
    throw new Error('Failed to bind local Vite dev server to TCP port');
  }
  const url = `http://127.0.0.1:${address.port}/?capture=1`;
  console.log(`[capture] Vite server ready at ${url}`);

  let browser;
  try {
    const launched = await launchWebGL2Browser(args.forceSwiftShader);
    browser = launched.browser;

    if (args.mode === 'audit') {
      await runAuditMode(browser, url, args.pass);
    } else if (args.mode === 'final') {
      await runFinalMode(browser, url, args.workers);
    } else {
      throw new Error(`Unknown --mode=${args.mode}. Expected 'audit' or 'final'.`);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    await viteServer.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[capture] FATAL:', err);
  process.exit(1);
});
