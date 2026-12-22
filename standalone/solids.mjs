// Recreate the design from analytic primitives, never from viewport buffers.
// Shared affine transforms put each body in the exact requested joint pose.
import * as R from 'replicad'
import {Quaternion, Matrix4} from 'three'
import {nodeTriangles, gearOutline, chainsFor, nodeAffine, slideDisp} from './.generated/core.mjs'

const origin=[0,0,0]
const align=(shape,axis)=>axis==='y'?shape.rotate(-90,origin,[1,0,0])
  :axis==='x'?shape.rotate(120,origin,[1,1,1]):shape
function extrude(profile,h,axis){
  const face=R.makePolygon(profile.map(([x,y])=>[x,y,-h/2]))
  return align(R.basicFaceExtrusion(face,new R.Vector([0,0,h])),axis)
}
function localSolid(n){
  const [x,y,z]=(n.size||[]).map(v=>v/2)
  const h=n.height, axis=n.axis||'z'
  switch(n.kind){
    case 'box': return R.makeBox([-x,-y,-z],[x,y,z])
    case 'sphere': return R.makeSphere(n.radius)
    case 'ring': return align(R.makeCylinder(n.outer,h,[0,0,-h/2]).cut(R.makeCylinder(n.inner,h+2,[0,0,-h/2-1])),axis)
    case 'cyl':
    case 'cone': {
      const top=n.kind==='cone'?0:(n.radius2??n.radius)
      if(top===n.radius){
        // Preserve explicitly polygonal fasteners, especially hex heads.
        if(n.segs && n.segs<=12)return extrude(Array.from({length:n.segs},(_,i)=>{
          const a=2*Math.PI*i/n.segs
          return [Math.cos(a)*n.radius,Math.sin(a)*n.radius]
        }),h,axis)
        return align(R.makeCylinder(n.radius,h,[0,0,-h/2]),axis)
      }
      const section=[[0,0,-h/2],[n.radius,0,-h/2],[top,0,h/2]]
      if(top)section.push([0,0,h/2])
      return align(R.revolution(R.makePolygon(section)),axis)
    }
    case 'lathe': return align(R.revolution(R.makePolygon(n.profile.map(([r,z])=>[r,0,z]))),axis)
    case 'prism': return extrude(n.profile,h,axis)
    case 'bend':
    case 'torus': {
      const circle=R.makeCircle(n.r,[n.R,0,0],[0,1,0])
      return align(R.revolution(R.makeFace(R.assembleWire([circle])),origin,[0,0,1],n.kind==='bend'?(n.arc||90):360),axis)
    }
    case 'gear': {
      const pitch=n.module*n.teeth/2
      const outline=gearOutline(n.teeth,pitch,Math.max(.5,pitch-1.1*n.module),pitch+.85*n.module)
      return extrude(outline,n.width,axis)
    }
    case 'rack': {
      let rack=R.makeBox([-x,-y,-z],[x,y,z])
      const pitch=2*x/n.teeth
      for(let i=0;i<n.teeth;i++){
        const c=-x+pitch*(i+.5)
        rack=rack.fuse(R.makeBox([c-.21*pitch,-.96*y,z],[c+.21*pitch,.96*y,z+.5*pitch]))
      }
      return rack
    }
    case 'mesh':
      if(!globalThis.__RF_PARTS?.[n.part]?.tris)throw Error('Missing component '+n.part)
      // fall through: the vendored bracket, wedges and chamfers are planar.
    case 'wedge':
    case 'rbox': {
      const faces=nodeTriangles({joints:[]},{...n,pos:origin,rot:null,slide:null}).map(t=>R.makePolygon(t.pts))
      return R.makeSolid(faces).simplify()
    }
    default: throw Error('Unsupported solid '+n.kind)
  }
}
const finish={shell:'#e8e7df',accent:'#f46020',servo:'#303940',metal:'#b9c5cc',steel:'#818d98',
  brass:'#e1ae56',rubber:'#24282a',pcb:'#136d59',glass:'#203f4d',copper:'#cf7838',silk:'#f3f5ed',pcbblue:'#234990',belt:'#252a2d'}
export function solidAssembly(design,oc,progress=()=>{},imported=null){
  R.setOC(oc)
  const chains=chainsFor(design)
  return design.nodes.map((node,i)=>{
    try{
      progress(i,design.nodes.length)
      let shape=node.kind==='reference'?imported:localSolid(node)
      const {m,t}=nodeAffine(node,chains.get(node.joint),slideDisp(design,node))
      const q=new Quaternion().setFromRotationMatrix(new Matrix4().set(
        m[0],m[1],m[2],0,m[3],m[4],m[5],0,m[6],m[7],m[8],0,0,0,0,1)).normalize()
      const len=Math.hypot(q.x,q.y,q.z)
      if(len>1e-10)shape=shape.rotate(360*Math.atan2(len,q.w)/Math.PI,origin,[q.x/len,q.y/len,q.z/len])
      shape=shape.translate(t)
      const check=new oc.BRepCheck_Analyzer(shape.wrapped,true,false,false)
      try{
        if(!check.IsValid() || !(R.measureVolume(shape)>0))throw Error('Invalid or empty solid')
      }finally{check.delete()}
      return {name:node.id,shape,color:finish[node.mat]||finish.shell}
    }catch(error){throw Error(node.id+': '+(error.message||String(error)))}
  })
}
export function exportSolids(design,oc,progress,imported){
  return R.exportSTEP(solidAssembly(design,oc,progress,imported),{unit:'MM',modelUnit:'MM'})
}
