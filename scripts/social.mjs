// Creates the pictures for sharing in docs/social/. Needs ffmpeg for the videos (set FFMPEG_PATH if it is not on the PATH).
//   npm run social                   the preview for GitHub and both videos
//   npm run social preview           only one of: preview, wide, tall
//   npm run social wide 2 8.5 14     only these seconds, as pictures in .capture/, to check a change quickly
//
// As in capture.mjs, time only moves between one screenshot and the next, so the videos are smooth without a graphics card.

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startDemo } from './chrome.mjs';

const OUT = fileURLToPath(new URL('../docs/social/', import.meta.url));
const CAPTURE = fileURLToPath(new URL('../.capture/', import.meta.url));
const FPS = 30;
const [only, ...seconds] = process.argv.slice(2);

/** Runs in the page before anything else: a clock that moves only when told to. */
function fakeClock() {
  let now = 0, next = 1, frames = [];
  const timers = new Map();
  performance.now = () => now;
  window.requestAnimationFrame = (run) => { frames.push([next, run]); return next++; };
  window.cancelAnimationFrame = (id) => { frames = frames.filter(([other]) => other !== id); };
  window.setTimeout = (run, ms = 0) => { timers.set(next, { run, at: now + ms }); return next++; };
  window.clearTimeout = (id) => timers.delete(id);
  window.tick = (ms, draw = true) => {
    now += ms;
    for (const [id, { run, at }] of [...timers]) if (at <= now) { timers.delete(id); run(); }
    if (!draw) return;
    const due = frames;
    frames = [];
    for (const [, run] of due) run(now);
  };
}

/** The page without its controls. What a shot needs comes back with a class on the body. */
const STAGE = `
  body { display: block; overflow: hidden; }
  .stage { position: fixed; inset: 0; height: auto; display: block; }
  .stage::before, .stage::after { display: none; }
  .scene { position: absolute; inset: 0; height: auto; min-height: 0; }
  .intro > *, .lift, .shapes, .buttons, .directory header, .directory section:not(:first-child), .directory li:not(:first-child) { display: none !important; }
  .controls { visibility: hidden; }
  .grow .controls { visibility: visible; }
  .directory { position: fixed; z-index: 3; height: auto; border-radius: 10px; overflow: hidden; visibility: hidden; }
  .open .directory { visibility: visible; }
  .board { padding-bottom: 8px; } .board button { outline: none !important; }
  .caption, .name { position: fixed; z-index: 4; margin: 0; font-family: 'Barlow Semi Condensed', sans-serif; }
  .caption { font-weight: 600; line-height: 1.12; letter-spacing: -0.01em; text-wrap: balance; }
  .name { font-weight: 500; color: var(--muted); }`;
const FORMATS = {
  // Text on the left, building on the right.
  wide: { width: 1280, height: 720, css: `
    .stage::before { display: block; top: 0; bottom: 0; left: 440px; width: 120px; height: auto; background: linear-gradient(90deg, var(--page), transparent); }
    .scene { left: 440px; }
    .intro { height: 0; } .controls { left: 52px; bottom: 92px; }
    .size { width: 360px; } .size-head { font-size: 24px; } output { font-size: 84px; }
    .caption { left: 52px; top: 60px; width: 390px; font-size: 52px; }
    .name { left: 52px; bottom: 44px; font-size: 24px; }
    .directory { left: 40px; bottom: 96px; width: 320px; zoom: 1.2; }` },
  // Text above, building below.
  tall: { width: 720, height: 900, css: `
    .open .stage::before { content: ''; display: block; top: 168px; height: 50px; background: linear-gradient(var(--page), transparent); }
    .scene { top: 168px; bottom: 90px; } .grow .scene { bottom: 140px; } .open .scene { bottom: 290px; }
    .controls { position: absolute; left: 44px; right: 44px; bottom: 76px; padding: 0; }
    .size { width: 100%; } .size-head { font-size: 26px; } output { font-size: 84px; }
    .caption { left: 44px; right: 44px; top: 40px; font-size: 52px; }
    .name { left: 44px; bottom: 30px; font-size: 24px; }
    .directory { left: 34px; right: 34px; bottom: 64px; zoom: 1.3; }` },
};

// A shot: how long it lasts, the class of the body, what happens at its start and before each frame.
// Both functions run in the page; t goes from 0 to 1.
const SHOTS = [
  { seconds: 4.4, body: '', start() { caption('Each red pin is an AI agent that needs a person'); }, frame: () => turn(0.0042) },
  {
    seconds: 6.6, body: 'grow',
    start() { caption('Every desk is one agent. Hire more and the building grows'); hire(4); agentOffice.office.show('outside', { ms: 0 }); },
    frame(t) {
      const stops = [[0.08, 4], [0.24, 14], [0.34, 14], [0.52, 40], [0.6, 40], [0.8, 80], [1, 80]];
      const i = stops.findIndex(([end]) => t <= end), [end, to] = stops[i], [begin, from] = stops[i - 1] || [0, 4];
      const count = Math.round(from + (to - from) * ((t - begin) / (end - begin)));
      if (count !== agentOffice.simulation.size) hire(count);
      if (t > 0.86) turn(0.0042);
    },
  },
  {
    seconds: 6, body: 'open',
    start() { caption('Open the one that is stuck to see what it needs'); document.querySelector('[data-id="agent-08"]').click(); },
    frame(t) { if (t > 0.2) nearer(0.012); },
  },
];

