import breaker from './breaker.json'
import {listSources,catalogDialog} from './catalog.mjs'
import {createElement,Folder,ChevronDown,ChevronRight,Braces,Download,Plus,Search,LayoutGrid,Box,Scan,Grid3x3,Pentagon,Layers,Terminal,ArrowUp,PanelLeft,PanelRight,X,Component,Cylinder,Cog,FileDown,Move3d} from 'lucide'
import { PRESETS, slug, POSE_PRESETS, applyPosePreset } from './.generated/core.mjs'
import example from './example.json'
import { viewport } from './viewport.mjs'

const icons={Folder,ChevronDown,ChevronRight,Braces,Download,Plus,Search,LayoutGrid,Box,Scan,Grid3x3,Pentagon,Layers,Terminal,ArrowUp,PanelLeft,PanelRight,X,Component,Cylinder,Cog,FileDown,Move3d}
const $=id=>document.getElementById(id)
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=name=>createElement(icons[name],{width:16,height:16,'stroke-width':1.8,'aria-hidden':'true'}).outerHTML
for(const el of document.querySelectorAll('[data-icon]')) el.outerHTML=icon(el.dataset.icon.replace(/(^|-)(.)/g,(_,a,b)=>b.toUpperCase()))
const nice=s=>s.replaceAll(/[-_]+/g,' ').replace(/^./,c=>c.toUpperCase())
const row=(k,v)=>`<div class="data"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`
const money=v=>'$'+v.toFixed(2)
const item=(title,detail,level='')=>`<div class="item"><h3 class="${esc(level)}">${esc(title)}</h3><p>${esc(detail)}</p></div>`
const block=(title,html)=>`<div class="block"><h2>${esc(title)}</h2>${html}</div>`
const status=text=>$('message').textContent=text
let reference,geometryList
let current,summary,source,rest,selected=-1,mode='design',busy=false,view
const workerURL=URL.createObjectURL(new Blob([WORKER_SOURCE],{type:'text/javascript'}))
let worker,seq=0,pending
function resetWorker(){
  worker?.terminate()
  worker=new Worker(workerURL)
  worker.onerror=e=>recover(e.message||'CAD worker stopped.')
  worker.onmessage=({data})=>{
    if(data.id!==pending?.id)return
    if(data.error)pending.reject(Error(data.error))
    else pending.resolve(data)
  }
}
function recover(message){
  if(!pending)return
  pending.reject(Error(message+' Previous assembly retained.'))
  resetWorker()
  if(source)worker.postMessage({id:0,request:source})
}
function send(payload){
  if(busy)return Promise.reject(Error('Wait for the current operation to finish.'))
  busy=true
  const id=++seq
  const timeout=setTimeout(()=>recover('Calculation timed out.'),30000)
  return new Promise((resolve,reject)=>{
    pending={id,resolve,reject}
    worker.postMessage({...payload,id})
  }).finally(()=>{clearTimeout(timeout);busy=false;pending=null})
}
function save(file,extension){
  const url=URL.createObjectURL(new Blob([file],{type:'application/octet-stream'}))
  const link=document.createElement('a')
  link.href=url
  link.download=slug(current.title)+'.'+extension
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
const label=()=>source.document?.name||PRESETS.find(p=>p.brief.archetype===current.archetype)?.label||current.title
function snapshot(){
  return structuredClone({name:label(),source,summary,joints:current.joints,parts:current.nodes,steps:source.document?.steps||current.steps})
}
function persist(){
  try{
    localStorage.setItem('rigforge.project.v1',JSON.stringify({source,angles:current.joints.map(j=>j.angle)}))
    $('state').textContent=reference?'STEP reference is temporary':'Saved on this device'
  }catch{$('state').textContent='Session only'}
}
async function build(request,angles){
  const t=performance.now()
  status('Calculating assembly…')
  let result
  try { result=await send({request}) }
  catch(error) { status('');throw error }
  reference=null
  geometryList=result.geometryList
  current=result.design
  summary=request.envelope?{dims:[18,78.5,94],notice:breaker.mission}:result.summary
  source=request
  rest=current.joints.map(j=>j.angle)
  if(angles?.length===rest.length)current.joints.forEach((j,i)=>{
    if(Number.isFinite(angles[i])&&angles[i]>=j.min&&angles[i]<=j.max)j.angle=angles[i]
  })
  selected=-1
  $('project').textContent=label()
  $('new').title=source.document?'Add a part':'Start custom assembly'
  $('new').setAttribute('aria-label',$('new').title)
  $('dims').textContent=summary.dims.map(Math.round).join(' × ')+' mm'

  $('search').value=''
  renderTree()
  switchMode('design',false)
  view?.load(current,result.geometryList)
  persist()
  $('modal').close()
  closeSides()
  status(view?'':'WebGL unavailable. You can still inspect and export this design.')
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    performance.measure('rigforge:visible',{start:t,end:performance.now()})
    $('stage').dataset.ready=String(result.id)
  }))
  return snapshot()
}
function failure(error){
  status(error.message)
  if($('inputError'))$('inputError').textContent=error.message
}
function renderTree(){
  $('count').textContent=(current.nodes.length-(reference?1:0))+' parts / '+current.joints.length+' joints'+(reference?' / 1 session reference':'')
  if(reference)$('state').textContent='STEP reference is temporary'
  const filter=$('search').value.trim().toLowerCase()
  const groups=new Map()
  current.nodes.forEach((n,i)=>{
    const key=n.joint||n.slide?.joint
    const name=/-bolt-/.test(n.id)?'Fasteners':current.joints.find(j=>j.id===key)?.label||'Fixed parts'
    if(![name,n.id,n.mat,n.kind].join(' ').toLowerCase().includes(filter))return
    if(!groups.has(name))groups.set(name,[])
    groups.get(name).push(i)
  })
  $('tree').innerHTML=[...groups].map(([name,indices],k)=>{
    const parts=indices.map(i=>{
      const n=current.nodes[i]
      const shape=n.kind==='gear'?'Cog':['ring','cyl','cone'].includes(n.kind)?'Cylinder':'Box'
      return `<button data-index="${i}" title="${esc(n.id)}" class="${i===selected?'selected':''}">${icon(shape)}<span>${esc(nice(n.id))}</span></button>`
    }).join('')
    return `<details ${filter||indices.includes(selected)||(!k&&selected<0)?'open':''}><summary>${icon('ChevronRight')}${icon('Component')}<span>${esc(name)}</span><small>${indices.length}</small></summary>${parts}</details>`
  }).join('')||'<p>No parts match the filter.</p>'
}
function select(index){
  selected=index
  view?.highlight(index)
  $('search').value=''
  renderTree()
  document.querySelector('#tree .selected')?.scrollIntoView({block:'nearest'})
  switchMode('design',index>=0)
}
function switchMode(next,expand=true){
  mode=next
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode))
  if(expand){closeSides();$('right').classList.add('open')}
  renderPanel()
  $('right').scrollTop=0
}
async function loadStep(file){
  if(file.size>50*1024*1024)throw Error('Choose a STEP file smaller than 50 MiB.')
  const geometry=await solidFile(file)
  const [min,max]=geometry.bounds
  if(reference){current.nodes.pop();geometryList.pop()}
  reference=file
  const size=min.map((v,i)=>max[i]-v)
  const pos=min.map((v,i)=>-(v+max[i])/2)
  pos[0]=Math.max(...current.nodes.map(n=>n.pos[0]))+size[0]/2+100
  pos[2]=-min[2]
  current.nodes.push({kind:'reference',id:'Reference '+file.name,pos,size,mat:'metal',bodies:geometry.count})
  geometryList.push(geometry)
  view.load(current,geometryList)
  $('modal').close()
  select(current.nodes.length-1)
  status('')
}
function referencePanel(node){
  const joints=current.joints.filter(j=>!j.slide)
  const html=row('Solid bodies',node.bodies)+row('Size',node.size.map(v=>+v.toFixed(1)).join(' × ')+' mm')+
    '<p>Local reference. Only the STEP export includes this component. Rebuilding or reopening clears it.</p>'+
    '<form id="placement">'+['X','Y','Z'].map((v,i)=>`<label class="data">${v} offset (mm)<input type="number" step="any" required name="p${i}" value="${+node.pos[i].toFixed(4)}"></label>`).join('')+
    ['X','Y','Z'].map((v,i)=>`<label class="data">${v} rotation (°)<input type="number" step="any" required name="r${i}" value="${+((node.rot?.[i]||0)*180/Math.PI).toFixed(4)}"></label>`).join('')+
    '<select name="joint" aria-label="Attach to joint"><option value="">Fixed in world</option>'+joints.map(j=>`<option value="${esc(j.id)}" ${node.joint===j.id?'selected':''}>Follow ${esc(j.label)}</option>`).join('')+
    '</select><button class="wide">Apply placement</button></form><button class="wide" id="unload">Remove reference</button>'
  $('panel').innerHTML=block(node.id,html)
  $('placement').onsubmit=e=>{
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    node.pos=[0,1,2].map(i=>Number(data.get('p'+i)))
    node.rot=[0,1,2].map(i=>Number(data.get('r'+i))*Math.PI/180)
    node.joint=data.get('joint')||null
    view.pose()
    view.fit()
    select(-1)
  }
  $('unload').onclick=()=>{
    reference=null
    current.nodes.pop()
    geometryList.pop()
    persist()
    view.load(current,geometryList)
    select(-1)
  }
}
function renderPanel(){
  if(!current)return
  const d=current,s=summary,panel=$('panel')
  if(d.nodes[selected]?.kind==='reference')return referencePanel(d.nodes[selected])
  if(source.envelope){
    panel.innerHTML=block('Layout reference','<p>'+esc(breaker.mission)+'</p>'+row('Width','18 mm')+row('Depth','78.5 mm')+row('Height','94 mm')+'<p>'+esc(breaker.steps[0])+'</p><button class="wide" id="findMCB">Find supplier drawings</button>')
    $('findMCB').onclick=()=>{$('catalog').click();$('query').value='MCB';$('query').oninput()}
    return
  }
  const totals=row('Estimated cost',money(s.cost))+row('Mass',Math.round(s.mass)+' g')+row('Print time',s.hours.toFixed(1)+' h')
  if(mode==='inspect'){
    panel.innerHTML=block('Design checks','<p>Estimates for the original design pose.</p>'+s.checks.map(c=>item(({ok:'Pass',warn:'Review',fail:'Failed'})[c.level]||c.level,c.msg,c.level==='ok'?'pass':c.level)).join(''))+
      block('Static bench',s.bench.map(c=>item(c.label,c.detail,c.status)).join(''))+
      block('Power',row('Typical',s.power.typ.toFixed(2)+' A')+row('Peak',s.power.peak.toFixed(2)+' A'))+
      block('Pin map',s.pins.map(p=>row(p.signal,p.pin)).join('')||'<p>No pin assignments.</p>')
    return
  }
  if(mode==='build'){
    const steps=source.document?.steps?.length?source.document.steps:d.steps
    panel.innerHTML=block('Manufacturing',totals+row('Filament',Math.round(s.grams)+' g')+'<button class="wide" id="pack">Download production ZIP</button>')+
      block('Assembly steps',steps.map((x,i)=>item((i+1)+'. '+(x.title||x),x.detail||'')).join(''))+
      block('Bill of materials',s.bom.map(p=>item(p.qty+' × '+p.name,money(p.price*p.qty)+' / '+p.role)).join(''))
    $('pack').onclick=()=>download('zip').catch(failure)
    return
  }
  const node=d.nodes[selected]
  const info=node?block(nice(node.id),row('Shape',node.kind)+row('Finish',node.mat)+row('Position',node.pos.map(v=>+v.toFixed(1)).join(', ')+' mm')+
    (node.size?row('Size',node.size.map(v=>+v.toFixed(1)).join(' × ')+' mm'):'')+
    (node.radius?row('Radius',node.radius+' mm'):'')+row('Printed',node.print?'Yes':'No')+(source.document&&!source.envelope?'<button class="wide" id="partEdit">Edit part</button>':'')+'<button class="wide" id="clear">Clear selection</button>'):''
  const sliders=d.joints.map((j,i)=>`<label class="slider"><span class="row">${esc(j.label)}<output>${+j.angle.toFixed(1)}${j.slide?' mm':'°'}</output></span><input type="range" min="${j.min}" max="${j.max}" step="0.5" value="${j.angle}" data-joint="${i}"></label>`).join('')
  const poses=POSE_PRESETS[d.archetype]||[]
  const joints=sliders?`<section class="block"><div class="row"><h3>Joint controls</h3><button id="reset">Reset</button></div>${sliders}
    ${poses.length?'<select id="poses" aria-label="Named pose"><option value="">Apply a pose</option>'+poses.map(p=>'<option value="'+esc(p.name)+'">'+esc(nice(p.name.toLowerCase()))+'</option>').join('')+'</select>':''}</section>`:''
  const settings=source.document?'<button class="wide" id="edit">Edit assembly</button>':
    ['arm','robot','rover','humanoid','quadruped','gantry','gripper'].includes(d.archetype)?
    `<form id="settings">${(d.archetype==='rover'?['wheelMm','payloadKg']:['reachMm','payloadKg']).map(key=>`<label class="data">${({reachMm:'Reach (mm)',wheelMm:'Wheel Ø (mm)',payloadKg:'Payload (kg)'})[key]}<input type="number" name="${key}" value="${d.brief[key]}" min="0" max="10000" step="any" required></label>`).join('')}<button class="wide">Update design</button></form>`:''
  const issues=s.checks.filter(c=>c.level!=='ok').length
  panel.innerHTML=info+block('Design properties',row('Material',String(d.brief.material||'petg').toUpperCase())+totals+
    `<button id="issues" class="wide">${issues?issues+' checks to review':'View design checks'} ${icon('ChevronRight')}</button>`)+joints+(settings?block('Parameters',settings):'')
  if($('partEdit'))$('partEdit').onclick=()=>partEditor(selected)
  if(node)$('clear').onclick=()=>select(-1)
  $('issues').onclick=()=>switchMode('inspect')
  if($('edit'))$('edit').onclick=editor
  if($('settings'))$('settings').onsubmit=e=>{
    e.preventDefault()
    const brief={...d.brief}
    for(const [k,v] of new FormData(e.currentTarget))brief[k]=Number(v)
    build({brief}).catch(failure)
  }
  if($('reset'))$('reset').onclick=()=>setPose(rest)
  if($('poses'))$('poses').onchange=e=>{
    if(e.target.value)setPose(applyPosePreset(d,e.target.value))
  }
}
function setPose(angles){
  current.joints.forEach((j,i)=>j.angle=angles[i])
  view?.pose()
  view?.fit()
  renderPanel()
  persist()
}
$('panel').oninput=e=>{
  const i=e.target.dataset.joint
  if(i===undefined)return
  const j=current.joints[i]
  j.angle=Number(e.target.value)
  e.target.closest('label').querySelector('output').textContent=j.angle+(j.slide?' mm':'°')
  view?.pose()
}
$('panel').onchange=e=>{if(e.target.dataset.joint!==undefined)persist()}
function modal(title,body){
  $('modalTitle').textContent=title
  $('content').innerHTML=body+'<p id="inputError" class="error" role="alert"></p>'
  $('modal').showModal()
}
function library(){
  modal('Machine library','<p>Start from a machine or define your own assembly.</p><div class="options">'+PRESETS.map((p,i)=>`<button data-preset="${i}">${icon('Box')}${esc(p.label)}</button>`).join('')+`<button id="mcb">MCB clearance study</button><button id="custom">${icon('Braces')}From assembly JSON</button></div>`)
  $('custom').onclick=editor
  $('mcb').onclick=()=>build({document:breaker,envelope:true}).catch(failure)
}
// Part-authoring form writes the same protocol as an agent. Complex profiles
// remain editable in the JSON editor and retain their original fields.
function partEditor(index=-1){
  const doc=structuredClone(source.document||{version:1,name:'Untitled assembly',parts:[]})
  const original=doc.parts[index]
  const shapes={box:['Width','Depth','Height'],cyl:['Radius','Height'],sphere:['Radius'],ring:['Outer radius','Inner radius','Height']}
  const initial=original?.kind||'box'
  const options=(values,chosen)=>values.map(v=>`<option value="${esc(v)}" ${v===chosen?'selected':''}>${esc(nice(v))}</option>`).join('')
  const input=(name,title,value,type='number')=>`<label class="data">${title}<input type="${type}" required name="${name}" step="any" value="${esc(value)}"></label>`
  modal(original?'Edit part':source.document?'Add a part':'Start a custom assembly',
    `<form id="partForm">
    ${input('name','Assembly name',doc.name,'text')}${input('id','Part ID',original?.id||'part_'+(doc.parts.length+1),'text')}
    <label>Shape<select name="kind">${options(original?[initial]:Object.keys(shapes),initial)}</select></label>
    <div id="sizes"></div>
    <label>Relative to<select name="parent"><option value="">World origin</option>${options(doc.parts.filter((_,i)=>i!==index).map(n=>n.id),original?.parent)}</select></label>
    ${['X','Y','Z'].map((axis,i)=>input('axis'+i,axis+' (mm)',original?.at[i]??(i===2?10:0))).join('')}
    <label>Finish<select name="mat">${options(['shell','accent','steel','metal','rubber','glass','brass','pcb','servo','belt'],original?.mat||'shell')}</select></label>
    <label class="row">Printed part<input type="checkbox" name="print" ${original&&!original.print?'':'checked'}></label>
    <button class="primary wide">${original?'Apply changes':'Build part'}</button></form>`)
  const form=$('partForm')
  if(original)form.elements.id.readOnly=true
  function sizes(){
    const shape=form.elements.kind.value
    const vals=original?.size||({cyl:[original?.r,original?.h],sphere:[original?.r],ring:[original?.ro,original?.ri,original?.h]})[shape]||[]
    $('sizes').innerHTML=(shapes[shape]||[]).map((k,i)=>input('size'+i,k+' (mm)',vals[i]??[40,30,20][i])).join('')
  }
  sizes()
  form.elements.kind.onchange=sizes
  form.onsubmit=async e=>{
    e.preventDefault()
    const data=Object.fromEntries(new FormData(form))
    const n={...original,id:data.id,kind:data.kind,at:[0,1,2].map(i=>+data['axis'+i]),mat:data.mat,print:!!data.print}
    if(data.parent)n.parent=data.parent
    else delete n.parent
    const [a,b,c]=[0,1,2].map(i=>+data['size'+i])
    Object.assign(n,({box:{size:[a,b,c]},cyl:{r:a,h:b},sphere:{r:a},ring:{ro:a,ri:b,h:c}})[n.kind])
    const next=structuredClone(doc)
    next.name=data.name
    const at=original?index:next.parts.length
    next.parts[at]=n
    try{await build({document:next},current.joints.map(j=>j.angle));draft=null;select(at)}catch(error){failure(error)}
  }
}

