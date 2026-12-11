// Capture immediately before and after the actual machine draw. The default
// page already contains an arm, so it cannot serve as an empty reference.
import { chromium } from 'playwright'
import { loadEngine } from './lib-engine.mjs'
const A = loadEngine()
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let failures = 0
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (mode, start, count) {
      if (window.measurement || mode !== this.TRIANGLES || count <= 6 || this.getParameter(this.FRAMEBUFFER_BINDING))
        return original.call(this, mode, start, count)
      const w = this.drawingBufferWidth, h = this.drawingBufferHeight
      const read = () => {
        const data = new Uint8Array(w * h * 4)
        this.readPixels(0, 0, w, h, this.RGBA, this.UNSIGNED_BYTE, data)
        return data
      }
      const diff = (a, b) => {
        let n = 0
        for (let i = 0; i < a.length; i += 4)
          if (Math.max(...[0, 1, 2].map(k => Math.abs(a[i+k] - b[i+k]))) > 18) n++
        return n / (w * h)
      }
      const floor = read()
      const control = diff(floor, read())
      original.call(this, mode, start, count)
      window.measurement = { control, coverage: diff(floor, read()) }
    }
  })
  for (const preset of A.PRESETS) {
    errors.length = 0
    const brief = encodeURIComponent(JSON.stringify(preset.brief))
    await page.goto(`http://127.0.0.1:${process.env.PORT || 18734}/preview.html?lastBrief=${brief}`)
    await page.waitForFunction(() => window.measurement || (window.__rfGL && window.__rfGL !== 'ok'))
    const result = await page.evaluate(() => window.measurement)
    const ok = result?.coverage > 0.005 && result.control === 0 && !errors.length
    console.log(preset.id, ok ? 'PASS' : 'FAIL', result, errors)
    if (!ok) failures++
  }
} finally { await browser.close() }
if (failures) process.exitCode = 1
