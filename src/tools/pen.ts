import { addLayer, commitPixels, setSelection } from '../core/commands'
import { newRasterLayer, type ShapeSpec } from '../core/document'
import { Stroke, compositeBuffer } from '../core/paint'
import { corner, ellipsePath, flattenPath, pathBounds, rectPath, type PathData, type PathPoint } from '../core/path'
import { combineSelection, polygonsMask } from '../core/selection'
import { TileRecorder, TiledSurface, intersect } from '../core/surface'
import { editTarget, type Tool, type ToolContext } from './types'

/** Rasteriza una forma con el canvas 2D del navegador (relleno y trazo con antialias). */
export function rasterizeShape(s: ShapeSpec): TiledSurface {
  const out = new TiledSurface(4)
  const b = pathBounds(s.path)
  if (!b) return out
  const pad = Math.ceil(s.stroke ? s.strokeWidth : 0) + 2
  const r = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 }
  const c = new OffscreenCanvas(Math.max(1, r.w), Math.max(1, r.h)), g = c.getContext('2d')!
  const p = new Path2D()
  for (const sp of s.path) {
    const pts = sp.points
    if (!pts.length) continue
    p.moveTo(pts[0]!.x - r.x, pts[0]!.y - r.y)
    const segs = sp.closed ? pts.length : pts.length - 1
    for (let i = 0; i < segs; i++) {
      const a = pts[i]!, z = pts[(i + 1) % pts.length]!
      p.bezierCurveTo(a.outX - r.x, a.outY - r.y, z.inX - r.x, z.inY - r.y, z.x - r.x, z.y - r.y)
    }
    if (sp.closed) p.closePath()
  }
  if (s.fill) { g.fillStyle = `rgb(${s.fill.join(',')})`; g.fill(p) }
  if (s.stroke && s.strokeWidth > 0) { g.strokeStyle = `rgb(${s.stroke.join(',')})`; g.lineWidth = s.strokeWidth; g.lineJoin = 'round'; g.stroke(p) }
  out.writeRect(r, g.getImageData(0, 0, r.w, r.h).data, new TileRecorder())
  return out
}

function pathToScreen(g: CanvasRenderingContext2D, ctx: ToolContext, path: PathData) {
  const v = ctx.view
  g.beginPath()
  for (const sp of path) {
    const pts = sp.points
    if (!pts.length) continue
    g.moveTo(...v.toScreen(pts[0]!.x, pts[0]!.y))
    const segs = sp.closed ? pts.length : pts.length - 1
    for (let i = 0; i < segs; i++) {
      const a = pts[i]!, z = pts[(i + 1) % pts.length]!
      g.bezierCurveTo(...v.toScreen(a.outX, a.outY), ...v.toScreen(z.inX, z.inY), ...v.toScreen(z.x, z.y))
    }
    if (sp.closed) g.closePath()
  }
}

