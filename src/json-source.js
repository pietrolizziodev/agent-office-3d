// Example adapter: reads agents from a plain array or from a URL, and polls the URL.
// Write your own source by giving the office a new list whenever your data changes.

import { normalizeAgents } from './agents.js';

/**
 * @param {string | object[] | {agents: object[]}} input a URL, an array, or { agents: [...] }
 * @param {object} [options]
 * @param {number} [options.intervalMs=15000] polling interval for URLs, 0 reads once
 * @param {(item: any) => object} [options.map] turns one item of your data into an agent
 * @param {(error: Error) => void} [options.onError] called when a read fails, the last good list stays
 * @param {typeof fetch} [options.fetch] custom fetch, useful for headers and tests
 */
export function createJsonSource(input, options = {}) {
  const { intervalMs = 15000, map = (item) => item, onError = console.error } = options;
  const request = options.fetch || ((url, init) => fetch(url, init));

  const parse = (data) => {
    const items = Array.isArray(data) ? data : data && data.agents;
    if (!Array.isArray(items)) throw new TypeError('Expected an array, or an object with an "agents" array');
    return normalizeAgents(items.map(map));
  };

  async function read(signal) {
    if (typeof input !== 'string') return parse(input);
    const response = await request(input, { signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`${input} answered ${response.status}`);
    return parse(await response.json());
  }

  /** Calls `listener` with every new list. Returns a function that stops polling. */
  function subscribe(listener) {
    const abort = new AbortController();
    let timer = 0;
    async function tick() {
      try {
        // A hidden tab has nobody to show the data to.
        if (!globalThis.document?.hidden) {
          const agents = await read(abort.signal);
          if (!abort.signal.aborted) listener(agents);
        }
      } catch (error) {
        if (!abort.signal.aborted) onError(error);
      }
      if (!abort.signal.aborted && typeof input === 'string' && intervalMs > 0) timer = setTimeout(tick, intervalMs);
    }
    tick();
    return () => { abort.abort(); clearTimeout(timer); };
  }

  return { read, subscribe };
}
