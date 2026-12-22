// Copies the demo into dist/ as a static site: npm run build
// It contains only what the page loads, plus the licenses, and works from any folder of any web server.
// Nothing is compiled or bundled. Three.js comes from node_modules, so the address map in index.html changes.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const THREE = 'node_modules/three/';
const COPIES = {
  'demo': 'demo',
  'src': 'src',
  'LICENSE': 'LICENSE',
  'THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md',
  [`${THREE}LICENSE`]: 'vendor/three/LICENSE',
  [`${THREE}build/three.module.js`]: 'vendor/three/three.module.js',
  [`${THREE}build/three.core.js`]: 'vendor/three/three.core.js',
  [`${THREE}examples/jsm/controls/OrbitControls.js`]: 'vendor/three/addons/controls/OrbitControls.js',
};
const ADDRESSES = {
  [`./${THREE}build/three.module.js`]: './vendor/three/three.module.js',
  [`./${THREE}examples/jsm/`]: './vendor/three/addons/',
};

export async function build(out) {
  await rm(out, { recursive: true, force: true });
  for (const [from, to] of Object.entries(COPIES)) {
    await mkdir(dirname(join(out, to)), { recursive: true });
    await cp(join(ROOT, from), join(out, to), { recursive: true });
  }
  let html = await readFile(join(ROOT, 'index.html'), 'utf8');
  for (const [from, to] of Object.entries(ADDRESSES)) html = html.replace(`"${from}"`, `"${to}"`);
  if (html.includes('node_modules')) throw new Error('index.html still points to node_modules: update ADDRESSES in scripts/build.mjs');
  await writeFile(join(out, 'index.html'), html);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await build(join(ROOT, 'dist'));
  console.log('The static site is in dist/. With npm start running, open http://localhost:5173/dist/index.html');
}
