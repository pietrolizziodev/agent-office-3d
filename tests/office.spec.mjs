import { test as base, expect } from '@playwright/test';

// Every test fails if the page logs an error, throws, or misses a file.
const test = base.extend({
  problems: [async ({ page }, use) => {
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /THREE/.test(m.text()))) problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    await use(problems);
    expect(problems).toEqual([]);
  }, { auto: true }],
});

const stats = (page) => page.evaluate(() => window.agentOffice.office.stats());
const open = async (page, query) => {
  await page.goto(`/?seed=7&${query}`);
  await expect.poll(async () => (await stats(page)).framesDrawn).toBeGreaterThan(0);
};
const instances = (page, name) => page.evaluate((n) => window.agentOffice.office.scene.getObjectByName(n).count, name);
const capColor = (page, i) => page.evaluate((k) => {
  const { array } = window.agentOffice.office.scene.getObjectByName('caps').instanceColor;
  return [...array.slice(k * 3, k * 3 + 3)].map((v) => Math.round(v * 100));
}, i);

for (const [count, shape, floors] of [[3, 'room', 1], [14, 'open-plan', 1], [38, 'warehouse', 1], [80, 'tower', 5]]) {
  test(`${count} agents make a ${shape}`, async ({ page }) => {
    await open(page, `paused&agents=${count}`);
    expect(await stats(page)).toMatchObject({ agents: count, shape, floors });
    expect(await instances(page, 'bodies')).toBe(count);
    await expect(page.locator('#board [data-id]')).toHaveCount(count);
    await expect(page.locator('#shapes [aria-pressed=true]')).toHaveAttribute('data-shape', shape);
  });
}

test('the slider grows the building without a reload', async ({ page }) => {
  await open(page, 'paused&agents=3&rest=500');
  const seen = [];
  for (const value of ['20', '21', '51', '80', '3']) {
    await page.locator('#count').fill(value);
    const s = await stats(page);
    seen.push([s.agents, s.shape, s.floors]);
  }
  expect(seen).toEqual([[20, 'open-plan', 1], [21, 'warehouse', 1], [51, 'tower', 4], [80, 'tower', 5], [3, 'room', 1]]);
});

test('a status change reaches the scene, the legend and the directory', async ({ page }) => {
  await open(page, 'paused&agents=8');
  const change = (status, needsAttention = false) => page.evaluate(([s, n]) => {
    const { show, simulation } = window.agentOffice;
    show(simulation.list().map((a) => ({ ...a, needsAttention: false, status: 'working' })).map((a, i) => (i === 4 ? { ...a, status: s, needsAttention: n } : a)));
  }, [status, needsAttention]);
  const colors = new Set();
  for (const status of ['working', 'waiting', 'error', 'stopped']) {
    await change(status);
    colors.add(String(await capColor(page, 4)));
    expect((await stats(page)).byStatus[status]).toBe(status === 'working' ? 8 : 1);
    await expect(page.locator('#board li', { has: page.locator('[data-id="agent-05"]') })).toHaveAttribute('data-status', status);
  }
  expect(colors.size).toBe(4);
  await change('error', true);
  await expect.poll(() => instances(page, 'pins')).toBe(1);
  await expect(page.locator('#legend [data-status=attention] b')).toHaveText('1');
});

test('pins of agents on different floors do not cover each other', async ({ page }) => {
  await open(page, 'paused&agents=80&view=outside');
  await page.evaluate(() => {
    const { show, simulation } = window.agentOffice; // the same desk on all five floors
    show(simulation.list().map((a, i) => ({ ...a, status: i % 16 === 7 ? 'error' : 'working', needsAttention: i % 16 === 7 })));
  });
  await expect.poll(() => instances(page, 'pins')).toBe(5);
  const xs = await page.evaluate(() => {
    const { array } = window.agentOffice.office.scene.getObjectByName('pins').instanceMatrix;
    return [0, 1, 2, 3, 4].map((i) => array[i * 16 + 12]).sort((a, b) => a - b);
  });
  for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThan(0.8);
});

test('the simulated data changes on its own', async ({ page }) => {
  await open(page, 'agents=14');
  const snapshot = () => page.evaluate(() => JSON.stringify(window.agentOffice.simulation.list()));
  const before = await snapshot();
  await expect.poll(snapshot, { timeout: 15_000 }).not.toBe(before);
});

test('clicking a desk selects its agent, also after the team has grown', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 1400 });
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no camera flights: positions are final at once
  await open(page, 'paused&agents=3');
  // Aim at the monitor in a large window: a near miss on a figure is forgiven, which would hide a broken raycast.
  const clickMonitor = async (index, id) => {
    const at = await page.evaluate((i) => {
      const { scene, camera } = window.agentOffice.office;
      const mesh = scene.getObjectByName('screens');
      const matrix = mesh.matrixWorld.clone();
      mesh.getMatrixAt(i, matrix);
      const p = mesh.position.clone().setFromMatrixPosition(matrix).project(camera);
      const r = document.querySelector('#scene canvas').getBoundingClientRect();
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
    }, index);
    await page.mouse.click(at.x, at.y);
    expect((await stats(page)).selected).toBe(id);
    await expect(page.locator(`[data-id="${id}"]`)).toHaveAttribute('aria-expanded', 'true');
  };
  await clickMonitor(2, 'agent-03');
  // Three.js caches the picking bounds at the first render, here with three desks. Five more are hired after that.
  await page.locator('#count').fill('8');
  await clickMonitor(4, 'agent-05');
  await page.mouse.click(30, 330);
  expect((await stats(page)).selected).toBe(null);
});

