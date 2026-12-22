import {paintSoftware} from './software.mjs'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { chainsFor, nodeAffine, slideDisp, explodeShifts } from './.generated/core.mjs'

const finishes = {
  shell:[0xe8e7df,.42,0], accent:[0xf46020,.33,.12], servo:[0x303940,.36,.35],
  metal:[0xb9c5cc,.26,.9], steel:[0x818d98,.28,.94], brass:[0xe1ae56,.25,.89],
  belt:[0x252a2d,.76,0], rubber:[0x24282a,.85,0], pcb:[0x136d59,.4,.15],
  glass:[0x203f4d,.08,.45], copper:[0xcf7838,.3,.85], silk:[0xf3f5ed,.62,0],
  pcbblue:[0x234990,.36,.25],
}
const Z = new T.Vector3(0,0,1)
export function viewport(container, select, status) {
  const scene = new T.Scene()
  const canvas=document.createElement('canvas')
  const context=canvas.getContext('webgl2',{antialias:true,alpha:true,powerPreference:'high-performance'})
  const renderer=context ? new T.WebGLRenderer({canvas,context,antialias:true,alpha:true}) : null
  const backup=document.createElement('canvas')
  backup.style.pointerEvents='none'
  backup.hidden=true
  container.prepend(backup)
  backup.className="backup"
  canvas.setAttribute('aria-label','Assembly viewport. Drag to orbit, scroll to zoom and click a part to inspect.')
  canvas.tabIndex = 0
  container.prepend(canvas)
  function lighting() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75))
    renderer.toneMapping=T.ACESFilmicToneMapping
    renderer.toneMappingExposure=.91
    renderer.shadowMap.enabled=true
    renderer.shadowMap.type=T.PCFSoftShadowMap
    renderer.shadowMap.autoUpdate=false
    renderer.shadowMap.needsUpdate=true
    const room=new RoomEnvironment(), pmrem=new T.PMREMGenerator(renderer)
    scene.environment?.dispose()
    scene.environment=pmrem.fromScene(room,.03).texture
    scene.environmentIntensity=.54
    room.dispose()
    pmrem.dispose()
  }
  if(renderer)lighting()
  else container.dataset.software='true'
  const sun=new T.DirectionalLight(0xfff5e8,1.95)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.bias=-.00025
  const fill=new T.HemisphereLight(0xf1f8ff,0xc5ccd2,.78)
  fill.position.copy(Z)
  scene.add(sun,sun.target,fill)
  const plane=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShadowMaterial({opacity:.26,color:0x303c48}))
  plane.receiveShadow=true
  scene.add(plane)
  const grid=new T.GridHelper(100,100,0xa1abb4,0xbac1c6)
  grid.rotation.x=Math.PI/2
  grid.material.transparent=true
  grid.material.opacity=.55
  grid.material.depthWrite=false
  grid.renderOrder=1
  plane.material.depthWrite=false
  scene.add(grid)
  const camera=new T.PerspectiveCamera(32,1,.1,50000)
  camera.up.copy(Z)
  const controls=new OrbitControls(camera,canvas)
  controls.screenSpacePanning=true
  const picker=new T.Raycaster()
  let design, meshes=[], exploded=false, wire=false, active=-1, frame=0, lost=false
  const box=new T.Box3(), centre=new T.Vector3()
  function draw() {
    frame=0
    if (!renderer || lost) paintSoftware(lost?backup:canvas,meshes,camera)
    else renderer.render(scene,camera)
  }
  function schedule() {
    if (!frame) frame=requestAnimationFrame(draw)
  }
  canvas.addEventListener('webglcontextlost', e=>{
    e.preventDefault()
    lost=true
    backup.hidden=false
    schedule()
    status('Using simplified shading while WebGL reconnects.')
  })
  canvas.addEventListener('webglcontextrestored',()=>{
    lost=false
    lighting()
    backup.hidden=true
    schedule()
    status('')
  })
  controls.addEventListener('change',schedule)
  let lastView='iso'
  function resize() {
    const {clientWidth:w,clientHeight:h}=container
    if (!w || !h) return
    backup.width=w
    backup.height=h
    if(renderer)renderer.setSize(w,h,false)
    else {canvas.width=w;canvas.height=h}
    const prevAspect=camera.aspect
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    if(meshes.length && Math.abs(camera.aspect-prevAspect)>.01)fit(lastView)
    schedule()
  }
  new ResizeObserver(resize).observe(container)
  resize()
  function pose() {
    const chains=chainsFor(design)
    const shifts=exploded ? explodeShifts(design,1.1) : null
    meshes.forEach((mesh,i)=>{
      const node=design.nodes[i]
      const {m,t}=nodeAffine(node,chains.get(node.joint),slideDisp(design,node),shifts?.get(node.id))
      mesh.matrix.set(m[0],m[1],m[2],t[0],m[3],m[4],m[5],t[1],m[6],m[7],m[8],t[2],0,0,0,1)
      mesh.matrixWorldNeedsUpdate=true
    })
    if(renderer)renderer.shadowMap.needsUpdate=true
    schedule()
  }
  function fit(view='iso') {
    if (!meshes.length) return
    lastView=view
    box.makeEmpty()
    for(const mesh of meshes) box.expandByObject(mesh,true)
    box.getCenter(centre)
    const size=Math.max(...box.getSize(new T.Vector3()).toArray(),1)
    const dir=new T.Vector3(...({iso:[.58,-1,.52],front:[0,-1,0],side:[1,0,0],top:[0,-.00001,1]})[view]).normalize()
    const right=new T.Vector3().crossVectors(Z,dir).normalize(),up=new T.Vector3().crossVectors(dir,right)
    const slope=Math.tan(camera.fov*Math.PI/360)
    let dist=1
    const p=new T.Vector3()
    // Project real vertices. Empty corners of an articulated machine's
    // bounding box otherwise consume most of the usable canvas.
    for(const mesh of meshes) {
      const attr=mesh.geometry.attributes.position
      for(let i=0;i<attr.count;i++) {
        p.fromBufferAttribute(attr,i).applyMatrix4(mesh.matrix).sub(centre)
        dist=Math.max(dist,p.dot(dir)+Math.max(Math.abs(p.dot(right))/(camera.aspect*.82),Math.abs(p.dot(up))/.71)/slope)
      }
    }
    camera.near=Math.max(.01,size*.001)
    camera.far=dist+size*100
    controls.minDistance=size*.07
    controls.maxDistance=dist*8
    controls.target.copy(centre)
    camera.position.copy(centre).addScaledVector(dir,dist)
    camera.updateProjectionMatrix()
    controls.update()
    const floor=Math.min(0,box.min.z)-size*.001
    grid.position.set(centre.x,centre.y,floor)
    grid.scale.setScalar(10**Math.round(Math.log10(size/12)))
    plane.position.set(centre.x,centre.y,floor-.01)
    plane.scale.setScalar(size*30)
    sun.target.position.copy(centre)
    sun.position.copy(centre).addScaledVector(new T.Vector3(-.6,-.8,1.8),size)
    Object.assign(sun.shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:size*.05,far:size*5})
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.normalBias=size*.001
    if(renderer)renderer.shadowMap.needsUpdate=true
    schedule()
  }
  function load(next,geometry) {
    for(const mesh of meshes) {
      scene.remove(mesh)
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    active=-1
    design=next
    meshes=geometry.map(({positions,normals},i)=>{
      const g=new T.BufferGeometry()
      g.setAttribute('position',new T.BufferAttribute(positions,3))
      g.setAttribute('normal',new T.BufferAttribute(normals,3))
      const node=design.nodes[i]
      const [color,roughness,metalness]=finishes[node.mat]||finishes.shell
      const material=new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide,wireframe:wire})
      const mesh=new T.Mesh(g,material)
      mesh.matrixAutoUpdate=false
      mesh.castShadow=mesh.receiveShadow=true
      mesh.userData.index=i
      scene.add(mesh)
      return mesh
    })
    pose()
    fit()
  }
  let down
  canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY]})
  canvas.addEventListener('pointerup',e=>{
    if(!down || Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return
    const r=canvas.getBoundingClientRect()
    picker.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera)
    select(picker.intersectObjects(meshes,false)[0]?.object.userData.index ?? -1)
  })
  return {load,pose,fit,highlight(i){
    if(meshes[active]) meshes[active].material.emissive.setHex(0)
    active=i
    if(meshes[i]) meshes[i].material.emissive.setHex(0x99501c)
    schedule()
  },toggle(key){
    if(key==='grid')grid.visible=!grid.visible
    if(key==='explode'){exploded=!exploded;pose();fit()}
    if(key==='wire'){wire=!wire;for(const m of meshes)m.material.wireframe=wire}
    schedule()
    return {grid:grid.visible,explode:exploded,wire}[key]
  }}
}
