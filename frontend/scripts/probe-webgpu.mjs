// node scripts/probe-webgpu.mjs [optional screenshots directory]
// Playwright answers every request from memory. No server, GPU override flags or production changes.
import { build } from 'vite'
import { chromium } from '@playwright/test'
import { readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const folder = process.argv[2]
if (folder) await mkdir(folder, { recursive: true })
const entry = fileURLToPath(new URL('webgpuScene.js', import.meta.url))
const model = await readFile(new URL('../public/models/couch_84.glb', import.meta.url))
const bundles = await build({ configFile: false, logLevel: 'error', publicDir: false,
  build: { target: 'esnext', write: false, minify: false, lib: { entry, formats: ['es'] } } })
const chunks = [bundles].flat().flatMap(bundle => bundle.output).filter(file => file.type === 'chunk')
const html = '<!doctype html><style>body{margin:0}</style><script type="module" src="/' + chunks.find(file => file.isEntry).fileName + '"></script>'
const browser = await chromium.launch({ channel: process.env.PROBE_BROWSER || undefined })
try {
  for (const mode of ['webgl', 'webgpu']) {
    const page = await browser.newPage({ viewport: { width: 600, height: 400 }, serviceWorkers: 'block' })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== 'http://127.0.0.1') return route.abort()
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
      if (url.pathname === '/model.glb') return route.fulfill({ contentType: 'model/gltf-binary', body: model })
      const chunk = chunks.find(file => '/' + file.fileName === url.pathname)
      return chunk ? route.fulfill({ contentType: 'application/javascript', body: chunk.code }) : route.abort()
    })
    await page.goto('http://127.0.0.1/?' + mode)
    await page.waitForFunction(() => window.probe, undefined, { timeout: 30000 })
    const result = await page.evaluate(() => window.probe)
    const shot = await page.screenshot(folder ? { path: join(folder, mode + '.png') } : {})
    const range = await page.evaluate(async src => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + src
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 60
      canvas.height = 40
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0, 60, 40)
      const red = ctx.getImageData(0, 0, 60, 40).data.filter((_, i) => i % 4 === 0)
      return Math.max(...red) - Math.min(...red)
    }, shot.toString('base64'))
    console.log(JSON.stringify({ mode, ...result, range, errors }))
    if (errors.length || result.error || !result.draws || range < 12) process.exitCode = 1
    await page.close()
  }
} finally { await browser.close() }
