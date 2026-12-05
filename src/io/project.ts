// Formato de proyecto .pixora:
//   "PIXORA" + 2 bytes en cero (8 en total) | u32 versión | u32 largo del encabezado | encabezado JSON (UTF-8) | tiles comprimidos
// Cada tile es el array crudo (RGBA o 1 canal) comprimido con deflate. El encabezado indica offset y largo.
// v1: capas planas de píxeles. v2: árbol (grupos), máscaras, recorte, ajustes y texto. Se leen ambas.
// Es un archivo que viene de afuera: todo se valida antes de usarlo.

import { ADJUSTMENT_LABELS, type Adjustment } from '../core/adjust'
import { BLEND_MODES, type BlendMode } from '../core/blend'
import { PixoraDocument, type EffectSpec, type Layer, type ShapeSpec, type TextSpec } from '../core/document'
import { isPathData } from '../core/path'
import { TILE, TiledSurface, keyTx, keyTy, nextVersion } from '../core/surface'

const MAGIC = 'PIXORA'
export const PROJECT_VERSION = 2
export const MAX_SIDE = 30000

type TileRef = [key: number, offset: number, length: number]
interface SurfaceHeader { fill: number; tiles: TileRef[] }
interface NodeHeader {
  kind: 'raster' | 'group' | 'adjustment'
  id: string; name: string; visible: boolean; opacity: number; blendMode: BlendMode; locked: boolean
  maskEnabled: boolean; clipped: boolean; mask: SurfaceHeader | null
  tiles?: TileRef[]; text?: TextSpec; shape?: ShapeSpec; effects?: EffectSpec
  children?: NodeHeader[]; passThrough?: boolean; expanded?: boolean
  adjustment?: Adjustment
}
export interface ProjectHeader {
  app: 'pixora'; version: number; width: number; height: number; format: 'rgba8'
  activeLayerId: string | null; layers: NodeHeader[]; selection: { tiles: TileRef[] } | null
  guides?: { x: number[]; y: number[] }
}

async function pipe(data: BufferSource, t: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(t)).arrayBuffer())
}
export const deflate = (d: Uint8ClampedArray) => pipe(new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.length), new CompressionStream('deflate'))
export const inflate = (d: Uint8Array) => pipe(d as Uint8Array<ArrayBuffer>, new DecompressionStream('deflate'))

/** Todas las superficies del documento, en un orden estable. */
export function docSurfaces(doc: PixoraDocument): TiledSurface[] {
  const out: TiledSurface[] = []
  for (const l of doc.allLayers()) { if (l.kind === 'raster') out.push(l.pixels); if (l.mask) out.push(l.mask) }
  if (doc.selection) out.push(doc.selection)
  return out
}

/** Encabezado del documento con los tiles que entrega `tileRef` (lo usan el archivo y el autoguardado). */
export async function buildHeader(doc: PixoraDocument, tileRef: (s: TiledSurface, key: number) => Promise<TileRef>): Promise<ProjectHeader> {
  const refs = (s: TiledSurface) => Promise.all([...s.tiles.keys()].map(k => tileRef(s, k)))
  const node = async (l: Layer): Promise<NodeHeader> => {
    const n: NodeHeader = {
      kind: l.kind, id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blendMode: l.blendMode, locked: l.locked,
      maskEnabled: l.maskEnabled, clipped: l.clipped, mask: l.mask ? { fill: l.mask.fill, tiles: await refs(l.mask) } : null,
    }
    if (l.kind === 'raster') { n.tiles = await refs(l.pixels); if (l.text) n.text = l.text; if (l.shape) n.shape = l.shape; if (l.effects) n.effects = l.effects }
    if (l.kind === 'group') { n.children = await Promise.all(l.children.map(node)); n.passThrough = l.passThrough; n.expanded = l.expanded }
    if (l.kind === 'adjustment') n.adjustment = l.adjustment
    return n
  }
  return {
    app: 'pixora', version: PROJECT_VERSION, width: doc.width, height: doc.height, format: 'rgba8',
    activeLayerId: doc.activeLayerId,
    layers: await Promise.all(doc.layers.map(node)),
    selection: doc.selection ? { tiles: await refs(doc.selection) } : null,
    guides: doc.guides,
  }
}

export async function saveProject(doc: PixoraDocument): Promise<Blob> {
  const chunks: Uint8Array[] = []
  let offset = 0
  const compressed = new Map<string, Uint8Array>()
  await Promise.all(docSurfaces(doc).flatMap(s => [...s.tiles].map(([k, t]) => deflate(t.data).then(c => { compressed.set(s.id + ':' + k, c) }))))
  // Los offsets se asignan en el orden en que buildHeader recorre (determinístico)
  const order: Uint8Array[] = []
  const header = await buildHeader(doc, async (s, k) => {
    const c = compressed.get(s.id + ':' + k)!
    order.push(c)
    const ref: TileRef = [k, offset, c.length]
    offset += c.length
    return ref
  })
  chunks.push(...order)
  const json = new TextEncoder().encode(JSON.stringify(header))
  const head = new Uint8Array(16)
  head.set(new TextEncoder().encode(MAGIC))
  const dv = new DataView(head.buffer)
  dv.setUint32(8, PROJECT_VERSION, true)
  dv.setUint32(12, json.length, true)
  return new Blob([head, json, ...chunks] as BlobPart[], { type: 'application/octet-stream' })
}

