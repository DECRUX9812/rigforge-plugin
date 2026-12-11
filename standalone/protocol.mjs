// ── standalone assembly protocol ────────────────────────────────────────────
// A strict, versioned JSON document for machines authored part-by-part.
// `compileAssembly(doc)` validates the document and returns the plain
// custom-engine brief ({archetype:'custom', mission, title, nodes, joints, …})
// that src/26-custom.js already poses, meshes, sizes and exports. Nothing here
// imports the engine or any dependency, so a human, an agent or CI can reject a
// bad document before the studio ever sees it.
//
// Units are millimetres and degrees, right-handed, +Z up. A part's `at` is its
// centre in its parent's frame; the compiler composes parent rotations, so a
// nested link is placed where the parent actually points. Joint pivots stay in
// assembly space, exactly as the custom engine expects them.
//
// The rule this file enforces: nothing is clamped, skipped or guessed. A value
// outside the protocol is an error with a path to the offending field.

export const PROTOCOL_VERSION = 1
export const MAX_PARTS = 64
export const MAX_JOINTS = 16
export const MAX_PROFILE_POINTS = 1024
export const MAX_SEGMENTS = 1024
export const MAX_TEETH = 512
export const MAX_STEPS = 32
export const TESS_BUDGET = 100000
export const DEFAULT_SEGMENTS = 18

export const PART_KINDS = [
  'box', 'rbox', 'cyl', 'cone', 'lathe', 'prism', 'ring',
  'torus', 'wedge', 'sphere', 'gear', 'rack', 'bend', 'mesh',
]

// Same material vocabulary the custom spec accepts.
export const CUSTOM_MATERIALS = [
  'shell', 'accent', 'metal', 'steel', 'brass', 'pcb', 'rubber', 'glass', 'servo', 'belt',
]

export class AssemblyProtocolError extends Error {
  constructor(message, path = '') {
    super(message)
    this.name = 'AssemblyProtocolError'
    this.path = path
  }
}

const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/
const TOP_FIELDS = ['version', 'name', 'mission', 'parts', 'joints', 'steps']
const PART_FIELDS = ['id', 'kind', 'at', 'parent', 'rot', 'print', 'mat', 'joint', 'slide']
const KIND_FIELDS = {
  box: ['size'],
  rbox: ['size', 'r'],
  cyl: ['r', 'h', 'r2', 'segs', 'axis'],
  cone: ['r', 'h', 'segs', 'axis'],
  lathe: ['profile', 'segs', 'axis'],
  prism: ['profile', 'depth', 'axis'],
  ring: ['ro', 'ri', 'h', 'axis'],
  torus: ['R', 'r', 'axis'],
  wedge: ['size', 'dir'],
  sphere: ['r'],
  gear: ['m', 'z', 'w', 'axis'],
  rack: ['size', 'teeth'],
  bend: ['R', 'r', 'arc'],
  mesh: ['part', 'size'],
}
const REVOLUTE_FIELDS = ['id', 'label', 'parent', 'axis', 'pivot', 'min', 'max']
const SLIDE_FIELDS = ['id', 'label', 'parent', 'slide', 'axis', 'travel', 'min', 'max']

function fail(path, message) {
  throw new AssemblyProtocolError(`${path}: ${message}`, path)
}

function describe(value) {
  if (typeof value === 'string') return value.length > 40 ? `"${value.slice(0, 37)}…"` : JSON.stringify(value)
  if (typeof value === 'number') return String(value)
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (Array.isArray(value)) return `an array of ${value.length}`
  return typeof value
}

/** Levenshtein distance, capped — only used to suggest a field name. */
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j += 1) {
      const next = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = row[j]
      row[j] = next
    }
  }
  return row[b.length]
}

function suggestion(key, allowed) {
  let best = null
  let bestD = 3
  for (const candidate of allowed) {
    const d = distance(key.toLowerCase(), candidate.toLowerCase())
    if (d < bestD) { bestD = d; best = candidate }
  }
  return best ? ` (did you mean '${best}'?)` : ''
}

function objectAt(value, path) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(path, `must be an object (got ${describe(value)})`)
  }
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) fail(path, 'must be a plain JSON object')
  return value
}

