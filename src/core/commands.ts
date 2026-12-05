import type { Adjustment } from './adjust'
import { layerChange, newGroup, type EffectSpec, type GroupLayer, type Layer, type PigmentoDocument, type ShapeSpec, type TextSpec } from './document'
import { command, type Command } from './history'
import { TILE, TiledSurface, type TileData, type TileRecorder } from './surface'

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
    // Aunque sea la máscara de un grupo o de un ajuste, el efecto se limita a esos tiles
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

/** Lista donde insertar junto a la capa activa (en su mismo grupo, encima). */
function insertionPoint(doc: PigmentoDocument): { list: Layer[]; index: number } {
  const loc = doc.locate(doc.activeLayerId)
  if (!loc) return { list: doc.layers, index: doc.layers.length }
  // Si la activa es un grupo abierto, se inserta adentro, arriba de todo
  if (loc.layer.kind === 'group' && loc.layer.expanded) return { list: loc.layer.children, index: loc.layer.children.length }
  return { list: loc.list, index: loc.index + 1 }
}

export function addLayer(doc: PigmentoDocument, layer: Layer, at = insertionPoint(doc), label = 'Nueva capa') {
  let prevActive: string | null = null
  const { list } = at
  const index = Math.min(at.index, list.length)
  doc.history.run(command(label, d => {
    prevActive = d.activeLayerId
    list.splice(index, 0, layer)
    d.activeLayerId = layer.id
    d.editTarget = 'pixels'
    d.emit(layerChange(layer))
  }, d => {
    list.splice(list.indexOf(layer), 1)
    d.activeLayerId = prevActive
    d.emit(layerChange(layer))
  }, layer.kind === 'raster' ? layer.pixels.bytes : 0))
}

export function deleteLayer(doc: PigmentoDocument, id: string) {
  const loc = doc.locate(id)
  if (!loc) return
  const { layer, list, index } = loc
  doc.history.run(command('Eliminar capa', d => {
    list.splice(index, 1)
    if (d.activeLayerId === id) d.activeLayerId = list[Math.max(0, index - 1)]?.id ?? loc.parent?.id ?? d.layers[d.layers.length - 1]?.id ?? null
    d.emit(layerChange(layer))
  }, d => {
    list.splice(index, 0, layer)
    d.activeLayerId = id
    d.emit(layerChange(layer))
  }, layer.kind === 'raster' ? layer.pixels.bytes : 0))
}

/** Mueve una capa a `list[index]` (puede ser otro grupo). No permite meter un grupo dentro de sí mismo. */
export function moveLayerTo(doc: PigmentoDocument, id: string, list: Layer[], index: number, label = 'Reordenar capa') {
  const loc = doc.locate(id)
  if (!loc) return
  const { layer } = loc
  if (layer.kind === 'group' && containsList(layer, list)) return
  const from = { list: loc.list, index: loc.index }
  // Índice destino tras sacar la capa de su lista (si es la misma lista)
  let to = Math.max(0, index)
  if (list === from.list && index > from.index) to--
  to = Math.min(to, list === from.list ? list.length - 1 : list.length)
  if (list === from.list && to === from.index) return
  const move = (d: PigmentoDocument, a: { list: Layer[]; index: number }, b: { list: Layer[]; index: number }) => {
    a.list.splice(a.index, 1)
    b.list.splice(b.index, 0, layer)
    d.emit(layerChange(layer))
  }
  const target = { list, index: to }
  doc.history.run(command(label, d => move(d, from, target), d => move(d, target, from)))
}

function containsList(g: GroupLayer, list: Layer[]): boolean {
  if (g.children === list) return true
  return g.children.some(c => c.kind === 'group' && containsList(c, list))
}

/** Sube o baja una posición dentro de su lista. */
export function moveLayer(doc: PigmentoDocument, id: string, toIndex: number) {
  const loc = doc.locate(id)
  if (!loc) return
  moveLayerTo(doc, id, loc.list, toIndex > loc.index ? toIndex + 1 : toIndex)
}