export class ProjectError extends Error {}

const fail = (m: string): never => { throw new ProjectError('Archivo de proyecto inválido: ' + m) }
const isNum = (v: unknown, lo = -Infinity, hi = Infinity) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

function checkRefs(t: unknown) {
  if (!Array.isArray(t)) fail('tiles')
  for (const r of t as unknown[]) if (!Array.isArray(r) || r.length !== 3 || !r.every(n => Number.isSafeInteger(n) && n >= 0)) fail('referencia de tile')
}

/** Valida un ajuste: tipo conocido y solo números/booleanos/listas numéricas en rangos razonables. */
function checkAdjustment(a: unknown) {
  if (!a || typeof a !== 'object' || !((a as { type: string }).type in ADJUSTMENT_LABELS)) fail('ajuste')
  const walk = (v: unknown, depth: number): void => {
    if (depth > 4) fail('ajuste')
    if (typeof v === 'number') { if (!isNum(v, -1000, 1000)) fail('ajuste'); return }
    if (typeof v === 'boolean' || typeof v === 'string') return
    if (Array.isArray(v)) { if (v.length > 64) fail('ajuste'); v.forEach(x => walk(x, depth + 1)); return }
    if (v && typeof v === 'object') { for (const x of Object.values(v)) walk(x, depth + 1); return }
    fail('ajuste')
  }
  walk(a, 0)
}

function checkText(t: unknown) {
  const o = t as Record<string, unknown>
  if (!o || typeof o.text !== 'string' || o.text.length > 100_000 || typeof o.font !== 'string' || o.font.length > 200) fail('texto')
  if (!isNum(o.x, -1e5, 1e5) || !isNum(o.y, -1e5, 1e5) || !isNum(o.size, 1, 5000)) fail('texto')
  if (typeof o.bold !== 'boolean' || typeof o.italic !== 'boolean' || !['left', 'center', 'right'].includes(o.align as string)) fail('texto')
  if (!Array.isArray(o.color) || o.color.length !== 3 || !o.color.every(c => isNum(c, 0, 255))) fail('texto')
}

const isRgb = (c: unknown) => Array.isArray(c) && c.length === 3 && c.every(v => isNum(v, 0, 255))

function checkShape(v: unknown) {
  const o = v as Record<string, unknown>
  if (!o || !isPathData(o.path) || (o.fill !== null && !isRgb(o.fill)) || (o.stroke !== null && !isRgb(o.stroke)) || !isNum(o.strokeWidth, 0, 1000)) fail('forma')
}

function checkEffects(v: unknown) {
  const o = v as Record<string, Record<string, unknown> | undefined>
  if (!o || typeof o !== 'object') fail('estilo de capa')
  for (const [k, e0] of Object.entries(o)) {
    const e = (e0 ?? {}) as Record<string, unknown>
    if (!['dropShadow', 'outerGlow', 'stroke'].includes(k) || !e0 || typeof e.enabled !== 'boolean' || !isRgb(e.color) || !isNum(e.opacity, 0, 1) || !isNum(e.size, 0, 1000)) fail('estilo de capa')
    if (k === 'dropShadow' && (!isNum(e.angle, -360, 360) || !isNum(e.distance, 0, 5000) || !isNum(e.spread, 0, 100))) fail('estilo de capa')
    if (k === 'outerGlow' && !isNum(e.spread, 0, 100)) fail('estilo de capa')
    if (k === 'stroke' && !['outside', 'inside', 'center'].includes(e.position as string)) fail('estilo de capa')
  }
}

