// Importar y exportar PSD con ag-psd. Cada cosa que no se conserva igual queda en el informe: nunca se pierde
// nada en silencio. Detalle de lo soportado en COMPATIBILIDAD_PSD.md.

import { readPsd, writePsd, type Layer as PsdLayer, type Psd } from 'ag-psd'
import type { Adjustment, LevelsChannel } from '../core/adjust'
import { defaultAdjustment } from '../core/adjust'
import { BLEND_MODES, type BlendMode } from '../core/blend'
import { PigmentoDocument, newAdjustmentLayer, newGroup, newRasterLayer, type EffectSpec, type Layer } from '../core/document'
import { contentBounds } from '../core/selection'
import { TileRecorder, TiledSurface } from '../core/surface'

export interface PsdReport {
  /** Se conservó tal cual (editable). */
  kept: string[]
  /** Se conservó la imagen, pero dejó de ser editable (texto, forma, objeto inteligente…). */
  rasterized: string[]
  /** No se pudo conservar. */
  lost: string[]
}

const toOurMode = (m: string | undefined): BlendMode | null => {
  if (!m || m === 'pass through') return 'normal'
  const id = m.replace(/ (\w)/g, (_, c: string) => c.toUpperCase())
  return BLEND_MODES.some(b => b.id === id) ? (id as BlendMode) : null
}
const toPsdMode = (m: BlendMode) => m.replace(/[A-Z]/g, c => ' ' + c.toLowerCase()) as PsdLayer['blendMode']

type AnyColor = { r?: number; g?: number; b?: number; fr?: number; fg?: number; fb?: number } | undefined
const rgbOf = (c: AnyColor): [number, number, number] =>
  c?.r !== undefined ? [c.r, c.g ?? 0, c.b ?? 0] : c?.fr !== undefined ? [c.fr * 255, (c.fg ?? 0) * 255, (c.fb ?? 0) * 255] : [0, 0, 0]
const px = (v: { value?: number } | undefined, d = 0) => v?.value ?? d

/** Datos de píxel de ag-psd a RGBA de 8 bits (convierte 16 y 32 bits). */
function to8(data: ArrayLike<number>, bits: number): Uint8ClampedArray {
  if (data instanceof Uint8ClampedArray) return data
  if (bits === 8 || data instanceof Uint8Array) return Uint8ClampedArray.from(data as ArrayLike<number>)
  const out = new Uint8ClampedArray(data.length)
  const k = bits === 16 ? 255 / 65535 : 255
  for (let i = 0; i < data.length; i++) out[i] = data[i]! * k
  return out
}

