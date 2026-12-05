import type { Adjustment } from './adjust'
import type { BlendMode } from './blend'
import { History } from './history'
import type { PathData } from './path'
import { TiledSurface } from './surface'

export interface TextSpec {
  text: string
  x: number
  y: number
  font: string      // familia
  size: number      // px
  bold: boolean
  italic: boolean
  align: 'left' | 'center' | 'right'
  color: [number, number, number]
}

/** Capa de forma vectorial: el trazado y su estilo; los píxeles se rasterizan desde acá. */
export interface ShapeSpec {
  path: PathData
  fill: [number, number, number] | null
  stroke: [number, number, number] | null
  strokeWidth: number
}

export interface EffectSpec {
  dropShadow?: { enabled: boolean; color: [number, number, number]; opacity: number; angle: number; distance: number; size: number; spread: number }
  outerGlow?: { enabled: boolean; color: [number, number, number]; opacity: number; size: number; spread: number }
  stroke?: { enabled: boolean; color: [number, number, number]; opacity: number; size: number; position: 'outside' | 'inside' | 'center' }
}

interface LayerBase {
  id: string
  name: string
  visible: boolean
  opacity: number // 0..1
  blendMode: BlendMode
  locked: boolean
  /** Máscara de capa (1 canal, tiles ausentes = 255). */
  mask: TiledSurface | null
  maskEnabled: boolean
  /** Máscara de recorte: se recorta al alfa de la capa no recortada de abajo. */
  clipped: boolean
}
export interface RasterLayer extends LayerBase {
  kind: 'raster'
  pixels: TiledSurface
  /** Capa de texto: el texto que la genera (los píxeles se rasterizan desde acá). */
  text?: TextSpec
  /** Capa de forma: el trazado que la genera. */
  shape?: ShapeSpec
  /** Estilos de capa (sombra, resplandor, trazo). */
  effects?: EffectSpec
}
export interface GroupLayer extends LayerBase {
  kind: 'group'
  children: Layer[]
  /** Paso a través: los hijos se funden con lo de abajo como si no hubiera grupo. */
  passThrough: boolean
  expanded: boolean
}
export interface AdjustmentLayer extends LayerBase {
  kind: 'adjustment'
  adjustment: Adjustment
}
export type Layer = RasterLayer | GroupLayer | AdjustmentLayer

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
const newId = () => 'L' + Date.now().toString(36) + (layerCounter++)
const base = (name: string) => ({ id: newId(), name, visible: true, opacity: 1, blendMode: 'normal' as BlendMode, locked: false, mask: null, maskEnabled: true, clipped: false })

export function newRasterLayer(name: string, pixels = new TiledSurface(4)): RasterLayer {
  return { ...base(name), kind: 'raster', pixels }
}
export function newGroup(name: string, children: Layer[] = []): GroupLayer {
  return { ...base(name), kind: 'group', children, passThrough: true, expanded: true }
}
export function newAdjustmentLayer(name: string, adjustment: Adjustment): AdjustmentLayer {
  return { ...base(name), kind: 'adjustment', adjustment, mask: new TiledSurface(1, 255) }
}

export type EditTarget = 'pixels' | 'mask'

export class PigmentoDocument {
  width: number
  height: number
  /** Raíz del árbol, de abajo hacia arriba. */
  layers: Layer[] = []
  activeLayerId: string | null = null
  /** Qué se edita de la capa activa: sus píxeles o su máscara. */
  editTarget: EditTarget = 'pixels'
  /** Máscara de 1 canal en coordenadas del documento; null = sin selección (todo editable). */
  selection: TiledSurface | null = null
  /** Guías en píxeles del documento (verticales en x, horizontales en y). */
  guides: { x: number[]; y: number[] } = { x: [], y: [] }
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

  /** Todas las capas en profundidad (de abajo hacia arriba, grupos antes que sus hijos). */
  allLayers(): Layer[] {
    const out: Layer[] = []
    const walk = (ls: Layer[]) => { for (const l of ls) { out.push(l); if (l.kind === 'group') walk(l.children) } }
    walk(this.layers)
    return out
  }

  /** La capa, la lista que la contiene, su índice y el grupo padre (null en la raíz). */
  locate(id: string | null): { layer: Layer; list: Layer[]; index: number; parent: GroupLayer | null } | null {
    const find = (list: Layer[], parent: GroupLayer | null): ReturnType<PigmentoDocument['locate']> => {
      for (let i = 0; i < list.length; i++) {
        const l = list[i]!
        if (l.id === id) return { layer: l, list, index: i, parent }
        if (l.kind === 'group') { const r = find(l.children, l); if (r) return r }
      }
      return null
    }
    return id ? find(this.layers, null) : null
  }

  layerById(id: string | null) { return this.locate(id)?.layer }
  get activeLayer(): Layer | undefined { return this.layerById(this.activeLayerId) }
  /** Índice en la lista que la contiene. */
  indexOf(id: string) { return this.locate(id)?.index ?? -1 }

  /** Superficie que editan las herramientas de píxeles, según la capa activa y el destino elegido. */
  editSurface(): { layer: Layer; surface: TiledSurface; isMask: boolean } | null {
    const l = this.activeLayer
    if (!l) return null
    if (this.editTarget === 'mask' && l.mask) return { layer: l, surface: l.mask, isMask: true }
    if (l.kind === 'raster') return { layer: l, surface: l.pixels, isMask: false }
    if (l.mask) return { layer: l, surface: l.mask, isMask: true } // ajustes y grupos: se pinta la máscara
    return null
  }

  get bounds() { return { x: 0, y: 0, w: this.width, h: this.height } }

  /** Bytes de píxeles en memoria (capas, máscaras y selección), sin historial. */
  get pixelBytes() {
    let n = this.selection?.bytes ?? 0
    for (const l of this.allLayers()) n += (l.kind === 'raster' ? l.pixels.bytes : 0) + (l.mask?.bytes ?? 0)
    return n
  }
}

/** Claves de tile que afecta una capa; 'all' si su efecto no se limita a sus tiles (grupos, ajustes, máscara oculta). */
export function layerKeys(l: Layer): Set<number> | 'all' {
  if (l.kind !== 'raster' || (l.mask && l.maskEnabled && l.mask.fill === 0)) return 'all'
  const keys = new Set(l.pixels.tiles.keys())
  return keys
}

/** Cambio a emitir por una modificación de la capa. */
export function layerChange(l: Layer, structure = true): DocChange {
  const k = layerKeys(l)
  return k === 'all' ? { all: true, structure } : { tiles: k, structure }
}
