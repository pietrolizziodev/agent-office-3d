import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeAgents, STATUSES } from '../src/agents.js';
import { createJsonSource } from '../src/json-source.js';
import { createSimulation } from '../demo/simulation.js';

const reply = (body, ok = true, status = 200) => async () => ({ ok, status, json: async () => body });

test('normalizeAgents cleans up loose input', () => {
  const agents = normalizeAgents([
    { id: 1, name: 'One', type: 'session', status: 'error', needsAttention: true, message: 'Down' },
    { id: 1, name: 'Duplicate' }, null, { name: 'No id' }, { id: 'x', type: 'robot', status: 'dancing', needsAttention: 'yes' },
  ]);
  assert.deepEqual(agents, [
    { id: '1', name: 'One', type: 'session', status: 'error', needsAttention: true, message: 'Down' },
    { id: 'x', name: 'x', type: 'service', status: 'waiting', needsAttention: false, message: '' },
  ]);
  assert.throws(() => normalizeAgents({}), TypeError);
});

test('the JSON source reads the example file', async () => {
  const data = JSON.parse(await readFile(new URL('../demo/agents.json', import.meta.url)));
  const agents = await createJsonSource(data).read();
  assert.equal(agents.length, data.agents.length);
  assert.ok(agents.every((a) => STATUSES.includes(a.status)));
});

test('the JSON source maps foreign data', async () => {
  const source = createJsonSource('/jobs', { fetch: reply([{ key: 'a', title: 'Job', failed: true }]), map: (j) => ({ id: j.key, name: j.title, status: j.failed ? 'error' : 'working' }) });
  const [agent] = await source.read();
  assert.deepEqual([agent.id, agent.name, agent.status], ['a', 'Job', 'error']);
});

test('the JSON source polls, reports failures, recovers and stops', async () => {
  const answers = [reply([{ id: 'a' }]), reply(null, false, 503), reply([{ id: 'a' }, { id: 'b' }])];
  let calls = 0;
  const seen = [], errors = [];
  let stop;
  await new Promise((done) => {
    stop = createJsonSource('/agents', {
      intervalMs: 5, fetch: (...args) => answers[Math.min(calls++, 2)](...args), onError: (e) => errors.push(e.message),
    }).subscribe((list) => { seen.push(list.length); if (seen.length === 2) done(); });
  });
  stop();
  const after = calls;
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(seen, [1, 2]);
  assert.deepEqual(errors, ['/agents answered 503']);
  assert.equal(calls, after, 'no requests after stop');
});

test('the simulation is repeatable, stays in range and keeps desks stable', () => {
  const run = () => { const s = createSimulation({ count: 40, seed: 3 }); for (let i = 0; i < 200; i++) s.tick(); return s.list(); };
  assert.deepEqual(run(), run());
  const s = createSimulation({ count: 1 });
  assert.equal(s.size, 3);
  assert.equal(s.resize(500).length, 80);
  assert.deepEqual(s.resize(20).map((a) => a.id), s.resize(80).slice(0, 20).map((a) => a.id));
  assert.equal(new Set(s.resize(80).map((a) => a.name)).size, 80, 'names are unique');
});

test('only broken agents ask for a person, and handling one puts it back to work', () => {
  const s = createSimulation({ count: 80 });
  for (let i = 0; i < 300; i++) for (const a of s.tick()) if (a.needsAttention) assert.equal(a.status, 'error');
  const waiting = s.list().find((a) => a.needsAttention);
  assert.ok(waiting);
  const after = s.resolve(waiting.id).find((a) => a.id === waiting.id);
  assert.deepEqual([after.status, after.needsAttention], ['working', false]);
});