export function importPsd(buf: ArrayBuffer): { doc: PigmentoDocument; report: PsdReport } {
  let psd: Psd
  try {
    psd = readPsd(buf, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true, skipCompositeImageData: true })
  } catch (e) {
    throw new Error('No se pudo leer el PSD: ' + (e as Error).message, { cause: e })
  }
  const report: PsdReport = { kept: [], rasterized: [], lost: [] }
  if (psd.width > 30000 || psd.height > 30000) throw new Error('El PSD supera 30 000 px de lado.')
  const bits = psd.bitsPerChannel ?? 8
  if (bits !== 8) report.lost.push(`Profundidad de ${bits} bits por canal: se convirtió a 8 bits.`)
  if (psd.colorMode !== undefined && psd.colorMode !== 3) report.lost.push(`Modo de color ${['mapa de bits', 'escala de grises', 'indexado', 'RGB', 'CMYK', '', '', 'multicanal', 'duotono', 'Lab'][psd.colorMode] ?? psd.colorMode}: se convirtió a RGB.`)
  const doc = new PigmentoDocument(psd.width, psd.height)

  const pixelsOf = (l: { left?: number; top?: number; imageData?: { width: number; height: number; data: ArrayLike<number> } }) => {
    const s = new TiledSurface(4)
    const im = l.imageData
    if (im && im.width && im.height) s.writeRect({ x: l.left ?? 0, y: l.top ?? 0, w: im.width, h: im.height }, to8(im.data, bits), new TileRecorder())
    return s
  }

  const convert = (pl: PsdLayer, path: string): Layer | null => {
    const name = pl.name ?? 'Capa'
    const where = path ? `${path} › ${name}` : name
    let layer: Layer
    if (pl.children) {
      const g = newGroup(name, pl.children.map(c => convert(c, where)).filter((c): c is Layer => !!c))
      g.passThrough = pl.blendMode === 'pass through' || !pl.blendMode
      g.expanded = pl.opened ?? true
      layer = g
    } else if (pl.adjustment) {
      const adj = mapAdjustment(pl.adjustment as unknown as Record<string, unknown>)
      if (!adj) { report.lost.push(`«${where}»: capa de ajuste «${pl.adjustment.type}» no soportada (se omitió).`); return null }
      layer = newAdjustmentLayer(name, adj)
      layer.mask = null
      report.kept.push(`«${where}»: ajuste ${pl.adjustment.type}`)
      if (pl.adjustment.type === 'hue/saturation' && (pl.adjustment.colorize || pl.adjustment.reds)) report.lost.push(`«${where}»: tono/saturación por rango de colores o «colorear» no se conserva (solo el general).`)
    } else {
      const r = newRasterLayer(name, pixelsOf(pl))
      if (pl.text) report.rasterized.push(`«${where}»: texto (queda la imagen, no el texto editable)`)
      else if (pl.placedLayer) report.rasterized.push(`«${where}»: objeto inteligente`)
      else if (pl.vectorMask || pl.vectorFill) report.rasterized.push(`«${where}»: forma vectorial`)
      layer = r
    }
    const mode = toOurMode(pl.blendMode)
    if (!mode) report.lost.push(`«${where}»: modo de fusión «${pl.blendMode}» no existe en Pigmento (queda en Normal).`)
    if (layer.kind !== 'group') layer.blendMode = mode ?? 'normal'
    else if (!layer.passThrough) layer.blendMode = mode ?? 'normal'
    layer.opacity = pl.opacity ?? 1
    layer.visible = !pl.hidden
    layer.clipped = !!pl.clipping
    if (pl.fillOpacity !== undefined && pl.fillOpacity < 1) report.lost.push(`«${where}»: opacidad de relleno ${Math.round(pl.fillOpacity * 100)} % no se conserva.`)
    if (pl.mask) {
      const m = pl.mask, fill = (m.defaultColor ?? 0) >= 128 ? 255 : 0
      const surf = new TiledSurface(1, fill)
      const im = m.imageData
      if (im && im.width && im.height) {
        const d = to8(im.data, bits), n = im.width * im.height
        const g = d.length === n ? d : Uint8ClampedArray.from({ length: n }, (_, i) => d[i * 4]!)
        surf.writeRect({ x: m.left ?? 0, y: m.top ?? 0, w: im.width, h: im.height }, g, new TileRecorder(), false)
      }
      layer.mask = surf
      layer.maskEnabled = !m.disabled
      if (m.userMaskFeather) report.lost.push(`«${where}»: calado de la máscara (${m.userMaskFeather} px) no se conserva.`)
    }
    if (pl.vectorMask && pl.children) report.lost.push(`«${where}»: máscara vectorial de grupo no se conserva.`)
    if (pl.effects && layer.kind === 'raster') layer.effects = mapEffects(pl.effects as unknown as Record<string, unknown>, where, report)
    else if (pl.effects) report.lost.push(`«${where}»: estilos de capa en grupos o ajustes no se conservan.`)
    return layer
  }

  doc.layers = (psd.children ?? []).map(c => convert(c, '')).filter((c): c is Layer => !!c)
  if (!doc.layers.length && psd.imageData) { // PSD sin capas: solo la imagen compuesta
    doc.layers = [newRasterLayer('Fondo', pixelsOf({ imageData: psd.imageData }))]
  }
  if (!doc.layers.length) doc.layers = [newRasterLayer('Capa 1')]
  doc.activeLayerId = doc.layers[doc.layers.length - 1]!.id
  const res = psd.imageResources as Record<string, unknown> | undefined
  if (res?.alphaChannelNames && (res.alphaChannelNames as unknown[]).length) report.lost.push('Canales alfa guardados: no se importan.')
  if (res?.pathSelectionState || (res as { paths?: unknown } | undefined)?.paths) report.lost.push('Trazados guardados en el documento: no se importan.')
  return { doc, report }
}

