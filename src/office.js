// createOffice(host): renderer, camera, picking and the frame loop. The building lives in building.js,
// desks and agents in crew.js.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { normalizeAgents, STATUSES } from './agents.js';
import { planOffice } from './layout.js';
import { readPalette } from './palette.js';
import { createBuilding } from './building.js';
import { createCrew } from './crew.js';
import { fitBox, smooth } from './camera.js';

const OUTSIDE = { tower: new THREE.Vector3(0.8, 0.5, 1), low: new THREE.Vector3(0.62, 0.36, 1) };
const INSIDE = new THREE.Vector3(0.5, 0.86, 0.9);

/**
 * @param {HTMLElement} host element that receives the canvas; give it a size and position: relative
 * @param {object} [options]
 * @param {boolean} [options.compact] lower detail for phones
 * @param {number} [options.restAfterMs=30000] stop the loop after this long without input
 * @param {boolean} [options.reducedMotion] defaults to the system setting
 * @param {() => {top?: number, right?: number, bottom?: number, left?: number}} [options.padding]
 *   pixels covered by your interface; the building is framed in what is left
 *
 * The host fires "agentselect" when the user clicks: event.detail.agent is the agent, or null for an empty spot.
 */
export function createOffice(host, options = {}) {
  const compact = options.compact ?? false;
  const still = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const restAfterMs = options.restAfterMs ?? 30000;
  const frameMs = 1000 / (compact ? 24 : 30);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, compact ? 2 : 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // only things that stand still cast shadows: redraw the map when they change
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  const label = document.createElement('div');
  label.className = 'agent-office-label';
  label.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
  label.hidden = true;
  host.append(canvas, label);

  const scene = new THREE.Scene();
  const world = new THREE.Group();
  scene.add(world);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 700);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !still;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 6;
  controls.maxDistance = 260;
  controls.screenSpacePanning = false;

  // ---------- materials, geometry, light ----------
  let palette = readPalette(host);
  const materials = {
    solid: new THREE.MeshLambertMaterial(),
    figure: new THREE.MeshLambertMaterial(),
    head: new THREE.MeshLambertMaterial(),
    foliage: new THREE.MeshLambertMaterial({ flatShading: true }),
    flat: new THREE.MeshBasicMaterial(),
    window: new THREE.MeshBasicMaterial(),
    glass: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.24, depthWrite: false }),
    contact: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2, depthWrite: false }),
    smoke: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.55, depthWrite: false }),
    attention: new THREE.MeshLambertMaterial(),
    ground: new THREE.ShadowMaterial({ opacity: 0.16 }),
    selection: new THREE.MeshBasicMaterial(),
  };
  const round = compact ? 10 : 18;
  // A turned wooden figure: wide foot, narrow shoulders.
  const profile = [[0, 0], [0.27, 0], [0.3, 0.05], [0.29, 0.35], [0.25, 0.7], [0.19, 0.92], [0.1, 1], [0, 1]];
  const geometry = {
    box: new THREE.BoxGeometry(1, 1, 1),
    leaf: new THREE.IcosahedronGeometry(1, 1),
    body: new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), round),
    head: new THREE.SphereGeometry(0.25, round, compact ? 8 : 12),
    cap: new THREE.SphereGeometry(0.27, round, compact ? 5 : 7, 0, Math.PI * 2, 0, Math.PI * 0.46),
    arm: new THREE.CapsuleGeometry(0.068, 0.36, 3, compact ? 6 : 8).translate(0, -0.2, 0),
    disc: new THREE.CircleGeometry(0.42, 20),
    puff: new THREE.IcosahedronGeometry(1, 1),
    mast: new THREE.CylinderGeometry(0.045, 0.045, 1, 8),
    pin: new THREE.SphereGeometry(1, 16, 12),
  };
  const sky = new THREE.HemisphereLight(0xffffff, 0xffffff, 2);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(compact ? 1024 : 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sky, sun, sun.target);

  // The ground only shows shadows, so it blends into the page background with no horizon line.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), materials.ground);
  ground.position.y = -0.2;
  ground.receiveShadow = true;
  scene.add(ground);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.045, 6, 40).rotateX(Math.PI / 2), materials.selection);
  ring.visible = false;
  world.add(ring);

  function applyPalette() {
    scene.background = palette.background;
    const luminance = palette.background.getHSL({}).l;
    sky.color.set('#ffffff').lerp(palette.background, 0.25);
    sky.groundColor.copy(palette.floor).multiplyScalar(0.75);
    sky.intensity = luminance > 0.4 ? 1.75 : 1.9;
    sun.intensity = luminance > 0.4 ? 1.65 : 1.2;
    for (const [material, color] of [['head', 'head'], ['foliage', 'foliage'], ['window', 'window'], ['glass', 'glass'], ['contact', 'contact'],
      ['smoke', 'smoke'], ['attention', 'attention'], ['selection', 'selection'], ['ground', 'shadow']]) materials[material].color.copy(palette[color]);
  }
  applyPalette();

  // ---------- state ----------
  const crew = createCrew(world, palette, { geometry, materials, compact, still });
  let agents = [], plan = planOffice(0), building = null, selectedId = null;
  let view = 'inside', floor = 0, touched = false, disposed = false;
  let flight = null, growth = null;

  const indexById = (id) => agents.findIndex((a) => a.id === id);

  function rebuild() {
    building?.dispose();
    building = createBuilding(plan, palette, { geometry, materials });
    world.add(building.group);
    const reach = Math.max(plan.width, plan.depth, plan.height) * 0.95 + 6;
    sun.position.set(reach * 0.75, reach * 1.35, reach * 0.55);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  function applyView() {
    const open = view === 'inside' ? floor : null;
    building.showFloor(open);
    crew.showFloor(open);
    renderer.shadowMap.needsUpdate = true;
  }

  function frameFor(name) {
    const w = plan.width / 2, d = plan.depth / 2;
    if (name === 'outside') {
      const top = plan.height + (plan.shape === 'tower' ? 5 : 1);
      return fitBox(camera, new THREE.Box3(new THREE.Vector3(-w - 1.5, 0, -d - 1.5), new THREE.Vector3(w + 1.5, top, d + 1.5)), plan.shape === 'tower' ? OUTSIDE.tower : OUTSIDE.low);
    }
    const y = floor * plan.floorHeight;
    return fitBox(camera, new THREE.Box3(new THREE.Vector3(-w, y, -d), new THREE.Vector3(w, y + Math.min(plan.floorHeight, 4) * 0.8, d)), INSIDE);
  }

  // ---------- camera moves ----------
  function flyTo({ position, target }, ms) {
    finishFlight();
    if (still || !ms) {
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
      requestFrame();
      return Promise.resolve();
    }
    return new Promise((done) => {
      flight = { fromPosition: camera.position.clone(), fromTarget: controls.target.clone(), position, target, start: performance.now(), ms, done };
      requestFrame();
    });
  }
  function finishFlight() { const f = flight; flight = null; f?.done(); }

  // ---------- frame loop ----------
  // Capped at 30 fps with a timer, because a live requestAnimationFrame keeps the browser awake at full rate.
  // After restAfterMs without input the loop stops. New data then draws exactly one frame: a dashboard left open
  // on a second screen stays correct and costs almost nothing.
  let raf = 0, timer = 0, running = false, resting = false;
  let clock = 0, lastFrame = null, lastInput = performance.now();
  let framesDrawn = 0, fps = 0, fpsCount = 0, fpsSince = performance.now();

  let drawing = false, again = false; // the controls fire "change" while a frame is being drawn: do not start a second loop

  function requestFrame() {
    if (drawing) again = true;
    else if (running && !raf && !timer) raf = requestAnimationFrame(frame);
  }
  function wake() { lastInput = performance.now(); requestFrame(); }

  function frame(now) {
    raf = 0;
    if (!running || document.hidden) { lastFrame = null; return; }
    // A busy computer can deliver a frame with the time of the refresh before it: too early, wait for the next one.
    if (lastFrame != null && now - lastFrame < frameMs - 4) { raf = requestAnimationFrame(frame); return; }
    drawing = true;
    again = false;
    const idle = !flight && !growth && controls.state === -1 && (still || now - lastInput > restAfterMs);
    const dt = lastFrame == null ? 0 : Math.min(100, now - lastFrame);
    if (!still && !idle) clock += dt;

    if (flight) {
      const u = Math.min(1, Math.max(0, (now - flight.start) / flight.ms)), e = smooth(u);
      camera.position.lerpVectors(flight.fromPosition, flight.position, e);
      controls.target.lerpVectors(flight.fromTarget, flight.target, e);
      if (u >= 1) finishFlight();
    }
    if (growth) {
      const u = Math.min(1, Math.max(0, (now - growth.start) / growth.ms));
      world.scale.y = growth.from + (1 - growth.from) * smooth(u);
      renderer.shadowMap.needsUpdate = true;
      if (u >= 1) { growth = null; world.scale.y = 1; }
    }
    controls.update();
    crew.update(clock, idle || still ? Infinity : dt);
    placeSelection();
    renderer.render(scene, camera);

    drawing = false;

    framesDrawn++; fpsCount++;
    if (now - fpsSince >= 1000) { fps = Math.round((fpsCount * 1000) / (now - fpsSince)); fpsCount = 0; fpsSince = now; }
    resting = idle;
    if (idle) {
      lastFrame = null; fps = 0; fpsCount = 0;
      if (again) requestFrame();
      return;
    }
    lastFrame = now;
    timer = setTimeout(() => { timer = 0; requestFrame(); }, Math.max(0, frameMs - (performance.now() - now) - 4));
  }

  // ---------- selection ----------
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const v = new THREE.Vector3(), towardsViewer = new THREE.Vector3();

  function placeSelection() {
    const i = selectedId == null ? -1 : indexById(selectedId);
    const shown = i >= 0 && view === 'inside' && crew.isShown(i);
    ring.visible = shown;
    if (!shown) { label.hidden = true; return; }
    crew.foot(i, ring.position);
    // Just below the ring, where it hides neither the agent nor its screen.
    v.copy(ring.position).addScaledVector(towardsViewer.set(0, 0, 1).applyQuaternion(camera.quaternion).setY(0).normalize(), 0.8).project(camera);
    label.hidden = v.z > 1;
    const w = host.clientWidth, h = host.clientHeight, half = label.offsetWidth / 2 + 8;
    const x = Math.min(w - half, Math.max(half, ((v.x + 1) / 2) * w)), y = Math.min(h - label.offsetHeight - 8, ((1 - v.y) / 2) * h);
    label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, 4px)`;
  }

  function agentAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    pointer.set(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    const people = crew.pickable();
    const walls = building.solids.filter((m) => { for (let o = m; o; o = o.parent) if (!o.visible) return false; return true; });
    const hit = raycaster.intersectObjects([...people, ...walls], false)
      .find((h) => !people.includes(h.object) || crew.isShown(crew.indexOf(h)));
    if (hit && people.includes(hit.object)) return agents[crew.indexOf(hit)];
    if (view === 'outside') return null;
    // Fingers are less precise than a mouse: accept the closest agent within reach of the tap.
    let best = null, bestDistance = 26;
    agents.forEach((a, i) => {
      if (!crew.isShown(i)) return;
      crew.anchor(i, v); v.y -= 0.7; v.project(camera);
      const distance = Math.hypot(((v.x + 1) / 2) * r.width - (clientX - r.left), ((1 - v.y) / 2) * r.height - (clientY - r.top));
      if (distance < bestDistance) { best = a; bestDistance = distance; }
    });
    return best;
  }

  function select(id, { fly = false } = {}) {
    const i = id == null ? -1 : indexById(String(id));
    selectedId = i >= 0 ? agents[i].id : null;
    label.textContent = i >= 0 ? agents[i].name : '';
    requestFrame();
    if (i < 0 || !fly) return Promise.resolve();
    wake();
    const desk = plan.desks[i];
    view = 'inside';
    floor = desk.floor;
    applyView();
    touched = true;
    // These two walk around, so show their whole floor.
    if (agents[i].type === 'supervisor' || agents[i].type === 'technician') return flyTo(frameFor('inside'), 900);
    const at = new THREE.Vector3(desk.x + 0.3, floor * plan.floorHeight + 1, desk.z + 0.4);
    return flyTo({ target: at, position: at.clone().addScaledVector(INSIDE.clone().normalize(), camera.aspect < 1 ? 19 : 15) }, 1000);
  }

  // ---------- input ----------
  const listeners = new AbortController();
  const on = (target, type, fn, extra) => target.addEventListener(type, fn, { signal: listeners.signal, ...extra });
  let down = null;
  on(canvas, 'pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; finishFlight(); wake(); });
  on(canvas, 'pointermove', wake, { passive: true });
  on(canvas, 'wheel', () => { touched = true; finishFlight(); wake(); }, { passive: true });
  on(canvas, 'pointerup', (e) => {
    const moved = !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6;
    down = null;
    if (moved) { touched = true; return; }
    if (!building) return;
    const agent = agentAt(e.clientX, e.clientY);
    select(agent?.id ?? null);
    host.dispatchEvent(new CustomEvent('agentselect', { detail: { agent } }));
  });
  on(document, 'visibilitychange', () => { if (!document.hidden) wake(); });
  on(canvas, 'webglcontextrestored', () => { renderer.shadowMap.needsUpdate = true; wake(); });
  controls.addEventListener('change', requestFrame);

  const resize = new ResizeObserver(() => {
    const { width, height } = host.getBoundingClientRect();
    if (width < 2 || height < 2) return;
    renderer.setSize(width, height, false);
    const { top = 0, right = 0, bottom = 0, left = 0 } = options.padding?.() ?? {};
    const freeWidth = Math.max(80, width - left - right), freeHeight = Math.max(80, height - top - bottom);
    // The camera is set up for the free area and the view offset extends it under the interface.
    camera.aspect = freeWidth / freeHeight;
    camera.setViewOffset(freeWidth, freeHeight, -left, -top, width, height);
    if (building && !touched) flyTo(frameFor(view), 0);
    requestFrame();
  });
  resize.observe(host);

  // ---------- public API ----------
  function setAgents(list) {
    const next = normalizeAgents(list);
    const nextPlan = planOffice(next.length);
    const first = !building;
    const reshaped = first || nextPlan.shape !== plan.shape || nextPlan.floors !== plan.floors;
    const resized = next.length !== agents.length;
    const oldHeight = plan.height;
    agents = next;
    plan = nextPlan;
    floor = Math.min(floor, plan.floors - 1);
    crew.setAgents(agents, plan);
    if (reshaped) {
      rebuild();
      if (!first && !still) growth = { from: Math.min(1, Math.max(0.05, oldHeight / plan.height)), start: performance.now(), ms: 650 };
    }
    if (reshaped || resized) applyView();
    if (reshaped) { touched = false; flyTo(frameFor(view), first ? 0 : 900); }
    if (selectedId != null && indexById(selectedId) < 0) select(null);
    requestFrame();
  }

  function show(name, { ms = 1100 } = {}) {
    view = name === 'outside' ? 'outside' : 'inside';
    touched = false;
    wake();
    if (!building) return Promise.resolve();
    applyView();
    return flyTo(frameFor(view), ms);
  }

  function goToFloor(k, opts) {
    floor = Math.max(0, Math.min(plan.floors - 1, Math.floor(k)));
    return show('inside', opts);
  }

  function refreshColors() {
    palette = readPalette(host);
    applyPalette();
    crew.setPalette(palette);
    if (building) { rebuild(); applyView(); }
    requestFrame();
  }

  function start() { if (!disposed) { running = true; wake(); } }
  function stop() { running = false; cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = 0; lastFrame = null; }

  function stats() {
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, agents.filter((a) => a.status === s).length]));
    return {
      agents: agents.length, byStatus, needsAttention: agents.filter((a) => a.needsAttention).length,
      shape: plan.shape, label: plan.label, floors: plan.floors, view, floor, selected: selectedId,
      running, resting, framesDrawn, fps, compact, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    };
  }

  /** Where agent `id` is on screen, in client pixels; null when its floor is hidden. */
  function locate(id) {
    const i = indexById(String(id));
    if (i < 0 || !crew.isShown(i)) return null;
    const r = canvas.getBoundingClientRect();
    crew.anchor(i, v); v.y -= 0.7; v.project(camera);
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stop();
    finishFlight();
    listeners.abort();
    resize.disconnect();
    controls.dispose();
    crew.dispose();
    building?.dispose();
    [...Object.values(geometry), ground.geometry, ring.geometry, ...Object.values(materials), sun.shadow].forEach((x) => x.dispose());
    renderer.dispose();
    canvas.remove();
    label.remove();
  }

  start();
  return { setAgents, select, show, goToFloor, refreshColors, start, stop, stats, locate, dispose, scene, camera };
}
