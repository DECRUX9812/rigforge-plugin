import assert from 'node:assert/strict'
import {chromium} from 'playwright'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox']})
try{
  const page=await browser.newPage()
  const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    requests.push(url.pathname)
    if(url.origin!=='https://studio.test'||!['/index.html','/engine.json'].includes(url.pathname))return route.abort()
    return route.fulfill({path:'dist/site'+url.pathname})
  })
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:get.call(this,type,...args)
    }
  })
  await page.goto('https://studio.test/index.html')
  await page.evaluate(()=>RigForge.ready)
  await page.waitForSelector('#stage[data-ready]')
  assert.ok(await page.evaluate(()=>document.querySelector('canvas:not(.backup)').getContext('2d').getImageData(0,0,500,500).data.some(n=>n>0)))
  await page.click('#new')
  await page.click('#partForm button')
  await page.waitForSelector('dialog',{state:'hidden'})
  assert.equal(await page.evaluate(()=>RigForge.inspect().parts.length),1)
  await page.click('#library')
  await page.click('#mcb')
  await page.waitForSelector('#findMCB')
  assert.equal(await page.evaluate(()=>RigForge.inspect().parts.length),6)
  assert.deepEqual(requests,['/index.html'])
  await page.click('#export')
  await Promise.all([page.waitForEvent('download'),page.click('[data-format=step]')])
  assert.deepEqual(requests,['/index.html','/engine.json'])
  assert.deepEqual(errors,[])
  console.log('Software renderer, part authoring, breaker study and on-demand kernel passed')
}finally{await browser.close()}