function mapAdjustment(a: Record<string, unknown>): Adjustment | null {
  switch (a.type) {
    case 'brightness/contrast': return { type: 'brightnessContrast', brightness: Number(a.brightness ?? 0), contrast: Number(a.contrast ?? 0) }
    case 'levels': {
      const ch = (a.channels as Record<string, number>[] | undefined) ?? []
      const lv = (c?: Record<string, number>): LevelsChannel => c ? { inBlack: c.shadowInput ?? 0, inWhite: c.highlightInput ?? 255, gamma: c.midtoneInput ?? 1, outBlack: c.shadowOutput ?? 0, outWhite: c.highlightOutput ?? 255 } : { inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255 }
      return { type: 'levels', rgb: lv(ch[0]), r: lv(ch[1]), g: lv(ch[2]), b: lv(ch[3]) }
    }
    case 'curves': {
      const ch = (a.channels as { input: number; output: number }[][] | undefined) ?? []
      const pts = (c?: { input: number; output: number }[]) => (c?.length ? c.map(p => [p.input, p.output] as [number, number]) : [[0, 0], [255, 255]] as [number, number][])
      return { type: 'curves', rgb: pts(ch[0]), r: pts(ch[1]), g: pts(ch[2]), b: pts(ch[3]) }
    }
    case 'hue/saturation': {
      const m = (a.master as { hue: number; saturation: number; lightness: number } | undefined) ?? { hue: 0, saturation: 0, lightness: 0 }
      return { type: 'hueSaturation', hue: m.hue, saturation: m.saturation, lightness: m.lightness }
    }
    case 'color balance': {
      const v = (x: unknown): [number, number, number] => { const o = (x as Record<string, number> | undefined) ?? {}; return [o.cyanRed ?? 0, o.magentaGreen ?? 0, o.yellowBlue ?? 0] }
      return { type: 'colorBalance', shadows: v(a.shadows), midtones: v(a.midtones), highlights: v(a.highlights), preserveLuminosity: a.preserveLuminosity !== false }
    }
  }
  return null
}

function mapEffects(e: Record<string, unknown>, where: string, report: PsdReport): EffectSpec | undefined {
  if (e.disabled) return undefined
  const out: EffectSpec = {}
  const ds = (e.dropShadow as Record<string, unknown>[] | undefined)?.[0]
  if (ds) out.dropShadow = {
    enabled: ds.enabled !== false, color: rgbOf(ds.color as AnyColor), opacity: Number(ds.opacity ?? 0.75), angle: Number(ds.angle ?? 120),
    distance: px(ds.distance as never, 5), size: px(ds.size as never, 5), spread: px(ds.choke as never, 0),
  }
  const og = e.outerGlow as Record<string, unknown> | undefined
  if (og) out.outerGlow = { enabled: og.enabled !== false, color: rgbOf(og.color as AnyColor), opacity: Number(og.opacity ?? 0.75), size: px(og.size as never, 5), spread: px(og.choke as never, 0) }
  const st = (e.stroke as Record<string, unknown>[] | undefined)?.[0]
  if (st) {
    out.stroke = { enabled: st.enabled !== false, color: rgbOf(st.color as AnyColor), opacity: Number(st.opacity ?? 1), size: px(st.size as never, 3), position: (st.position as 'outside') ?? 'outside' }
    if (st.fillType && st.fillType !== 'color') report.lost.push(`«${where}»: trazo con degradado o motivo (queda de color sólido).`)
  }
  const others = Object.keys(e).filter(k => !['dropShadow', 'outerGlow', 'stroke', 'disabled', 'scale'].includes(k) && e[k] !== undefined)
  if (others.length) report.lost.push(`«${where}»: estilos no soportados: ${others.join(', ')}.`)
  if (((e.dropShadow as unknown[] | undefined)?.length ?? 0) > 1 || ((e.stroke as unknown[] | undefined)?.length ?? 0) > 1) report.lost.push(`«${where}»: solo se conserva la primera sombra / el primer trazo.`)
  // Los efectos se componen en modo normal; multiplicar (sombra) y trama (resplandor) dan casi lo mismo con sus colores habituales
  for (const [k, v, ok] of [['sombra', ds, 'multiply'], ['resplandor', og, 'screen']] as const)
    if (v?.blendMode && v.blendMode !== 'normal' && v.blendMode !== ok) report.lost.push(`«${where}»: modo de fusión de la ${k} (${String(v.blendMode)}) se compone en normal.`)
  return out
}

