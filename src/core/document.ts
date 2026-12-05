import type { BlendMode } from './blend'
import { History } from './history'
import { TiledSurface } from './surface'

export interface RasterLayer {
  kind: 'raster'
  id: string
  name: string
  visible: boolean
  opacity: number // 0..1
  blendMode: BlendMode
  locked: boolean
  pixels: TiledSurface
}
export type Layer = RasterLayer

export interface DocChange {
  /** Claves de tile (grilla del documento) cuyo compuesto cambió. */
  tiles?: Iterable<number>
  /** Recomponer todo. */
  all?: boolean
  /** Cambió la lista o las propiedades de las capas (para la UI). */
  structure?: boolean
  selection?: boolean
  size?: boolean
  history?: boolean
}

let layerCounter = 1

export function newRasterLayer(name: string, pixels = new TiledSurface(4)): RasterLayer {
  return { kind: 'raster', id: 'L' + Date.now().toString(36) + (layerCounter++), name, visible: true, opacity: 1, blendMode: 'normal', locked: false, pixels }
}

export class PigmentoDocument {
  width: number
  height: number
  /** De abajo hacia arriba. */
  layers: Layer[] = []
  activeLayerId: string | null = null
  /** Máscara de 1 canal en coordenadas del documento; null = sin selección (todo editable). */
  selection: TiledSurface | null = null
  readonly history: History
  private listeners = new Set<(c: DocChange) => void>()

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.history = new History(this)
  }

  subscribe(fn: (c: DocChange) => void) {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
  emit(c: DocChange) { for (const fn of this.listeners) fn(c) }

  layerById(id: string | null) { return this.layers.find(l => l.id === id) }
  get activeLayer(): Layer | undefined { return this.layerById(this.activeLayerId) }
  indexOf(id: string) { return this.layers.findIndex(l => l.id === id) }

  get bounds() { return { x: 0, y: 0, w: this.width, h: this.height } }

  /** Bytes de píxeles en memoria (capas + selección), sin historial. */
  get pixelBytes() {
    return this.layers.reduce((n, l) => n + l.pixels.bytes, 0) + (this.selection?.bytes ?? 0)
  }
}
