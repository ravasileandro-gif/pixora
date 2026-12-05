import { commitPixels, revertPixels } from '../core/commands'
import { RetouchStroke, healRegion, type RetouchKind, type Snapshot } from '../core/retouch'
import { contentBounds } from '../core/selection'
import { TileRecorder, intersect } from '../core/surface'
import { editTarget, type Tool, type ToolContext, type ToolOption } from './types'

interface Cfg { id: string; label: string; shortcut: string; icon: string; kind: RetouchKind; history: string; extra?: ToolOption[]; defaults?: Record<string, number | boolean | string> }

const SIZE_OPTS: ToolOption[] = [
  { key: 'size', label: 'Tamaño', type: 'range', min: 1, max: 500, unit: 'px' },
  { key: 'hardness', label: 'Dureza', type: 'range', min: 0, max: 100, unit: '%' },
  { key: 'strength', label: 'Intensidad', type: 'range', min: 1, max: 100, unit: '%' },
]

function snapshot(ctx: ToolContext): Snapshot {
  const d = ctx.doc, l = d.activeLayer
  const data = ctx.options.sample === 'all' || l?.kind !== 'raster' ? ctx.readCompositeAll() : l.pixels.readRect(d.bounds)
  return { w: d.width, h: d.height, data }
}

function makeRetouchTool(cfg: Cfg): Tool {
  let stroke: RetouchStroke | null = null
  let hover: [number, number] | null = null
  // Clonar/corregir: punto de origen (Alt+clic) y desplazamiento alineado
  let srcPoint: [number, number] | null = null
  let offset: [number, number] | null = null
  const usesSource = cfg.kind === 'clone' || cfg.kind === 'heal'

  return {
    id: cfg.id, label: cfg.label, shortcut: cfg.shortcut, icon: cfg.icon, cursor: 'none',
    options: [...SIZE_OPTS, ...(cfg.extra ?? [])],
    defaults: { size: 40, hardness: 50, strength: usesSource ? 100 : 50, ...cfg.defaults },
    pointerDown(e, ctx) {
      if (usesSource && e.alt) { srcPoint = [Math.round(e.x), Math.round(e.y)]; offset = null; ctx.status('Origen definido. Pintá para clonar.'); return }
      const t = editTarget(ctx)
      if (!t) return
      if (t.isMask) { ctx.status('Las herramientas de retoque trabajan sobre los píxeles de la capa.'); return }
      if (usesSource && !srcPoint) { ctx.status('Alt+clic para definir el origen.'); return }
      if (usesSource && (!offset || !ctx.options.aligned)) offset = [srcPoint![0] - Math.round(e.x), srcPoint![1] - Math.round(e.y)]
      stroke = new RetouchStroke(t.surface, {
        kind: cfg.kind, size: Number(ctx.options.size), hardness: Number(ctx.options.hardness) / 100, strength: Number(ctx.options.strength) / 100,
        offset: offset ?? undefined, range: ctx.options.range as 'midtones', sponge: ctx.options.sponge as 'saturate',
      }, ctx.doc.selection, ctx.doc.bounds, usesSource ? snapshot(ctx) : null)
      ctx.doc.emit({ tiles: stroke.addPoint(e.x, e.y, e.pressure) })
    },
    pointerMove(e, ctx) {
      hover = [e.x, e.y]
      ctx.requestOverlay()
      if (!stroke || !e.pressed) return
      const d = stroke.addPoint(e.x, e.y, e.pressure)
      if (d.size) ctx.doc.emit({ tiles: d })
    },
    pointerUp(_e, ctx) {
      if (!stroke) return
      commitPixels(ctx.doc, cfg.history, stroke.rec)
      stroke = null
    },
    cancel(ctx) { if (stroke) { revertPixels(ctx.doc, stroke.rec); stroke = null } },
    key(e, ctx) {
      if (e.key !== '[' && e.key !== ']') return false
      ctx.options.size = Math.max(1, Math.min(500, Number(ctx.options.size) + (e.key === ']' ? 5 : -5)))
      ctx.requestOverlay()
      return true
    },
    drawOverlay(g, ctx) {
      if (!hover) return
      const [sx, sy] = ctx.view.toScreen(...hover), r = (Number(ctx.options.size) / 2) * ctx.view.zoom
      g.strokeStyle = '#000'; g.beginPath(); g.arc(sx, sy, r + 0.5, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = '#fff'; g.beginPath(); g.arc(sx, sy, Math.max(0.5, r - 0.5), 0, Math.PI * 2); g.stroke()
      const src = offset && stroke ? [hover[0] + offset[0], hover[1] + offset[1]] : srcPoint
      if (usesSource && src) { // cruz en el origen
        const [ox, oy] = ctx.view.toScreen(src[0]!, src[1]!)
        g.strokeStyle = '#e0533d'; g.beginPath(); g.moveTo(ox - 7, oy); g.lineTo(ox + 7, oy); g.moveTo(ox, oy - 7); g.lineTo(ox, oy + 7); g.stroke()
      }
    },
  }
}

const sample: ToolOption = { key: 'sample', label: 'Muestra', type: 'select', choices: [{ value: 'layer', label: 'Capa actual' }, { value: 'all', label: 'Todas las capas' }] }
const aligned: ToolOption = { key: 'aligned', label: 'Alineado', type: 'checkbox' }

export const cloneTool = makeRetouchTool({ id: 'clone', label: 'Tampón de clonar', shortcut: 's', icon: 'stamp', kind: 'clone', history: 'Tampón de clonar', extra: [aligned, sample], defaults: { aligned: true, sample: 'layer' } })
export const healTool = makeRetouchTool({ id: 'heal', label: 'Pincel corrector', shortcut: 'j', icon: 'heal', kind: 'heal', history: 'Pincel corrector', extra: [aligned, sample], defaults: { aligned: true, sample: 'layer' } })
export const blurTool = makeRetouchTool({ id: 'blur-tool', label: 'Desenfocar', shortcut: 'r', icon: 'drop', kind: 'blur', history: 'Desenfocar' })
export const sharpenTool = makeRetouchTool({ id: 'sharpen-tool', label: 'Enfocar', shortcut: 'r', icon: 'triangle', kind: 'sharpen', history: 'Enfocar' })
export const smudgeTool = makeRetouchTool({ id: 'smudge', label: 'Dedo', shortcut: 'r', icon: 'finger', kind: 'smudge', history: 'Dedo' })
const range: ToolOption = { key: 'range', label: 'Rango', type: 'select', choices: [{ value: 'shadows', label: 'Sombras' }, { value: 'midtones', label: 'Medios tonos' }, { value: 'highlights', label: 'Iluminaciones' }] }
export const dodgeTool = makeRetouchTool({ id: 'dodge', label: 'Sobreexponer', shortcut: 'o', icon: 'dodge', kind: 'dodge', history: 'Sobreexponer', extra: [range], defaults: { range: 'midtones' } })
export const burnTool = makeRetouchTool({ id: 'burn', label: 'Subexponer', shortcut: 'o', icon: 'burn', kind: 'burn', history: 'Subexponer', extra: [range], defaults: { range: 'midtones' } })
export const spongeTool = makeRetouchTool({
  id: 'sponge', label: 'Esponja', shortcut: 'o', icon: 'sponge', kind: 'sponge', history: 'Esponja',
  extra: [{ key: 'sponge', label: 'Modo', type: 'select', choices: [{ value: 'desaturate', label: 'Desaturar' }, { value: 'saturate', label: 'Saturar' }] }], defaults: { sponge: 'desaturate' },
})

/** Parche: con una selección hecha, arrastrar desde adentro hacia la zona que se quiere usar como origen. */
export const patchTool: Tool = (() => {
  let start: [number, number] | null = null
  let d: [number, number] = [0, 0]
  let busy = false
  return {
    id: 'patch', label: 'Parche', shortcut: 'j', icon: 'patch', cursor: 'default',
    options: [],
    defaults: {},
    pointerDown(e, ctx) {
      if (busy) return
      if (!ctx.doc.selection) { ctx.status('Primero seleccioná la zona a reparar (con cualquier herramienta de selección).'); return }
      if (!editTarget(ctx)) return
      start = [e.x, e.y]; d = [0, 0]
    },
    pointerMove(e, ctx) {
      if (!start || !e.pressed) return
      d = [Math.round(e.x - start[0]), Math.round(e.y - start[1])]
      ctx.requestOverlay()
    },
    async pointerUp(_e, ctx) {
      const s = start
      start = null
      ctx.requestOverlay()
      if (!s || (!d[0] && !d[1])) return
      const t = editTarget(ctx), sel = ctx.doc.selection
      if (!t || !sel || t.isMask) return
      const b = contentBounds(sel)
      if (!b) return
      // Margen alrededor de la selección: el borde conocido guía la corrección
      const r = intersect(ctx.doc.bounds, { x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 })
      busy = true
      ctx.status('Aplicando parche…')
      try {
        const dest = t.surface.readRect(r), src = t.surface.readRect({ x: r.x + d[0], y: r.y + d[1], w: r.w, h: r.h })
        const out = healRegion(dest, src, sel.readRect(r), r.w, r.h)
        const rec = new TileRecorder()
        t.surface.writeRect(r, out, rec, false)
        ctx.doc.emit({ tiles: [...(rec.entries.get(t.surface)?.keys() ?? [])] })
        commitPixels(ctx.doc, 'Parche', rec)
        ctx.status('')
      } finally { busy = false }
    },
    cancel(ctx) { start = null; ctx.requestOverlay() },
    drawOverlay(g, ctx) {
      if (!start || !ctx.doc.selection) return
      const b = contentBounds(ctx.doc.selection)
      if (!b) return
      const [x0, y0] = ctx.view.toScreen(b.x + d[0], b.y + d[1]), [x1, y1] = ctx.view.toScreen(b.x + b.w + d[0], b.y + b.h + d[1])
      g.setLineDash([4, 4]); g.strokeStyle = '#e0533d'; g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0); g.setLineDash([])
    },
  }
})()