function onlyFields(raw, allowed, path) {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) {
      fail(`${path}.${key}`, `unknown field${suggestion(key, allowed)} — allowed here: ${allowed.join(', ')}`)
    }
  }
}

function textAt(value, path, { max = 200, id = false } = {}) {
  if (typeof value !== 'string') fail(path, `must be a string (got ${describe(value)})`)
  if (!value.trim()) fail(path, 'must not be empty')
  if (value.length > max) fail(path, `must be at most ${max} characters (got ${value.length})`)
  if (id && !ID_RE.test(value)) {
    fail(path, `must be a letter followed by letters, digits, '_' or '-' (max 32) — got ${describe(value)}`)
  }
  return value
}

function numberAt(value, path, { min = -Infinity, max = Infinity, exclusiveMin = false, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(path, `must be a finite number (got ${describe(value)})`)
  }
  if (integer && !Number.isInteger(value)) fail(path, `must be an integer (got ${value})`)
  if (value < min) fail(path, `must be >= ${min} (got ${value})`)
  if (value > max) fail(path, `must be <= ${max} (got ${value})`)
  if (exclusiveMin && value === min) fail(path, `must be > ${min} (got ${value})`)
  return value
}

function positiveAt(value, path) {
  return numberAt(value, path, { min: 0, exclusiveMin: true })
}

function vec3At(value, path) {
  if (!Array.isArray(value) || value.length !== 3) {
    fail(path, `must be [x, y, z] — exactly three numbers (got ${describe(value)})`)
  }
  for (let i = 0; i < 3; i += 1) numberAt(value[i], `${path}[${i}]`)
  return value.slice()
}

function sizeAt(value, path) {
  const size = vec3At(value, path)
  for (let i = 0; i < 3; i += 1) {
    if (!(size[i] > 0)) fail(`${path}[${i}]`, `must be greater than 0 mm (got ${size[i]})`)
  }
  return size
}

/** String axis, or a non-zero vector for a revolute joint. */
function axisAt(value, path, { vector = false } = {}) {
  if (value === undefined) return 'z'
  if (typeof value === 'string') {
    if (!['x', 'y', 'z'].includes(value)) fail(path, `must be 'x', 'y' or 'z' (got ${describe(value)})`)
    return value
  }
  if (!vector) fail(path, `must be 'x', 'y' or 'z' (got ${describe(value)})`)
  const axis = vec3At(value, path)
  if (Math.hypot(axis[0], axis[1], axis[2]) < 1e-9) fail(path, 'must not be a zero-length vector')
  return axis
}

function profileAt(value, path, { radius = false } = {}) {
  if (!Array.isArray(value)) fail(path, `must be an array of [u, v] points (got ${describe(value)})`)
  if (value.length < 3) fail(path, `needs at least 3 points (got ${value.length})`)
  if (value.length > MAX_PROFILE_POINTS) {
    fail(path, `needs at most ${MAX_PROFILE_POINTS} points (got ${value.length}) — reduce the outline`)
  }
  return value.map((point, i) => {
    if (!Array.isArray(point) || point.length !== 2) {
      fail(`${path}[${i}]`, `must be exactly [u, v] (got ${describe(point)})`)
    }
    numberAt(point[0], `${path}[${i}][0]`)
    numberAt(point[1], `${path}[${i}][1]`)
    if (radius && point[0] < 0) fail(`${path}[${i}][0]`, `is a radius and must be >= 0 (got ${point[0]})`)
    return [point[0], point[1]]
  })
}

const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

/** A simple polygon: no two non-adjacent edges properly cross. */
function isSimplePolygon(points) {
  const n = points.length
  const crosses = (p1, p2, p3, p4) => {
    const d1 = cross2(p3, p4, p1)
    const d2 = cross2(p3, p4, p2)
    const d3 = cross2(p1, p2, p3)
    const d4 = cross2(p1, p2, p4)
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  }
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue
      if (crosses(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return false
    }
  }
  return true
}

/** Shoelace area — a zero-area outline cannot be extruded. */
function polygonArea(points) {
  let area = 0
  for (let i = 0; i < points.length; i += 1) {
    const [u1, v1] = points[i]
    const [u2, v2] = points[(i + 1) % points.length]
    area += u1 * v2 - u2 * v1
  }
  return Math.abs(area) / 2
}