test('a tap next to an agent still finds it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'paused&agents=80');
  const at = await page.evaluate(() => window.agentOffice.office.locate('agent-14'));
  await page.mouse.click(at.x + 4, at.y + 18);
  expect((await stats(page)).selected).toBe('agent-14');
});

test('the directory opens the floor of the chosen agent', async ({ page }) => {
  await open(page, 'paused&agents=80&view=outside');
  await page.locator('[data-id="agent-40"]').click();
  expect(await stats(page)).toMatchObject({ view: 'inside', floor: 2, selected: 'agent-40' });
});

test('the scene rests, draws one frame for new data, and wakes on input', async ({ page }) => {
  await open(page, 'paused&agents=3&rest=600');
  await expect.poll(async () => (await stats(page)).resting, { timeout: 20_000 }).toBe(true);
  const frames = async () => (await stats(page)).framesDrawn;
  await page.waitForTimeout(300);
  const atRest = await frames();
  await page.waitForTimeout(1000);
  expect(await frames()).toBe(atRest);
  await page.evaluate(() => window.agentOffice.show(window.agentOffice.simulation.list().map((a) => ({ ...a, status: 'error' }))));
  await page.waitForTimeout(700);
  expect(await frames()).toBe(atRest + 1);
  await page.mouse.move(400, 330);
  await page.mouse.move(420, 340);
  await expect.poll(frames).toBeGreaterThan(atRest + 2);
});

test('stays at 30 frames per second when the browser hands frames over late', async ({ page }) => {
  // A busy computer can deliver a frame with the time of the screen refresh before it.
  await page.addInitScript(() => {
    const refresh = 1000 / 60;
    window.requestAnimationFrame = (run) => setTimeout(() => run(Math.floor(performance.now() / refresh) * refresh));
    window.cancelAnimationFrame = clearTimeout;
  });
  await page.setViewportSize({ width: 800, height: 450 });
  await open(page, 'agents=3');
  await page.waitForTimeout(500);
  const { drawn, seconds } = await page.evaluate(async () => {
    const { office } = window.agentOffice, first = office.stats().framesDrawn, start = performance.now();
    await new Promise((done) => setTimeout(done, 3000));
    return { drawn: office.stats().framesDrawn - first, seconds: (performance.now() - start) / 1000 };
  });
  expect(drawn / seconds).toBeGreaterThan(15);
  expect(drawn / seconds).toBeLessThan(31);
});

test('an agent can be handled from the directory', async ({ page }) => {
  await open(page, 'paused&agents=14');
  await page.locator('[data-id="agent-08"]').click();
  await page.getByRole('button', { name: 'Mark as handled' }).click();
  expect((await stats(page)).needsAttention).toBe(0);
});

test('live updates do not move the directory under the mouse', async ({ page }) => {
  await open(page, 'paused&agents=14');
  const row = page.locator('[data-id="agent-10"]');
  await page.locator('[data-id="agent-12"]').click(); // open: its description has to follow the status
  await row.hover();
  const before = (await row.boundingBox()).y;
  await page.evaluate(() => {
    const { show, simulation } = window.agentOffice; // another agent starts to need a person, which adds a row above
    show(simulation.list().map((a) => (a.id === 'agent-12' ? { ...a, status: 'error', message: 'Access expired.', needsAttention: true } : a)), { live: true });
  });
  expect((await row.boundingBox()).y).toBe(before);
  await expect(page.locator('[data-id="agent-12"] small')).toHaveText('Error');
  await expect(page.locator('.detail p')).toContainText('Access expired.');
  await page.mouse.move(400, 330);
  await expect.poll(async () => (await row.boundingBox()).y).not.toBe(before);
});

test('agents can come from a JSON file', async ({ page }) => {
  await open(page, 'source=demo/agents.json');
  await expect.poll(async () => (await stats(page)).agents).toBe(8);
  await expect(page.getByText('Shift lead')).toBeVisible();
});

test('dispose leaves nothing behind', async ({ page }) => {
  await open(page, 'paused&agents=14');
  await page.evaluate(() => window.agentOffice.office.dispose());
  await expect(page.locator('#scene canvas')).toHaveCount(0);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('fits the screen, uses less detail and has touch-size buttons', async ({ page }) => {
    await open(page, 'paused&agents=80');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= screen.width)).toBe(true); // innerWidth would grow with the content
    expect((await stats(page)).compact).toBe(true);
    for (const button of await page.locator('.stage button:visible').all()) {
      const box = await button.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await page.locator('[data-id="agent-40"]').tap();
    expect((await stats(page)).floor).toBe(2);
  });
});