/** Helpers for the shots, defined in the page. */
function helpers() {
  const { office } = window.agentOffice;
  const line = (className) => document.body.appendChild(Object.assign(document.createElement('p'), { className }));
  const text = line('caption');
  line('name').textContent = 'Agent Office 3D';
  window.caption = (words) => { text.textContent = words; };
  window.hire = (count) => { const slider = document.getElementById('count'); slider.value = count; slider.dispatchEvent(new Event('input')); };
  // Around the building, and closer to what the camera looks at.
  window.turn = (angle) => {
    const { x, z } = office.camera.position;
    office.camera.position.x = x * Math.cos(angle) + z * Math.sin(angle);
    office.camera.position.z = z * Math.cos(angle) - x * Math.sin(angle);
  };
  window.nearer = (step) => { office.camera.translateZ(-step); };
}

async function openStage(browser, url, { width, height, css }, scale) {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })).newPage();
  await page.addInitScript(fakeClock);
  await page.addInitScript((text) => document.addEventListener('DOMContentLoaded', () => { document.head.append(Object.assign(document.createElement('style'), { textContent: text })); }), STAGE + css);
  await page.goto(`${url}?paused&agents=80&theme=day&view=outside`);
  await page.waitForFunction(() => window.agentOffice, null, { polling: 50 });
  await page.evaluate(helpers);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function video(browser, url, name) {
  const page = await openStage(browser, url, FORMATS[name], 1.5);
  await page.evaluate((shots) => { window.shots = shots.map((shot) => shot.map((code) => (0, eval)(`(${code})`))); },
    SHOTS.map(({ start, frame }) => [String(start).replace(/^start/, 'function'), String(frame).replace(/^frame/, 'function')]));
  const frames = SHOTS.flatMap(({ seconds: length }, shot) => Array.from({ length: Math.round(length * FPS) }, (_, i, { length: count } = { length: Math.round(length * FPS) }) => ({ shot, first: i === 0, t: i / (count - 1) })));
  const folder = `${CAPTURE}${name}/`, wanted = seconds.map((s) => Math.round(s * FPS));
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const [i, frame] of frames.entries()) {
    if (frame.first) {
      await page.evaluate((name) => { document.body.className = name; }, SHOTS[frame.shot].body);
      await page.screenshot(); // not kept: it makes the browser lay out the page and tell the office its new size
    }
    await page.evaluate(([{ shot, first, t }, ms, draw]) => {
      const [start, move] = window.shots[shot];
      if (first) start();
      move(t);
      window.tick(ms, draw);
    }, [frame, 1000 / FPS, !wanted.length || wanted.some((w) => w >= i && w - i < 3)]);
    if (!wanted.length || wanted.includes(i)) await page.screenshot({ path: `${folder}${String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 95 });
  }
  await page.context().close();
  if (wanted.length) return;
  // The colour space is written in the file: without it some players show slightly different colours.
  const bt709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  const run = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-y', '-framerate', FPS, '-i', `${folder}%05d.jpg`, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', ...bt709, '-movflags', '+faststart', `${OUT}${name}-${FORMATS[name].width * 1.5}x${FORMATS[name].height * 1.5}.mp4`].map(String), { stdio: 'inherit' });
  const [code] = await once(run, 'close');
  if (code !== 0) throw new Error('ffmpeg failed. The frames are still in .capture/');
  console.log(`${name}: ${frames.length} frames, ${(frames.length / FPS).toFixed(1)} s`);
}

/** The picture GitHub shows when someone shares the repository. */
async function preview(browser, url) {
  const css = `
    .scene { left: 460px; }
    .caption { left: 72px; top: 214px; width: 480px; font-size: 76px; }
    .name { left: 72px; top: 318px; width: 440px; font-size: 32px; line-height: 1.3; text-wrap: balance; }`;
  const page = await openStage(browser, url, { width: 1280, height: 640, css }, 1);
  await page.evaluate(() => {
    caption('Agent Office 3D');
    document.querySelector('.name').textContent = 'See at a glance which AI agents need a person.';
    for (let i = 0; i < 30; i++) window.tick(34);
  });
  await page.screenshot({ path: `${OUT}preview-1280x640.png` });
  await page.context().close();
}

mkdirSync(OUT, { recursive: true });
const { browser, url, stop } = await startDemo(5195);
try {
  await Promise.all([
    (!only || only === 'preview') && preview(browser, url),
    ...Object.keys(FORMATS).filter((name) => !only || only === name).map((name) => video(browser, url, name)),
  ]);
} finally {
  await stop();
}
