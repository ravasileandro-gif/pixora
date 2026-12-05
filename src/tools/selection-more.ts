import { setSelection } from '../core/commands'
import { floodMask, growRegion } from '../core/paint'
import { combineSelection, magicWand, maskFromBuffer, polygonMask, type Pt } from '../core/selection'
import { intersect } from '../core/surface'
import { SELECTION_MODE_OPTION, antsPath, selectionMode, type Tool, type ToolContext } from './types'

type Mode = ReturnType<typeof selectionMode>

/** Origen de muestreo: todas las capas (compuesto) o la capa activa si es de píxeles. */
function sampleSource(ctx: ToolContext): Uint8ClampedArray {
  const l = ctx.doc.activeLayer
  if (ctx.options.allLayers || l?.kind !== 'raster') return ctx.readCompositeAll()
  return l.pixels.readRect(ctx.doc.bounds)
}

/** Varita mágica: selecciona los píxeles parecidos al clicado. */
export const magicWandTool: Tool = {
  id: 'magic-wand', label: 'Varita mágica', shortcut: 'w', icon: 'wand', cursor: 'crosshair',
  options: [
    SELECTION_MODE_OPTION,
    { key: 'tolerance', label: 'Tolerancia', type: 'range', min: 0, max: 255 },
    { key: 'contiguous', label: 'Contiguo', type: 'checkbox' },
    { key: 'allLayers', label: 'Todas las capas', type: 'checkbox' },
  ],
  defaults: { mode: 'replace', tolerance: 32, contiguous: true, allLayers: false },
  pointerDown(e, ctx) {
    const d = ctx.doc, x = Math.floor(e.x), y = Math.floor(e.y)
    if (x < 0 || y < 0 || x >= d.width || y >= d.height) return
    const mode = selectionMode(e, ctx)
    const shape = magicWand(sampleSource(ctx), d.width, d.height, x, y, Number(ctx.options.tolerance), Boolean(ctx.options.contiguous), floodMask)
    setSelection(d, combineSelection(d.selection, shape, mode), 'Varita mágica')
  },
  pointerMove() {},
  pointerUp() {},
  cancel() {},
}

/**
 * Selección rápida: se «pinta» y la selección crece hacia los píxeles de color parecido al que está bajo el
 * pincel. Por defecto suma (Alt resta). Es un crecimiento de región por color, no detecta bordes por gradiente.
 */
