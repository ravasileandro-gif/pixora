import { replaceSurfaces } from '../core/commands'
import type { RasterLayer } from '../core/document'
import { cutMask, maskedCopy, overSurface } from '../core/ops'
import { contentBounds } from '../core/selection'
import { TileRecorder, TiledSurface } from '../core/surface'
import { apply3, quadBounds, rectQuad, rectToQuad, type Pt, type Quad, type Rect } from '../core/transform'
import type { Tool, ToolContext, ToolPointer } from './types'

type Mode = 'scale' | 'skew' | 'distort' | 'perspective'
interface State {
  layer: RasterLayer
  original: TiledSurface
  /** Lo que queda fijo debajo mientras se transforma (la capa sin lo transformado). */
  base: TiledSurface
  src: Rect
  data: Uint8ClampedArray
  bitmap: ImageBitmap | null
  quad: Quad
  selBefore: TiledSurface | null
}

let st: State | null = null
let drag: { kind: 'move' | 'rotate' | 'corner' | 'edge'; i: number; start: Pt; quad: Quad } | null = null
let busy = false

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const center = (q: Quad): Pt => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4]
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
const scale = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k]
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1]
const norm = (a: Pt): Pt => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l] }

function inside(q: Quad, p: Pt) {
  let s = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i]!, b = q[(i + 1) % 4]!
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    if (c !== 0) { if (s && Math.sign(c) !== s) return false; s = Math.sign(c) }
  }
  return true
}

/** Empieza a transformar la capa activa (o lo seleccionado). Devuelve false si no se puede. */
export async function beginTransform(ctx: ToolContext): Promise<boolean> {
  if (st) return true
  const layer = ctx.doc.activeLayer
  if (!layer || layer.kind !== 'raster') { ctx.status('Seleccioná una capa de píxeles para transformar.'); return false }
  if (layer.locked) { ctx.status('La capa está bloqueada.'); return false }
  if (layer.text) { ctx.status('Las capas de texto se transforman después de rasterizarlas.'); return false }
  const sel = ctx.doc.selection
  const piece = sel ? maskedCopy(layer.pixels, sel) : layer.pixels
  const src = contentBounds(piece)
  if (!src) { ctx.status('No hay píxeles para transformar.'); return false }
  const data = piece.readRect(src)
  const base = sel ? cutMask(layer.pixels, sel) : new TiledSurface(4)
  // Vista previa: imagen reducida (máx. 2048 px) para la malla
  const k = Math.min(1, 2048 / Math.max(src.w, src.h))
  let bitmap: ImageBitmap | null
  try {
    bitmap = await createImageBitmap(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, src.w, src.h), { resizeWidth: Math.max(1, Math.round(src.w * k)), resizeHeight: Math.max(1, Math.round(src.h * k)), premultiplyAlpha: 'premultiply' })
  } catch { bitmap = null }
  st = { layer, original: layer.pixels, base, src, data, bitmap, quad: rectQuad(src), selBefore: sel }
  layer.pixels = base
  ctx.doc.emit({ tiles: new Set([...st.original.tiles.keys()]) })
  ctx.status('Transformar: arrastrá las manijas (Mayús = proporción). Enter aplica, Esc cancela.')
  ctx.requestOverlay()
  return true
}

function restore(ctx: ToolContext) {
  if (!st) return
  st.layer.pixels = st.original
  ctx.doc.emit({ tiles: new Set([...st.original.tiles.keys(), ...st.base.tiles.keys()]) })
  st.bitmap?.close()
  st = null
  drag = null
  ctx.requestOverlay()
}