// Project files may restore a known preset and its editable parameters.
// Arbitrary geometry must go through compileAssembly in the worker.
function projectRequest(input){
  if(input?.envelope)return {document:breaker,envelope:true}
  if(input?.document)return {document:input.document}
  if(input?.start===true)return {start:true}
  if(typeof input?.text==='string'&&input.text.length<=500)return {text:input.text}
  const saved=input?.brief
  const preset=PRESETS.find(p=>p.brief.archetype===saved?.archetype)
  if(!preset)throw Error('Unknown project type. Open an assembly document or a RigForge project.')
  const brief={...preset.brief}
  for(const key of ['payloadKg','reachMm','wheelMm','dof','propMm','bedMm']){
    if(saved[key]===undefined)continue
    if(!Number.isFinite(saved[key])||saved[key]<0||saved[key]>10000)throw Error('Invalid project dimension: '+key)
    brief[key]=saved[key]
  }
  if(typeof saved.mission==='string')brief.mission=saved.mission.slice(0,500)
  if(['pla','petg','abs','asa','nylon','tpu'].includes(saved.material))brief.material=saved.material
  return {brief}
}

let draft
function editor(){
  modal('Assembly JSON','<p>Define parts in millimetres and angles in degrees. Child positions are relative to their parent. Try the editable example or open a JSON file.</p><textarea id="json" aria-label="Assembly definition" spellcheck="false"></textarea><div class="row"><button id="example">Example</button><button id="import">Open file</button><input type="file" hidden id="file" accept=".json,application/json"><button id="saveJSON">Save JSON</button><button class="primary" id="apply">Build assembly</button></div>')
  const text=$('json')
  text.value=draft??JSON.stringify(source?.document||example,null,2)
  text.oninput=()=>draft=text.value
  $('example').onclick=()=>draft=text.value=JSON.stringify(example,null,2)
  $('import').onclick=()=>$('file').click()
  $('file').onchange=async e=>{
    const f=e.target.files[0]
    if(f)draft=text.value=await f.text()
  }
  $('saveJSON').onclick=()=>save(text.value,'json')
  $('apply').onclick=async()=>{
    try{
      const doc=JSON.parse(text.value)
      if(doc?.source)await build(projectRequest(doc.source),doc.angles)
      else await build({document:doc})
      draft=null
    }
    catch(error){failure(error)}
  }
}
const formats={stl:'STL mesh',step:'STEP for SOLIDWORKS',glb:'glTF binary',scad:'OpenSCAD',zip:'Production pack',csv:'Bill of materials',md:'Design report',ino:'Firmware skeleton',urdf:'Robot description',xml:'MuJoCo model',json:'Project JSON'}
let assets
async function solidFile(input=null){
  if(busy)throw Error('Wait for the current operation to finish.')
  busy=true
  let url,kernel,timeout
  try{
    if(!assets){
      if($('kernel'))assets={code:$('kernelWorker').textContent,packed:$('kernel').textContent}
      else{
        const response=await fetch('./engine.json',{signal:AbortSignal.timeout(60000)})
        if(!response.ok)throw Error('Could not load the STEP engine.')
        assets=await response.json()
      }
    }
    url=URL.createObjectURL(new Blob([assets.code],{type:'text/javascript'}))
    kernel=new Worker(url)
    return await new Promise((resolve,reject)=>{
      timeout=setTimeout(()=>reject(Error('STEP export exceeded two minutes. Try a smaller assembly.')),120000)
      kernel.onerror=e=>reject(Error(e.message))
      kernel.onmessage=({data})=>{
        if(data.progress){status(data.progress);if($('inputError'))$('inputError').textContent=data.progress}
        else if(data.error)reject(Error(data.error))
        else resolve(data.file)
      }
      kernel.postMessage({design:current,input,reference,packed:assets.packed})
    })
  }finally{
    clearTimeout(timeout)
    kernel?.terminate()
    if(url)URL.revokeObjectURL(url)
    busy=false
  }
}
async function download(format){
  status('Preparing export…')
  const angles=current.joints.map(j=>j.angle)
  if(source.envelope&&!['json','step','glb'].includes(format))throw Error('Only reference exports are available for the clearance study.')
  if(!Object.hasOwn(formats,format))throw Error('Unknown format')
  const file=format==='step'?await solidFile():format==='json'?JSON.stringify({source,angles},null,2):(await send({format,angles})).file
  save(file,format)
  status('')
  $('modal').close()
}
function exportsMenu(){
  modal('Export design','<p>STEP AP242 contains named solid bodies for SOLIDWORKS. It does not include native features or mates. STL, STEP and GLB use the current pose. Other manufacturing files use the design pose. Exploded spacing is only for inspection. A local reference is included in STEP only.</p><div class="options">'+Object.entries(formats).filter(([k])=>!source.envelope||['json','glb','step'].includes(k)).map(([key,name])=>`<button data-format="${key}">${icon('FileDown')}${name}</button>`).join('')+'</div>')
}
function closeSides(){for(const id of ['left','right'])$(id).classList.remove('open')}
for(const [id,side] of [['partsToggle','left'],['panelToggle','right']])$(id).onclick=()=>{
  const open=$(side).classList.contains('open')
  closeSides()
  if(!open)$(side).classList.add('open')
}
$('stage').onpointerdown=closeSides
$('close').onclick=()=>$('modal').close()
$('library').onclick=$('browse').onclick=library
$('new').onclick=()=>partEditor()
$('catalog').onclick=()=>catalogDialog({modal,esc,loadStep})
$('source').onclick=editor
$('export').onclick=exportsMenu
$('search').oninput=renderTree
$('prompt').onsubmit=e=>{
  e.preventDefault()
  build({text:$('brief').value}).then(()=>$('brief').value='').catch(failure)
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b||!current)return
  const {index,mode,view:direction,tool,preset,format}=b.dataset
  if(index!==undefined)select(+index)
  if(mode)switchMode(mode)
  if(direction)view?.fit(direction)
  if(tool)b.setAttribute('aria-pressed',String(view?.toggle(tool)))
  if(preset!==undefined)build({brief:PRESETS[preset].brief}).catch(failure)
  if(format)download(format).catch(failure)
})
resetWorker()
let saved
try{saved=JSON.parse(localStorage.getItem('rigforge.project.v1'))}catch{}
try{view=viewport($('stage'),select,status)}catch(error){console.warn(error)}
const ready=Promise.resolve().then(()=>build(saved?.source?projectRequest(saved.source):{start:true},saved?.angles)).catch(async error=>{
  if(!saved)throw error
  await build({start:true})
  status('Could not restore your previous design. '+error.message)
})
ready.catch(failure)
window.RigForge=Object.freeze({ready,libraries:listSources,build:doc=>build({document:structuredClone(doc)}),inspect:snapshot,download})
