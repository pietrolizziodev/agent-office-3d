// Shared by measure.mjs and capture.mjs: starts the demo server and a Chrome.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

export async function startDemo(port) {
  const server = spawn(process.execPath, [fileURLToPath(new URL('serve.mjs', import.meta.url))], { env: { ...process.env, PORT: port, HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('The demo server did not start'))); });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: process.env.GPU ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  return { browser, url: `http://127.0.0.1:${port}/`, stop: async () => { await browser.close(); server.kill(); } };
}
