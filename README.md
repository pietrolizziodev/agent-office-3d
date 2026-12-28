# Agent Office 3D

**See at a glance what your AI agents and automations are doing: each one has a desk, and the building grows with the team.**

<!-- The demo address works once GitHub Pages is switched on: Settings > Pages > Source: GitHub Actions, then run the "pages" workflow by hand. -->
**[Open the demo](https://pietrolizziodev.github.io/agent-office-3d/)**. Nothing to install, and the data is fake.

![The building grows from an open plan office to a warehouse and a five-floor tower as the number of agents goes from 14 to 80](docs/growth.gif)

[Watch the full demo (docs/demo.mp4)](docs/demo.mp4) · [Run it yourself](#setup)

| Inside, with a broken agent selected | On a phone |
|---|---|
| ![Open plan office with 20 agents. One is in error and has a red pin above its desk](docs/open-plan.png) | <img src="docs/phone.png" alt="The same office on a phone" width="260"> |

![The tower at night with 80 agents. Four red pins stick out of the roof: four agents need a person](docs/tower-night.png)

## The problem

When a team runs five automations, a list is enough. At forty, a list of green and red rows stops working: nobody reads it,
and the one row that needs a person looks like all the others.

This project shows the same data as a place. Broken agents stand next to a smoking desk. Agents that need a person get a red
pin that sticks out of the roof, so you see it even from outside the building. And the size of the building tells you how big
the operation has become without reading a number.

| Agents | Building |
|---|---|
| 1 to 6 | Room |
| 7 to 20 | Open plan |
| 21 to 50 | Warehouse |
| 51 and more | Tower, 16 agents per floor |

| Status | What you see |
|---|---|
| `working` | sits and types, screen on, green cap |
| `waiting` | stands beside the desk, yellow cap |
| `error` | red screen and smoke, red cap |
| `stopped` | slumped, screen off, grey cap |

Posture and screen repeat what the colour says, and the directory next to the scene has the same information as text you can
reach with the keyboard.

## Setup

You need [Node.js](https://nodejs.org) 20 or later.

```sh
git clone https://github.com/pietrolizziodev/agent-office-3d.git
cd agent-office-3d
npm install
npm start
```

Open http://localhost:5173. There is no build step. The data is fake and changes on its own.

Things to try: drag the slider from 3 to 80, click the agent under the red pin, look from outside, change floor, switch to night.

### Put the demo on a web server

`npm run build` copies the page, its fonts, three files of Three.js and the licenses into `dist/`: 27 files, 2.4 MB, 0.6 MB
when compressed. Every address in it is relative, so it works from any folder of any web server. The
[pages workflow](.github/workflows/pages.yml) publishes it to GitHub Pages, only when you start it by hand.

### Use it in your page

```sh
npm install github:pietrolizziodev/agent-office-3d
```

This also installs Three.js. With Vite or another bundler, that is all:

```js
import { createOffice, createJsonSource } from 'agent-office-3d';

const host = document.querySelector('#office'); // give it a size and position: relative
const office = createOffice(host);

createJsonSource('/api/agents.json', { intervalMs: 15000 }).subscribe(office.setAgents);
host.addEventListener('agentselect', (event) => console.log(event.detail.agent));
```

An agent is a plain object:

```json
{ "id": "stock", "name": "Stock sync", "type": "workflow", "status": "error", "needsAttention": true, "message": "The login expired." }
```

`type` is `workflow`, `session`, `service`, `supervisor` or `technician`. The last two walk around: the supervisor does rounds,
the technician goes to whoever is broken on its floor.

- Without a bundler, clone the project, copy `src` and the import map from [index.html](index.html), and import `./src/index.js`.
- To show it in a page you cannot change much, host `dist/` and use an iframe:
  `<iframe src="/office/?source=/api/agents.json" style="width:100%;height:600px;border:0"></iframe>`
- `createJsonSource` takes a URL or an array, and a `map` function for data that has another shape.
  Try it with http://localhost:5173/?source=demo/agents.json
- For n8n, see [docs/n8n.md](docs/n8n.md). It explains the small server you need so that the API key never reaches the browser.
- Colours are CSS variables such as `--office-wall`. The list is in [src/palette.js](src/palette.js).

## Architecture

```mermaid
flowchart LR
  subgraph data [Data]
    SIM[demo/simulation.js<br>fake agents]
    JSON[src/json-source.js<br>array or URL]
  end
  subgraph module [src: the office]
    OFFICE[office.js<br>camera, frame loop, picking]
    LAYOUT[layout.js<br>agents to floor plan]
    BUILDING[building.js<br>walls, glass, roof]
    CREW[crew.js<br>desks and agents]
  end
  PAGE[demo/app.js<br>slider, directory, legend]
  SIM --> PAGE
  JSON --> PAGE
  PAGE -- "setAgents(list)" --> OFFICE
  OFFICE -- "agentselect event" --> PAGE
  OFFICE --> LAYOUT
  OFFICE --> BUILDING
  OFFICE --> CREW
```

The module knows nothing about the page. A list goes in, an event comes out.

## Choices

**Kept**

- **Instanced meshes everywhere.** 80 agents inside the tower take the same 18 draw calls as 20 agents in the open plan.
  Seen from outside, the tower takes 46. The internal version this project started from needed 175 for a similar view.
- **The scene goes to sleep.** After 30 seconds without input the loop stops. New data then draws exactly one frame, so a
  dashboard on a second screen stays correct at almost no cost. The first version woke up for 30 seconds at every update,
  which with live data means it never slept.
- **Shadows only from things that stand still.** The shadow map is redrawn when the building or the desks change, not at every
  frame. Agents get a simple dark disc.
- **Layout as a pure function.** The rule that decides the shape of the building has no 3D code in it, so its tests run in
  milliseconds.
- **No framework and no bundler.** One dependency at run time, Three.js. The demo is made of files you can read as they are.

**Discarded**

- **Beams of light over the agents that need a person.** They were see-through and got lost on a light background. A solid pin,
  like the ones on an architect's model, is easier to see.
- **A slow animation while idle.** At 8 frames per second it still kept a small laptop busy, so the scene stops completely.
- **Status shown on the face.** Agents at work look at their screen and turn their back to the camera. The cap is visible from
  every side.
- **A normal screen recording for the video.** Without a graphics card it stutters. `scripts/capture.mjs` moves a fake clock
  one frame at a time and takes a screenshot at each step.

## A bug worth telling

Going from 3 to 8 agents, some of the new desks could not be clicked. Three.js stores the bounding sphere of an
`InstancedMesh` at the first render and does not update it when instances are added or moved. Every click outside the old
sphere was ignored, with no error. The fix is one line that clears the stored sphere before each click.

The test took longer than the fix. The first versions passed with the bug still there: they aimed at the wrong cause, a change
of floor, and then a tolerance made for fingers, which accepts a tap close to an agent, hid the failure. Now the test fails if
that line is removed.

## Performance

Measured with `npm run measure` on a cloud machine: Intel Xeon at 2.10 GHz, 4 threads, 16 GB of memory, Linux, Chrome 159,
**no graphics card** (SwiftShader draws everything on the CPU). Window of 1280 x 720.

| Agents | View | Draw calls | Triangles |
|---|---|---|---|
| 3 | inside | 15 | 4,480 |
| 20 | inside | 18 | 26,578 |
| 50 | inside | 17 | 66,082 |
| 80 | inside | 18 | 100,514 |
| 80 | outside | 46 | 106,810 |

| 80 agents, inside, 10 seconds | Frames | JavaScript per frame | CPU, all Chrome processes |
|---|---|---|---|
| moving | 184 | 0.89 ms | 111% of one core |
| at rest | 0 | none | 1.3% of one core |

Draw calls and triangles are the same on any computer. The CPU figure while moving is high because there is no graphics card.

On a laptop (Intel i3-7130U with its built-in HD 620 graphics, on battery, 80 agents, inside, live data), before the fix below:

| | Frames per second | CPU |
|---|---|---|
| moving | about 40 | 55% of one core |
| paused | draws only for new data | 6% of one core |

The limit is 30. On a busy computer the browser can deliver a frame late, with the time of the screen refresh before it, and the
timer let it through. The loop now checks that time, and a test covers the case. Phones: not measured yet.

## Tests

```sh
npx playwright install chromium   # once, or set CHROME_PATH to a Chrome you already have
npm test
```

9 unit tests cover the layout, the data and the simulation. 20 browser tests cover the shape of the building, status changes,
selection, rest, phone layout, the JSON source and the static version under a sub-path. Each browser test also fails if the
page logs an error.

## Limits

- Made for 3 to 80 agents. More of them only add floors, and nobody has tested how that feels.
- The office shows what is happening now. There is no history and no alerting.
- The technician does not cross floors.
- Only tested in Chrome. Firefox and Safari should work, but nobody has checked.
- The browser tests run without a graphics card, so they do not catch problems of a specific driver.
- The module is not published on npm and its API can still change.

## Built with Claude Code

I built this with [Claude Code](https://claude.com/claude-code). I decided what it had to do, the rules and what counts as
done. Claude Code wrote the code, the tests and these pages, starting from a scene that already runs in a private project of
mine.

## Author

Pietro Lizzio, software developer: [LinkedIn](https://www.linkedin.com/in/pietrolizziodev). If your team or agency needs something like this, open an issue in this repository.

<!-- Uncomment when second-brain-3d is public:
Another project of mine: [second-brain-3d](https://github.com/pietrolizziodev/second-brain-3d), a folder of Markdown notes seen in 3D in your browser.
-->

## License

[MIT](LICENSE). Three.js and the Barlow typeface have their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