function readSegments(raw, path, node) {
  if (raw.segs === undefined) return
  node.segs = numberAt(raw.segs, `${path}.segs`, { min: 3, max: MAX_SEGMENTS, integer: true })
}

// ── joints ──────────────────────────────────────────────────────────────────
// A joint is a plain custom-engine joint plus the protocol's stricter rules:
// explicit axis, explicit limits, and one kinematic root at joints[0]. The
// custom engine chains a parentless revolute to the previous joint, so a second
// implicit root would move silently — it is rejected instead.

function normalizeJoint(raw, path) {
  objectAt(raw, path)
  const id = textAt(raw.id, `${path}.id`, { id: true })
  const slide = raw.slide === true
  if (raw.slide !== undefined && typeof raw.slide !== 'boolean') {
    fail(`${path}.slide`, `must be true for a linear joint, or omitted (got ${describe(raw.slide)})`)
  }
  onlyFields(raw, slide ? SLIDE_FIELDS : REVOLUTE_FIELDS, path)
  const label = raw.label === undefined ? id : textAt(raw.label, `${path}.label`, { max: 60 })
  let parent = null
  if (raw.parent !== undefined) parent = textAt(raw.parent, `${path}.parent`, { id: true })

  if (slide) {
    const axis = textAt(raw.axis, `${path}.axis`, { max: 1 })
    if (!['x', 'y', 'z'].includes(axis)) fail(`${path}.axis`, `must be 'x', 'y' or 'z' (got ${describe(axis)})`)
    const travel = positiveAt(raw.travel, `${path}.travel`)
    const min = raw.min === undefined ? 0 : numberAt(raw.min, `${path}.min`)
    const max = raw.max === undefined ? travel : numberAt(raw.max, `${path}.max`)
    if (!(max > min)) fail(`${path}.max`, `must exceed min (${min}) — got ${max}`)
    if (max - min > travel + 1e-9) {
      fail(`${path}.max`, `range ${max} - ${min} mm exceeds travel ${travel} mm — a slide cannot move further than its travel`)
    }
    return { id, label, parent, slide: true, axis, travel, min, max }
  }

  if (raw.min === undefined) fail(`${path}.min`, 'is required — a revolute joint needs explicit limits in degrees (e.g. -90)')
  if (raw.max === undefined) fail(`${path}.max`, 'is required — a revolute joint needs explicit limits in degrees (e.g. 90)')
  const axis = axisAt(raw.axis, `${path}.axis`, { vector: true })
  const pivot = vec3At(raw.pivot, `${path}.pivot`)
  const min = numberAt(raw.min, `${path}.min`, { min: -360, max: 360 })
  const max = numberAt(raw.max, `${path}.max`, { min: -360, max: 360 })
  if (!(max > min)) fail(`${path}.max`, `must exceed min (${min}) — got ${max}`)
  return { id, label, parent, slide: false, axis, pivot, min, max }
}

function validateJoints(joints) {
  const byId = new Map()
  // Collect every id first: joints may name a parent that appears later.
  for (let i = 0; i < joints.length; i += 1) {
    const joint = joints[i]
    if (byId.has(joint.id)) fail(`document.joints[${i}].id`, `duplicate joint id '${joint.id}' — ids name exports, so they must be unique`)
    byId.set(joint.id, joint)
    if (!joint.slide && i > 0 && !joint.parent) {
      fail(`document.joints[${i}].parent`, 'is required — the custom engine chains a parentless revolute to the previous joint, so only joints[0] may omit parent')
    }
  }
  for (let i = 0; i < joints.length; i += 1) {
    const joint = joints[i]
    if (joint.parent && !byId.has(joint.parent)) {
      fail(`document.joints[${i}].parent`, `references unknown joint '${joint.parent}'`)
    }
  }
  for (const joint of joints) {
    const seen = new Set()
    const chain = []
    let current = joint
    while (current) {
      if (seen.has(current.id)) {
        const start = chain.indexOf(current.id)
        fail(`document.joints.parent`, `joint cycle: ${chain.slice(start).concat(current.id).join(' → ')}`)
      }
      seen.add(current.id)
      chain.push(current.id)
      current = current.parent ? byId.get(current.parent) : null
    }
  }
  return byId
}

// ── parts ───────────────────────────────────────────────────────────────────