export async function applyTransform(ctx: ToolContext) {
  if (!st || busy) return
  const s = st
  const untouched = s.quad.every((p, i) => p[0] === rectQuad(s.src)[i]![0] && p[1] === rectQuad(s.src)[i]![1])
  if (untouched) { restore(ctx); return }
  busy = true
  ctx.status('Aplicando transformación…')
  try {
    const out = await ctx.worker.run({ kind: 'warp', img: { w: s.src.w, h: s.src.h, c: 4, data: s.data.slice() }, src: s.src, quad: s.quad })
    const piece = new TiledSurface(4)
    piece.writeRect(out.rect!, out.data, new TileRecorder())
    const after = overSurface(s.base, piece)
    s.layer.pixels = after
    // La selección acompaña a lo transformado
    let selAfter = s.selBefore
    if (s.selBefore) {
      const m = s.selBefore.readRect(s.src)
      const w = await ctx.worker.run({ kind: 'warp', img: { w: s.src.w, h: s.src.h, c: 1, data: m }, src: s.src, quad: s.quad })
      selAfter = new TiledSurface(1)
      selAfter.writeRect(w.rect!, w.data, new TileRecorder())
      ctx.doc.selection = selAfter
    }
    replaceSurfaces(ctx.doc, 'Transformación libre', [{ layer: s.layer, field: 'pixels', before: s.original, after }],
      s.selBefore ? { before: s.selBefore, after: selAfter } : undefined, undefined, true)
    s.bitmap?.close()
    st = null
    drag = null
    ctx.status('')
    ctx.requestOverlay()
  } catch (e) {
    ctx.status('No se pudo transformar: ' + (e as Error).message)
  } finally { busy = false }
}

const HANDLE = 6

