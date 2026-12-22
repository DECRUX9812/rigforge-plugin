# Assembly protocol v1

`standalone/protocol.mjs` is the strict, dependency-free way to hand RigForge a
whole machine as JSON. It validates the document and returns the plain
[custom-engine](../src/26-custom.js) brief that the studio already poses,
meshes, sizes and exports. A human, an agent or CI can reject a bad document
before a build starts.

```js
import { readFileSync } from 'node:fs'
import { compileAssembly } from './standalone/protocol.mjs'

const brief = compileAssembly(readFileSync('./standalone/example.json', 'utf8'))
// brief.archetype === 'custom'
// brief.nodes, brief.joints, brief.steps — ready for composeDesign(brief)
```

`compileAssembly` is synchronous, pure and does not mutate its input. It accepts
a parsed object or the JSON text itself.

## Envelope

| quantity | rule |
| --- | --- |
| units | millimetres, degrees |
| frame | right-handed, +Z up, +X forward, +Y left |
| rotations | Euler X→Y→Z, applied about the part's own centre |
| version | exactly the number `1` |
| parts | 1–64 |
| joints | 0–16 |
| steps | 1–32 entries when present, 240 characters each |
| tessellation | ≤ 100,000 engine units (segments, profile points and teeth add up) |

Anything outside the protocol is an `AssemblyProtocolError` with a `path`
pointing at the field, for example `document.parts[3].size[1]: must be greater
than 0 mm (got 0)`. Nothing is clamped, skipped or defaulted silently.

## Document

```json
{
  "version": 1,
  "name": "Architect articulated desk lamp",
  "mission": "One optional sentence; defaults to name",
  "parts": [ { "id": "base", "kind": "rbox", "size": [180, 140, 12], "at": [0, 0, 6] } ],
  "joints": [],
  "steps": ["Print the base at 0.2 mm layers; brass parts are bought."]
}
```

Unknown top-level fields are rejected, as are unknown part or joint fields, so a
typo such as `"colour"` or a field borrowed from another kind surfaces at once
(with a did-you-mean suggestion when one is close).

## Parts

Every part has:

| field | required | meaning |
| --- | --- | --- |
| `id` | yes | unique, a letter then letters/digits/`_`/`-`, max 32; names exports |
| `kind` | yes | one of the kinds below |
| `at` | yes | `[x, y, z]` centre in the parent's frame (assembly frame for a root) |
| `parent` | no | another part's `id`; the tree must be acyclic |
| `rot` | no | `[rx, ry, rz]` degrees in the parent's frame |
| `print` | no | `true` marks the part as printed |
| `mat` | no | `shell`, `accent`, `metal`, `steel`, `brass`, `pcb`, `rubber`, `glass`, `servo`, `belt` |
| `joint` | no | revolute joint id that drives this part |
| `slide` | no | slide joint id, or `{ "joint": "id", "sign": -1 }` |

`joint` and `slide` are mutually exclusive. A part tagged `joint` moves with
that joint's chain (ancestors included); a part tagged `slide` moves along that
slide's axis. **Hierarchy positions are the rest pose only**: moving a part does
not move its children — tag each moving child with the joint that should carry it.

### Parent frames

A child's transform is composed against its parent's *compiled* world pose:

```
world_at(child)  = world_at(parent) + R(parent) · at(child)
world_rot(child) = R(parent) · R(child)
```

So a part can be placed along a tilted parent's own axis. In the example the
upper arm is placed at `[80, 0, 90]` inside the lower arm and rotated 90° about
Y; the shade is then placed at `[35, 0, 80]` in the upper arm's frame and
rotated −90° about Y, which compiles to a vertical shade at `[160, 0, 247]`.

### Kinds and required dimensions

