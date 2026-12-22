// Prints the numbers used in the README. GPU=1 uses the real graphics card.
import { cpus, totalmem, platform, release } from 'node:os';
import { startDemo } from './chrome.mjs';

const { browser, url, stop } = await startDemo(5198);
try {
  const probe = await browser.newPage();
  const renderer = await probe.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  await probe.close();
  console.log(`Machine: ${cpus()[0].model.trim()}, ${cpus().length} threads, ${Math.round(totalmem() / 2 ** 30)} GB, ${platform()} ${release()}`);
  console.log(`Chrome ${browser.version()}, renderer: ${renderer}\n`);

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const load = (query) => page.goto(`${url}?paused&theme=day&${query}`).then(() => page.waitForFunction(() => window.agentOffice.office.stats().framesDrawn > 0));
  const stats = () => page.evaluate(() => window.agentOffice.office.stats());

  console.log('agents  shape       view     draw calls  triangles');
  for (const agents of [3, 20, 50, 80]) {
    for (const view of ['inside', 'outside']) {
      await load(`agents=${agents}&view=${view}&rest=1`);
      await page.waitForTimeout(400);
      const s = await stats();
      console.log(`${String(agents).padEnd(7)} ${s.shape.padEnd(11)} ${view.padEnd(8)} ${String(s.drawCalls).padEnd(11)} ${s.triangles}`);
    }
  }

  // CPU time of every Chrome process over ten seconds, moving and at rest.
  const cdp = await browser.newBrowserCDPSession();
  const metrics = await page.context().newCDPSession(page);
  await metrics.send('Performance.enable');
  const cpu = async () => (await cdp.send('SystemInfo.getProcessInfo')).processInfo.reduce((sum, p) => sum + p.cpuTime, 0);
  const script = async () => (await metrics.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value;
  const seconds = 10;
  console.log('\n80 agents, inside, 1280x720, 10 s');
  for (const [name, rest] of [['moving', 600000], ['at rest', 500]]) {
    await load(`agents=80&rest=${rest}`);
    await page.waitForTimeout(3000);
    const before = [await cpu(), await script(), (await stats()).framesDrawn];
    await page.waitForTimeout(seconds * 1000);
    const after = [await cpu(), await script(), (await stats()).framesDrawn];
    const frames = after[2] - before[2];
    console.log(`${name.padEnd(8)} frames ${frames}, CPU ${(((after[0] - before[0]) / seconds) * 100).toFixed(1)}% of one core`
      + (frames ? `, JavaScript ${(((after[1] - before[1]) * 1000) / frames).toFixed(2)} ms per frame` : ''));
  }
} finally {
  await stop();
}