function normalizePart(raw, path, jointById) {
  objectAt(raw, path)
  const kind = raw.kind
  if (!PART_KINDS.includes(kind)) {
    fail(`${path}.kind`, `must be one of ${PART_KINDS.join(', ')} (got ${describe(kind)})`)
  }
  onlyFields(raw, PART_FIELDS.concat(KIND_FIELDS[kind]), path)

  const id = textAt(raw.id, `${path}.id`, { id: true })
  const node = { id, kind, at: vec3At(raw.at, `${path}.at`) }
  let parent = null
  if (raw.parent !== undefined) parent = textAt(raw.parent, `${path}.parent`, { id: true })
  if (raw.rot !== undefined) node.rot = vec3At(raw.rot, `${path}.rot`)

  switch (kind) {
    case 'box':
      node.size = sizeAt(raw.size, `${path}.size`)
      break
    case 'rbox': {
      node.size = sizeAt(raw.size, `${path}.size`)
      node.r = positiveAt(raw.r, `${path}.r`)
      const chamferMax = (Math.min(...node.size) * 0.45) / 2
      if (!(node.r <= chamferMax + 1e-9)) {
        fail(`${path}.r`, `chamfer ${node.r} mm must be <= ${chamferMax} mm — the engine caps a chamfer at 0.45 × half the smallest dimension, so anything larger would be silently shrunk`)
      }
      break
    }
    case 'cyl':
      node.r = positiveAt(raw.r, `${path}.r`)
      node.h = positiveAt(raw.h, `${path}.h`)
      if (raw.r2 !== undefined) node.r2 = numberAt(raw.r2, `${path}.r2`, { min: 0 })
      node.axis = axisAt(raw.axis, `${path}.axis`)
      readSegments(raw, path, node)
      break
    case 'cone':
      node.r = positiveAt(raw.r, `${path}.r`)
      node.h = positiveAt(raw.h, `${path}.h`)
      node.axis = axisAt(raw.axis, `${path}.axis`)
      readSegments(raw, path, node)
      break
    case 'lathe': {
      const profile = profileAt(raw.profile, `${path}.profile`, { radius: true })
      const maxRadius = Math.max(...profile.map((point) => point[0]))
      const zs = profile.map((point) => point[1])
      if (!(maxRadius > 0)) fail(`${path}.profile`, 'every point has radius 0 — a lathe needs at least one radius > 0 to enclose volume')
      if (!(Math.max(...zs) - Math.min(...zs) > 0)) fail(`${path}.profile`, 'all points share one height — the profile has no thickness to revolve')
      node.profile = profile
      node.axis = axisAt(raw.axis, `${path}.axis`)
      readSegments(raw, path, node)
      break
    }
    case 'prism': {
      const profile = profileAt(raw.profile, `${path}.profile`)
      if (!isSimplePolygon(profile)) {
        fail(`${path}.profile`, 'edges cross — the outline must be a simple (non-self-intersecting) polygon')
      }
      if (polygonArea(profile) < 1) {
        fail(`${path}.profile`, 'encloses ~zero area — a degenerate outline cannot be extruded')
      }
      node.profile = profile
      node.depth = positiveAt(raw.depth, `${path}.depth`)
      node.axis = axisAt(raw.axis, `${path}.axis`)
      break
    }
    case 'ring': {
      const ro = positiveAt(raw.ro, `${path}.ro`)
      const ri = positiveAt(raw.ri, `${path}.ri`)
      if (!(ro > ri)) fail(`${path}.ro`, `must exceed ri (${ri} mm) — got ${ro} mm`)
      node.ro = ro
      node.ri = ri
      node.h = positiveAt(raw.h, `${path}.h`)
      node.axis = axisAt(raw.axis, `${path}.axis`)
      break
    }
    case 'torus': {
      const R = positiveAt(raw.R, `${path}.R`)
      const r = positiveAt(raw.r, `${path}.r`)
      if (!(r < R)) fail(`${path}.r`, `tube radius must be less than R (${R} mm) — got ${r} mm; fatter than R the tube passes through its own axis`)
      node.R = R
      node.r = r
      node.axis = axisAt(raw.axis, `${path}.axis`)
      break
    }
    case 'wedge':
      node.size = sizeAt(raw.size, `${path}.size`)
      node.dir = raw.dir === undefined ? 'px' : textAt(raw.dir, `${path}.dir`, { max: 2 })
      if (!['px', 'nx', 'py', 'ny'].includes(node.dir)) fail(`${path}.dir`, `must be px, nx, py or ny (got ${describe(raw.dir)})`)
      break
    case 'sphere':
      node.r = positiveAt(raw.r, `${path}.r`)
      break
    case 'gear':
      node.m = positiveAt(raw.m, `${path}.m`)
      node.z = numberAt(raw.z, `${path}.z`, { min: 6, max: MAX_TEETH, integer: true })
      node.w = positiveAt(raw.w, `${path}.w`)
      node.axis = axisAt(raw.axis, `${path}.axis`)
      break
    case 'rack':
      node.size = sizeAt(raw.size, `${path}.size`)
      node.teeth = numberAt(raw.teeth, `${path}.teeth`, { min: 2, max: MAX_TEETH, integer: true })
      break
    case 'bend': {
      const R = positiveAt(raw.R, `${path}.R`)
      const r = positiveAt(raw.r, `${path}.r`)
      if (!(r < R)) fail(`${path}.r`, `tube radius must be less than bend radius R (${R} mm) — got ${r} mm`)
      node.R = R
      node.r = r
      node.arc = raw.arc === undefined ? 90 : numberAt(raw.arc, `${path}.arc`, { min: 0, max: 360, exclusiveMin: true })
      break
    }
    case 'mesh':
      node.part = textAt(raw.part, `${path}.part`, { max: 120 })
      if (node.part !== 'BRACKET') fail(`${path}.part`, 'only BRACKET is bundled. Use Open STEP reference for supplier solids')
      node.size = sizeAt(raw.size, `${path}.size`)
      break
    default:
      fail(`${path}.kind`, `unsupported kind '${kind}'`)
  }

  if (raw.print !== undefined) {
    if (typeof raw.print !== 'boolean') fail(`${path}.print`, `must be true or false (got ${describe(raw.print)})`)
    if (raw.print) node.print = true
  }
  if (raw.mat !== undefined) {
    const mat = textAt(raw.mat, `${path}.mat`, { max: 12 })
    if (!CUSTOM_MATERIALS.includes(mat)) {
      fail(`${path}.mat`, `must be one of ${CUSTOM_MATERIALS.join(', ')} (got ${describe(mat)})`)
    }
    node.mat = mat
  }
  if (raw.joint !== undefined) {
    const jointId = textAt(raw.joint, `${path}.joint`, { id: true })
    const joint = jointById.get(jointId)
    if (!joint) fail(`${path}.joint`, `references unknown joint '${jointId}'`)
    if (joint.slide) fail(`${path}.joint`, `'${jointId}' is a slide joint — attach a part to it with "slide", not "joint"`)
    node.joint = jointId
  }
  if (raw.slide !== undefined) {
    if (raw.joint !== undefined) {
      fail(`${path}.slide`, 'cannot be combined with "joint" — a part is driven by one axis, not two')
    }
    let jointId
    let sign = 1
    if (typeof raw.slide === 'string') {
      jointId = textAt(raw.slide, `${path}.slide`, { id: true })
    } else if (raw.slide !== null && typeof raw.slide === 'object' && !Array.isArray(raw.slide)) {
      const slide = objectAt(raw.slide, `${path}.slide`)
      onlyFields(slide, ['joint', 'sign'], `${path}.slide`)
      jointId = textAt(slide.joint, `${path}.slide.joint`, { id: true })
      if (slide.sign !== undefined) {
        sign = numberAt(slide.sign, `${path}.slide.sign`, { integer: true })
        if (sign !== 1 && sign !== -1) fail(`${path}.slide.sign`, `must be 1 or -1 (got ${sign})`)
      }
    } else {
      fail(`${path}.slide`, `must be a slide joint id or { "joint": id, "sign": 1 | -1 } (got ${describe(raw.slide)})`)
    }
    const joint = jointById.get(jointId)
    if (!joint) fail(`${path}.slide`, `references unknown joint '${jointId}'`)
    if (!joint.slide) fail(`${path}.slide`, `'${jointId}' is a revolute joint — tag the part with "joint" instead`)
    node.slide = sign === 1 ? jointId : { joint: jointId, sign }
  }

  return { parent, node }
}

