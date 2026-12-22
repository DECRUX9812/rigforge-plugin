import * as E from './.generated/core.mjs'
import starter from './.generated/start.json'
import { compileAssembly } from './protocol.mjs'

// Tessellate once in each part's local frame. Pose changes use the same
// nodeAffine transform as the exporters, without remeshing or worker messages.
function geometry(node) {
  const triangles = E.nodeTriangles({ joints: [] }, { ...node, pos: [0,0,0], rot: null, slide: null })
  const positions = new Float32Array(triangles.length * 9)
  const normals = new Float32Array(positions.length)
  const groups = new Map()
  let i = 0
  for (const { pts } of triangles) {
    const [a,b,c] = pts
    const u = b.map((v,k) => v-a[k]), v = c.map((v,k) => v-a[k])
    const n = [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
    const len = Math.hypot(...n) || 1
    const normal = n.map(x => x/len)
    for (const p of pts) {
      positions.set(p, i)
      const key = p.map(x => Math.round(x*10000)).join(',')
      const incident = groups.get(key) || []
      const cluster = incident.find(g => g.ref[0]*normal[0]+g.ref[1]*normal[1]+g.ref[2]*normal[2] > 0.86)
      if (cluster) {
        for (let k=0;k<3;k++) cluster.sum[k] += normal[k]
        cluster.indices.push(i)
      } else incident.push({ref:normal, sum:normal.slice(), indices:[i]})
      groups.set(key, incident)
      i+=3
    }
  }
  for (const incident of groups.values()) for (const {sum,indices} of incident) {
    const len = Math.hypot(...sum) || 1
    const n = sum.map(x=>x/len)
    for (const j of indices) normals.set(n,j)
  }
  if (!positions.every(Number.isFinite)) throw Error('Invalid coordinates in ' + node.id)
  return {positions,normals}
}

function exportFile(spec, format, angles) {
  const {design,analysis} = spec
  const posed = {...design, joints:design.joints.map((j,i)=>({...j,angle:angles[i]}))}
  const base = E.slug(design.title)
  switch(format) {
    case 'stl': return E.toSTL(E.buildMesh(posed))
    case 'glb': return E.toGLB(E.buildMesh(posed))
    case 'scad': return E.toOpenSCAD(design)
    case 'urdf': return E.toURDF(design)
    case 'xml': return E.toMJCF(design)
    case 'csv': return E.toBOMCsv(design,analysis)
    case 'md': return E.toSpecMarkdown(design,analysis)
    case 'ino': return design.firmware
    case 'zip': {
      if (design.pcb) return E.zipStore(E.boardPack(design,analysis,base))
      const entries=E.printedPartSTLs(design)
      for (let i=0;i<analysis.print.pack.plates;i++) {
        const buf=E.to3MF(design,analysis.print.material,i)
        if (buf) entries.push({name:base+'-'+(i+1)+'.3mf',buf})
      }
      entries.push({name:'README.txt',buf:E.printPackReadme(design,analysis,base)})
      return E.zipStore(entries)
    }
    default: throw Error('Unknown export format')
  }
}

let current
self.onmessage = ({data}) => {
  const {id,format,angles,request} = data
  try {
    if (format) {
      const file = exportFile(current,format,angles)
      self.postMessage({id,format,file},file instanceof ArrayBuffer ? [file] : [])
      return
    }
    let spec
    if (request.start) spec=starter
    else {
      let brief = request.brief
      if ('document' in request) brief=compileAssembly(request.document)
      if (request.text) {
        if (!E.matchArchetype(request.text).matched) throw Error('Name a machine, such as a rover, arm or controller board.')
        brief=E.parseBrief(request.text)
      }
      spec=E.composeDesign(brief)
    }
    const {design,analysis} = spec
    if (!design.nodes.length) throw Error('This design produced no parts. Check the assembly definition.')
    const geometryList=design.nodes.map(geometry)
    const bench=E.benchReport(design,analysis)
    const bom=design.parts.map(p=>({...p,...E.PARTS[p.key]}))
    const summary={dims:analysis.dims, checks:analysis.checks, cost:analysis.cost, mass:analysis.mass.totalG,
      hours:analysis.print.hours, grams:analysis.print.grams, pins:analysis.pins.rows, power:analysis.power,
      bench:bench.verdicts,bom}
    self.postMessage({id,design,summary,geometryList},geometryList.flatMap(g=>[g.positions.buffer,g.normals.buffer]))
    current=spec
  } catch(e) { self.postMessage({id,error:e.message}) }
}
