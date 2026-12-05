import { commitPixels } from '../core/commands'
import { Stroke } from '../core/paint'
import { editTarget, type Tool, type ToolContext, type ToolPointer } from './types'

interface Cfg { id: string; label: string; shortcut: string; icon: string; erase: boolean; aliased: boolean; history: string }

/** Pincel, lápiz y borrador comparten el motor de trazos de core/paint.ts. */
function makeBrushTool(cfg: Cfg): Tool {
  let stroke: Stroke | null = null
  let hover: { sx: number; sy: number; x: number; y: number } | null = null

  const opts = (ctx: ToolContext) => ({
    size: Number(ctx.options.size),
    hardness: cfg.aliased ? 1 : Number(ctx.options.hardness) / 100,
    opacity: Number(ctx.options.opacity) / 100,
    spacing: Number(ctx.options.spacing) / 100,
    flow: Number(ctx.options.flow) / 100,
    sizeJitter: Number(ctx.options.sizeJitter) / 100,
    opacityJitter: Number(ctx.options.opacityJitter) / 100,
    scatter: Number(ctx.options.scatter) / 100,
    roundness: Number(ctx.options.roundness) / 100,
    angle: Number(ctx.options.angle),
    seed: Math.floor(Math.random() * 2 ** 31),
    pressureSize: Boolean(ctx.options.pressureSize),
    pressureOpacity: Boolean(ctx.options.pressureOpacity),
    erase: cfg.erase,
    aliased: cfg.aliased,
    color: ctx.fg,
  })

  return {
    id: cfg.id, label: cfg.label, shortcut: cfg.shortcut, icon: cfg.icon, cursor: 'none',
    options: [
      { key: 'size', label: 'Tamaño', type: 'range', min: 1, max: 1000, unit: 'px' },
      ...(cfg.aliased ? [] : [{ key: 'hardness', label: 'Dureza', type: 'range' as const, min: 0, max: 100, unit: '%' }]),
      { key: 'opacity', label: 'Opacidad', type: 'range', min: 1, max: 100, unit: '%' },
      { key: 'flow', label: 'Flujo', type: 'range', min: 1, max: 100, unit: '%' },
      { key: 'spacing', label: 'Espaciado', type: 'range', min: 1, max: 300, unit: '%', panel: true },
      { key: 'sizeJitter', label: 'Variación de tamaño', type: 'range', min: 0, max: 100, unit: '%', panel: true },
      { key: 'opacityJitter', label: 'Variación de opacidad', type: 'range', min: 0, max: 100, unit: '%', panel: true },
      { key: 'scatter', label: 'Dispersión', type: 'range', min: 0, max: 200, unit: '%', panel: true },
      { key: 'roundness', label: 'Redondez', type: 'range', min: 5, max: 100, unit: '%', panel: true },
      { key: 'angle', label: 'Ángulo', type: 'range', min: -180, max: 180, unit: '°', panel: true },
      { key: 'pressureSize', label: 'Presión → tamaño', type: 'checkbox' },
      { key: 'pressureOpacity', label: 'Presión → opacidad', type: 'checkbox' },
    ],
    defaults: { size: cfg.aliased ? 4 : 30, hardness: cfg.erase ? 100 : 80, opacity: 100, flow: 100, spacing: cfg.aliased ? 10 : 15, sizeJitter: 0, opacityJitter: 0, scatter: 0, roundness: 100, angle: 0, pressureSize: true, pressureOpacity: false },

    pointerDown(e, ctx) {
      const t = editTarget(ctx)
      if (!t) return
      const o = opts(ctx)
      // En una máscara se pinta en gris: el borrador pinta con el color de fondo, como en Photoshop
      if (t.isMask && o.erase) { o.erase = false; o.color = ctx.bg }
      stroke = new Stroke(t.surface, o, ctx.doc.selection, ctx.doc.bounds)
      ctx.doc.emit({ tiles: stroke.addPoint(e.x, e.y, e.pressure) })
    },
    pointerMove(e: ToolPointer, ctx) {
      hover = { sx: e.sx, sy: e.sy, x: e.x, y: e.y }
      ctx.requestOverlay()
      if (!stroke || !e.pressed) return
      const dirty = stroke.addPoint(e.x, e.y, e.pressure)
      if (dirty.size) ctx.doc.emit({ tiles: dirty })
    },
    pointerUp(_e, ctx) {
      if (!stroke) return
      commitPixels(ctx.doc, cfg.history, stroke.rec)
      stroke = null
    },
    cancel(ctx) {
      if (!stroke) return
      // Deshacer en el lugar: aplicar y revertir el diff sin registrarlo
      const rec = stroke.rec
      stroke = null
      const tiles = new Set<number>()
      for (const [s, m] of rec.entries) for (const [k, before] of m) { s.setTile(k, before); tiles.add(k) }
      ctx.doc.emit({ tiles })
    },
    key(e, ctx) {
      if (e.key !== '[' && e.key !== ']') return false
      const s = Number(ctx.options.size)
      const step = s < 10 ? 1 : s < 100 ? 5 : 25
      ctx.options.size = Math.max(1, Math.min(1000, s + (e.key === ']' ? step : -step)))
      ctx.requestOverlay()
      return true
    },
    drawOverlay(g, ctx) {
      if (!hover) return
      const r = Math.max(1, (Number(ctx.options.size) / 2) * ctx.view.zoom)
      g.lineWidth = 1
      g.strokeStyle = 'rgba(0,0,0,.8)'
      g.beginPath(); g.arc(hover.sx, hover.sy, r + 0.5, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = 'rgba(255,255,255,.9)'
      g.beginPath(); g.arc(hover.sx, hover.sy, Math.max(0.5, r - 0.5), 0, Math.PI * 2); g.stroke()
      if (r < 4) { g.fillStyle = '#fff'; g.fillRect(hover.sx - 0.5, hover.sy - 3, 1, 6); g.fillRect(hover.sx - 3, hover.sy - 0.5, 6, 1) }
    },
  }
}

export const brushTool = makeBrushTool({ id: 'brush', label: 'Pincel', shortcut: 'b', icon: 'brush', erase: false, aliased: false, history: 'Pincel' })
export const pencilTool = makeBrushTool({ id: 'pencil', label: 'Lápiz', shortcut: 'b', icon: 'pencil', erase: false, aliased: true, history: 'Lápiz' })
export const eraserTool = makeBrushTool({ id: 'eraser', label: 'Borrador', shortcut: 'e', icon: 'eraser', erase: true, aliased: false, history: 'Borrador' })
