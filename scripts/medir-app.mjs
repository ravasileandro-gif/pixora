// Mide la app real: documento 4000×4000 con 20 capas llenas (alfa 50 %), pincel con eventos de mouse reales,
// deshacer y zoom/paneo. Uso: node scripts/medir-app.mjs [url] (por defecto http://localhost:5199/)
import { chromium } from '@playwright/test'

const url = process.argv[2] ?? 'http://localhost:5199/'
const browser = await chromium.launch({ channel: process.env.CANAL ?? 'msedge', headless: !process.env.HEADED, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
await page.goto(url)
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); await r.removeEntry('autosave', { recursive: true }).catch(() => {}) })
await page.reload()
await page.waitForTimeout(800)

const stats = xs => {
  const s = [...xs].sort((a, b) => a - b), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))]?.toFixed(1)
  return `p50 ${q(0.5)} · p95 ${q(0.95)} · máx ${q(1)} ms (n=${s.length})`
}

const gpu = await page.evaluate(() => {
  const gl = document.querySelector('[data-testid=lienzo]').getContext('webgl2')
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
})
console.log('GPU:', gpu)

if (process.env.NOAUTOSAVE) await page.evaluate(() => { window.__pigmento.autosave.save = async () => {} })

// 1) Documento y capas (sin historial: solo armar el caso de prueba)
const open = await page.evaluate(async () => {
  const ed = window.__pigmento
  const { newRasterLayer } = await import('/src/core/document.ts')
  const { fillMasked } = await import('/src/core/paint.ts')
  const { TileRecorder } = await import('/src/core/surface.ts')
  ed.newDocument(4000, 4000, 'white')
  for (let i = 1; i < 20; i++) {
    const l = newRasterLayer('Capa ' + i)
    fillMasked(l.pixels, new TileRecorder(), ed.doc.bounds, null, null, [(i * 37) % 256, (i * 91) % 256, (i * 53) % 256], 0.5)
    ed.doc.layers.push(l)
  }
  ed.doc.activeLayerId = ed.doc.layers[10].id
  const t0 = performance.now()
  ed.doc.emit({ all: true, structure: true })
  const r = ed.renderer
  await new Promise(res => { const tick = () => (r.compositor.pending ? requestAnimationFrame(tick) : res()); tick() })
  return { ms: performance.now() - t0, mib: ed.doc.pixelBytes / 2 ** 20 }
})
console.log(`Abrir 20 capas llenas (${open.mib.toFixed(0)} MiB): compuesto completo ${open.ms.toFixed(0)} ms`)
await page.waitForTimeout(500)

// 2) Pincel con eventos de mouse reales, zoom 100 %
await page.evaluate(() => { const ed = window.__pigmento; ed.zoomActual(); ed.setTool('brush'); ed.setOption('size', 40); ed.setFg([220, 40, 40]) })
await page.waitForTimeout(300)
const box = await page.getByTestId('lienzo-entrada').boundingBox()
await page.evaluate(() => {
  window.__frames = []
  let last = performance.now()
  const rec = t => { window.__frames.push(t - last); last = t; if (window.__rec) requestAnimationFrame(rec) }
  window.__rec = true
  requestAnimationFrame(rec)
  window.__pigmento.renderer.frameTimes.length = 0
})
const cx = box.x + box.width / 2, cy = box.y + box.height / 2
await page.mouse.move(cx - 500, cy)
await page.mouse.down()
for (let i = 0; i <= 240; i++) await page.mouse.move(cx - 500 + i * 4, cy + Math.sin(i / 15) * 200)
await page.mouse.up()
const brush = await page.evaluate(() => { window.__rec = false; return { frames: window.__frames.slice(2), draw: [...window.__pigmento.renderer.frameTimes] } })
console.log('Pincel r=20 (241 eventos): intervalo entre cuadros', stats(brush.frames))
console.log('  trabajo de render por cuadro', stats(brush.draw))

// 2b) Pincel grande (300 px, dureza 0)
await page.evaluate(() => { const ed = window.__pigmento; ed.setOption('size', 300); ed.setOption('hardness', 0); window.__frames = []; window.__rec = true
  let last = performance.now(); const rec = t => { window.__frames.push(t - last); last = t; if (window.__rec) requestAnimationFrame(rec) }; requestAnimationFrame(rec) })
await page.mouse.move(cx - 500, cy + 100)
await page.mouse.down()
for (let i = 0; i <= 240; i++) await page.mouse.move(cx - 500 + i * 4, cy + 100 + Math.cos(i / 15) * 150)
await page.mouse.up()
console.log('Pincel 300 px dureza 0: intervalo entre cuadros', stats(await page.evaluate(() => { window.__rec = false; return window.__frames.slice(2) })))
await page.evaluate(() => window.__pigmento.undo())

// 3) Deshacer: hasta que el compuesto está al día y dibujado
const undo = await page.evaluate(async () => {
  const ed = window.__pigmento, r = ed.renderer
  const t0 = performance.now()
  ed.undo()
  r.draw()
  r.gl.readPixels(0, 0, 1, 1, r.gl.RGBA, r.gl.UNSIGNED_BYTE, new Uint8Array(4))
  return performance.now() - t0
})
console.log(`Deshacer el trazo: ${undo.toFixed(1)} ms`)

// 4) Zoom y paneo animados
const zoom = await page.evaluate(async () => {
  const ed = window.__pigmento, v = ed.renderer.view, out = []
  let last = performance.now()
  for (let f = 0; f < 120; f++) {
    v.zoom = 0.15 + 1.5 * (0.5 + 0.5 * Math.sin(f / 20)); v.panX = -f * 10; v.panY = -f * 5
    ed.renderer.request()
    const t = await new Promise(r => requestAnimationFrame(r))
    out.push(t - last); last = t
  }
  return out.slice(2)
})
console.log('Zoom/paneo:', stats(zoom))
const mem = await page.evaluate(() => ({ gpu: window.__pigmento.renderer.compositor.gpuBytes / 2 ** 20, hist: window.__pigmento.doc.history.bytes / 2 ** 20 }))
console.log(`GPU estimada: ${mem.gpu.toFixed(0)} MiB · historial: ${mem.hist.toFixed(1)} MiB`)
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
await browser.close()
