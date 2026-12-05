import type { Layer, PigmentoDocument } from './document'
import { command, type Command } from './history'
import { TILE, type TileData, type TileRecorder, type TiledSurface } from './surface'

/** Diff de píxeles: guarda solo los tiles tocados (antes/después). */
export class TileDiffCommand implements Command {
  readonly label: string
  readonly bytes: number
  private readonly changes: { s: TiledSurface; key: number; before: TileData | null; after: TileData | null }[] = []

  constructor(label: string, rec: TileRecorder) {
    this.label = label
    let bytes = 0
    for (const [s, m] of rec.entries) for (const [key, before] of m) {
      const after = s.tiles.get(key)?.data ?? null
      if (before === after) continue
      this.changes.push({ s, key, before, after })
      bytes += (before ? before.length : 0) + (after ? after.length : 0)
    }
    this.bytes = bytes
  }

  get empty() { return this.changes.length === 0 }

  apply(doc: PigmentoDocument) { this.swap(doc, false) }
  revert(doc: PigmentoDocument) { this.swap(doc, true) }

  private swap(doc: PigmentoDocument, back: boolean) {
    const tiles = new Set<number>()
    let selection = false
    for (const c of this.changes) {
      c.s.setTile(c.key, back ? c.before : c.after)
      if (c.s === doc.selection) selection = true
      else tiles.add(c.key)
    }
    doc.emit({ tiles, selection })
  }
}

/** Registra en el historial una operación de píxeles ya aplicada. No registra si no cambió nada. */
export function commitPixels(doc: PigmentoDocument, label: string, rec: TileRecorder) {
  const cmd = new TileDiffCommand(label, rec)
  if (cmd.empty) return null
  doc.history.record(cmd)
  return cmd
}

export const surfaceKeys = (s: TiledSurface) => s.tiles.keys()

export function addLayer(doc: PigmentoDocument, layer: Layer, index = doc.indexOf(doc.activeLayerId ?? '') + 1, label = 'Nueva capa') {
  let prevActive: string | null = null
  doc.history.run(command(label, d => {
    prevActive = d.activeLayerId
    d.layers.splice(Math.min(index, d.layers.length), 0, layer)
    d.activeLayerId = layer.id
    d.emit({ structure: true, tiles: surfaceKeys(layer.pixels) })
  }, d => {
    d.layers.splice(d.indexOf(layer.id), 1)
    d.activeLayerId = prevActive
    d.emit({ structure: true, tiles: surfaceKeys(layer.pixels) })
  }, layer.pixels.bytes))
}

export function deleteLayer(doc: PigmentoDocument, id: string) {
  const layer = doc.layerById(id)
  if (!layer) return
  const index = doc.indexOf(id)
  doc.history.run(command('Eliminar capa', d => {
    d.layers.splice(index, 1)
    if (d.activeLayerId === id) d.activeLayerId = d.layers[Math.max(0, index - 1)]?.id ?? null
    d.emit({ structure: true, tiles: surfaceKeys(layer.pixels) })
  }, d => {
    d.layers.splice(index, 0, layer)
    d.activeLayerId = id
    d.emit({ structure: true, tiles: surfaceKeys(layer.pixels) })
  }, layer.pixels.bytes))
}

export function moveLayer(doc: PigmentoDocument, id: string, toIndex: number) {
  const from = doc.indexOf(id)
  const to = Math.max(0, Math.min(doc.layers.length - 1, toIndex))
  if (from < 0 || from === to) return
  const layer = doc.layers[from]!
  const move = (d: PigmentoDocument, a: number, b: number) => {
    d.layers.splice(a, 1)
    d.layers.splice(b, 0, layer)
    d.emit({ structure: true, tiles: surfaceKeys(layer.pixels) })
  }
  doc.history.run(command('Reordenar capa', d => move(d, from, to), d => move(d, to, from)))
}

type LayerProps = Partial<Pick<Layer, 'name' | 'visible' | 'opacity' | 'blendMode' | 'locked'>>