// ── transforms ──────────────────────────────────────────────────────────────
// Rotations follow the engine's Euler X→Y→Z order: R = Rz · Ry · Rx applied to
// the part's own axes. A child's world rotation is R_parent · R_local because
// the child's `at` and `rot` are both expressed in the parent's frame.

const rad = (deg) => (deg * Math.PI) / 180

function matFromEulerDegrees(rot) {
  const [rx, ry, rz] = rot.map(rad)
  const cx = Math.cos(rx); const sx = Math.sin(rx)
  const cy = Math.cos(ry); const sy = Math.sin(ry)
  const cz = Math.cos(rz); const sz = Math.sin(rz)
  return [
    cy * cz, cz * sx * sy - cx * sz, cx * cz * sy + sx * sz,
    cy * sz, cx * cz + sx * sy * sz, -cz * sx + cx * sy * sz,
    -sy, cy * sx, cx * cy,
  ]
}

function eulerDegreesFromMat(m) {
  const sy = Math.max(-1, Math.min(1, -m[6]))
  const ry = Math.asin(sy)
  const cy = Math.cos(ry)
  let rx
  let rz
  if (Math.abs(cy) < 1e-9) {
    // Gimbal lock: fold the two coincident angles into X.
    rz = 0
    rx = sy >= 0 ? Math.atan2(m[1], m[4]) : Math.atan2(-m[1], m[4])
  } else {
    rx = Math.atan2(m[7], m[8])
    rz = Math.atan2(m[3], m[0])
  }
  return [rx, ry, rz].map((v) => (v * 180) / Math.PI)
}

