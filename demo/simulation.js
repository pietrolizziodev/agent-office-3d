// Fake data for the demo: a team of agents that works, waits, breaks and gets repaired on its own.
// The random generator is seeded, so tests and screenshots always see the same story.

const JOBS = ['Invoice', 'Order', 'Lead', 'Support ticket', 'Contract', 'Shipment', 'Payroll', 'Inventory',
  'Newsletter', 'Survey', 'Refund', 'Booking', 'Price list', 'Backup', 'Review', 'Expense', 'Candidate', 'Meeting', 'Report', 'Translation'];
const ROLES = [['reader', 'workflow'], ['router', 'service'], ['writer', 'session'], ['sync', 'workflow']];

const MESSAGES = {
  error: ['The API answered 503 three times in a row.', 'The input file is missing two columns.', 'The login to the mailbox expired.', 'The answer did not match the expected format.'],
  attention: ['Retries did not help. Someone has to renew the access.', 'Two records conflict. Someone has to pick the right one.', 'The amount is over the limit. Someone has to approve it.'],
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MIN_AGENTS = 3;
export const MAX_AGENTS = 80;

export function createSimulation({ count = 12, seed = 7 } = {}) {
  const random = mulberry32(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];

  // The whole team exists from the start and the slider decides how many are hired:
  // moving it back and forth never reshuffles who sits where.
  const staff = Array.from({ length: MAX_AGENTS }, (_, i) => {
    if (i === 0) return { id: 'agent-01', name: 'Floor supervisor', type: 'supervisor', status: 'working', age: 0 };
    if (i === 1) return { id: 'agent-02', name: 'Repair technician', type: 'technician', status: 'working', age: 0 };
    const k = i - 2, [role, type] = ROLES[(k + Math.floor(k / JOBS.length)) % ROLES.length];
    const r = random();
    return {
      id: `agent-${String(i + 1).padStart(2, '0')}`, name: `${JOBS[k % JOBS.length]} ${role}`, type, age: 0,
      status: r < 0.64 ? 'working' : r < 0.84 ? 'waiting' : r < 0.92 ? 'error' : 'stopped',
    };
  });
  staff.filter((a) => a.status === 'error').forEach((a, i) => {
    a.needsAttention = i % 2 === 0;
    a.message = pick(a.needsAttention ? MESSAGES.attention : MESSAGES.error);
  });
  // One clear example from the first second: a broken agent that needs a person.
  Object.assign(staff[7], { status: 'error', needsAttention: true, message: MESSAGES.attention[0] });

  let size = 0;
  const clamp = (n) => Math.max(MIN_AGENTS, Math.min(MAX_AGENTS, Math.round(Number(n) || 0)));
  size = clamp(count);

  function set(agent, status, extra = {}) {
    Object.assign(agent, { status, age: 0, needsAttention: false, message: '' }, extra);
  }

  function step(agent) {
    const r = random();
    agent.age++;
    if (agent.needsAttention) { if (agent.age > 3) set(agent, 'working'); return; }
    if (agent.status === 'working') {
      if (r < 0.26) set(agent, 'waiting');
      else if (r < 0.35) set(agent, 'error', { message: pick(MESSAGES.error) });
      else if (r < 0.39) set(agent, 'stopped');
    } else if (agent.status === 'error') {
      if (r < 0.66) set(agent, 'working');
      else if (r < 0.84) Object.assign(agent, { age: 0, needsAttention: true, message: pick(MESSAGES.attention) });
    } else if (r < 0.75) set(agent, 'working');
  }

  return {
    get size() { return size; },
    resize(n) { size = clamp(n); return this.list(); },
    list: () => staff.slice(0, size).map(({ age, ...agent }) => ({ ...agent })),
    /** One tick: a few agents change status. The supervisor and the technician keep working. */
    tick() {
      const changes = Math.max(1, Math.round(size / 16));
      for (let i = 0; i < changes && size > 2; i++) step(staff[2 + Math.floor(random() * (size - 2))]);
      return this.list();
    },
    resolve(id) {
      const agent = staff.find((a) => a.id === id);
      if (agent) set(agent, 'working');
      return this.list();
    },
  };
}
