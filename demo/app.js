import { createOffice, createJsonSource, SHAPES } from '../src/index.js';
import { createSimulation } from './simulation.js';

// URL options, used by the tests and handy for sharing a state:
// ?agents=80  ?seed=3  ?paused  ?view=outside  ?theme=night  ?rest=2000  ?source=demo/agents.json
const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const STATUS_TEXT = { working: 'Working', waiting: 'Waiting', error: 'Error', stopped: 'Stopped' };
const TYPE_TEXT = { workflow: 'Workflow', session: 'AI session', service: 'Service', supervisor: 'Supervisor', technician: 'Technician' };
const JUMP = { room: 5, 'open-plan': 14, warehouse: 38, tower: 80 };
const TICK_MS = 1600;

const simulation = createSimulation({ count: Number(params.get('agents')) || 14, seed: Number(params.get('seed')) || 7 });
const source = params.get('source');
let agents = [];
let selected = null;
let office = null;

// ---------- theme ----------
const root = document.documentElement;
root.dataset.theme = params.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
const themeText = () => { $('theme').textContent = root.dataset.theme === 'night' ? 'Day' : 'Night'; };
themeText();
$('theme').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'night' ? 'day' : 'night';
  themeText();
  office?.refreshColors();
});

// ---------- scene ----------
const host = $('scene');
try {
  office = createOffice(host, {
    compact: matchMedia('(pointer: coarse)').matches || innerWidth < 720,
    // Below 760 px the interface sits under the scene, above it floats over it.
    padding: () => (innerWidth <= 760 ? { bottom: 44 } : {
      top: document.querySelector('.intro').offsetHeight + 28, bottom: document.querySelector('.controls').offsetHeight + 24, left: 16, right: 16,
    }),
    restAfterMs: Number(params.get('rest')) || undefined,
  });
  $('scene-note').remove();
} catch (error) {
  console.warn(error);
  $('scene-note').textContent = 'This browser could not start WebGL. The directory still works.';
}
host.addEventListener('agentselect', (event) => {
  selected = event.detail.agent?.id ?? null;
  drawBoard();
  $('board').querySelector('[aria-expanded="true"]')?.scrollIntoView({ block: 'nearest' });
});

// ---------- controls ----------
const slider = $('count');
slider.value = simulation.size;
slider.addEventListener('input', () => show(simulation.resize(slider.value)));

for (const { shape, label, min, max } of SHAPES) {
  const range = max === Infinity ? `${min}+` : `${Math.max(3, min)}–${max}`;
  const button = el('button', { type: 'button' }, el('span', { textContent: label }), el('small', { textContent: range }));
  button.dataset.shape = shape;
  button.addEventListener('click', () => { slider.value = JUMP[shape]; show(simulation.resize(slider.value)); });
  $('shapes').append(button);
}

$('view').addEventListener('click', () => {
  office?.show(office.stats().view === 'inside' ? 'outside' : 'inside');
  drawControls();
});

function drawControls() {
  const s = office?.stats();
  const count = agents.length;
  $('count-out').textContent = count;
  const shape = SHAPES.find((x) => count <= x.max);
  $('shapes').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.shape === shape.shape));
  if (!s) return;
  $('view').textContent = s.view === 'inside' ? 'See from outside' : 'Go inside';
  const lift = $('lift');
  lift.hidden = s.floors < 2;
  if (lift.childElementCount !== s.floors) {
    lift.replaceChildren(...Array.from({ length: s.floors }, (_, i) => {
      const k = s.floors - 1 - i;
      const b = el('button', { type: 'button', textContent: k + 1, ariaLabel: `Floor ${k + 1}` });
      b.addEventListener('click', () => { office.goToFloor(k); drawControls(); });
      return b;
    }));
  }
  [...lift.children].forEach((b, i) => b.setAttribute('aria-pressed', s.view === 'inside' && s.floor === s.floors - 1 - i));
}

function drawLegend() {
  const count = (status) => agents.filter((a) => a.status === status).length;
  const item = (key, text, n) => {
    const li = el('li', {}, el('i'), el('span', { textContent: text }), el('b', { textContent: n }));
    li.dataset.status = key;
    return li;
  };
  $('legend').replaceChildren(
    ...Object.entries(STATUS_TEXT).map(([key, text]) => item(key, text, count(key))),
    item('attention', 'Needs a person', agents.filter((a) => a.needsAttention).length),
  );
}

