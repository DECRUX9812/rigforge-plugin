import {Vector3,Matrix4,Color} from 'three'

// Keep the same scene graph, projection, transforms and picking when a host
// has no WebGL2. This simple depth-sorted path omits the studio shadow map.
export function paintSoftware(canvas, meshes, camera) {
  const ctx=canvas.getContext('2d')
  const w=canvas.width, h=canvas.height
  ctx.clearRect(0,0,w,h)
  camera.updateMatrixWorld()
  const vp=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  const light=new Vector3(-.6,-.8,1.8).normalize()
  const faces=[]
  const normal=new Vector3(), color=new Color()
  for(const mesh of meshes){
    const {position,normal:n}=mesh.geometry.attributes
    const m=new Matrix4().multiplyMatrices(vp,mesh.matrix)
    for(let i=0;i<position.count;i+=3){
      const points=[0,1,2].map(k=>new Vector3().fromBufferAttribute(position,i+k).applyMatrix4(m))
      if(points.some(v=>v.z>1||v.z< -1))continue
      normal.fromBufferAttribute(n,i).transformDirection(mesh.matrix)
      const gain=.45+.68*Math.max(0,light.dot(normal))
      color.copy(mesh.material.color).multiplyScalar(gain).add(mesh.material.emissive)
      faces.push({points,z:points[0].z+points[1].z+points[2].z,style:color.getStyle(),wire:mesh.material.wireframe})
    }
  }
  faces.sort((a,b)=>b.z-a.z)
  ctx.lineWidth=.65
  for(const {points,style,wire} of faces){
    ctx.beginPath()
    for(const p of points)ctx.lineTo((p.x+1)*w/2,(1-p.y)*h/2)
    ctx.closePath()
    ctx.fillStyle=ctx.strokeStyle=style
    if(!wire)ctx.fill()
    ctx.stroke()
  }
}