/** Valida el encabezado (forma, límites y tipos). Acepta v1 (capas planas) y v2. */
export function validateHeader(h: unknown): ProjectHeader {
  if (!h || typeof h !== 'object') fail('encabezado')
  const o = h as Record<string, unknown>
  if (o.app !== 'pixora') fail('no es un proyecto de Pixora')
  if (typeof o.version !== 'number' || o.version > PROJECT_VERSION) fail('versión no soportada (actualizá la app)')
  const side = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_SIDE
  if (!side(o.width) || !side(o.height)) fail('tamaño')
  if (o.format !== 'rgba8') fail('formato de píxel')
  if (!Array.isArray(o.layers)) fail('capas')
  const ids = new Set<string>()
  let count = 0
  const node = (l: Record<string, unknown>, depth: number) => {
    if (depth > 32 || ++count > 10_000) fail('demasiadas capas')
    if (!l || typeof l.id !== 'string' || ids.has(l.id) || typeof l.name !== 'string' || l.name.length > 1000) fail('capa')
    ids.add(l.id as string)
    if (o.version === 1) Object.assign(l, { kind: 'raster', maskEnabled: true, clipped: false, mask: null })
    if (typeof l.visible !== 'boolean' || typeof l.locked !== 'boolean' || typeof l.maskEnabled !== 'boolean' || typeof l.clipped !== 'boolean') fail('capa')
    if (!isNum(l.opacity, 0, 1)) fail('opacidad')
    if (!BLEND_MODES.some(b => b.id === l.blendMode)) fail('modo de fusión')
    if (l.mask !== null) {
      const m = l.mask as Record<string, unknown>
      if (!m || (m.fill !== 0 && m.fill !== 255)) fail('máscara')
      checkRefs(m.tiles)
    }
    if (l.kind === 'raster') { checkRefs(l.tiles); if (l.text !== undefined) checkText(l.text); if (l.shape !== undefined) checkShape(l.shape); if (l.effects !== undefined) checkEffects(l.effects) }
    else if (l.kind === 'group') {
      if (!Array.isArray(l.children) || typeof l.passThrough !== 'boolean' || typeof l.expanded !== 'boolean') fail('grupo')
      for (const c of l.children as Record<string, unknown>[]) node(c, depth + 1)
    } else if (l.kind === 'adjustment') checkAdjustment(l.adjustment)
    else fail('tipo de capa')
  }
  for (const l of o.layers as Record<string, unknown>[]) node(l, 0)
  if (o.selection !== null && (typeof o.selection !== 'object' || !o.selection)) fail('selección')
  if (o.selection) checkRefs((o.selection as Record<string, unknown>).tiles)
  if (o.activeLayerId !== null && !ids.has(o.activeLayerId as string)) fail('capa activa')
  if (o.guides !== undefined) {
    const g = o.guides as Record<string, unknown>
    const ok = (v: unknown) => Array.isArray(v) && v.length <= 1000 && v.every(n => isNum(n, -1e5, 1e5))
    if (!g || !ok(g.x) || !ok(g.y)) fail('guías')
  }
  return o as unknown as ProjectHeader
}

/** Arma el documento desde un encabezado validado; `readTile` devuelve los bytes comprimidos. */
export async function docFromHeader(h: ProjectHeader, readTile: (ref: TileRef) => Promise<Uint8Array>): Promise<PixoraDocument> {
  const doc = new PixoraDocument(h.width, h.height)
  const load = async (refs: TileRef[], channels: 1 | 4, fill = 0) => {
    const s = new TiledSurface(channels, fill)
    await Promise.all(refs.map(async ref => {
      const [key] = ref
      if (Math.abs(keyTx(key)) > 4096 || Math.abs(keyTy(key)) > 4096) throw new ProjectError('Archivo de proyecto inválido: tile fuera de rango')
      const raw = await inflate(await readTile(ref)).catch(() => { throw new ProjectError('Archivo de proyecto dañado: no se pudo descomprimir un tile') })
      if (raw.length !== TILE * TILE * channels) throw new ProjectError('Archivo de proyecto dañado: tile de tamaño incorrecto')
      s.tiles.set(key, { data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length), version: nextVersion() })
    }))
    return s
  }
  const node = async (n: NodeHeader): Promise<Layer> => {
    const common = {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity, blendMode: n.blendMode, locked: n.locked,
      maskEnabled: n.maskEnabled, clipped: n.clipped, mask: n.mask ? await load(n.mask.tiles, 1, n.mask.fill) : null,
    }
    if (n.kind === 'group') return { ...common, kind: 'group', children: await Promise.all(n.children!.map(node)), passThrough: n.passThrough!, expanded: n.expanded! }
    if (n.kind === 'adjustment') return { ...common, kind: 'adjustment', adjustment: n.adjustment! }
    return { ...common, kind: 'raster', pixels: await load(n.tiles!, 4), ...(n.text ? { text: n.text } : {}), ...(n.shape ? { shape: n.shape } : {}), ...(n.effects ? { effects: n.effects } : {}) }
  }
  doc.layers = await Promise.all(h.layers.map(node))
  doc.activeLayerId = h.activeLayerId
  doc.selection = h.selection ? await load(h.selection.tiles, 1) : null
  if (h.guides) doc.guides = { x: [...h.guides.x], y: [...h.guides.y] }
  return doc
}

export async function loadProject(buf: ArrayBuffer): Promise<PixoraDocument> {
  const u8 = new Uint8Array(buf)
  if (u8.length < 16 || new TextDecoder().decode(u8.subarray(0, MAGIC.length)) !== MAGIC) throw new ProjectError('No es un archivo de Pixora.')
  const dv = new DataView(buf)
  const hlen = dv.getUint32(12, true)
  if (16 + hlen > u8.length) throw new ProjectError('Archivo de proyecto incompleto.')
  let parsed: unknown
  try { parsed = JSON.parse(new TextDecoder().decode(u8.subarray(16, 16 + hlen))) } catch { throw new ProjectError('Archivo de proyecto dañado: encabezado ilegible.') }
  const h = validateHeader(parsed)
  const base = 16 + hlen
  return docFromHeader(h, async ([, off, len]) => {
    if (base + off + len > u8.length) throw new ProjectError('Archivo de proyecto incompleto.')
    return u8.subarray(base + off, base + off + len)
  })
}