// ---------- directory ----------
const describe = (agent) => `${TYPE_TEXT[agent.type]}. ${agent.message || STATUS_SENTENCE[agent.status]}`;
function row(agent) {
  const open = agent.id === selected;
  const button = el('button', { type: 'button' },
    el('i'), el('span', { textContent: agent.name }), el('small', { textContent: STATUS_TEXT[agent.status] }));
  button.dataset.id = agent.id;
  button.setAttribute('aria-expanded', open);
  button.addEventListener('click', () => {
    selected = open ? null : agent.id;
    office?.select(selected, { fly: true });
    drawBoard();
    drawControls();
    $('board').querySelector(`[data-id="${CSS.escape(agent.id)}"]`)?.focus({ preventScroll: true });
  });
  const li = el('li', {}, button);
  li.dataset.status = agent.status;
  if (agent.needsAttention) li.dataset.attention = '';
  if (open) {
    const detail = el('div', { className: 'detail' }, el('p', { textContent: describe(agent) }));
    if (agent.needsAttention && !source) {
      const fix = el('button', { type: 'button', textContent: 'Mark as handled' });
      fix.addEventListener('click', () => show(simulation.resolve(agent.id)));
      detail.append(fix);
    }
    li.append(detail);
  }
  return li;
}
const STATUS_SENTENCE = {
  working: 'Busy at the desk.', waiting: 'Ready, waiting for the next job.', error: 'Something failed.', stopped: 'Switched off.',
};

// While the mouse is over the directory the rows keep their place: a live update must not move a button
// that someone is about to press. Status changes still show, the new order waits until the mouse leaves.
let pointing = false;
$('board').addEventListener('pointerenter', (e) => { pointing = e.pointerType === 'mouse'; });
$('board').addEventListener('pointerleave', () => { pointing = false; drawBoard(); });

function updateRows() {
  for (const agent of agents) {
    const li = $('board').querySelector(`[data-id="${CSS.escape(agent.id)}"]`)?.closest('li');
    if (!li) continue;
    li.dataset.status = agent.status;
    li.querySelector('small').textContent = STATUS_TEXT[agent.status];
    const detail = li.querySelector('.detail p');
    if (detail) detail.textContent = describe(agent);
  }
}

let boardKey = '';
function drawBoard({ live = false } = {}) {
  if (live && pointing) { updateRows(); return; }
  // Rebuild only when something visible changed, so focus and scroll position survive the live updates.
  const key = JSON.stringify([agents.map((a) => [a.id, a.name, a.status, a.needsAttention, a.message]), selected]);
  if (key === boardKey) return;
  boardKey = key;
  const board = $('board');
  const focused = document.activeElement?.closest?.('#board [data-id]')?.dataset.id;
  const floors = office ? office.stats().floors : 1;
  const groups = [];
  const urgent = agents.filter((a) => a.needsAttention);
  if (urgent.length) groups.push(['Needs a person', urgent]);
  for (let k = 0; k < floors; k++) {
    const people = agents.filter((a, i) => !a.needsAttention && (floors === 1 || Math.floor(i / 16) === k));
    groups.push([floors === 1 ? 'On the floor' : `Floor ${k + 1}`, people]);
  }
  board.replaceChildren(...groups.map(([title, people]) => el('section', {}, el('h3', { textContent: title }), el('ul', {}, ...people.map(row)))));
  if (focused) board.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

// ---------- data ----------
function show(list, { live = false } = {}) {
  agents = list;
  if (selected && !agents.some((a) => a.id === selected)) selected = null;
  office?.setAgents(agents);
  const s = office?.stats();
  $('directory-sub').textContent = `${agents.length} agents, ${(s?.label || SHAPES.find((x) => agents.length <= x.max).label).toLowerCase()}`;
  drawControls();
  drawLegend();
  drawBoard({ live });
}

if (source) {
  document.querySelector('.size').hidden = true;
  createJsonSource(source, { onError: (error) => { $('directory-sub').textContent = `Could not read ${source}: ${error.message}`; } }).subscribe((list) => show(list, { live: true }));
} else {
  show(simulation.list());
  if (!params.has('paused')) setInterval(() => { if (!document.hidden) show(simulation.tick(), { live: true }); }, TICK_MS);
}
if (params.get('view') === 'outside') { office?.show('outside', { ms: 0 }); drawControls(); }

// For the console and the tests.
window.agentOffice = { office, simulation, show };
