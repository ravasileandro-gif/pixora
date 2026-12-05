import { commitPixels } from '../core/commands'
import { fillMasked, floodMask, type RGB } from '../core/paint'
import { TileRecorder } from '../core/surface'
import { Viewport } from '../render/viewport'
import { editTarget, type Tool, type ToolContext, type ToolPointer } from './types'

/** Cuentagotas: clic toma el color frontal; Alt+clic, el de fondo. */
export const eyedropperTool: Tool = (() => {
  const sample = (e: ToolPointer, ctx: ToolContext) => {
    const x = Math.floor(e.x), y = Math.floor(e.y)
    if (x < 0 || y < 0 || x >= ctx.doc.width || y >= ctx.doc.height) return
    const al = ctx.doc.activeLayer
    const c = ctx.options.sample === 'layer' && al?.kind === 'raster' ? al.pixels.getPixel(x, y) : ctx.readComposite(x, y)
    if (c[3] === 0) { ctx.status('Píxel transparente: el color no cambia.'); return }
    const rgb: RGB = [c[0]!, c[1]!, c[2]!]
    if (e.alt) ctx.setBg(rgb)
    else ctx.setFg(rgb)
    ctx.status(`Color ${rgb.join(', ')}`)
  }
  let down = false
  return {
    id: 'eyedropper', label: 'Cuentagotas', shortcut: 'i', icon: 'eyedropper', cursor: 'crosshair',
    options: [{ key: 'sample', label: 'Muestra', type: 'select', choices: [{ value: 'all', label: 'Todas las capas' }, { value: 'layer', label: 'Capa actual' }] }],
    defaults: { sample: 'all' },
    pointerDown(e, ctx) { down = true; sample(e, ctx) },
    pointerMove(e, ctx) { if (down && e.pressed) sample(e, ctx) },
    pointerUp() { down = false },
    cancel() { down = false },
  }
})()

/** Bote de pintura: rellena la región parecida al píxel clicado. */
export const bucketTool: Tool = {
  id: 'bucket', label: 'Bote de pintura', shortcut: 'g', icon: 'bucket', cursor: 'crosshair',
  options: [
    { key: 'tolerance', label: 'Tolerancia', type: 'range', min: 0, max: 255 },
    { key: 'opacity', label: 'Opacidad', type: 'range', min: 1, max: 100, unit: '%' },
    { key: 'contiguous', label: 'Contiguo', type: 'checkbox' },
    { key: 'allLayers', label: 'Todas las capas', type: 'checkbox' },
  ],
  defaults: { tolerance: 32, opacity: 100, contiguous: true, allLayers: false },
  pointerDown(e, ctx) {
    const t = editTarget(ctx)
    if (!t) return
    const doc = ctx.doc, x = Math.floor(e.x), y = Math.floor(e.y)
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return
    const src = ctx.options.allLayers || t.isMask ? ctx.readCompositeAll() : t.surface.readRect(doc.bounds)
    const mask = floodMask(src, doc.width, doc.height, x, y, Number(ctx.options.tolerance), Boolean(ctx.options.contiguous))
    const rec = new TileRecorder()
    const tiles = fillMasked(t.surface, rec, doc.bounds, mask, doc.selection, ctx.fg, Number(ctx.options.opacity) / 100)
    doc.emit({ tiles })
    commitPixels(doc, 'Bote de pintura', rec)
  },
  pointerMove() {},
  pointerUp() {},
  cancel() {},
}

/** Mano: arrastrar desplaza la vista. */
export const handTool: Tool = (() => {
  let last: [number, number] | null = null
  return {
    id: 'hand', label: 'Mano', shortcut: 'h', icon: 'hand', cursor: 'grab',
    options: [], defaults: {},
    pointerDown(e) { last = [e.sx, e.sy] },
    pointerMove(e, ctx) {
      if (!last || !e.pressed) return
      ctx.view.panX += e.sx - last[0]
      ctx.view.panY += e.sy - last[1]
      last = [e.sx, e.sy]
      ctx.requestRender()
      ctx.requestOverlay()
    },
    pointerUp() { last = null },
    cancel() { last = null },
  }
})()

/** Zoom: clic acerca, Alt+clic aleja, centrado en el puntero. */
export const zoomTool: Tool = {
  id: 'zoom', label: 'Zoom', shortcut: 'z', icon: 'zoom', cursor: 'zoom-in',
  options: [], defaults: {},
  pointerDown(e, ctx) {
    ctx.view.zoomAt(Viewport.step(ctx.view.zoom, e.alt ? -1 : 1), e.sx, e.sy)
    ctx.requestRender()
    ctx.requestOverlay()
    ctx.status(`Zoom ${Math.round(ctx.view.zoom * 100)} %`)
  },
  pointerMove() {},
  pointerUp() {},
  cancel() {},
}
