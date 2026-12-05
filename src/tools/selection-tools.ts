import { setSelection } from '../core/commands'
import { combineSelection, ellipsePoints, polygonMask, rectPoints, type Pt } from '../core/selection'
import { SELECTION_MODE_OPTION, antsPath, selectionMode, type Tool, type ToolContext, type ToolPointer } from './types'

type Mode = ReturnType<typeof selectionMode>

/** Marco rectangular y elíptico: arrastrar define la forma; un clic sin arrastrar deselecciona. */
function makeMarquee(id: string, label: string, ellipse: boolean, icon: string): Tool {
  let start: [number, number] | null = null
  let end: [number, number] = [0, 0]
  let mode: Mode = 'replace'

  const corners = (e: ToolPointer): [number, number] => {
    let [x, y] = [Math.round(e.x), Math.round(e.y)]
    if (e.shift && start && mode !== 'add') { // Mayús durante el arrastre: proporción 1:1
      const s = Math.max(Math.abs(x - start[0]), Math.abs(y - start[1]))
      x = start[0] + Math.sign(x - start[0] || 1) * s
      y = start[1] + Math.sign(y - start[1] || 1) * s
    }
    return [x, y]
  }

  return {
    id, label, shortcut: 'm', icon, cursor: 'crosshair', snaps: true,
    options: [SELECTION_MODE_OPTION, ...(ellipse ? [{ key: 'antialias', label: 'Suavizar', type: 'checkbox' as const }] : [])],
    defaults: { mode: 'replace', antialias: true },
    pointerDown(e, ctx) {
      mode = selectionMode(e, ctx)
      start = [Math.round(e.x), Math.round(e.y)]
      end = start
    },
    pointerMove(e, ctx) {
      if (!start || !e.pressed) return
      end = corners(e)
      ctx.requestOverlay()
      ctx.status(`${Math.abs(end[0] - start[0])} × ${Math.abs(end[1] - start[1])} px`)
    },
    pointerUp(_e, ctx) {
      if (!start) return
      const [x0, y0] = start, [x1, y1] = end
      start = null
      ctx.requestOverlay()
      if (Math.abs(x1 - x0) < 1 || Math.abs(y1 - y0) < 1) {
        if (mode === 'replace' && ctx.doc.selection) setSelection(ctx.doc, null, 'Deseleccionar')
        return
      }
      const pts = ellipse ? ellipsePoints(x0, y0, x1, y1) : rectPoints(x0, y0, x1, y1)
      const shape = polygonMask(pts, ctx.doc.bounds, !ellipse || Boolean(ctx.options.antialias))
      setSelection(ctx.doc, combineSelection(ctx.doc.selection, shape, mode), ellipse ? 'Marco elíptico' : 'Marco rectangular')
    },
    cancel(ctx) { start = null; ctx.requestOverlay() },
    drawOverlay(g, ctx) {
      if (!start) return
      const [ax, ay] = ctx.view.toScreen(start[0], start[1]), [bx, by] = ctx.view.toScreen(end[0], end[1])
      antsPath(g, () => {
        if (ellipse) g.ellipse((ax + bx) / 2, (ay + by) / 2, Math.abs(bx - ax) / 2, Math.abs(by - ay) / 2, 0, 0, Math.PI * 2)
        else g.rect(Math.min(ax, bx) + 0.5, Math.min(ay, by) + 0.5, Math.abs(bx - ax), Math.abs(by - ay))
      })
    },
  }
}

export const marqueeRectTool = makeMarquee('marquee-rect', 'Marco rectangular', false, 'marquee')
export const marqueeEllipseTool = makeMarquee('marquee-ellipse', 'Marco elíptico', true, 'ellipse')

/** Lazo a mano alzada: se cierra solo al soltar. */
export const lassoTool: Tool = (() => {
  let pts: Pt[] | null = null
  let mode: Mode = 'replace'
  return {
    id: 'lasso', label: 'Lazo', shortcut: 'l', icon: 'lasso', cursor: 'crosshair', snaps: true,
    options: [SELECTION_MODE_OPTION, { key: 'antialias', label: 'Suavizar', type: 'checkbox' }],
    defaults: { mode: 'replace', antialias: true },
    pointerDown(e, ctx) { mode = selectionMode(e, ctx); pts = [[e.x, e.y]] },
    pointerMove(e, ctx) {
      if (!pts || !e.pressed) return
      const last = pts[pts.length - 1]!
      if (Math.hypot(e.x - last[0], e.y - last[1]) * ctx.view.zoom >= 2) { pts.push([e.x, e.y]); ctx.requestOverlay() }
    },
    pointerUp(_e, ctx: ToolContext) {
      const p = pts
      pts = null
      ctx.requestOverlay()
      if (!p || p.length < 3) {
        if (mode === 'replace' && ctx.doc.selection) setSelection(ctx.doc, null, 'Deseleccionar')
        return
      }
      const shape = polygonMask(p, ctx.doc.bounds, Boolean(ctx.options.antialias))
      setSelection(ctx.doc, combineSelection(ctx.doc.selection, shape, mode), 'Lazo')
    },
    cancel(ctx) { pts = null; ctx.requestOverlay() },
    drawOverlay(g, ctx) {
      if (!pts) return
      const p = pts
      antsPath(g, () => p.forEach(([x, y], i) => { const [sx, sy] = ctx.view.toScreen(x, y); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy) }))
    },
  }
})()