| kind | fields | validation |
| --- | --- | --- |
| `box` | `size` | three dimensions > 0 |
| `rbox` | `size`, `r` | dimensions > 0; `0 < r ≤ 0.225 × min(size)` (the engine's chamfer cap) |
| `cyl` | `r`, `h`; `r2`, `segs`, `axis` | `r > 0`, `h > 0`, `r2 ≥ 0`, `segs` integer 3–1024 |
| `cone` | `r`, `h`; `segs`, `axis` | `r > 0`, `h > 0` |
| `lathe` | `profile`; `segs`, `axis` | ≥ 3 `[r, z]` points, `r ≥ 0`, max 1024; at least one `r > 0` and a non-zero z span |
| `prism` | `profile`, `depth`; `axis` | ≥ 3 `[u, v]` points, simple polygon, area ≥ 1, max 1024; `depth > 0` |
| `ring` | `ro`, `ri`, `h`; `axis` | `ro > ri > 0`, `h > 0` |
| `torus` | `R`, `r`; `axis` | `0 < r < R` |
| `wedge` | `size`; `dir` | dimensions > 0; `dir` is `px`, `nx`, `py` or `ny` |
| `sphere` | `r` | `r > 0` |
| `gear` | `m`, `z`, `w`; `axis` | `m > 0`, `z` integer 6–512, `w > 0` |
| `rack` | `size`, `teeth` | dimensions > 0; `teeth` integer 2–512 |
| `bend` | `R`, `r`; `arc` | `0 < r < R`; `0 < arc ≤ 360`, default 90 |
| `mesh` | `part`, `size` | vendored CAD name `BRACKET`; dimensions > 0 |

`axis` is `"x"`, `"y"` or `"z"` and defaults to `"z"`; only a revolute joint
may instead use a non-zero `[x, y, z]` vector. Slide axes must be letters.
`segs` defaults to 18. `profile` coordinates for `lathe` are
`[radius, height]`; the engine re-centres the profile's z span on the part
centre, so a symmetric profile is centred on `at` and an asymmetric one shifts
by half its span. For `prism` the profile is a centred 2-D outline and `depth`
is the full extrusion length.

A lathe profile is a closed loop: `[[22, 30], [70, -30], [66, -30], [18, 30]]`
is a conical shade with a 4 mm wall, open at both ends.

## Joints

Joints are custom-engine joints with stricter validation.

### Revolute

```json
{ "id": "elbow", "label": "Elbow", "axis": "y", "pivot": [0, 0, 282],
  "min": -110, "max": 110, "parent": "shoulder" }
```

- `axis`, `pivot`, `min`, `max` are required; limits are degrees in
  `[-360, 360]` and `max > min`.
- `pivot` is in **assembly space**, not the parent part's frame.
- `parent` names the previous joint in the chain.

### Slide

```json
{ "id": "lift", "slide": true, "axis": "z", "travel": 120,
  "min": 0, "max": 120, "parent": "yaw" }
```

- `axis` must be `"x"`, `"y"` or `"z"`.
- `travel > 0`; `min` defaults to 0 and `max` to `travel`; `max - min` may not
  exceed `travel`.
- Slide axes are assembly axes, not parent-part axes; a slide does not rotate
  with a part above it.
- Slides track position only — the studio notes that a leadscrew, belt or rack
  is the builder's call.

### One chain, one root

`joints[0]` is the fixed root. Every later **revolute** joint must name its
`parent`; a parentless revolute would make the custom engine chain it to the
previous joint and move silently, so the protocol rejects it. Joint ids are
unique, parent references must exist, and cycles are rejected. A slide may be
parentless anywhere because the engine honours a null slide parent.

When a parent rotates, every joint below it and every part tagged to those
joints moves with it. In the lamp, `elbow.parent` is `shoulder`, so the upper
arm follows the shoulder even though it is only tagged `elbow`.

## What comes back

```js
{
  archetype: 'custom',
  title: name,        // brief.title
  mission: mission,   // brief.mission (name when omitted)
  nodes: [...],       // one per part, parent-relative poses already resolved
  joints: [...],      // engine-shaped joints, pivots untouched in assembly space
  steps: [...]        // only when the document supplied steps
}
```

The result is a normal brief: pass it to `composeDesign(brief)` or queue it
through the studio. The studio also generates its own build steps; the
document's `steps` travel with the brief for the human doing the assembly.

## Refusals worth knowing

- A duplicate part or joint id, a missing parent, a parent cycle, or a joint
  reference that does not exist or points at the wrong joint kind.
- A zero, negative or non-numeric dimension; a string number such as `"12"`.
- A part field that does not belong to its kind, or an unknown material.
- Segment counts, tooth counts, profile lengths or a tessellation total beyond
  the engine's limits.
- More than 64 parts or 16 joints. The engine would truncate; the protocol
  throws instead.

`standalone/example.json` is a complete four-joint desk lamp and the reference
document for every rule above; `tests/protocol.mjs` verifies it, recomputes the
composed poses independently, and checks that each refusal fires.
