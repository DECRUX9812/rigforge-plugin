// Run after make-preview.mjs. Serve the generated files directly through
// Playwright so the failure tests do not depend on a running plugin host.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  for (const mode of ['loss', 'shader', 'unavailable']) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('http://rigforge.test/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      return route.fulfill({ path: fileURLToPath(new URL('./tmp/' + file, import.meta.url)) })
    })
    await page.addInitScript(mode => {
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (type === 'webgl2') {
          window.originalCanvas = this
          if (mode === 'unavailable') return null
        }
        return get.call(this, type, ...args)
      }
      if (mode === 'shader') WebGL2RenderingContext.prototype.compileShader = () => {}
    }, mode)
    await page.goto('http://rigforge.test/preview.html?seenFirstRun=true')
    const canvas = page.locator('canvas[role=img]').first()
    if (mode === 'loss') {
      await page.waitForFunction(() => window.__rfGLStats?.tris > 0 && window.__rfAOStats)
      await page.waitForTimeout(250)
      const before = await page.evaluate(() => window.__rfGLStats)
      await canvas.dispatchEvent('wheel', { deltaY: -100 })
      await page.waitForFunction(d => window.__rfGLStats.dist < d, before.dist)
      const after = await page.evaluate(() => window.__rfGLStats)
      assert.equal(after.uploads, before.uploads, 'zoom re-uploaded the mesh')
      await page.getByText('ORTHO', { exact: true }).first().click()
      await page.waitForFunction(() => window.__rfGLStats.ortho)
      await canvas.evaluate(cv => cv.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
    }
    await page.waitForFunction(() => {
      const cv = document.querySelector('canvas[role=img]')
      if (!window.originalCanvas || !cv || cv === window.originalCanvas || cv.width <= 300) return false
      return cv.getContext('2d')?.getImageData(cv.width / 2, cv.height / 2, 1, 1).data[3] > 0
    })
    assert.deepEqual(errors, [])
    console.log(mode, '→ painted fallback', await page.evaluate(() => window.__rfGL))
    await page.close()
  }
} finally {
  await browser.close()
}
