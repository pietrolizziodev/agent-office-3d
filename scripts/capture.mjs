// Creates the screenshots and the demo video in docs/. Needs ffmpeg for the video (set FFMPEG_PATH if it is not on the PATH).
//   node scripts/capture.mjs            screenshots and video
//   node scripts/capture.mjs shots      screenshots only
//   node scripts/capture.mjs video      video only
//
// The video is not a screen recording. The page runs on a fake clock that moves forward one frame at a time, and every
// frame is a screenshot. It comes out smooth even on a machine without a graphics card.

import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startDemo } from './chrome.mjs';

const DOCS = fileURLToPath(new URL('../docs/', import.meta.url));
const FRAMES = fileURLToPath(new URL('../.capture/', import.meta.url));
const FPS = 25;
const GIF = [8.2, 18.2]; // seconds of the video that become the GIF
const only = process.argv[2];

const { browser, url, stop } = await startDemo(only === 'video' ? 5196 : 5197);
try {
  if (only !== 'video') await screenshots();
  if (only !== 'shots') await video();
} finally {
  await stop();
}

async function screenshots() {
  const take = async (name, query, options, act) => {
    const context = await browser.newContext({ deviceScaleFactor: 2, reducedMotion: 'reduce', ...options });
    const page = await context.newPage();
    await page.goto(`${url}?paused&${query}`);
    await page.waitForFunction(() => window.agentOffice?.office.stats().framesDrawn > 0);
    await page.evaluate(() => document.fonts.ready);
    if (act) await act(page);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${DOCS}${name}.png` });
    await context.close();
    console.log(`docs/${name}.png`);
  };
  const desktop = { viewport: { width: 1280, height: 720 } };
  await take('open-plan', 'agents=20&theme=day', desktop, (page) => page.locator('[data-id="agent-08"]').click());
  await take('tower-night', 'agents=80&theme=night&view=outside', desktop);
  await take('phone', 'agents=14&theme=day', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
}

async function video() {
  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  await page.clock.install({ time: 0 });
  await page.goto(`${url}?agents=14&theme=day`);
  await page.waitForFunction(() => window.agentOffice);
  await page.evaluate(() => {
    const cursor = document.createElement('div');
    cursor.id = 'cursor';
    cursor.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M4 2v19l5-4.600 3.300 7.300 3.500-1.600-3.200-7.100H20z" fill="#1d2426" stroke="#fff" stroke-width="1.600"/></svg>';
    cursor.style.cssText = 'position:fixed;left:-4px;top:-2px;z-index:99;pointer-events:none';
    document.body.append(cursor);
  });

  let frame = 0;
  let mouse = { x: 560, y: 760 };
  const tick = async () => {
    await page.clock.runFor(1000 / FPS);
    await page.screenshot({ path: `${FRAMES}${String(frame++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92 });
  };
  const hold = async (seconds) => { for (let i = 0; i < seconds * FPS; i++) await tick(); };
  const place = async (x, y) => {
    mouse = { x, y };
    await page.mouse.move(x, y);
    await page.evaluate(([cx, cy]) => { document.getElementById('cursor').style.transform = `translate(${cx}px, ${cy}px)`; }, [x, y]);
  };
  const glide = async (x, y, seconds) => {
    const from = mouse, steps = Math.round(seconds * FPS);
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, e = u * u * (3 - 2 * u);
      await place(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
      await tick();
    }
  };
  const centre = async (selector) => { const b = await page.locator(selector).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const click = async (selector, seconds = 0.8) => {
    await glide(...(await centre(selector)), seconds);
    await page.mouse.down(); await tick(); await page.mouse.up();
  };
  const slideTo = async (count, seconds) => {
    const b = await page.locator('#count').boundingBox();
    await glide(b.x + 12 + ((count - 3) / 77) * (b.width - 24), b.y + b.height / 2, seconds);
  };

  await place(mouse.x, mouse.y);
  await hold(1.6);
  const pin = await page.evaluate(() => window.agentOffice.office.locate('agent-08'));
  await glide(pin.x, pin.y, 1); // the broken agent, in the scene
  await page.mouse.down(); await tick(); await page.mouse.up();
  await hold(1.2);
  await click('.detail button', 0.9); // mark as handled
  await hold(1.2);
  await click('#view');
  await hold(1.5);
  await slideTo(14, 0.8); // grow: warehouse, then tower
  await page.mouse.down();
  await slideTo(38, 1.3);
  await hold(1.2);
  await slideTo(80, 1.8);
  await page.mouse.up();
  await hold(1.2);
  await glide(620, 330, 0.6); // look around
  await page.mouse.down();
  await glide(562, 335, 0.9);
  await glide(678, 330, 1.3);
  await page.mouse.up();
  await hold(0.3);
  await click('#lift button:nth-child(2)', 0.8); // fourth floor
  await hold(1.8);
  await click('#theme', 0.7);
  await hold(1.2);
  await click('#view', 0.4);
  await hold(2);
  await context.close();
  console.log(`${frame} frames, ${(frame / FPS).toFixed(1)} s`);

  const ffmpeg = (args) => {
    const run = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${FRAMES}%05d.jpg`, ...args], { stdio: 'inherit' });
    if (run.status !== 0) throw new Error('ffmpeg failed. The frames are still in .capture/');
  };
  ffmpeg(['-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${DOCS}demo.mp4`]);
  // GitHub does not play an mp4 that lives in the repository inside a README, so the growth part is also a GIF.
  ffmpeg(['-vf', `select='between(t,${GIF[0]},${GIF[1]})',setpts=N/${FPS}/TB,fps=10,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, `${DOCS}growth.gif`]);
  console.log('docs/demo.mp4, docs/growth.gif');
}
