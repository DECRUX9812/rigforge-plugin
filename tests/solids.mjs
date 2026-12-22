import init from 'replicad-opencascadejs'
import * as R from 'replicad'
import assert from 'node:assert/strict'
import {PRESETS,composeDesign} from '../standalone/.generated/core.mjs'
import {exportSolids} from '../standalone/solids.mjs'
import {compileAssembly} from '../standalone/protocol.mjs'
import {readFileSync,writeFileSync} from 'node:fs'

const oc=await init({print:()=>{}})
const testCases=[{id:'lamp',brief:compileAssembly(readFileSync('standalone/example.json','utf8'))},
  {id:'breaker',brief:compileAssembly(readFileSync('standalone/breaker.json','utf8'))},...PRESETS]
for(const {id,brief} of testCases){
  const {design}=composeDesign(brief)
  const blob=exportSolids(design,oc)
  const step=await blob.text()
  assert.match(step,/AP242_MANAGED_MODEL/)
  assert.equal(step.match(/MANIFOLD_SOLID_BREP/g)?.length,design.nodes.length,id)
  if(id==='lamp'){
    assert.match(step,/CYLINDRICAL_SURFACE/)
    assert.match(step,/CONICAL_SURFACE/)
    const shape=await R.importSTEP(blob)
    assert.equal(shape.solids.length,design.nodes.length)
    assert.ok(R.measureVolume(shape)>0)
    writeFileSync('dist/lamp.step',step)
  }
  console.log(id,design.nodes.length,'solids')
}
