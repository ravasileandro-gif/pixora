// Caché de estilos de capa: recalcula en el worker cuando cambian los píxeles, la máscara o los parámetros.
// Mientras se recalcula, el compositor sigue usando el resultado anterior (el estilo «llega» un instante después).

import type { PigmentoDocument, RasterLayer } from '../core/document'
import { TileRecorder, TiledSurface, intersect } from '../core/surface'
import { effectsMargin } from '../filters/effects'
import type { FilterWorker } from './filter-worker'

export interface FxSurfaces { below: TiledSurface | null; above: TiledSurface | null }
interface Entry extends FxSurfaces { sig: string; computing: string | null }

const sig = (s: TiledSurface | null) => {
  if (!s) return '-'
  let max = 0
  for (const t of s.tiles.values()) max = Math.max(max, t.version)
  return `${s.id}:${s.tiles.size}:${max}`
}
const enabled = (l: RasterLayer) => !!l.effects && !!(l.effects.dropShadow?.enabled || l.effects.outerGlow?.enabled || l.effects.stroke?.enabled)

export class FxCache {
  private map = new WeakMap<RasterLayer, Entry>()
  private timer = 0
  private readonly worker: FilterWorker
  private readonly emit: (doc: PigmentoDocument, keys: Set<number>) => void
  constructor(worker: FilterWorker, emit: (doc: PigmentoDocument, keys: Set<number>) => void) {
    this.worker = worker
    this.emit = emit
  }

  /** Superficies de efectos de la capa (o null si no tiene). */
  get = (l: RasterLayer): FxSurfaces | null => (enabled(l) ? this.map.get(l) ?? null : null)

  private signature(l: RasterLayer) { return `${sig(l.pixels)}|${l.maskEnabled ? sig(l.mask) : '-'}|${JSON.stringify(l.effects)}` }

  /** Programa el recálculo de las capas cuyo estilo quedó viejo. */
  refresh(doc: PigmentoDocument, delay = 120) {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => { void this.run(doc) }, delay)
  }

  /** ¿Hay estilos por calcular o en cálculo? (lo usan los tests) */
  pending(doc: PigmentoDocument) {
    return doc.allLayers().some(l => l.kind === 'raster' && enabled(l) && (this.map.get(l)?.sig !== this.signature(l) || this.map.get(l)?.computing))
  }

  private async run(doc: PigmentoDocument) {
    for (const l of doc.allLayers()) {
      if (l.kind !== 'raster') continue
      const e = this.map.get(l)
      if (!enabled(l)) { // se apagaron los estilos: limpiar
        if (e && (e.below || e.above)) { this.map.delete(l); this.emit(doc, keys(e)) }
        continue
      }
      const s = this.signature(l)
      if (e?.sig === s || e?.computing === s) continue
      const entry: Entry = e ?? { sig: '', computing: null, below: null, above: null }
      entry.computing = s
      this.map.set(l, entry)
      const b = l.pixels.tileBounds()
      const m = effectsMargin(l.effects!)
      const r = b ? intersect({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m }, { x: -m, y: -m, w: doc.width + 2 * m, h: doc.height + 2 * m }) : null
      let below: TiledSurface | null = null, above: TiledSurface | null = null
      if (r && r.w > 0 && r.h > 0) {
        const px = l.pixels.readRect(r), alpha = new Uint8ClampedArray(r.w * r.h)
        const mask = l.mask && l.maskEnabled ? l.mask.readRect(r) : null
        for (let i = 0; i < alpha.length; i++) alpha[i] = mask ? (px[i * 4 + 3]! * mask[i]!) / 255 : px[i * 4 + 3]!
        try {
          const res = await this.worker.run({ kind: 'effects', img: { w: r.w, h: r.h, c: 1, data: alpha }, effects: l.effects! })
          below = new TiledSurface(4); below.writeRect(r, res.data, new TileRecorder())
          above = new TiledSurface(4); above.writeRect(r, res.img2!.data, new TileRecorder())
        } catch { entry.computing = null; continue }
      }
      if (entry.computing !== s) continue // llegó otro cambio mientras calculaba
      const old = keys(entry)
      entry.below = below; entry.above = above; entry.sig = s; entry.computing = null
      for (const k of keys(entry)) old.add(k)
      this.emit(doc, old)
    }
  }
}

function keys(e: FxSurfaces) {
  const k = new Set<number>()
  for (const s of [e.below, e.above]) if (s) for (const key of s.tiles.keys()) k.add(key)
  return k
}