export function setLayerProps(doc: PigmentoDocument, id: string, props: LayerProps, label = 'Propiedades de capa') {
  const layer = doc.layerById(id)
  if (!layer) return
  const before: LayerProps = {}
  for (const k of Object.keys(props) as (keyof LayerProps)[]) (before as Record<string, unknown>)[k] = layer[k]
  const set = (d: PigmentoDocument, p: LayerProps) => {
    Object.assign(layer, p)
    const pixelsChange = 'visible' in p || 'opacity' in p || 'blendMode' in p
    d.emit({ structure: true, tiles: pixelsChange ? surfaceKeys(layer.pixels) : undefined })
  }
  // Varios cambios seguidos de la misma propiedad (arrastrar un deslizador) se funden en un paso
  const h = doc.history, top = h.stack[h.index - 1] as (Command & { merge?: { id: string; keys: string } }) | undefined
  const keys = Object.keys(props).sort().join()
  if (top?.merge && top.merge.id === id && top.merge.keys === keys && !h.canRedo) {
    const after = props
    const prevApply = top.apply
    top.apply = d => { prevApply(d); set(d, after) }
    set(doc, after)
    return
  }
  const cmd: Command & { merge?: { id: string; keys: string } } = command(label, d => set(d, props), d => set(d, before))
  cmd.merge = { id, keys }
  h.run(cmd)
}

export function setActiveLayer(doc: PigmentoDocument, id: string) {
  doc.activeLayerId = id
  doc.emit({ structure: true })
}

export function duplicateLayer(doc: PigmentoDocument, id: string, make: (name: string, pixels: TiledSurface) => Layer) {
  const src = doc.layerById(id)
  if (!src) return
  const copy = { ...make(src.name + ' copia', src.pixels.clone()), visible: src.visible, opacity: src.opacity, blendMode: src.blendMode }
  addLayer(doc, copy, doc.indexOf(id) + 1, 'Duplicar capa')
}

/** Reemplazo de superficies completas (mover, recortar): guarda ambas versiones. */
export interface SurfaceSwap { layer: Layer; before: TiledSurface; after: TiledSurface }

export function replaceSurfaces(
  doc: PigmentoDocument, label: string, swaps: SurfaceSwap[],
  selection?: { before: TiledSurface | null; after: TiledSurface | null },
  size?: { before: [number, number]; after: [number, number] },
  alreadyApplied = false,
) {
  const set = (d: PigmentoDocument, back: boolean) => {
    const tiles = new Set<number>()
    for (const s of swaps) {
      for (const k of s.layer.pixels.tiles.keys()) tiles.add(k)
      s.layer.pixels = back ? s.before : s.after
      for (const k of s.layer.pixels.tiles.keys()) tiles.add(k)
    }
    if (selection) d.selection = back ? selection.before : selection.after
    if (size) [d.width, d.height] = back ? size.before : size.after
    d.emit({ tiles, structure: true, selection: !!selection, size: !!size, all: !!size })
  }
  const bytes = swaps.reduce((n, s) => n + s.before.bytes + s.after.bytes, 0)
  const cmd = command(label, d => set(d, false), d => set(d, true), bytes)
  if (alreadyApplied) doc.history.record(cmd)
  else doc.history.run(cmd)
}

export function setSelection(doc: PigmentoDocument, sel: TiledSurface | null, label: string) {
  const before = doc.selection
  if (before === sel) return
  doc.history.run(command(label, d => { d.selection = sel; d.emit({ selection: true }) },
    d => { d.selection = before; d.emit({ selection: true }) }, (sel?.bytes ?? 0)))
}

/** Tiles del documento (grilla completa), para recomponer todo. */
export function allDocKeys(doc: PigmentoDocument) {
  const keys: number[] = []
  for (let ty = 0; ty < Math.ceil(doc.height / TILE); ty++)
    for (let tx = 0; tx < Math.ceil(doc.width / TILE); tx++) keys.push((ty + 32768) * 65536 + (tx + 32768))
  return keys
}