function mul3(a, b) {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ]
}

function apply3(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ]
}

function round6(value) {
  const rounded = Math.round(value * 1e6) / 1e6
  return Object.is(rounded, -0) ? 0 : rounded
}

/** Resolve each part's world pose, then rewrite `at`/`rot` to world values. */
function placeParts(parts, pathOf) {
  const byId = new Map(parts.map((part) => [part.node.id, part]))
  const world = new Map()

  for (const part of parts) {
    if (!part.parent) continue
    if (!byId.has(part.parent)) {
      fail(`${pathOf(part)}.parent`, `references unknown part '${part.parent}'`)
    }
  }

  // Cycle-free parent trees only: walk every chain once before transforming.
  for (const part of parts) {
    const seen = new Map()
    const chain = []
    let current = part
    while (current) {
      if (seen.has(current.node.id)) {
        const start = seen.get(current.node.id)
        const cycle = chain.slice(start).concat(current.node.id)
        fail(`${pathOf(current)}.parent`, `parent cycle: ${cycle.join(' → ')}`)
      }
      seen.set(current.node.id, chain.length)
      chain.push(current.node.id)
      current = current.parent ? byId.get(current.parent) : null
    }
  }

  const resolve = (part) => {
    const id = part.node.id
    if (world.has(id)) return world.get(id)
    const local = matFromEulerDegrees(part.node.rot || [0, 0, 0])
    let pose
    if (!part.parent) {
      pose = { pos: part.node.at.slice(), R: local }
    } else {
      const parent = resolve(byId.get(part.parent))
      const moved = apply3(parent.R, part.node.at)
      pose = {
        pos: [parent.pos[0] + moved[0], parent.pos[1] + moved[1], parent.pos[2] + moved[2]],
        R: mul3(parent.R, local),
      }
    }
    world.set(id, pose)
    return pose
  }

  for (const part of parts) {
    const pose = resolve(part)
    part.node.at = pose.pos.map(round6)
    const euler = eulerDegreesFromMat(pose.R).map(round6)
    if (euler.some((angle) => Math.abs(angle) > 1e-9)) part.node.rot = euler
    else delete part.node.rot
  }
}

/** Engine tessellation cost, replicated so the protocol fails before a build. */
function nodeCost(node) {
  const segs = node.segs === undefined ? DEFAULT_SEGMENTS : node.segs
  switch (node.kind) {
    case 'lathe': return node.profile.length * segs * 2
    case 'prism': return node.profile.length * 4
    case 'gear': return 68 * node.z
    case 'rack': return 12 + 12 * node.teeth
    case 'cyl':
    case 'cone': return 4 * segs
    default: return 0
  }
}

