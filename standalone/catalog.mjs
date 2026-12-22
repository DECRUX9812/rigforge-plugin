import directories from './catalog.json' with {type:'json'}
import components from './components.json' with {type:'json'}
const sources=[...directories,...components]
import labels from './labels.json' with {type:'json'}

// Keep the reviewed discipline and machine suggestion separate. Never
// silently swap the reviewed category when a model prediction changes.
const index=sources.map(s=>({...s,classification:labels[s.url]}))
export function listSources(query='',category=''){
  const words=String(query).toLowerCase().split(/\s+/).filter(Boolean)
  return structuredClone(index.filter(s=>{
    if(category && category!==s.category && category!==s.classification?.label)return false
    const haystack=[s.name,s.category,s.classification?.label,...s.tags,...s.formats].join(' ').toLowerCase()
    return words.every(w=>haystack.includes(w))
  }))
}
export function catalogDialog({modal,esc,loadStep}){
  modal('Component libraries',`
    <p>Search supplier catalogs, then open a STEP file from your device. Models stay with the provider until you choose to download one.</p>
    <div class="row libraryFilters">
      <input type="search" id="query" aria-label="Search component libraries" placeholder="Try MCB, bearing or STEP">
      <select aria-label="Classifier" id="category"><option value="">All disciplines</option>${[...new Set(index.map(s=>s.category))].sort().map(c=>'<option>'+esc(c)+'</option>').join('')}</select>
    </div>
    <details><summary>Classifier</summary><p>Catalog disciplines are reviewed separately from Jev suggestions. Filters search both. Predictions use public metadata only and do not establish part suitability or license rights.</p></details>
    <div class="row"><span id="matches"></span><button class="primary" id="chooseStep">Open STEP reference</button></div>
    <input hidden type="file" id="stepInput" accept=".stp,.step">
    <section id="providers"></section>`)
  const $=id=>document.getElementById(id)
  const update=()=>{
    const matches=listSources($('query').value,$('category').value)
    $('matches').textContent=matches.length+' sources'
    $('providers').innerHTML=matches.map(s=>`<div class="item"><a target="_blank" rel="noopener noreferrer" href="${esc(s.url)}">${esc(s.name)}</a>
      <p>${esc(s.category)} / ${esc(s.tags.join(', '))}</p>
      <small>${esc(s.formats.join(', '))} — ${esc(s.access)}</small>
      ${s.classification?'<p>Jev suggestion — '+esc(s.classification.label)+'</p>':''}</div>`).join('')||'<p>No libraries matched. Try a shorter search or clear the discipline filter.</p>'
  }
  $('query').oninput=$('category').onchange=update
  $('chooseStep').onclick=()=>$('stepInput').click()
  $('stepInput').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    $('chooseStep').disabled=true
    $('matches').textContent='Reading solids…'
    try{await loadStep(file)}catch(err){$('matches').textContent=err.message}
    finally{$('chooseStep').disabled=false}
  }
  update()
}