export const quickSelectionTool: Tool = (() => {
  let src: Uint8ClampedArray | null = null
  let acc: Uint8Array | null = null
  let mode: Mode = 'add'
  let hover: [number, number] | null = null
  let last: [number, number] | null = null
  const dab = (ctx: ToolContext, x: number, y: number) => {
    const d = ctx.doc, r = Number(ctx.options.size) / 2
    const reach = Math.max(256, r * 12) // hasta dónde puede crecer desde cada golpe
    const win = intersect(d.bounds, { x: Math.floor(x - reach), y: Math.floor(y - reach), w: Math.ceil(reach * 2), h: Math.ceil(reach * 2) })
    if (win.w <= 0 || win.h <= 0) return
    const m = growRegion(src!, d.width, x, y, r, Number(ctx.options.tolerance), win)
    for (let yy = 0; yy < win.h; yy++) for (let xx = 0; xx < win.w; xx++) if (m[yy * win.w + xx]) acc![(win.y + yy) * d.width + win.x + xx] = 255
  }
  const finish = (ctx: ToolContext) => {
    if (!acc) return
    const shape = maskFromBuffer(acc, ctx.doc.bounds)
    setSelection(ctx.doc, combineSelection(ctx.doc.selection, shape, mode), 'Selección rápida')
    src = null; acc = null; last = null
  }
  return {
    id: 'quick-selection', label: 'Selección rápida', shortcut: 'w', icon: 'quick', cursor: 'none',
    options: [
      { key: 'size', label: 'Tamaño', type: 'range', min: 2, max: 400, unit: 'px' },
      { key: 'tolerance', label: 'Tolerancia', type: 'range', min: 1, max: 255 },
      { key: 'allLayers', label: 'Todas las capas', type: 'checkbox' },
    ],
    defaults: { size: 30, tolerance: 40, allLayers: true },
    pointerDown(e, ctx) {
      mode = e.alt ? 'subtract' : 'add'
      src = sampleSource(ctx)
      acc = new Uint8Array(ctx.doc.width * ctx.doc.height)
      dab(ctx, e.x, e.y)
      last = [e.x, e.y]
    },
    pointerMove(e, ctx) {
      hover = [e.sx, e.sy]
      ctx.requestOverlay()
      if (!acc || !e.pressed || !last) return
      const step = Math.max(2, Number(ctx.options.size) / 4), dist = Math.hypot(e.x - last[0], e.y - last[1])
      for (let t = step; t <= dist; t += step) dab(ctx, last[0] + ((e.x - last[0]) * t) / dist, last[1] + ((e.y - last[1]) * t) / dist)
      if (dist >= step) last = [e.x, e.y]
    },
    pointerUp(_e, ctx) { finish(ctx) },
    cancel(ctx) { src = null; acc = null; last = null; ctx.requestOverlay() },
    key(e, ctx) {
      if (e.key !== '[' && e.key !== ']') return false
      ctx.options.size = Math.max(2, Math.min(400, Number(ctx.options.size) + (e.key === ']' ? 5 : -5)))
      ctx.requestOverlay()
      return true
    },
    drawOverlay(g, ctx) {
      if (!hover) return
      const r = (Number(ctx.options.size) / 2) * ctx.view.zoom
      g.strokeStyle = '#000'; g.beginPath(); g.arc(hover[0], hover[1], r + 0.5, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = '#fff'; g.beginPath(); g.arc(hover[0], hover[1], Math.max(0.5, r - 0.5), 0, Math.PI * 2); g.stroke()
      g.fillStyle = '#fff'; g.fillRect(hover[0] - 3, hover[1] - 0.5, 6, 1); g.fillRect(hover[0] - 0.5, hover[1] - 3, 1, 6)
    },
  }
})()

/** Lazo poligonal: clic agrega vértices; clic en el primero, doble clic o Enter cierra; Retroceso quita el último. */
export const polygonLassoTool: Tool = (() => {
  let pts: Pt[] = []
  let cursor: Pt | null = null
  let mode: Mode = 'replace'
  let lastClick = 0
  const close = (ctx: ToolContext) => {
    const p = pts
    pts = []
    ctx.requestOverlay()
    if (p.length < 3) return
    const shape = polygonMask(p, ctx.doc.bounds, Boolean(ctx.options.antialias))
    setSelection(ctx.doc, combineSelection(ctx.doc.selection, shape, mode), 'Lazo poligonal')
  }
  return {
    id: 'polygon-lasso', label: 'Lazo poligonal', shortcut: 'l', icon: 'polygon', cursor: 'crosshair', snaps: true,
    options: [SELECTION_MODE_OPTION, { key: 'antialias', label: 'Suavizar', type: 'checkbox' }],
    defaults: { mode: 'replace', antialias: true },
    pointerDown(e, ctx) {
      const now = performance.now()
      if (!pts.length) mode = selectionMode(e, ctx)
      const first = pts[0]
      if (first && pts.length >= 3) {
        const [fx, fy] = ctx.view.toScreen(first[0], first[1])
        if (Math.hypot(fx - e.sx, fy - e.sy) < 8 || now - lastClick < 300) { close(ctx); return }
      }
      lastClick = now
      pts.push([e.x, e.y])
      ctx.requestOverlay()
    },
    pointerMove(e, ctx) { cursor = [e.x, e.y]; if (pts.length) ctx.requestOverlay() },
    pointerUp() {},
    cancel(ctx) { pts = []; ctx.requestOverlay() },
    key(e, ctx) {
      if (!pts.length) return false
      if (e.key === 'Enter') { close(ctx); return true }
      if (e.key === 'Backspace') { pts.pop(); ctx.requestOverlay(); return true }
      return false
    },
    drawOverlay(g, ctx) {
      if (!pts.length) return
      const all = cursor ? [...pts, cursor] : pts
      antsPath(g, () => all.forEach(([x, y], i) => { const [sx, sy] = ctx.view.toScreen(x, y); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy) }))
      const [fx, fy] = ctx.view.toScreen(pts[0]![0], pts[0]![1])
      g.strokeStyle = '#fff'; g.strokeRect(fx - 3.5, fy - 3.5, 7, 7)
    },
  }
})()