/** Exporta a PSD. `composite` es la imagen compuesta (RGBA del documento) para miniaturas y visores. */
export function exportPsd(doc: PigmentoDocument, composite: Uint8ClampedArray): { data: ArrayBuffer; report: PsdReport } {
  const report: PsdReport = { kept: [], rasterized: [], lost: [] }
  const toPsd = (l: Layer, path: string): PsdLayer => {
    const where = path ? `${path} › ${l.name}` : l.name
    const out: PsdLayer = { name: l.name, opacity: l.opacity, hidden: !l.visible, clipping: l.clipped, blendMode: toPsdMode(l.blendMode) }
    if (l.mask) {
      const b = l.mask.tileBounds() ?? { x: 0, y: 0, w: 0, h: 0 }
      const g = l.mask.readRect(b), rgba = new Uint8ClampedArray(b.w * b.h * 4)
      for (let i = 0; i < g.length; i++) rgba.set([g[i]!, g[i]!, g[i]!, 255], i * 4)
      out.mask = { left: b.x, top: b.y, right: b.x + b.w, bottom: b.y + b.h, defaultColor: l.mask.fill, disabled: !l.maskEnabled, imageData: { width: b.w, height: b.h, data: rgba } }
    }
    if (l.kind === 'group') {
      out.children = l.children.map(c => toPsd(c, where))
      out.opened = l.expanded
      if (l.passThrough) out.blendMode = 'pass through'
      return out
    }
    if (l.kind === 'adjustment') {
      out.adjustment = unmapAdjustment(l.adjustment) as unknown as PsdLayer['adjustment']
      return out
    }
    const b = contentBounds(l.pixels) // recorte exacto al contenido
    if (b) {
      out.left = b.x; out.top = b.y
      out.imageData = { width: b.w, height: b.h, data: l.pixels.readRect(b) }
    }
    if (l.text) report.rasterized.push(`«${where}»: texto (se exporta como imagen)`)
    if (l.shape) report.rasterized.push(`«${where}»: forma vectorial (se exporta como imagen)`)
    if (l.effects) out.effects = unmapEffects(l.effects)
    return out
  }
  const psd: Psd = {
    width: doc.width, height: doc.height,
    children: doc.layers.map(l => toPsd(l, '')),
    imageData: { width: doc.width, height: doc.height, data: composite },
  }
  return { data: writePsd(psd, { noBackground: true }), report }
}

function unmapAdjustment(a: Adjustment): Record<string, unknown> {
  switch (a.type) {
    case 'brightnessContrast': return { type: 'brightness/contrast', brightness: a.brightness, contrast: a.contrast }
    case 'levels': {
      const c = (l: LevelsChannel) => ({ shadowInput: l.inBlack, highlightInput: l.inWhite, midtoneInput: l.gamma, shadowOutput: l.outBlack, highlightOutput: l.outWhite })
      return { type: 'levels', channels: [c(a.rgb), c(a.r), c(a.g), c(a.b)] }
    }
    case 'curves': return { type: 'curves', channels: [a.rgb, a.r, a.g, a.b].map(ch => ch.map(([input, output]) => ({ input, output }))) }
    case 'hueSaturation': return { type: 'hue/saturation', master: { hue: a.hue, saturation: a.saturation, lightness: a.lightness } }
    case 'colorBalance': {
      const v = (x: [number, number, number]) => ({ cyanRed: x[0], magentaGreen: x[1], yellowBlue: x[2] })
      return { type: 'color balance', shadows: v(a.shadows), midtones: v(a.midtones), highlights: v(a.highlights), preserveLuminosity: a.preserveLuminosity }
    }
  }
  return defaultAdjustment('brightnessContrast')
}

function unmapEffects(e: EffectSpec): PsdLayer['effects'] {
  const col = (c: [number, number, number]) => ({ r: c[0], g: c[1], b: c[2] })
  const u = (value: number) => ({ units: 'Pixels' as const, value })
  const out: Record<string, unknown> = {}
  if (e.dropShadow) out.dropShadow = [{ present: true, showInDialog: true, enabled: e.dropShadow.enabled, color: col(e.dropShadow.color), opacity: e.dropShadow.opacity, angle: e.dropShadow.angle, distance: u(e.dropShadow.distance), size: u(e.dropShadow.size), choke: u(e.dropShadow.spread), blendMode: 'normal', useGlobalLight: false }]
  if (e.outerGlow) out.outerGlow = { present: true, showInDialog: true, enabled: e.outerGlow.enabled, color: col(e.outerGlow.color), opacity: e.outerGlow.opacity, size: u(e.outerGlow.size), choke: u(e.outerGlow.spread), blendMode: 'normal' }
  if (e.stroke) out.stroke = [{ present: true, showInDialog: true, enabled: e.stroke.enabled, color: col(e.stroke.color), opacity: e.stroke.opacity, size: u(e.stroke.size), position: e.stroke.position, fillType: 'color', blendMode: 'normal' }]
  return out as PsdLayer['effects']
}
