// Formato de proyecto .pigmento (v1):
//   "PIGMENTO" (8 bytes) | u32 versión | u32 largo del encabezado | encabezado JSON (UTF-8) | tiles comprimidos
// Cada tile es el array crudo (RGBA o 1 canal) comprimido con deflate. El encabezado indica offset y largo.
// Es un archivo que viene de afuera: todo se valida antes de usarlo.

import { BLEND_MODES, type BlendMode } from '../core/blend'
import { PigmentoDocument, type Layer } from '../core/document'
import { TILE, TiledSurface, keyTx, keyTy, nextVersion } from '../core/surface'

const MAGIC = 'PIGMENTO'
export const PROJECT_VERSION = 1
export const MAX_SIDE = 30000

type TileRef = [key: number, offset: number, length: number]
interface LayerHeader { id: string; name: string; visible: boolean; opacity: number; blendMode: BlendMode; locked: boolean; tiles: TileRef[] }
export interface ProjectHeader {
  app: 'pigmento'; version: number; width: number; height: number; format: 'rgba8'
  activeLayerId: string | null; layers: LayerHeader[]; selection: { tiles: TileRef[] } | null
}

async function pipe(data: BufferSource, t: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(t)).arrayBuffer())
}
export const deflate = (d: Uint8ClampedArray) => pipe(new Uint8Array(d.buffer as ArrayBuffer, d.byteOffset, d.length), new CompressionStream('deflate'))
export const inflate = (d: Uint8Array) => pipe(d as Uint8Array<ArrayBuffer>, new DecompressionStream('deflate'))

/** Encabezado del documento con los tiles que entrega `tileRef` (lo usan el archivo y el autoguardado). */
export async function buildHeader(doc: PigmentoDocument, tileRef: (s: TiledSurface, key: number) => Promise<TileRef>): Promise<ProjectHeader> {
  const refs = (s: TiledSurface) => Promise.all([...s.tiles.keys()].map(k => tileRef(s, k)))
  return {
    app: 'pigmento', version: PROJECT_VERSION, width: doc.width, height: doc.height, format: 'rgba8',
    activeLayerId: doc.activeLayerId,
    layers: await Promise.all(doc.layers.map(async l => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blendMode: l.blendMode, locked: l.locked, tiles: await refs(l.pixels) }))),
    selection: doc.selection ? { tiles: await refs(doc.selection) } : null,
  }
}

export async function saveProject(doc: PigmentoDocument): Promise<Blob> {
  const chunks: Uint8Array[] = []
  let offset = 0
  // Comprimir en orden para que los offsets sean determinísticos
  const compressed = new Map<string, Uint8Array>()
  const all: Promise<void>[] = []
  for (const s of [...doc.layers.map(l => l.pixels), ...(doc.selection ? [doc.selection] : [])])
    for (const [k, t] of s.tiles) all.push(deflate(t.data).then(c => { compressed.set(s.id + ':' + k, c) }))
  await Promise.all(all)
  const header = await buildHeader(doc, async (s, k) => {
    const c = compressed.get(s.id + ':' + k)!
    chunks.push(c)
    const ref: TileRef = [k, offset, c.length]
    offset += c.length
    return ref
  })
  const json = new TextEncoder().encode(JSON.stringify(header))
  const head = new Uint8Array(16)
  head.set(new TextEncoder().encode(MAGIC))
  const dv = new DataView(head.buffer)
  dv.setUint32(8, PROJECT_VERSION, true)
  dv.setUint32(12, json.length, true)
  return new Blob([head, json, ...chunks] as BlobPart[], { type: 'application/octet-stream' })
}

export class ProjectError extends Error {}

/** Valida el encabezado (forma, límites y tipos). */
export function validateHeader(h: unknown): ProjectHeader {
  const fail = (m: string): never => { throw new ProjectError('Archivo de proyecto inválido: ' + m) }
  if (!h || typeof h !== 'object') fail('encabezado')
  const o = h as Record<string, unknown>
  if (o.app !== 'pigmento') fail('no es un proyecto de Pigmento')
  if (typeof o.version !== 'number' || o.version > PROJECT_VERSION) fail('versión no soportada (actualizá la app)')
  const side = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_SIDE
  if (!side(o.width) || !side(o.height)) fail('tamaño')
  if (o.format !== 'rgba8') fail('formato de píxel')
  const refs = (t: unknown) => {
    if (!Array.isArray(t)) fail('tiles')
    for (const r of t as unknown[]) if (!Array.isArray(r) || r.length !== 3 || !r.every(n => Number.isSafeInteger(n) && n >= 0)) fail('referencia de tile')
  }
  if (!Array.isArray(o.layers)) fail('capas')
  const ids = new Set<string>()
  for (const l of o.layers as Record<string, unknown>[]) {
    if (!l || typeof l.id !== 'string' || ids.has(l.id) || typeof l.name !== 'string') fail('capa')
    ids.add(l.id as string)
    if (typeof l.visible !== 'boolean' || typeof l.locked !== 'boolean') fail('capa')
    if (typeof l.opacity !== 'number' || !(l.opacity >= 0 && l.opacity <= 1)) fail('opacidad')
    if (!BLEND_MODES.some(b => b.id === l.blendMode)) fail('modo de fusión')
    refs(l.tiles)
  }
  if (o.selection !== null && (typeof o.selection !== 'object' || !o.selection)) fail('selección')
  if (o.selection) refs((o.selection as Record<string, unknown>).tiles)
  if (o.activeLayerId !== null && !ids.has(o.activeLayerId as string)) fail('capa activa')
  return o as unknown as ProjectHeader
}

/** Arma el documento desde un encabezado validado; `readTile` devuelve los bytes comprimidos. */
export async function docFromHeader(h: ProjectHeader, readTile: (ref: TileRef) => Promise<Uint8Array>): Promise<PigmentoDocument> {
  const doc = new PigmentoDocument(h.width, h.height)
  const load = async (refs: TileRef[], channels: 1 | 4) => {
    const s = new TiledSurface(channels)
    await Promise.all(refs.map(async ref => {
      const [key] = ref
      const tx = keyTx(key), ty = keyTy(key)
      if (Math.abs(tx) > 4096 || Math.abs(ty) > 4096) throw new ProjectError('Archivo de proyecto inválido: tile fuera de rango')
      const raw = await inflate(await readTile(ref)).catch(() => { throw new ProjectError('Archivo de proyecto dañado: no se pudo descomprimir un tile') })
      if (raw.length !== TILE * TILE * channels) throw new ProjectError('Archivo de proyecto dañado: tile de tamaño incorrecto')
      s.tiles.set(key, { data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length), version: nextVersion() })
    }))
    return s
  }
  doc.layers = await Promise.all(h.layers.map(async (l): Promise<Layer> => ({
    kind: 'raster', id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blendMode: l.blendMode, locked: l.locked, pixels: await load(l.tiles, 4),
  })))
  doc.activeLayerId = h.activeLayerId
  doc.selection = h.selection ? await load(h.selection.tiles, 1) : null
  return doc
}

export async function loadProject(buf: ArrayBuffer): Promise<PigmentoDocument> {
  const u8 = new Uint8Array(buf)
  if (u8.length < 16 || new TextDecoder().decode(u8.subarray(0, 8)) !== MAGIC) throw new ProjectError('No es un archivo de Pigmento.')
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
