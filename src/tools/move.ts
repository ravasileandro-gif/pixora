import { replaceSurfaces } from '../core/commands'
import type { Layer } from '../core/document'
import { cutMask, maskedCopy, overSurface, unionKeys } from '../core/ops'
import { translateSurface, type TiledSurface } from '../core/surface'
import { editableLayer, type Tool, type ToolContext } from './types'

interface MoveState {
  layer: Layer
  original: TiledSurface
  selBefore: TiledSurface | null
  cut: TiledSurface | null
  float: TiledSurface | null
  start: [number, number]
  dx: number
  dy: number
}

/** Mueve la capa activa, o solo lo seleccionado (y la selección con él). */
export const moveTool: Tool = (() => {
  let st: MoveState | null = null
  let raf = 0

  const begin = (ctx: ToolContext, x: number, y: number): MoveState | null => {
    const layer = editableLayer(ctx)
    if (!layer) return null
    const sel = ctx.doc.selection
    return { layer, original: layer.pixels, selBefore: sel, cut: sel ? cutMask(layer.pixels, sel) : null, float: sel ? maskedCopy(layer.pixels, sel) : null, start: [x, y], dx: 0, dy: 0 }
  }

  const preview = (ctx: ToolContext, s: MoveState) => {
    const prev = s.layer.pixels, prevSel = ctx.doc.selection
    if (s.float && s.cut && s.selBefore) {
      s.layer.pixels = overSurface(s.cut, translateSurface(s.float, s.dx, s.dy))
      ctx.doc.selection = translateSurface(s.selBefore, s.dx, s.dy)
    } else s.layer.pixels = translateSurface(s.original, s.dx, s.dy)
    ctx.doc.emit({ tiles: unionKeys(prev, s.layer.pixels), selection: prevSel !== ctx.doc.selection })
  }

  const finish = (ctx: ToolContext, s: MoveState) => {
    if (!s.dx && !s.dy) return
    replaceSurfaces(ctx.doc, 'Mover', [{ layer: s.layer, before: s.original, after: s.layer.pixels }],
      s.selBefore ? { before: s.selBefore, after: ctx.doc.selection } : undefined, undefined, true)
  }

  return {
    id: 'move', label: 'Mover', shortcut: 'v', icon: 'move', cursor: 'move',
    options: [], defaults: {},
    pointerDown(e, ctx) { st = begin(ctx, e.x, e.y) },
    pointerMove(e, ctx) {
      if (!st || !e.pressed) return
      const dx = Math.round(e.x - st.start[0]), dy = Math.round(e.y - st.start[1])
      if (dx === st.dx && dy === st.dy) return
      st.dx = dx; st.dy = dy
      ctx.status(`Δ ${dx}, ${dy} px`)
      // Como mucho una reconstrucción por cuadro: con capas grandes cada una copia toda la capa
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (st) preview(ctx, st) })
    },
    pointerUp(_e, ctx) {
      if (!st) return
      cancelAnimationFrame(raf); raf = 0
      preview(ctx, st)
      finish(ctx, st)
      st = null
    },
    cancel(ctx) {
      if (!st) return
      cancelAnimationFrame(raf); raf = 0
      const cur = st.layer.pixels
      st.layer.pixels = st.original
      ctx.doc.selection = st.selBefore
      ctx.doc.emit({ tiles: unionKeys(cur, st.original), selection: true })
      st = null
    },
    key(e, ctx) {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
      if (!d) return false
      const s = begin(ctx, 0, 0)
      if (!s) return true
      const step = e.shiftKey ? 10 : 1
      s.dx = d[0]! * step; s.dy = d[1]! * step
      preview(ctx, s)
      finish(ctx, s)
      return true
    },
  }
})()