type LayerProps = Partial<{ name: string; visible: boolean; opacity: number; blendMode: Layer['blendMode']; locked: boolean; maskEnabled: boolean; clipped: boolean; passThrough: boolean; expanded: boolean }>

export function setLayerProps(doc: PigmentoDocument, id: string, props: LayerProps, label = 'Propiedades de capa') {
  const layer = doc.layerById(id)
  if (!layer) return
  const rec = layer as unknown as Record<string, unknown>
  const before: Record<string, unknown> = {}
  for (const k of Object.keys(props)) before[k] = rec[k]
  const set = (d: PigmentoDocument, p: Record<string, unknown>) => {
    Object.assign(layer, p)
    const visual = Object.keys(p).some(k => k !== 'name' && k !== 'locked' && k !== 'expanded')
    d.emit(visual ? layerChange(layer) : { structure: true })
  }
  // Cambios seguidos de la misma propiedad (arrastrar un deslizador) se funden en un paso
  const h = doc.history, top = h.stack[h.index - 1] as (Command & { merge?: string }) | undefined
  const mergeKey = id + ':' + Object.keys(props).sort().join()
  if (top?.merge === mergeKey && !h.canRedo) {
    const prevApply = top.apply
    top.apply = d => { prevApply(d); set(d, props) }
    set(doc, props)
    return
  }
  const cmd: Command & { merge?: string } = command(label, d => set(d, props), d => set(d, before))
  if ('opacity' in props) cmd.merge = mergeKey
  h.run(cmd)
}

/** Cambia los parámetros de una capa de ajuste (se funde con el paso anterior si es la misma capa). */
export function setAdjustment(doc: PigmentoDocument, id: string, adj: Adjustment) {
  const layer = doc.layerById(id)
  if (!layer || layer.kind !== 'adjustment') return
  const before = layer.adjustment
  const set = (d: PigmentoDocument, a: Adjustment) => { layer.adjustment = a; d.emit({ all: true, structure: true }) }
  const h = doc.history, top = h.stack[h.index - 1] as (Command & { merge?: string }) | undefined
  if (top?.merge === 'adj:' + id && !h.canRedo) {
    const prevApply = top.apply
    top.apply = d => { prevApply(d); set(d, adj) }
    set(doc, adj)
    return
  }
  const cmd: Command & { merge?: string } = command('Ajuste', d => set(d, adj), d => set(d, before))
  cmd.merge = 'adj:' + id
  h.run(cmd)
}

export function setActiveLayer(doc: PigmentoDocument, id: string, target: 'pixels' | 'mask' = 'pixels') {
  doc.activeLayerId = id
  doc.editTarget = target
  doc.emit({ structure: true })
}

/** Copia profunda de una capa (los tiles se comparten: son inmutables). */
export function cloneLayer(l: Layer, make: (name: string) => string): Layer {
  const common = { ...l, id: make(l.name), mask: l.mask?.clone() ?? null }
  if (l.kind === 'raster') return { ...common, kind: 'raster', pixels: l.pixels.clone(), text: l.text ? { ...l.text } : undefined } as Layer
  if (l.kind === 'group') return { ...common, kind: 'group', children: l.children.map(c => cloneLayer(c, make)) } as Layer
  return { ...common, kind: 'adjustment', adjustment: structuredClone(l.adjustment) } as Layer
}

let dupCounter = 1
export function duplicateLayer(doc: PigmentoDocument, id: string) {
  const loc = doc.locate(id)
  if (!loc) return
  const copy = cloneLayer(loc.layer, () => 'D' + Date.now().toString(36) + (dupCounter++))
  copy.name = loc.layer.name + ' copia'
  addLayer(doc, copy, { list: loc.list, index: loc.index + 1 }, 'Duplicar capa')
}

/** Agrupa la capa activa en un grupo nuevo en su lugar. */
export function groupLayer(doc: PigmentoDocument, id: string) {
  const loc = doc.locate(id)
  if (!loc) return
  const { layer, list, index } = loc
  const g = newGroup('Grupo')
  doc.history.run(command('Agrupar capa', d => {
    list.splice(index, 1, g)
    g.children = [layer]
    d.activeLayerId = g.id
    d.emit({ all: true, structure: true })
  }, d => {
    list.splice(list.indexOf(g), 1, layer)
    d.activeLayerId = id
    d.emit({ all: true, structure: true })
  }))
}

