# Showing n8n workflows in the office

This is a guide, not a working integration: nothing in this repository talks to n8n, and there are no keys here.
The parameters below come from the n8n documentation and source code. The bridge was run against a fake server
that answers like n8n, not against a real instance.

## Why you need a small bridge

The n8n public API wants an API key in the `X-N8N-API-KEY` header. A key used by a web page can be read by anyone who
opens that page. So the key stays on a server, and the page only sees a list of agents.

```mermaid
flowchart LR
  A[n8n public API] -- "API key, server side" --> B[Your bridge]
  B -- "agents as JSON, no key" --> C[createJsonSource]
  C --> D[The office]
```

## The key

Create an API key in n8n under Settings > n8n API. If your plan lets you choose scopes, these two are enough:

- `workflow:list`
- `execution:list`

Neither can change or run anything. Keep the key in an environment variable or a secret store, never in this repository.

## Mapping

| n8n | Office |
|---|---|
| workflow id and name | `id`, `name` |
| active workflow with an execution in `running` | `working` |
| active workflow, last execution fine or none yet | `waiting` |
| last execution in `error` or `crashed` | `error` |
| workflow not active | `stopped` |
| your own rule, for example an error older than one hour | `needsAttention` |

n8n leaves running executions out of the list unless you ask for `status=running`, so the bridge makes two requests
for executions.

## A bridge in one file

Node 20 or later, no dependencies. Start it with `N8N_URL` and `N8N_API_KEY` in the environment.

```js
// bridge.mjs
import { createServer } from 'node:http';

const { N8N_URL, N8N_API_KEY, ALLOWED_ORIGIN = 'http://localhost:5173' } = process.env;
if (!N8N_URL || !N8N_API_KEY) throw new Error('Set N8N_URL and N8N_API_KEY');
const HOUR = 3600_000;

async function n8n(path) {
  const response = await fetch(new URL(`/api/v1/${path}`, N8N_URL), { headers: { 'X-N8N-API-KEY': N8N_API_KEY } });
  if (!response.ok) throw new Error(`n8n answered ${response.status}`);
  return (await response.json()).data;
}

async function readAgents() {
  const [workflows, finished, running] = await Promise.all([
    n8n('workflows?limit=100'), n8n('executions?limit=100'), n8n('executions?status=running&limit=100'),
  ]);
  const busy = new Set(running.map((e) => String(e.workflowId)));
  const last = new Map();
  for (const e of finished) if (!last.has(String(e.workflowId))) last.set(String(e.workflowId), e); // newest first
  return workflows.map((w) => {
    const id = String(w.id), run = last.get(id);
    const failed = run && ['error', 'crashed'].includes(run.status);
    const status = !w.active ? 'stopped' : busy.has(id) ? 'working' : failed ? 'error' : 'waiting';
    return {
      id, name: w.name, type: 'workflow', status,
      needsAttention: status === 'error' && Date.now() - Date.parse(run.stoppedAt ?? run.startedAt) > HOUR,
      message: status === 'error' ? 'The last execution failed.' : '',
    };
  });
}

// One request to n8n every 15 seconds at most, however many pages are open.
let cache = { at: 0, agents: [] };
createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', ALLOWED_ORIGIN);
  try {
    if (Date.now() - cache.at > 15_000) cache = { at: Date.now(), agents: await readAgents() };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ agents: cache.agents }));
  } catch (error) {
    console.error(error);
    res.writeHead(502).end('n8n is not reachable');
  }
}).listen(8787, '127.0.0.1');
```

Then open the demo with `?source=http://localhost:8787`, or in your own page:

```js
createJsonSource('https://your-bridge.example/agents').subscribe(office.setAgents);
```

## Limits of this approach

- The bridge has no login. Before you put it on the internet, place it behind the same access control as your other tools:
  workflow names can say a lot about a company.
- It reads the first 100 workflows and the last 100 executions. For more, follow `nextCursor`. A workflow whose last run
  is not among those 100 counts as `waiting`.
- It leaves `includeData` off on purpose, so no customer data leaves n8n.
