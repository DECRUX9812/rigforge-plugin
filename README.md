# RigForge Studio

A standalone browser workbench for designing, posing and exporting machine assemblies. Start with one of 13 machines, describe a machine in plain language, or author parts and joints with [assembly JSON](docs/assembly-protocol.md). The studio runs locally without Hermes, a server account or SOLIDWORKS.

![RigForge Studio showing an articulated arm](docs/screenshots/standalone.png)

## Run

Use Node 22 and npm to build from source.

```sh
npm ci
npm run build
```

- Open `dist/index.html` in current Chrome or Edge for the offline edition. No local server is required.
- For static hosting, publish **both** files in `dist/site/` together. The first STEP operation fetches the CAD kernel from the same origin. Allow blob workers and WebAssembly. Cache the two files as one release.
- The latest project is stored in browser storage when available. Export Project JSON to keep a portable copy. A supplier reference stays in memory for this session only.

## Design a machine

Choose **Machine library** or enter a brief like “a rover that carries 4 kg of soil”. In **Design**, move a joint or select a part in the tree or viewport. Use **Inspect** for design-pose estimates and **Build** for parts and assembly steps. Use **+** to start a custom model or add to one. Load [the articulated lamp](standalone/example.json) in **Assembly JSON** to try a four-joint mechanism.

**Component libraries** searches 109 portal links and two manufacturer references. Search for MCB to find miniature circuit breaker suppliers. Open a supplier page, check its terms and download a STEP model if available. Choose **Open STEP reference**, set its transform and optionally attach it to a revolute joint. One local reference can be active. A new build or reload clears it. Only STEP includes that reference. Counts, BOM, mass and checks for the base design exclude it.

The breaker study reserves nominal space for a single pole. Verify dimensions, mounting details and clearances against the exact SKU. It carries no electrical rating or functional simulation.

## Agent interface

In the page context, the same compiler serves interactive edits and programmatic builds. See [protocol v1](docs/assembly-protocol.md) for frames, limits and errors.

```js
await RigForge.ready
const catalogs = RigForge.libraries('MCB', 'Electrical')
await RigForge.build({version: 1, name: 'Spacer', parts: [
  {id:'sleeve', kind:'ring', at:[0,0,6], ro:10, ri:4, h:12, mat:'steel'}
]})
const assembly = RigForge.inspect()
await RigForge.download('step')
```

The [catalog](docs/catalog-sources.md) is also distributed as `dist/catalog.json.gz`. Search and design run without an inference service. No MCP server is required.

## Architecture and limits

A worker prepares part meshes once. Three.js updates their rigid transforms during posing, renders on demand and uses a software fallback when WebGL 2 is unavailable. A separate short-lived Open CASCADE worker constructs and validates solid geometry for STEP AP242. Mesh exports remain tessellated. Some profiles and supplier representations are approximations. A valid body can still interfere with its neighbours or be impossible to machine.

Read the [SOLIDWORKS and 3DEXPERIENCE integration plan](docs/solidworks.md) before using a file for fabrication. This preview has no native feature history, mate solver, CAM or cloud sync. Estimates require engineering review.

## Verify

After building, run `npm test` with Chrome at `/usr/bin/google-chrome` or set `CHROME_PATH`. Tests cover the protocol, CAD solids, STEP round trip, desktop and phone layouts, software rendering and on-demand kernel loading. The lamp fixture is written to `dist/lamp.step`.

The [legacy plugin](docs/legacy-plugin.md) remains a separate compatibility target. Run `node build.mjs && node tests/truth.mjs && node tests/render-ssr.mjs` after shared engine edits. The engine suite has 81 claims. See the [integration record](docs/integration.md) for branch coverage.
