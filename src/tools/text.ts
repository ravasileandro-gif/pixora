import { addLayer, setText } from '../core/commands'
import { newRasterLayer, type RasterLayer, type TextSpec } from '../core/document'
import { TileRecorder, TiledSurface } from '../core/surface'
import type { Tool, ToolContext } from './types'

export const FONTS = ['sans-serif', 'serif', 'monospace', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Impact']

const cssFont = (s: TextSpec, size = s.size) => `${s.italic ? 'italic ' : ''}${s.bold ? 'bold ' : ''}${size}px ${JSON.stringify(s.font)}`
const lineHeight = (s: TextSpec) => Math.round(s.size * 1.25)

/** Rectángulo que ocupa el texto (para editar con clic encima). */
export function textBounds(s: TextSpec) {
  const g = new OffscreenCanvas(1, 1).getContext('2d')!
  g.font = cssFont(s)
  const lines = s.text.split('\n')
  const w = Math.ceil(Math.max(1, ...lines.map(l => g.measureText(l).width)))
  const x = s.align === 'left' ? s.x : s.align === 'center' ? s.x - w / 2 : s.x - w
  return { x: Math.floor(x), y: Math.floor(s.y), w: w + 2, h: lines.length * lineHeight(s) + Math.ceil(s.size * 0.3) }
}

/** Rasteriza el texto en una superficie nueva (con antialias del navegador). */
export function rasterizeText(s: TextSpec): TiledSurface {
  const b = textBounds(s), out = new TiledSurface(4)
  if (!s.text.trim()) return out
  const c = new OffscreenCanvas(b.w, b.h), g = c.getContext('2d')!
  g.font = cssFont(s)
  g.textBaseline = 'top'
  g.textAlign = s.align
  g.fillStyle = `rgb(${s.color.join(',')})`
  const ax = s.align === 'left' ? s.x - b.x : s.align === 'center' ? s.x - b.x : s.x - b.x
  s.text.split('\n').forEach((line, i) => g.fillText(line, ax, s.y - b.y + i * lineHeight(s)))
  out.writeRect(b, g.getImageData(0, 0, b.w, b.h).data, new TileRecorder())
  return out
}

/** Texto: clic crea una capa de texto (o edita la de texto activa si se clica encima). Ctrl+Enter o clic afuera confirma; Esc cancela. */
export const textTool: Tool = (() => {
  let editing: { spec: TextSpec; layer: RasterLayer | null; area: HTMLTextAreaElement } | null = null

  const specFrom = (ctx: ToolContext, x: number, y: number, text = ''): TextSpec => ({
    text, x: Math.round(x), y: Math.round(y), font: String(ctx.options.font), size: Number(ctx.options.size),
    bold: Boolean(ctx.options.bold), italic: Boolean(ctx.options.italic), align: ctx.options.align as TextSpec['align'], color: [...ctx.fg],
  })

  const place = (ctx: ToolContext) => {
    if (!editing) return
    const { spec, area } = editing, v = ctx.view, dpr = ctx.dpr
    const b = textBounds(spec)
    const [sx, sy] = v.toScreen(b.x, b.y)
    Object.assign(area.style, {
      left: sx / dpr + 'px', top: sy / dpr + 'px', font: cssFont(spec, (spec.size * v.zoom) / dpr),
      lineHeight: (lineHeight(spec) * v.zoom) / dpr + 'px', color: `rgb(${spec.color.join(',')})`, textAlign: spec.align,
      minWidth: Math.max(40, (b.w * v.zoom) / dpr) + 'px',
    })
    area.rows = Math.max(1, spec.text.split('\n').length)
  }

  const commit = (ctx: ToolContext) => {
    const e = editing
    if (!e) return
    editing = null
    e.area.remove()
    if (e.layer) e.layer.visible = true
    const spec = { ...e.spec, text: e.area.value }
    if (!spec.text.trim()) { // texto vacío: no crea nada (y si editaba, deja la capa como estaba)
      if (e.layer) ctx.doc.emit({ tiles: e.layer.pixels.tiles.keys() })
      return
    }
    const pixels = rasterizeText(spec)
    if (e.layer) setText(ctx.doc, e.layer.id, spec, pixels)
    else {
      const l = newRasterLayer(spec.text.split('\n')[0]!.slice(0, 30), pixels)
      l.text = spec
      addLayer(ctx.doc, l, undefined, 'Texto')
    }
  }

  const cancel = (ctx: ToolContext) => {
    const e = editing
    if (!e) return
    editing = null
    e.area.remove()
    if (e.layer) { e.layer.visible = true; ctx.doc.emit({ tiles: e.layer.pixels.tiles.keys() }) }
  }

  return {
    id: 'text', label: 'Texto', shortcut: 't', icon: 'text', cursor: 'text', snaps: true,
    options: [
      { key: 'font', label: 'Fuente', type: 'select', choices: FONTS.map(f => ({ value: f, label: f })) },
      { key: 'size', label: 'Tamaño', type: 'range', min: 4, max: 800, unit: 'px' },
      { key: 'bold', label: 'Negrita', type: 'checkbox' },
      { key: 'italic', label: 'Cursiva', type: 'checkbox' },
      { key: 'align', label: 'Alinear', type: 'select', choices: [{ value: 'left', label: 'Izquierda' }, { value: 'center', label: 'Centro' }, { value: 'right', label: 'Derecha' }] },
    ],
    defaults: { font: 'sans-serif', size: 48, bold: false, italic: false, align: 'left' },
    pointerDown(e, ctx) {
      if (editing) { commit(ctx); return }
      if (!ctx.host) return
      const active = ctx.doc.activeLayer
      let layer: RasterLayer | null = null
      let spec: TextSpec
      if (active?.kind === 'raster' && active.text) {
        const b = textBounds(active.text)
        if (e.x >= b.x && e.y >= b.y && e.x <= b.x + b.w && e.y <= b.y + b.h) { layer = active; spec = { ...active.text } }
      }
      spec ??= specFrom(ctx, e.x, e.y)
      const area = document.createElement('textarea')
      area.value = spec.text
      area.setAttribute('aria-label', 'Texto')
      area.spellcheck = false
      Object.assign(area.style, { position: 'absolute', background: 'rgba(255,255,255,.08)', outline: '1px dashed #e0533d', border: '0', padding: '0', margin: '0', resize: 'none', overflow: 'hidden', whiteSpace: 'pre', zIndex: '5' })
      area.addEventListener('input', () => { if (editing) { editing.spec.text = area.value; place(ctx) } })
      area.addEventListener('keydown', ev => {
        ev.stopPropagation() // que los atajos no actúen mientras se escribe
        if (ev.key === 'Escape') cancel(ctx)
        if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) commit(ctx)
      })
      area.addEventListener('pointerdown', ev => ev.stopPropagation())
      ctx.host.append(area)
      editing = { spec, layer, area }
      if (layer) { layer.visible = false; ctx.doc.emit({ tiles: layer.pixels.tiles.keys() }) } // se ve el textarea, no la capa
      place(ctx)
      setTimeout(() => area.focus())
    },
    pointerMove() {},
    pointerUp() {},
    cancel(ctx) { commit(ctx) },
  }
})()