/** Pluma: clic agrega un vértice; arrastrar al agregar crea curvas; clic en el primero cierra; Enter termina el subtrazado. */
export const penTool: Tool = (() => {
  let path: PathData = []
  let open = false // hay un subtrazado en construcción
  let dragging: PathPoint | null = null
  let hover: [number, number] | null = null

  const has = () => path.some(sp => sp.points.length >= 2)
  const clear = (ctx: ToolContext) => { path = []; open = false; dragging = null; ctx.requestOverlay() }

  const toSelection = (ctx: ToolContext) => {
    const shape = polygonsMask(flattenPath(path), ctx.doc.bounds, true)
    setSelection(ctx.doc, combineSelection(ctx.doc.selection, shape, 'replace'), 'Trazado a selección')
  }
  const fill = (ctx: ToolContext) => {
    const t = editTarget(ctx)
    if (!t) return
    const m = polygonsMask(flattenPath(path), ctx.doc.bounds, true), b = m.tileBounds()
    if (!b) return
    const r = intersect(b, ctx.doc.bounds), mask = m.readRect(r), buf = new Uint8ClampedArray(r.w * r.h * 4)
    for (let i = 0; i < mask.length; i++) buf.set([...ctx.fg, mask[i]!], i * 4)
    const rec = new TileRecorder()
    ctx.doc.emit({ tiles: compositeBuffer(t.surface, rec, r, buf, ctx.doc.selection, 1) })
    commitPixels(ctx.doc, 'Rellenar trazado', rec)
  }
  const stroke = (ctx: ToolContext) => {
    const t = editTarget(ctx)
    if (!t) return
    const brush = ctx.brushOptions()
    const rec = new TileRecorder()
    const dirty = new Set<number>()
    for (const sp of path) {
      const ring = flattenPath([sp], 0.5)[0]
      if (!ring) continue
      // El mismo recorder para todos los subtrazados: un solo paso de historial
      const st = new Stroke(t.surface, { ...brush, color: ctx.fg }, ctx.doc.selection, ctx.doc.bounds, rec)
      for (const [x, y] of sp.closed ? [...ring, ring[0]!] : ring) for (const k of st.addPoint(x, y, 1)) dirty.add(k)
    }
    ctx.doc.emit({ tiles: dirty })
    commitPixels(ctx.doc, 'Contornear trazado', rec)
  }
  const makeShape = (ctx: ToolContext) => {
    const spec: ShapeSpec = { path: structuredClone(path), fill: [...ctx.fg], stroke: null, strokeWidth: 0 }
    const l = newRasterLayer('Forma', rasterizeShape(spec))
    l.shape = spec
    addLayer(ctx.doc, l, undefined, 'Nueva forma')
    clear(ctx)
  }

  return {
    id: 'pen', label: 'Pluma', shortcut: 'p', icon: 'pen', cursor: 'crosshair', snaps: true,
    options: [
      { key: 'sel', label: 'Hacer selección', type: 'action', run: toSelection, enabled: has },
      { key: 'fill', label: 'Rellenar', type: 'action', run: fill, enabled: has },
      { key: 'stroke', label: 'Contornear (pincel)', type: 'action', run: stroke, enabled: has },
      { key: 'shape', label: 'Crear forma', type: 'action', run: makeShape, enabled: has },
      { key: 'clear', label: 'Borrar trazado', type: 'action', run: clear, enabled: () => path.length > 0 },
    ],
    defaults: {},
    pointerDown(e, ctx) {
      const sp = open ? path[path.length - 1] : undefined
      const first = sp?.points[0]
      if (sp && first && sp.points.length >= 2) {
        const [fx, fy] = ctx.view.toScreen(first.x, first.y)
        if (Math.hypot(fx - e.sx, fy - e.sy) < 8 * ctx.dpr) { sp.closed = true; open = false; ctx.requestOverlay(); return }
      }
      const p = corner(e.x, e.y)
      if (sp) sp.points.push(p)
      else { path.push({ points: [p], closed: false }); open = true }
      dragging = p
      ctx.requestOverlay()
    },
    pointerMove(e, ctx) {
      hover = [e.x, e.y]
      if (dragging && e.pressed) { // manejador simétrico
        dragging.outX = e.x; dragging.outY = e.y
        dragging.inX = 2 * dragging.x - e.x; dragging.inY = 2 * dragging.y - e.y
      }
      ctx.requestOverlay()
    },
    pointerUp() { dragging = null },
    cancel(ctx) { clear(ctx) },
    key(e, ctx) {
      if (e.key === 'Enter' && open) { open = false; ctx.requestOverlay(); return true }
      if (e.key === 'Backspace' && open) {
        const sp = path[path.length - 1]!
        sp.points.pop()
        if (!sp.points.length) { path.pop(); open = false }
        ctx.requestOverlay()
        return true
      }
      return false
    },
    drawOverlay(g, ctx) {
      if (!path.length) return
      g.lineWidth = 1.5; g.strokeStyle = '#3b8cff'
      pathToScreen(g, ctx, path)
      g.stroke()
      const sp = open ? path[path.length - 1] : undefined
      if (sp && hover && !dragging) { // vista del próximo segmento
        const last = sp.points[sp.points.length - 1]!
        g.setLineDash([3, 3]); g.beginPath()
        g.moveTo(...ctx.view.toScreen(last.x, last.y)); g.lineTo(...ctx.view.toScreen(...hover)); g.stroke(); g.setLineDash([])
      }
      for (const s of path) for (const p of s.points) {
        const [x, y] = ctx.view.toScreen(p.x, p.y)
        if (p.inX !== p.x || p.inY !== p.y || p.outX !== p.x || p.outY !== p.y) {
          const [ix, iy] = ctx.view.toScreen(p.inX, p.inY), [ox, oy] = ctx.view.toScreen(p.outX, p.outY)
          g.strokeStyle = '#3b8cff'; g.beginPath(); g.moveTo(ix, iy); g.lineTo(ox, oy); g.stroke()
          g.fillStyle = '#3b8cff'; g.fillRect(ix - 2, iy - 2, 4, 4); g.fillRect(ox - 2, oy - 2, 4, 4)
        }
        g.fillStyle = '#fff'; g.strokeStyle = '#3b8cff'; g.fillRect(x - 3, y - 3, 6, 6); g.strokeRect(x - 3.5, y - 3.5, 7, 7)
      }
    },
  }
})()

