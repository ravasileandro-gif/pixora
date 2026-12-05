import { commitPixels } from '../core/commands'
import { compositeBuffer, gradientBuffer, type RGBA } from '../core/paint'
import { contentBounds } from '../core/selection'
import { TileRecorder, intersect } from '../core/surface'
import { editTarget, type Tool } from './types'

/** Degradado: arrastrar de inicio a fin. Mayús ajusta a 45°. */
export const gradientTool: Tool = (() => {
  let p0: [number, number] | null = null
  let p1: [number, number] = [0, 0]
  return {
    id: 'gradient', label: 'Degradado', shortcut: 'g', icon: 'gradient', cursor: 'crosshair', snaps: true,
    options: [
      { key: 'type', label: 'Tipo', type: 'select', choices: [{ value: 'linear', label: 'Lineal' }, { value: 'radial', label: 'Radial' }] },
      { key: 'colors', label: 'Colores', type: 'select', choices: [{ value: 'fg-bg', label: 'Frontal → fondo' }, { value: 'fg-clear', label: 'Frontal → transparente' }] },
      { key: 'reverse', label: 'Invertir', type: 'checkbox' },
      { key: 'opacity', label: 'Opacidad', type: 'range', min: 1, max: 100, unit: '%' },
    ],
    defaults: { type: 'linear', colors: 'fg-bg', reverse: false, opacity: 100 },
    pointerDown(e, ctx) { if (editTarget(ctx)) { p0 = [e.x, e.y]; p1 = p0 } },
    pointerMove(e, ctx) {
      if (!p0 || !e.pressed) return
      p1 = [e.x, e.y]
      if (e.shift) { // ajustar a múltiplos de 45°
        const a = Math.round(Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        p1 = [p0[0] + Math.cos(a) * d, p0[1] + Math.sin(a) * d]
      }
      ctx.requestOverlay()
    },
    pointerUp(_e, ctx) {
      const start = p0
      p0 = null
      ctx.requestOverlay()
      const t = editTarget(ctx)
      if (!start || !t || Math.hypot(p1[0] - start[0], p1[1] - start[1]) < 1) return
      const doc = ctx.doc
      const sb = doc.selection ? contentBounds(doc.selection) : null
      const r = sb ? intersect(doc.bounds, sb) : doc.bounds
      let c0: RGBA = [...ctx.fg, 1], c1: RGBA = ctx.options.colors === 'fg-clear' ? [...ctx.fg, 0] : [...ctx.bg, 1]
      if (ctx.options.reverse) [c0, c1] = [c1, c0]
      const buf = gradientBuffer(r, start, p1, ctx.options.type as 'linear' | 'radial', c0, c1)
      const rec = new TileRecorder()
      doc.emit({ tiles: compositeBuffer(t.surface, rec, r, buf, doc.selection, Number(ctx.options.opacity) / 100) })
      commitPixels(doc, 'Degradado', rec)
    },
    cancel(ctx) { p0 = null; ctx.requestOverlay() },
    drawOverlay(g, ctx) {
      if (!p0) return
      const [ax, ay] = ctx.view.toScreen(...p0), [bx, by] = ctx.view.toScreen(...p1)
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke()
      g.lineWidth = 1; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke()
      for (const [x, y] of [[ax, ay], [bx, by]] as const) { g.fillStyle = '#fff'; g.fillRect(x - 3, y - 3, 6, 6); g.strokeStyle = '#000'; g.strokeRect(x - 3.5, y - 3.5, 7, 7) }
    },
  }
})()
