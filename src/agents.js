// The data contract. Everything the office draws comes from a list of these objects:
// { id, name, type, status, needsAttention, message? }

export const STATUSES = ['working', 'waiting', 'error', 'stopped'];
export const TYPES = ['workflow', 'session', 'service', 'supervisor', 'technician'];

/**
 * Turns loose input into a clean list. Entries without an id and repeated ids are dropped,
 * an unknown type becomes "service", an unknown status becomes "waiting".
 */
export function normalizeAgents(list) {
  if (!Array.isArray(list)) throw new TypeError('Expected an array of agents');
  const seen = new Set();
  const agents = [];
  for (const raw of list) {
    if (!raw || raw.id == null || raw.id === '') continue;
    const id = String(raw.id);
    if (seen.has(id)) continue;
    seen.add(id);
    agents.push({
      id,
      name: String(raw.name || id),
      type: TYPES.includes(raw.type) ? raw.type : 'service',
      status: STATUSES.includes(raw.status) ? raw.status : 'waiting',
      needsAttention: raw.needsAttention === true,
      message: raw.message ? String(raw.message) : '',
    });
  }
  return agents;
}
