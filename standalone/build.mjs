// The standalone target shares only deterministic engine sources. No host
// registration, React page, plugin APIs, network imports or server at runtime.
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { readFileSync as read, readdirSync, writeFileSync as write, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
mkdirSync('standalone/.generated', { recursive: true })
mkdirSync('dist', { recursive: true })
const sources = readdirSync('src').sort().filter(f => f.endsWith('.js') &&
  ((parseInt(f) >= 1 && parseInt(f) < 50) || f.startsWith('parts-')))
const core = sources.map(f => read('src/' + f, 'utf8')).join('\n')
write('standalone/.generated/core.mjs', core + `
export { PRESETS, PARTS, composeDesign, parseBrief, matchArchetype, buildMesh, nodeTriangles,
  gearOutline, chainsFor, nodeAffine, slideDisp, explodeShifts, benchReport, toGLB, toSTEP, toSTL, toBOMCsv,
  toOpenSCAD, toSpecMarkdown, toMJCF, toURDF, to3MF, printedPartSTLs, boardPack, zipStore,
  printPackReadme, slug, applyPosePreset, POSE_PRESETS, encodeBuild, decodeBuild }
`)
const { PRESETS, composeDesign } = await import('./.generated/core.mjs')
const starter = PRESETS.find(p => p.id === 'arm').brief
write('standalone/.generated/start.json', JSON.stringify(composeDesign(starter)))
const bundle = async (entry, define = {}) => (await build({
  entryPoints: ['standalone/' + entry], format: 'iife', bundle: true,
  external: ['node:module'],
  target: 'es2022', minify: true, write: false, define, legalComments: 'inline',
})).outputFiles[0].text
const stepWorker = await bundle('step-worker.mjs', {'import.meta.url':'"https://rigforge.invalid/worker.mjs"'})
const wasm = gzipSync(read('node_modules/replicad-opencascadejs/dist/replicad_single.wasm')).toString('base64')
const notices = ['three','lucide','@fontsource-variable/inter','replicad','replicad-opencascadejs']
  .map(pkg=>pkg+'\n'+read('node_modules/'+pkg+'/LICENSE','utf8')).join('\n\n')
const {listSources}=await import('./catalog.mjs')
const catalog=listSources()
for(const item of catalog){
  if(!item.classification?.label)throw Error('Missing classification: '+item.name)
  const url=new URL(item.url)
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error('Invalid provider link: '+item.name)
}
write('dist/catalog.json.gz',gzipSync(JSON.stringify(catalog)))
const worker = await bundle('worker.mjs')
const code = await bundle('studio.mjs', { WORKER_SOURCE: JSON.stringify(worker) })
const font = read('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2').toString('base64')
const css = read('standalone/studio.css','utf8').replace('inter.woff2','data:font/woff2;base64,' + font)
const html = read('standalone/index.html','utf8').replace('/* styles */', () => css)
  .replace('/* application */', () => code.replaceAll('</script', '<\\/script'))
mkdirSync('dist/site',{recursive:true})
write('dist/site/engine.json',JSON.stringify({code:stepWorker,packed:wasm}))
const credits='<script type="text/plain" id="notices">Third-party notices. Open CASCADE WebAssembly source and build: https://github.com/sgenoud/replicad/tree/main/packages/replicad-opencascadejs \n'+notices.replaceAll('</script','<\\/script')+'</script>'
write('dist/site/index.html',html.replace('</body></html>',()=>credits+'</body></html>'))
const assets = '<script type="application/octet-stream" id="kernel">'+wasm+'</script>'+
  '<script type="text/plain" id="kernelWorker">'+stepWorker.replaceAll('</script','<\\/script')+'</script>'+
  credits
write('dist/index.html', html.replace('</body></html>',()=>assets+'</body></html>'))
console.log('Built dist/index.html', Math.round((html.length+assets.length) / 1024), 'KiB')
