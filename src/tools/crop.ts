import { replaceSurfaces, type SurfaceSwap } from '../core/commands'
import { TileRecorder, clipSurface, translateSurface, type TiledSurface } from '../core/surface'
import type { Tool, ToolContext } from './types'

/** Recortar: arrastrar define el área (puede salir del lienzo y lo agranda). Enter aplica, Esc cancela. */
export const cropTool: Tool = (() => {
  let rect: { x0: number; y0: number; x1: number; y1: number } | null = null
  let dragging = false

  const norm = () => {
    if (!rect) return null
    const x = Math.min(rect.x0, rect.x1), y = Math.min(rect.y0, rect.y1)
    const w = Math.abs(rect.x1 - rect.x0), h = Math.abs(rect.y1 - rect.y0)
    return w >= 1 && h >= 1 ? { x, y, w, h } : null
  }

  const apply = (ctx: ToolContext) => {
    const r = norm()
    if (!r) return
    const doc = ctx.doc, del = Boolean(ctx.options.deletePixels)
    const shift = (src: TiledSurface) => {
      const after = translateSurface(src, -r.x, -r.y)
      if (del) clipSurface(after, { x: 0, y: 0, w: r.w, h: r.h }, new TileRecorder())
      return after
    }
    const swaps: SurfaceSwap[] = []
    for (const layer of doc.allLayers()) {
      if (layer.kind === 'raster') swaps.push({ layer, field: 'pixels', before: layer.pixels, after: shift(layer.pixels) })
      if (layer.mask) swaps.push({ layer, field: 'mask', before: layer.mask, after: shift(layer.mask) })
    }
    let sel = doc.selection ? translateSurface(doc.selection, -r.x, -r.y) : null
    if (sel) clipSurface(sel, { x: 0, y: 0, w: r.w, h: r.h }, new TileRecorder())
    if (sel && sel.tiles.size === 0) sel = null
    replaceSurfaces(doc, 'Recortar', swaps, { before: doc.selection, after: sel }, { before: [doc.width, doc.height], after: [r.w, r.h] })
    rect = null
    ctx.requestOverlay()
  }

  return {
    id: 'crop', label: 'Recortar', shortcut: 'c', icon: 'crop', cursor: 'crosshair',
    options: [
      { key: 'deletePixels', label: 'Eliminar píxeles recortados', type: 'checkbox' },
      { key: 'apply', label: 'Aplicar', type: 'action', run: apply, enabled: () => !!norm() },
    ],
    defaults: { deletePixels: true },
    pointerDown(e, ctx) {
      rect = { x0: Math.round(e.x), y0: Math.round(e.y), x1: Math.round(e.x), y1: Math.round(e.y) }
      dragging = true
      ctx.requestOverlay()
    },
    pointerMove(e, ctx) {
      if (!dragging || !rect || !e.pressed) return
      rect.x1 = Math.round(e.x); rect.y1 = Math.round(e.y)
      const r = norm()
      ctx.status(r ? `${r.w} × ${r.h} px — Enter para aplicar, Esc para cancelar` : '')
      ctx.requestOverlay()
    },
    pointerUp(_e, ctx) {
      dragging = false
      if (!norm()) rect = null
      ctx.requestOverlay()
    },
    cancel(ctx) { rect = null; dragging = false; ctx.requestOverlay() },
    key(e, ctx) {
      if (e.key === 'Enter' && norm()) { apply(ctx); return true }
      return false
    },
    drawOverlay(g, ctx) {
      const r = norm()
      if (!r) return
      const [x0, y0] = ctx.view.toScreen(r.x, r.y), [x1, y1] = ctx.view.toScreen(r.x + r.w, r.y + r.h)
      g.fillStyle = 'rgba(0,0,0,.55)'
      g.beginPath()
      g.rect(0, 0, g.canvas.width, g.canvas.height)
      g.rect(x0, y0, x1 - x0, y1 - y0)
      g.fill('evenodd')
      g.strokeStyle = 'rgba(255,255,255,.35)'
      g.beginPath()
      for (const f of [1 / 3, 2 / 3]) {
        g.moveTo(x0 + (x1 - x0) * f, y0); g.lineTo(x0 + (x1 - x0) * f, y1)
        g.moveTo(x0, y0 + (y1 - y0) * f); g.lineTo(x1, y0 + (y1 - y0) * f)
      }
      g.stroke()
      g.strokeStyle = '#fff'
      g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1)
    },
  }
})()
