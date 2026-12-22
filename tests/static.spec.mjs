// The static version as GitHub Pages serves it: only the files in dist/, under a sub-path.
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, sep } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { build } from '../scripts/build.mjs';

const BASE = '/agent-office-3d/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
let folder, server, address, served, problems;

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'agent-office-'));
  await build(folder);
  server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const file = pathname.startsWith(BASE) ? pathname.slice(BASE.length) || 'index.html' : null;
    const body = file && await readFile(join(folder, file)).catch(() => null);
    if (body) served.add(file);
    res.writeHead(body ? 200 : 404, { 'content-type': (body && TYPES[extname(file)]) || 'text/plain' }).end(body || 'Not found');
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  address = `http://127.0.0.1:${server.address().port}${BASE}`;
});
test.afterAll(async () => { server?.close(); await rm(folder, { recursive: true, force: true }); });

test.beforeEach(({ page }) => {
  served = new Set();
  problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on('request', (r) => { if (!r.url().startsWith(address)) problems.push(`outside the site: ${r.url()}`); });
});
test.afterEach(() => expect(problems).toEqual([]));

const stats = (page) => page.evaluate(() => window.agentOffice.office.stats());
const open = async (page, query = '') => {
  await page.goto(address + query);
  await expect.poll(async () => (await stats(page)).framesDrawn).toBeGreaterThan(0);
};

test('the static version works from a sub-path and has no file it does not need', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Tower/ }).click();
  expect(await stats(page)).toMatchObject({ agents: 80, shape: 'tower', floors: 5 });
  await page.locator('[data-id="agent-08"]').click();
  await expect(page.locator('.detail p')).toContainText('Someone has to');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => fetch(document.querySelector('link[rel=icon]').href)); // some browsers without a window skip the icon
  await open(page, '?source=demo/agents.json');
  await expect.poll(async () => (await stats(page)).agents).toBe(8);

  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(folder.length + 1).split(sep).join('/'));
  expect(files.filter((f) => !served.has(f)).sort()).toEqual(['LICENSE', 'THIRD_PARTY_NOTICES.md', 'demo/fonts/OFL.txt', 'vendor/three/LICENSE']);
});

test.describe('phone', () => {
  test.use(phone);
  test('the static version works on a phone', async ({ page }) => {
    await open(page);
    expect((await stats(page)).compact).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= screen.width)).toBe(true); // innerWidth would grow with the content
    await page.getByRole('button', { name: /Tower/ }).tap();
    expect((await stats(page)).floors).toBe(5);
  });
});
