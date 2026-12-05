import { replaceSurfaces, type SurfaceSwap } from '../core/commands'
import type { Layer } from '../core/document'
import { cutMask, maskedCopy, overSurface, unionKeys } from '../core/ops'
import { contentBounds } from '../core/selection'
import { translateSurface, type Rect, type TiledSurface } from '../core/surface'
import type { Tool, ToolContext } from './types'

interface Item { layer: Layer; field: 'pixels' | 'mask'; original: TiledSurface; cut: TiledSurface | null; float: TiledSurface | null }
interface MoveState { items: Item[]; selBefore: TiledSurface | null; start: [number, number]; dx: number; dy: number; bounds: Rect | null }

const get = (it: Item) => it.field === 'pixels' && it.layer.kind === 'raster' ? it.layer.pixels : it.layer.mask!
const set = (it: Item, s: TiledSurface) => { if (it.field === 'pixels' && it.layer.kind === 'raster') it.layer.pixels = s; else it.layer.mask = s }

/** Superficies que se mueven: píxeles y máscara (vinculadas, como en Photoshop); en un grupo, todo su contenido. */
function collect(l: Layer, out: Item[] = []): Item[] {
  if (l.kind === 'raster') out.push({ layer: l, field: 'pixels', original: l.pixels, cut: null, float: null })
  if (l.mask) out.push({ layer: l, field: 'mask', original: l.mask, cut: null, float: null })
  if (l.kind === 'group') for (const c of l.children) collect(c, out)
  return out
}

/** Mueve la capa activa, o solo lo seleccionado de lo que se edita (y la selección con él). */
export const moveTool: Tool = (() => {
  let st: MoveState | null = null
  let raf = 0

  const begin = (ctx: ToolContext, x: number, y: number): MoveState | null => {
    const l = ctx.doc.activeLayer
    if (!l) return null
    if (l.locked) { ctx.status('La capa está bloqueada.'); return null }
    let sel = ctx.doc.selection
    const t = ctx.doc.editSurface()
    let items: Item[]
    // Con selección se mueve solo lo seleccionado de los píxeles; en máscaras y grupos se mueve todo
    if (sel && t && !t.isMask) items = [{ layer: t.layer, field: 'pixels', original: t.surface, cut: cutMask(t.surface, sel), float: maskedCopy(t.surface, sel) }]
    else { items = collect(l); sel = null }
    if (!items.length) return null
    // Rectángulo de lo que se mueve, para el ajuste magnético a guías y bordes
    const first = items[0]!.float ?? items.find(it => it.field === 'pixels')?.original
    const bounds = sel ? contentBounds(sel) : first ? contentBounds(first) : null
    return { items, selBefore: sel, start: [x, y], dx: 0, dy: 0, bounds }
  }

  const preview = (ctx: ToolContext, s: MoveState) => {
    const keys = new Set<number>()
    const prevSel = ctx.doc.selection
    for (const it of s.items) {
      for (const k of get(it).tiles.keys()) keys.add(k)
      set(it, it.float && it.cut ? overSurface(it.cut, translateSurface(it.float, s.dx, s.dy)) : translateSurface(it.original, s.dx, s.dy))
      for (const k of get(it).tiles.keys()) keys.add(k)
    }
    if (s.selBefore) ctx.doc.selection = translateSurface(s.selBefore, s.dx, s.dy)
    const masks = s.items.some(it => it.field === 'mask' || it.layer.kind !== 'raster')
    ctx.doc.emit({ tiles: keys, all: masks, selection: prevSel !== ctx.doc.selection })
  }

  const finish = (ctx: ToolContext, s: MoveState) => {
    if (!s.dx && !s.dy) return
    const swaps: SurfaceSwap[] = s.items.map(it => ({ layer: it.layer, field: it.field, before: it.original, after: get(it) }))
    replaceSurfaces(ctx.doc, 'Mover', swaps, s.selBefore ? { before: s.selBefore, after: ctx.doc.selection } : undefined, undefined, true)
  }

  return {
    id: 'move', label: 'Mover', shortcut: 'v', icon: 'move', cursor: 'move',
    options: [], defaults: {},
    pointerDown(e, ctx) { st = begin(ctx, e.x, e.y) },
    pointerMove(e, ctx) {
      if (!st || !e.pressed) return
      let dx = Math.round(e.x - st.start[0]), dy = Math.round(e.y - st.start[1])
      if (st.bounds && !e.ctrl) [dx, dy] = ctx.snapDelta(st.bounds, dx, dy)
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
      const keys = unionKeys(...st.items.map(get), ...st.items.map(it => it.original))
      for (const it of st.items) set(it, it.original)
      ctx.doc.selection = st.selBefore
      ctx.doc.emit({ tiles: keys, selection: true, all: true })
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