/** Saca los hijos de un grupo a su lugar. */
export function ungroup(doc: PigmentoDocument, id: string) {
  const loc = doc.locate(id)
  if (!loc || loc.layer.kind !== 'group') return
  const g = loc.layer, { list } = loc, kids = [...g.children]
  doc.history.run(command('Desagrupar', d => {
    list.splice(list.indexOf(g), 1, ...kids)
    d.activeLayerId = kids[kids.length - 1]?.id ?? null
    d.emit({ all: true, structure: true })
  }, d => {
    list.splice(list.indexOf(kids[0]!), kids.length, g)
    d.activeLayerId = g.id
    d.emit({ all: true, structure: true })
  }))
}

/** Agrega (mostrar todo / ocultar todo / desde la selección) o quita la máscara de capa. */
export function setLayerMask(doc: PigmentoDocument, id: string, mask: TiledSurface | null, label: string) {
  const layer = doc.layerById(id)
  if (!layer) return
  const before = layer.mask, beforeTarget = doc.editTarget
  doc.history.run(command(label, d => {
    layer.mask = mask
    d.editTarget = mask ? 'mask' : 'pixels'
    d.emit({ all: true, structure: true })
  }, d => {
    layer.mask = before
    d.editTarget = beforeTarget
    d.emit({ all: true, structure: true })
  }, mask?.bytes ?? 0))
}

/** Máscara a partir de la selección (lo no seleccionado queda oculto). */
export function maskFromSelection(sel: TiledSurface): TiledSurface {
  const m = new TiledSurface(1, 0)
  for (const [k, t] of sel.tiles) m.tiles.set(k, { data: t.data, version: t.version })
  return m
}

/** Reemplazo de superficies completas (mover, recortar, transformar): guarda ambas versiones. */
export interface SurfaceSwap { layer: Layer; field: 'pixels' | 'mask'; before: TiledSurface | null; after: TiledSurface | null }

export function replaceSurfaces(
  doc: PigmentoDocument, label: string, swaps: SurfaceSwap[],
  selection?: { before: TiledSurface | null; after: TiledSurface | null },
  size?: { before: [number, number]; after: [number, number] },
  alreadyApplied = false,
) {
  const set = (d: PigmentoDocument, back: boolean) => {
    const tiles = new Set<number>()
    let all = !!size
    for (const s of swaps) {
      const cur = s.field === 'pixels' ? (s.layer.kind === 'raster' ? s.layer.pixels : null) : s.layer.mask
      for (const k of cur?.tiles.keys() ?? []) tiles.add(k)
      const next = back ? s.before : s.after
      if (s.field === 'pixels' && s.layer.kind === 'raster' && next) s.layer.pixels = next
      if (s.field === 'mask') s.layer.mask = next
      for (const k of next?.tiles.keys() ?? []) tiles.add(k)
      if (s.field === 'mask' || s.layer.kind !== 'raster') all = true
    }
    if (selection) d.selection = back ? selection.before : selection.after
    if (size) [d.width, d.height] = back ? size.before : size.after
    d.emit({ tiles, structure: true, selection: !!selection, size: !!size, all })
  }
  const bytes = swaps.reduce((n, s) => n + (s.before?.bytes ?? 0) + (s.after?.bytes ?? 0), 0)
  const cmd = command(label, d => set(d, false), d => set(d, true), bytes)
  if (alreadyApplied) doc.history.record(cmd)
  else doc.history.run(cmd)
}

