// A short-lived worker keeps the CAD kernel off the interaction path and
// releases all WASM allocations after each export (including failed ones).
import * as R from 'replicad'
import init from 'replicad-opencascadejs'
import {exportSolids} from './solids.mjs'
self.onmessage=async ({data:{design,packed,input,reference}})=>{
  try {
    const compressed=Uint8Array.from(atob(packed),c=>c.charCodeAt(0))
    const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
    const wasmBinary=await new Response(stream).arrayBuffer()
    const module=await WebAssembly.compile(wasmBinary)
    const oc=await init({instantiateWasm:(imports,ready)=>ready(new WebAssembly.Instance(module,imports)),print:()=>{}})
    R.setOC(oc)
    const imported=input||reference ? await R.importSTEP(input||reference) : null
    if(imported){
      const check=new oc.BRepCheck_Analyzer(imported.wrapped,true,false,false)
      if(!check.IsValid()||!imported.solids.length)throw Error('STEP has no valid solid bodies.')
      if(input){
        const {vertices,normals,triangles}=imported.mesh({tolerance:.15,angularTolerance:.25})
        if(!triangles.length||triangles.length>3000000)throw Error('Reference must contain 1 to 1,000,000 triangles.')
        const v=new Float32Array(triangles.length*3), n=new Float32Array(v.length)
        for(let i=0;i<triangles.length;i++)for(let k=0;k<3;k++){
          v[3*i+k]=vertices[3*triangles[i]+k]
          n[3*i+k]=normals[3*triangles[i]+k]
        }
        if(!v.every(Number.isFinite)||!n.every(Number.isFinite))throw Error('Invalid STEP coordinates.')
        self.postMessage({file:{positions:v,normals:n,bounds:imported.boundingBox.bounds,count:imported.solids.length}},[v.buffer,n.buffer])
        return
      }
    }
    const file=exportSolids(design,oc,(i,total)=>{
      if(i%5===0)self.postMessage({progress:`Creating solid ${i+1} of ${total}…`})
    },imported)
    self.postMessage({file})
  }catch(error){self.postMessage({error:error.message||String(error)})}
}