export const transformTool: Tool = {
  id: 'transform', label: 'Transformación libre', shortcut: '', icon: 'transform', cursor: 'default',
  options: [
    { key: 'mode', label: 'Modo', type: 'select', choices: [{ value: 'scale', label: 'Escalar / rotar' }, { value: 'skew', label: 'Sesgar' }, { value: 'distort', label: 'Distorsionar' }, { value: 'perspective', label: 'Perspectiva' }] },
    { key: 'apply', label: 'Aplicar', type: 'action', run: ctx => { void applyTransform(ctx) }, enabled: () => !!st },
    { key: 'cancelar', label: 'Cancelar', type: 'action', run: ctx => restore(ctx), enabled: () => !!st },
  ],
  defaults: { mode: 'scale' },
  pointerDown(e, ctx) {
    if (!st) { void beginTransform(ctx); return }
    const v = ctx.view, q = st.quad
    const scr = q.map(p => v.toScreen(p[0], p[1])) as Quad
    const near = (p: Pt) => Math.hypot(p[0] - e.sx, p[1] - e.sy) <= HANDLE * 1.6 * ctx.dpr
    const ci = scr.findIndex(near)
    const ei = [0, 1, 2, 3].findIndex(i => near(mid(scr[i]!, scr[(i + 1) % 4]!)))
    const start: Pt = [e.x, e.y]
    if (ci >= 0) drag = { kind: 'corner', i: ci, start, quad: q }
    else if (ei >= 0) drag = { kind: 'edge', i: ei, start, quad: q }
    else if (inside(q, start)) drag = { kind: 'move', i: 0, start, quad: q }
    else drag = { kind: 'rotate', i: 0, start, quad: q }
  },
  pointerMove(e: ToolPointer, ctx) {
    if (!st || !drag || !e.pressed) return
    const q0 = drag.quad, d = sub([e.x, e.y], drag.start)
    const mode = (e.ctrl ? (drag.kind === 'edge' ? 'skew' : 'distort') : ctx.options.mode) as Mode
    let q: Quad = q0.map(p => [...p] as Pt) as Quad
    if (drag.kind === 'move') q = q0.map(p => add(p, d)) as Quad
    else if (drag.kind === 'rotate') {
      const c = center(q0)
      let a = Math.atan2(e.y - c[1], e.x - c[0]) - Math.atan2(drag.start[1] - c[1], drag.start[0] - c[0])
      if (e.shift) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12)
      const cs = Math.cos(a), sn = Math.sin(a)
      q = q0.map(p => { const r = sub(p, c); return [c[0] + r[0] * cs - r[1] * sn, c[1] + r[0] * sn + r[1] * cs] }) as Quad
    } else if (drag.kind === 'corner') {
      const i = drag.i
      if (mode === 'distort') q[i] = add(q0[i]!, d)
      else if (mode === 'perspective') {
        // La esquina se mueve sobre su borde horizontal y la del mismo borde, en espejo
        const pair = i ^ 1, u = norm(sub(q0[i ^ 1]!, q0[i]!)), t = dot(d, u)
        q[i] = add(q0[i]!, scale(u, t)); q[pair] = sub(q0[pair]!, scale(u, t))
      } else if (mode === 'skew') q[i] = add(q0[i]!, d)
      else { // escalar desde la esquina opuesta, en los ejes del cuadrilátero
        const o = q0[(i + 2) % 4]!, u = norm(sub(q0[1]!, q0[0]!)), w = norm(sub(q0[3]!, q0[0]!))
        const cur = sub(add(q0[i]!, d), o), w0 = sub(q0[i]!, o)
        let su = dot(cur, u) / (dot(w0, u) || 1), sv = dot(cur, w) / (dot(w0, w) || 1)
        if (e.shift) { const k = Math.max(Math.abs(su), Math.abs(sv)); su = Math.sign(su || 1) * k; sv = Math.sign(sv || 1) * k }
        q = q0.map(p => { const r = sub(p, o); return add(o, add(scale(u, dot(r, u) * su), scale(w, dot(r, w) * sv))) }) as Quad
      }
    } else { // borde
      const i = drag.i, j = (i + 1) % 4
      if (mode === 'skew' || mode === 'distort') {
        const along = norm(sub(q0[j]!, q0[i]!)), t = dot(d, along)
        q[i] = add(q0[i]!, scale(along, t)); q[j] = add(q0[j]!, scale(along, t))
      } else { // escalar en un eje: el borde opuesto queda fijo
        const k = (i + 2) % 4, l = (i + 3) % 4
        const n = norm(sub(mid(q0[i]!, q0[j]!), mid(q0[k]!, q0[l]!))), t = dot(d, n)
        q[i] = add(q0[i]!, scale(n, t)); q[j] = add(q0[j]!, scale(n, t))
      }
    }
    st.quad = q
    const b = quadBounds(q)
    ctx.status(`${b.w} × ${b.h} px`)
    ctx.requestOverlay()
  },
  pointerUp() { drag = null },
  cancel(ctx) { restore(ctx) },
  key(e, ctx) {
    if (e.key === 'Enter' && st) { void applyTransform(ctx); return true }
    return false
  },
  drawOverlay(g, ctx) {
    if (!st) return
    const v = ctx.view, s = st
    const H = rectToQuad(s.src, s.quad)
    if (s.bitmap) { // malla de triángulos: cada uno con su afín aproximando la homografía
      const N = 8, bw = s.bitmap.width, bh = s.bitmap.height
      const P = (u: number, w: number): Pt => { const [x, y] = apply3(H, s.src.x + u * s.src.w, s.src.y + w * s.src.h); return v.toScreen(x, y) }
      const tri = (a: [number, number], b: [number, number], c: [number, number]) => {
        const [x0, y0] = P(...a), [x1, y1] = P(...b), [x2, y2] = P(...c)
        const u0 = a[0] * bw, v0 = a[1] * bh, u1 = b[0] * bw, v1 = b[1] * bh, u2 = c[0] * bw, v2 = c[1] * bh
        const den = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)
        if (Math.abs(den) < 1e-9) return
        const m11 = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / den, m12 = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / den
        const m21 = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / den, m22 = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / den
        g.save()
        g.beginPath()
        // agrandar el triángulo medio píxel para que no queden costuras
        const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, grow = (x: number, y: number): Pt => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x + (dx / l) * 0.7, y + (dy / l) * 0.7] }
        g.moveTo(...grow(x0, y0)); g.lineTo(...grow(x1, y1)); g.lineTo(...grow(x2, y2)); g.closePath()
        g.clip()
        g.setTransform(m11, m21, m12, m22, x0 - m11 * u0 - m12 * v0, y0 - m21 * u0 - m22 * v0)
        g.drawImage(s.bitmap!, 0, 0)
        g.restore()
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const a: [number, number] = [x / N, y / N], b: [number, number] = [(x + 1) / N, y / N], c: [number, number] = [(x + 1) / N, (y + 1) / N], d: [number, number] = [x / N, (y + 1) / N]
        tri(a, b, c); tri(a, c, d)
      }
    }
    const scr = s.quad.map(p => v.toScreen(p[0], p[1]))
    g.strokeStyle = '#e0533d'; g.lineWidth = 1
    g.beginPath(); scr.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.stroke()
    const hs = HANDLE * ctx.dpr
    for (const p of [...scr, ...scr.map((p, i) => mid(p as Pt, scr[(i + 1) % 4] as Pt))]) {
      g.fillStyle = '#fff'; g.fillRect(p[0] - hs / 2, p[1] - hs / 2, hs, hs)
      g.strokeStyle = '#000'; g.strokeRect(p[0] - hs / 2 + 0.5, p[1] - hs / 2 + 0.5, hs - 1, hs - 1)
    }
  },
}

export const transformActive = () => !!st