function readSteps(value) {
  if (value === undefined) return null
  if (!Array.isArray(value)) fail('document.steps', `must be an array of strings (got ${describe(value)})`)
  if (!value.length) fail('document.steps', 'must contain at least one step when present')
  if (value.length > MAX_STEPS) fail('document.steps', `needs at most ${MAX_STEPS} steps (got ${value.length})`)
  return value.map((step, i) => textAt(step, `document.steps[${i}]`, { max: 240 }))
}

function toEngineJoint(joint) {
  if (joint.slide) {
    return {
      id: joint.id,
      label: joint.label,
      slide: true,
      axis: joint.axis,
      travel: joint.travel,
      min: joint.min,
      max: joint.max,
      parent: joint.parent,
    }
  }
  return {
    id: joint.id,
    label: joint.label,
    axis: joint.axis,
    pivot: joint.pivot,
    min: joint.min,
    max: joint.max,
    parent: joint.parent,
  }
}

// ── compile ─────────────────────────────────────────────────────────────────

/**
 * Validate a version-1 assembly document and return the custom-engine brief.
 * Synchronous and side-effect free: the input is never mutated.
 *
 * @param {object|string} doc parsed document or its JSON text
 * @returns {{archetype:'custom', title:string, mission:string, nodes:object[], joints:object[], steps?:string[]}}
 * @throws {AssemblyProtocolError} on any invalid or out-of-envelope value
 */
export function compileAssembly(doc) {
  let source = doc
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source)
    } catch (error) {
      throw new AssemblyProtocolError(`document: is not valid JSON — ${error.message}`, 'document')
    }
  }
  objectAt(source, 'document')
  onlyFields(source, TOP_FIELDS, 'document')

  if (source.version !== PROTOCOL_VERSION) {
    fail('document.version', `must be the number ${PROTOCOL_VERSION} (got ${describe(source.version)})`)
  }
  const name = textAt(source.name, 'document.name', { max: 80 })
  const mission = source.mission === undefined ? name : textAt(source.mission, 'document.mission', { max: 200 })

  if (!Array.isArray(source.parts)) fail('document.parts', `must be an array (got ${describe(source.parts)})`)
  if (!source.parts.length) fail('document.parts', 'must contain at least one part')
  if (source.parts.length > MAX_PARTS) {
    fail('document.parts', `needs at most ${MAX_PARTS} parts (got ${source.parts.length}) — split the assembly or use a scene`)
  }

  const jointInput = source.joints === undefined ? [] : source.joints
  if (!Array.isArray(jointInput)) fail('document.joints', `must be an array (got ${describe(jointInput)})`)
  if (jointInput.length > MAX_JOINTS) {
    fail('document.joints', `needs at most ${MAX_JOINTS} joints (got ${jointInput.length}) — the custom engine poses one chain of ${MAX_JOINTS}`)
  }

  const steps = readSteps(source.steps)

  const joints = jointInput.map((joint, i) => normalizeJoint(joint, `document.joints[${i}]`))
  const jointById = validateJoints(joints)

  const parts = source.parts.map((part, i) => {
    const record = normalizePart(part, `document.parts[${i}]`, jointById)
    record.index = i
    return record
  })

  const partIds = new Map()
  for (const part of parts) {
    if (partIds.has(part.node.id)) {
      fail(`document.parts[${part.index}].id`, `duplicate part id '${part.node.id}' — ids name exports, so they must be unique`)
    }
    partIds.set(part.node.id, part)
  }

  placeParts(parts, (part) => `document.parts[${part.index}]`)

  let budget = TESS_BUDGET
  for (const part of parts) {
    const cost = nodeCost(part.node)
    if (cost > budget) {
      fail(`document.parts[${part.index}]`, `'${part.node.id}' needs ${cost} tessellation units but only ${budget} of the ${TESS_BUDGET} budget remain — reduce segs, profile points or teeth`)
    }
    budget -= cost
  }

  const nodes = parts.map((part) => part.node)
  return {
    archetype: 'custom',
    title: name,
    mission,
    nodes,
    joints: joints.map(toEngineJoint),
    ...(steps ? { steps } : {}),
  }
}