/** Texto de una capa de texto (con sus píxeles ya rasterizados). */
export function setText(doc: PigmentoDocument, id: string, spec: TextSpec, pixels: TiledSurface, label = 'Editar texto') {
  const layer = doc.layerById(id)
  if (!layer || layer.kind !== 'raster') return
  const before = { spec: layer.text, pixels: layer.pixels, name: layer.name }
  const name = spec.text.split('\n')[0]!.slice(0, 30) || 'Texto'
  doc.history.run(command(label, d => {
    const old = layer.pixels
    layer.text = spec; layer.pixels = pixels; layer.name = name
    d.emit({ tiles: new Set([...old.tiles.keys(), ...pixels.tiles.keys()]), structure: true })
  }, d => {
    const old = layer.pixels
    layer.text = before.spec; layer.pixels = before.pixels; layer.name = before.name
    d.emit({ tiles: new Set([...old.tiles.keys(), ...before.pixels.tiles.keys()]), structure: true })
  }, pixels.bytes))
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

/** Deshace en el lugar lo que registró un recorder sin pasar por el historial (cancelar trazos o vistas previas). */
export function revertPixels(doc: PigmentoDocument, rec: TileRecorder) {
  const tiles = new Set<number>()
  let selection = false
  for (const [s, m] of rec.entries) for (const [k, before] of m) {
    s.setTile(k, before)
    if (s === doc.selection) selection = true
    else tiles.add(k)
  }
  rec.entries.clear()
  doc.emit({ tiles, selection })
}


/** Cambia la forma (y sus píxeles ya rasterizados) de una capa de forma. */
export function setShape(doc: PigmentoDocument, id: string, spec: ShapeSpec, pixels: TiledSurface, label = 'Editar forma') {
  const layer = doc.layerById(id)
  if (!layer || layer.kind !== 'raster') return
  const before = { spec: layer.shape, pixels: layer.pixels }
  const set = (d: PigmentoDocument, s: ShapeSpec | undefined, p: TiledSurface) => {
    const old = layer.pixels
    layer.shape = s; layer.pixels = p
    d.emit({ tiles: new Set([...old.tiles.keys(), ...p.tiles.keys()]), structure: true })
  }
  // Cambios seguidos de estilo (color, grosor) se funden en un paso
  const h = doc.history, top = h.stack[h.index - 1] as (Command & { merge?: string }) | undefined
  if (top?.merge === 'shape:' + id && !h.canRedo && label === 'Estilo de forma') {
    const prevApply = top.apply
    top.apply = d => { prevApply(d); set(d, spec, pixels) }
    set(doc, spec, pixels)
    return
  }
  const cmd: Command & { merge?: string } = command(label, d => set(d, spec, pixels), d => set(d, before.spec, before.pixels), pixels.bytes)
  if (label === 'Estilo de forma') cmd.merge = 'shape:' + id
  h.run(cmd)
}

/** Convierte una capa de texto o de forma en una capa de píxeles común. */
export function rasterizeLayer(doc: PigmentoDocument, id: string) {
  const layer = doc.layerById(id)
  if (!layer || layer.kind !== 'raster' || (!layer.text && !layer.shape)) return
  const { text, shape } = layer
  doc.history.run(command(text ? 'Rasterizar texto' : 'Rasterizar forma', d => { delete layer.text; delete layer.shape; d.emit({ structure: true }) },
    d => { if (text) layer.text = text; if (shape) layer.shape = shape; d.emit({ structure: true }) }))
}

/** Estilos de capa (los cambios seguidos se funden en un paso). */
export function setEffects(doc: PigmentoDocument, id: string, effects: EffectSpec | undefined) {
  const layer = doc.layerById(id)
  if (!layer || layer.kind !== 'raster') return
  const before = layer.effects
  const set = (d: PigmentoDocument, e: EffectSpec | undefined) => { layer.effects = e; d.emit({ all: true, structure: true }) }
  const h = doc.history, top = h.stack[h.index - 1] as (Command & { merge?: string }) | undefined
  if (top?.merge === 'fx:' + id && !h.canRedo) {
    const prevApply = top.apply
    top.apply = d => { prevApply(d); set(d, effects) }
    set(doc, effects)
    return
  }
  const cmd: Command & { merge?: string } = command('Estilo de capa', d => set(d, effects), d => set(d, before))
  cmd.merge = 'fx:' + id
  h.run(cmd)
}