/** Formas: rectángulo y elipse como capas de forma vectorial (Mayús = proporción 1:1). */
function makeShapeTool(id: string, label: string, icon: string, ellipse: boolean): Tool {
  let start: [number, number] | null = null
  let end: [number, number] = [0, 0]
  return {
    id, label, shortcut: 'u', icon, cursor: 'crosshair', snaps: true,
    options: [
      { key: 'stroke', label: 'Trazo con color de fondo', type: 'checkbox' },
      { key: 'strokeWidth', label: 'Grosor', type: 'range', min: 0, max: 100, unit: 'px' },
    ],
    defaults: { stroke: false, strokeWidth: 4 },
    pointerDown(e) { start = [e.x, e.y]; end = start },
    pointerMove(e, ctx) {
      if (!start || !e.pressed) return
      end = [e.x, e.y]
      if (e.shift) { const s = Math.max(Math.abs(end[0] - start[0]), Math.abs(end[1] - start[1])); end = [start[0] + Math.sign(end[0] - start[0] || 1) * s, start[1] + Math.sign(end[1] - start[1] || 1) * s] }
      ctx.requestOverlay()
    },
    pointerUp(_e, ctx) {
      const s = start
      start = null
      ctx.requestOverlay()
      if (!s || Math.abs(end[0] - s[0]) < 1 || Math.abs(end[1] - s[1]) < 1) return
      const path = ellipse ? ellipsePath(s[0], s[1], end[0], end[1]) : rectPath(Math.round(s[0]), Math.round(s[1]), Math.round(end[0]), Math.round(end[1]))
      const spec: ShapeSpec = { path, fill: [...ctx.fg], stroke: ctx.options.stroke ? [...ctx.bg] : null, strokeWidth: Number(ctx.options.strokeWidth) }
      const l = newRasterLayer(label, rasterizeShape(spec))
      l.shape = spec
      addLayer(ctx.doc, l, undefined, 'Nueva forma')
    },
    cancel(ctx) { start = null; ctx.requestOverlay() },
    drawOverlay(g, ctx) {
      if (!start) return
      const path = ellipse ? ellipsePath(start[0], start[1], end[0], end[1]) : rectPath(start[0], start[1], end[0], end[1])
      g.lineWidth = 1; g.strokeStyle = '#3b8cff'
      pathToScreen(g, ctx, path)
      g.stroke()
    },
  }
}

export const rectangleTool = makeShapeTool('rectangle', 'Rectángulo', 'rect', false)
export const ellipseShapeTool = makeShapeTool('ellipse-shape', 'Elipse', 'circle', true)
