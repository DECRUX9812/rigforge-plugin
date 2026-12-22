// ── assembly protocol gate ──────────────────────────────────────────────────
// Every rule in docs/assembly-protocol.md is exercised here: the reference
// lamp compiles, its nested poses are recomputed by an independent recursive
// transform, the custom engine accepts the result with no failed checks, and
// each refusal fires with a field path. Run with `node tests/protocol.mjs`.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AssemblyProtocolError,
  PART_KINDS,
  PROTOCOL_VERSION,
  compileAssembly,
} from '../standalone/protocol.mjs'
import { loadEngine } from './lib-engine.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const example = JSON.parse(readFileSync(join(here, '..', 'standalone', 'example.json'), 'utf8'))
const A = loadEngine()

const results = []
function check(claim, fn) {
  try {
    results.push({ claim, ok: true, detail: fn() || '' })
  } catch (error) {
    results.push({ claim, ok: false, detail: error.message })
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message)
}
function near(actual, expected, tolerance, label) {
  assert(Number.isFinite(actual), `${label}: not a finite number (${actual})`)
  assert(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`)
}
function nearVec(actual, expected, label) {
  assert(Array.isArray(actual) && actual.length === 3, `${label}: expected a 3-vector, got ${JSON.stringify(actual)}`)
  for (let i = 0; i < 3; i += 1) near(actual[i], expected[i], 1e-5, `${label}[${i}]`)
}
function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

// Independent transform: apply each ancestor's Euler rotation to the offset in
// turn (no matrices, no Euler decomposition), then add the parent's world pose.
function rotateEuler(vector, rotation) {
  let [x, y, z] = vector
  const [rx, ry, rz] = rotation.map((deg) => (deg * Math.PI) / 180)
  if (rx) { const c = Math.cos(rx); const s = Math.sin(rx); const y2 = y * c - z * s; const z2 = y * s + z * c; y = y2; z = z2 }
  if (ry) { const c = Math.cos(ry); const s = Math.sin(ry); const x2 = x * c + z * s; const z2 = -x * s + z * c; x = x2; z = z2 }
  if (rz) { const c = Math.cos(rz); const s = Math.sin(rz); const x2 = x * c - y * s; const y2 = x * s + y * c; x = x2; y = y2 }
  return [x, y, z]
}
function independentWorld(part, byId) {
  if (!part.parent) return part.at.slice()
  const parent = byId.get(part.parent)
  let offset = part.at.slice()
  let ancestor = parent
  while (ancestor) {
    offset = rotateEuler(offset, ancestor.rot || [0, 0, 0])
    ancestor = ancestor.parent ? byId.get(ancestor.parent) : null
  }
  const base = independentWorld(parent, byId)
  return [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]]
}

const box = (id, at = [0, 0, 0], extra = {}) => ({ id, kind: 'box', size: [10, 10, 10], at, ...extra })
const revolute = (extra = {}) => ({ id: 'j', axis: 'z', pivot: [0, 0, 0], min: -90, max: 90, ...extra })
const slideJoint = (extra = {}) => ({ id: 's', slide: true, axis: 'z', travel: 100, ...extra })
const assembly = (parts, joints = [], extra = {}) => ({ version: 1, name: 'test rig', parts, joints, ...extra })
const node = (brief, id) => brief.nodes.find((entry) => entry.id === id)

function refusal(claim, run, pattern) {
  check(claim, () => {
    let error = null
    try { run() } catch (caught) { error = caught }
    assert(error, 'did not throw')
    assert(error instanceof AssemblyProtocolError, `threw ${error.name} instead of AssemblyProtocolError: ${error.message}`)
    assert(error.path, 'error has no path')
    assert(pattern.test(error.message), `message did not match ${pattern}: ${error.message}`)
    return error.path
  })
}

deepFreeze(example)
const exampleText = JSON.stringify(example)
const brief = compileAssembly(example)

check('protocol version and kind vocabulary are the documented ones', () => {
  assert(PROTOCOL_VERSION === 1, `version is ${PROTOCOL_VERSION}`)
  assert(PART_KINDS.length === 14, `expected 14 kinds, got ${PART_KINDS.length}`)
  assert(PART_KINDS.includes('lathe') && PART_KINDS.includes('rack'), 'canonical kinds missing')
  return `${PART_KINDS.length} kinds, v${PROTOCOL_VERSION}`
})

check('the reference lamp compiles to a custom-engine brief', () => {
  assert(brief.archetype === 'custom', `archetype is ${brief.archetype}`)
  assert(brief.title === example.name, 'title is not the document name')
  assert(brief.mission === example.mission, 'mission is not carried through')
  assert(brief.nodes.length === example.parts.length, 'one node per part')
  assert(brief.joints.length === example.joints.length, 'one joint per joint')
  assert(brief.steps.length === example.steps.length, 'steps are carried through')
  assert(brief.nodes.every((entry) => !('parent' in entry)), 'protocol parent leaked into an engine node')
  return `${brief.nodes.length} parts, ${brief.joints.length} joints, ${brief.steps.length} steps`
})

check('the reference lamp keeps its id and shape vocabulary', () => {
  const kinds = new Set(brief.nodes.map((entry) => entry.kind))
  for (const kind of ['rbox', 'torus', 'cyl', 'ring', 'lathe', 'sphere']) {
    assert(kinds.has(kind), `missing ${kind}`)
  }
  assert(node(brief, 'shade').kind === 'lathe', 'shade is not a lathe')
  assert(node(brief, 'base').print === true, 'base is not marked printed')
  return [...kinds].join(', ')
})

check('nested links land where their parents point', () => {
  nearVec(node(brief, 'column').at, [0, 0, 57], 'column')
  nearVec(node(brief, 'lower_arm').at, [0, 0, 192], 'lower arm')
  nearVec(node(brief, 'upper_arm').at, [80, 0, 282], 'upper arm')
  nearVec(node(brief, 'wrist_servo').at, [160, 0, 282], 'wrist servo')
  nearVec(node(brief, 'shade').at, [160, 0, 247], 'shade')
  nearVec(node(brief, 'bulb').at, [160, 0, 229], 'bulb')
  return 'two rotated levels resolved'
})

check('composed rotations cancel or add as the parent frame dictates', () => {
  nearVec(node(brief, 'upper_arm').rot, [0, 90, 0], 'upper arm rot')
  const shade = node(brief, 'shade')
  if (shade.rot) nearVec(shade.rot, [0, 0, 0], 'shade rot')
  return 'horizontal arm + vertical shade = upright shade'
})

check('every compiled pose matches an independent recursive transform', () => {
  const byId = new Map(example.parts.map((part) => [part.id, part]))
  for (const part of example.parts) {
    nearVec(node(brief, part.id).at, independentWorld(part, byId), part.id)
  }
  return `${example.parts.length} poses agree`
})

check('joints keep their assembly pivots and one explicit root', () => {
  assert(brief.joints[0].parent === null, 'first joint is not the root')
  assert(brief.joints.every((joint, i) => i === 0 || joint.parent), 'a non-root joint lost its parent')
  nearVec(brief.joints[0].pivot, [0, 0, 12], 'yaw pivot')
  nearVec(brief.joints[3].pivot, [160, 0, 282], 'wrist pivot')
  assert(brief.joints[3].parent === 'elbow', `wrist parent is ${brief.joints[3].parent}`)
  return brief.joints.map((joint) => joint.id).join(' → ')
})

check('rotations compose in the engine order (X then Y then Z)', () => {
  const rotated = compileAssembly(assembly([
    { id: 'root', kind: 'box', size: [10, 10, 10], at: [10, 0, 0], rot: [0, 90, 0] },
    { id: 'child', kind: 'box', size: [10, 10, 10], at: [0, 0, 20], parent: 'root' },
  ]))
  nearVec(node(rotated, 'child').at, [30, 0, 0], 'child of a Y-rotated parent')
  nearVec(node(rotated, 'child').rot, [0, 90, 0], 'inherited rotation')
  const yawed = compileAssembly(assembly([
    { id: 'root', kind: 'box', size: [10, 10, 10], at: [0, 0, 0], rot: [0, 0, 90] },
    { id: 'child', kind: 'box', size: [10, 10, 10], at: [10, 0, 0], parent: 'root' },
  ]))
  nearVec(node(yawed, 'child').at, [0, 10, 0], 'child of a Z-rotated parent')
  return 'Y and Z frames checked'
})

check('three-level rotation composition survives Euler decomposition', () => {
  const doc = assembly([
    { id: 'a', kind: 'box', size: [10, 10, 10], at: [0, 0, 0], rot: [30, 15, 40] },
    { id: 'b', kind: 'box', size: [10, 10, 10], at: [12, -7, 25], parent: 'a', rot: [-20, 55, 10] },
    { id: 'c', kind: 'box', size: [10, 10, 10], at: [3, 9, -14], parent: 'b', rot: [5, -35, 80] },
  ])
  const compiled = compileAssembly(doc)
  const byId = new Map(doc.parts.map((part) => [part.id, part]))
  nearVec(node(compiled, 'c').at, independentWorld(doc.parts[2], byId), 'grandchild position')
  const probe = [1, 0, 0]
  const expected = rotateEuler(rotateEuler(rotateEuler(probe, [5, -35, 80]), [-20, 55, 10]), [30, 15, 40])
  const actual = rotateEuler(probe, node(compiled, 'c').rot)
  nearVec(actual, expected, 'grandchild world rotation')
  return 'position and orientation agree'
})

check('gimbal-lock rotations still act correctly', () => {
  const doc = assembly([
    { id: 'a', kind: 'box', size: [1, 1, 1], at: [0, 0, 0], rot: [0, 90, 0] },
    { id: 'b', kind: 'box', size: [1, 1, 1], at: [0, 0, 0], parent: 'a', rot: [45, 0, 0] },
  ])
  const compiled = compileAssembly(doc)
  const world = node(compiled, 'b').rot
  for (const probe of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    nearVec(
      rotateEuler(rotateEuler(probe, [45, 0, 0]), [0, 90, 0]),
      rotateEuler(probe, world),
      `probe ${probe.join(',')}`,
    )
  }
  return 'folded X angle preserves the world rotation'
})

check('a static assembly compiles with no joints', () => {
  const staticBrief = compileAssembly(assembly([box('plate', [0, 0, 5])]))
  assert(staticBrief.joints.length === 0, 'static assembly invented a joint')
  return 'static geometry accepted'
})

check('slide attachments keep their joint and sign', () => {
  const doc = assembly([
    box('base'),
    box('carriage', [0, 0, 20], { slide: { joint: 'lift', sign: -1 } }),
  ], [slideJoint({ id: 'lift', axis: 'y', travel: 120, min: 0, max: 120 })])
  const compiled = compileAssembly(doc)
  const carriage = node(compiled, 'carriage')
  assert(carriage.slide && carriage.slide.joint === 'lift', 'slide joint id lost')
  assert(carriage.slide.sign === -1, 'slide sign lost')
  assert(compiled.joints[0].slide === true, 'joint is not marked linear')
  return 'carriage slides on lift, sign -1'
})

check('the engine accepts the compiled lamp with no failed checks', () => {
  const { design } = A.composeDesign(brief)
  assert(design.metrics.spec === true, 'not a spec-driven build')
  assert(design.metrics.nodes === brief.nodes.length, `engine kept ${design.metrics.nodes}/${brief.nodes.length} nodes`)
  assert(design.joints.length === brief.joints.length, `engine kept ${design.joints.length}/${brief.joints.length} joints`)
  const failures = (design.checks || []).filter((entry) => entry.level === 'fail')
  assert(!failures.length, failures.map((entry) => entry.msg).join(' | '))
  return `${design.metrics.nodes} nodes, ${design.metrics.joints} revolute, ${design.metrics.servos} servos sized`
})

check('engine poses are the compiled world poses', () => {
  const { design } = A.composeDesign(brief)
  for (const entry of brief.nodes) {
    const built = design.nodes.find((candidate) => candidate.id === entry.id)
    assert(built, `${entry.id} did not reach the engine`)
    nearVec(built.pos, entry.at, `${entry.id} engine pose`)
  }
  const arm = design.nodes.find((entry) => entry.id === 'upper_arm')
  near(arm.rot[1], Math.PI / 2, 1e-9, 'engine stores the arm rotation in radians')
  const wrist = design.joints.find((joint) => joint.id === 'wrist')
  nearVec(wrist.pivot, [160, 0, 282], 'engine wrist pivot')
  return 'nodes and joints agree with the brief'
})

check('compilation is deterministic and does not mutate the document', () => {
  deepFreeze(example)
  const again = compileAssembly(example)
  const fromText = compileAssembly(exampleText)
  assert(JSON.stringify(example) === exampleText, 'the example document changed during a compile')
  assert(JSON.stringify(again) === JSON.stringify(brief), 'two compiles differ')
  assert(JSON.stringify(fromText) === JSON.stringify(brief), 'JSON text and object compiles differ')
  return 'object and text inputs agree'
})

check('errors carry the exact field path', () => {
  try {
    compileAssembly(assembly([{ id: 'a', kind: 'box', size: [10, 0, 10], at: [0, 0, 0] }]))
  } catch (error) {
    assert(error.path === 'document.parts[0].size[1]', `path was ${error.path}`)
    return error.path
  }
  throw new Error('did not throw')
})

// ── refusals ────────────────────────────────────────────────────────────────
refusal('refuses a version other than 1', () => compileAssembly({ ...assembly([box('a')]), version: 2 }), /version: must be the number 1/)
refusal('refuses an unknown top-level field', () => compileAssembly({ ...assembly([box('a')]), colour: 'red' }), /document\.colour: unknown field/)
refusal('requires a name', () => compileAssembly({ version: 1, parts: [box('a')] }), /document\.name: must be a string/)
refusal('requires a non-empty parts array', () => compileAssembly(assembly([])), /at least one part/)
refusal('refuses an unknown part kind', () => compileAssembly(assembly([{ id: 'a', kind: 'cylinder', size: [10, 10, 10], at: [0, 0, 0] }])), /kind: must be one of/)
refusal('refuses a field that belongs to another kind', () => compileAssembly(assembly([box('a', [0, 0, 0], { radius: 5 })])), /document\.parts\[0\]\.radius: unknown field/)
refusal('refuses a string dimension', () => compileAssembly(assembly([{ id: 'a', kind: 'box', size: [10, '10', 10], at: [0, 0, 0] }])), /size\[1\]: must be a finite number/)
refusal('refuses a zero dimension', () => compileAssembly(assembly([{ id: 'a', kind: 'box', size: [10, 0, 10], at: [0, 0, 0] }])), /size\[1\]: must be greater than 0/)
refusal('requires at', () => compileAssembly(assembly([{ id: 'a', kind: 'box', size: [10, 10, 10] }])), /\.at: must be \[x, y, z\]/)
refusal('refuses a duplicate part id', () => compileAssembly(assembly([box('a'), box('a', [20, 0, 0])])), /duplicate part id 'a'/)
refusal('refuses an unknown parent', () => compileAssembly(assembly([box('a', [0, 0, 0], { parent: 'ghost' })])), /references unknown part 'ghost'/)
refusal('refuses a parent cycle', () => compileAssembly(assembly([box('a', [0, 0, 0], { parent: 'b' }), box('b', [0, 0, 0], { parent: 'a' })])), /parent cycle: a → b → a/)
refusal('refuses a part parented to itself', () => compileAssembly(assembly([box('a', [0, 0, 0], { parent: 'a' })])), /parent cycle: a → a/)
refusal('refuses a duplicate joint id', () => compileAssembly(assembly([box('a')], [revolute(), revolute()])), /duplicate joint id 'j'/)
refusal('refuses an unknown joint parent', () => compileAssembly(assembly([box('a')], [revolute({ id: 'j' }), revolute({ id: 'k', parent: 'ghost' })])), /references unknown joint 'ghost'/)
refusal('refuses a joint cycle', () => compileAssembly(assembly([box('a')], [revolute({ id: 'j', parent: 'k' }), revolute({ id: 'k', parent: 'j' })])), /joint cycle: j → k → j/)
refusal('refuses a second implicit revolute root', () => compileAssembly(assembly([box('a')], [revolute({ id: 'j' }), revolute({ id: 'k' })])), /only joints\[0\] may omit parent/)
refusal('refuses unordered joint limits', () => compileAssembly(assembly([box('a')], [revolute({ min: 10, max: 10 })])), /\.max: must exceed min/)
refusal('refuses limits beyond one turn', () => compileAssembly(assembly([box('a')], [revolute({ min: -400, max: 90 })])), /\.min: must be >= -360/)
refusal('requires min on a revolute joint', () => compileAssembly(assembly([box('a')], [{ id: 'j', axis: 'z', pivot: [0, 0, 0], max: 90 }])), /\.min: is required/)
refusal('requires max on a revolute joint', () => compileAssembly(assembly([box('a')], [{ id: 'j', axis: 'z', pivot: [0, 0, 0], min: -90 }])), /\.max: is required/)
refusal('requires a pivot on a revolute joint', () => compileAssembly(assembly([box('a')], [revolute({ pivot: undefined })])), /\.pivot: must be \[x, y, z\]/)
refusal('refuses a zero slide travel', () => compileAssembly(assembly([box('a')], [slideJoint({ travel: 0 })])), /\.travel: must be > 0/)
refusal('refuses a slide range wider than its travel', () => compileAssembly(assembly([box('a')], [slideJoint({ travel: 10, min: 0, max: 20 })])), /exceeds travel/)
refusal('refuses a vector slide axis', () => compileAssembly(assembly([box('a')], [slideJoint({ axis: [1, 0, 0] })])), /\.axis: must be a string/)
refusal('refuses a part pointing at a missing joint', () => compileAssembly(assembly([box('a', [0, 0, 0], { joint: 'nope' })])), /references unknown joint 'nope'/)
refusal('refuses a part tagged with a slide joint', () => compileAssembly(assembly([box('a', [0, 0, 0], { joint: 's' })], [slideJoint()])), /is a slide joint/)
refusal('refuses a part sliding on a revolute joint', () => compileAssembly(assembly([box('a', [0, 0, 0], { slide: 'j' })], [revolute()])), /is a revolute joint/)
refusal('refuses joint and slide on one part', () => compileAssembly(assembly([box('a', [0, 0, 0], { joint: 'j', slide: 's' })], [revolute(), slideJoint()])), /cannot be combined with "joint"/)
refusal('refuses a slide sign other than 1 or -1', () => compileAssembly(assembly([box('a', [0, 0, 0], { slide: { joint: 's', sign: 2 } })], [slideJoint()])), /must be 1 or -1/)
refusal('refuses an unknown material', () => compileAssembly(assembly([box('a', [0, 0, 0], { mat: 'gold' })])), /mat: must be one of/)
refusal('refuses a segment count outside the engine', () => compileAssembly(assembly([{ id: 'a', kind: 'cyl', r: 5, h: 10, segs: 2, at: [0, 0, 0] }])), /segs: must be >= 3/)
refusal('refuses a ring that is not a ring', () => compileAssembly(assembly([{ id: 'a', kind: 'ring', ro: 10, ri: 10, h: 5, at: [0, 0, 0] }])), /ro: must exceed ri/)
refusal('refuses a torus tube as fat as its major radius', () => compileAssembly(assembly([{ id: 'a', kind: 'torus', R: 10, r: 10, at: [0, 0, 0] }])), /tube radius must be less than R/)
refusal('refuses a gear with too few teeth', () => compileAssembly(assembly([{ id: 'a', kind: 'gear', m: 1, z: 5, w: 5, at: [0, 0, 0] }])), /z: must be >= 6/)
refusal('refuses a rack with too few teeth', () => compileAssembly(assembly([{ id: 'a', kind: 'rack', size: [30, 10, 8], teeth: 1, at: [0, 0, 0] }])), /teeth: must be >= 2/)
refusal('refuses a self-intersecting prism outline', () => compileAssembly(assembly([{ id: 'a', kind: 'prism', profile: [[0, 0], [10, 10], [0, 10], [10, 0]], depth: 5, at: [0, 0, 0] }])), /edges cross/)
refusal('refuses a zero-area prism outline', () => compileAssembly(assembly([{ id: 'a', kind: 'prism', profile: [[0, 0], [10, 0], [20, 0]], depth: 5, at: [0, 0, 0] }])), /zero area/)
refusal('refuses a bend past one full turn', () => compileAssembly(assembly([{ id: 'a', kind: 'bend', R: 40, r: 4, arc: 361, at: [0, 0, 0] }])), /arc: must be <= 360/)
refusal('refuses a chamfer that would be silently clamped', () => compileAssembly(assembly([{ id: 'a', kind: 'rbox', size: [10, 10, 10], r: 5, at: [0, 0, 0] }])), /chamfer 5 mm must be <=/)
refusal('refuses a lathe with no radius', () => compileAssembly(assembly([{ id: 'a', kind: 'lathe', profile: [[0, 0], [0, 10], [0, 20]], at: [0, 0, 0] }])), /needs at least one radius > 0/)
refusal('refuses a lathe with no thickness', () => compileAssembly(assembly([{ id: 'a', kind: 'lathe', profile: [[1, 5], [10, 5], [20, 5]], at: [0, 0, 0] }])), /no thickness to revolve/)
refusal('requires a vendored name on a mesh', () => compileAssembly(assembly([{ id: 'a', kind: 'mesh', size: [10, 10, 10], at: [0, 0, 0] }])), /part: must be a string/)
refusal('refuses more than 64 parts', () => compileAssembly(assembly(Array.from({ length: 65 }, (_, i) => box(`p${i}`)))), /at most 64 parts/)
refusal('refuses more than 16 joints', () => compileAssembly(assembly([box('a')], Array.from({ length: 17 }, (_, i) => revolute(i ? { id: `j${i}`, parent: `j${i - 1}` } : { id: 'j0' })))), /at most 16 joints/)
refusal('refuses a tessellation over budget', () => {
  const profile = Array.from({ length: 1024 }, (_, i) => [i % 5, i % 7])
  return compileAssembly(assembly([{ id: 'a', kind: 'lathe', profile, segs: 1024, at: [0, 0, 0] }]))
}, /tessellation units/)
refusal('refuses a vector axis on a shape', () => compileAssembly(assembly([{ id: 'a', kind: 'cyl', r: 5, h: 10, axis: [0, 0, 1], at: [0, 0, 0] }])), /\.axis: must be 'x', 'y' or 'z'/)
refusal('refuses a slide attachment that is neither id nor object', () => compileAssembly(assembly([box('a', [0, 0, 0], { slide: 7 })], [slideJoint()])), /must be a slide joint id or/)
refusal('refuses a non-string step', () => compileAssembly(assembly([box('a')], [], { steps: ['ok', 3] })), /steps\[1\]: must be a string/)
refusal('refuses an empty steps array', () => compileAssembly(assembly([box('a')], [], { steps: [] })), /at least one step/)
refusal('refuses invalid JSON text', () => compileAssembly('{ nope'), /not valid JSON/)

// ── report ──────────────────────────────────────────────────────────────────
const passed = results.filter((entry) => entry.ok).length
for (const entry of results) {
  const mark = entry.ok ? 'ok  ' : 'FAIL'
  process.stdout.write(`${mark}  ${entry.claim}${entry.detail ? ` — ${entry.detail}` : ''}\n`)
}
process.stdout.write(`\n${passed}/${results.length} assembly protocol claims verified\n`)
if (passed !== results.length) process.exit(1)
