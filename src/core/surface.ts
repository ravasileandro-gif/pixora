// Superficie dispersa por tiles en coordenadas del documento. Fuente de verdad de los píxeles.
// Invariante: un array de tile referenciado por un comando del historial nunca se muta. Toda escritura pasa por
// `mutable()`, que copia el array la primera vez que una operación lo toca (copy-on-write, ver TileRecorder).

export const TILE = 256
export type Channels = 1 | 4
export type TileData = Uint8ClampedArray

export interface Tile {
  data: TileData
  /** Único en todo el proceso: cambia en cada escritura o swap. La caché de GPU lo compara. */
  version: number
}

let versionCounter = 1
export const nextVersion = () => versionCounter++

let surfaceCounter = 1

export const tileKey = (tx: number, ty: number) => (ty + 32768) * 65536 + (tx + 32768)
export const keyTx = (k: number) => (k % 65536) - 32768
export const keyTy = (k: number) => Math.floor(k / 65536) - 32768

export interface Rect { x: number; y: number; w: number; h: number }

/** Recorre los tiles que cubren el rectángulo. */
export function tilesInRect(r: Rect, fn: (tx: number, ty: number) => void) {
  if (r.w <= 0 || r.h <= 0) return
  const tx0 = Math.floor(r.x / TILE), tx1 = Math.floor((r.x + r.w - 1) / TILE)
  const ty0 = Math.floor(r.y / TILE), ty1 = Math.floor((r.y + r.h - 1) / TILE)
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) fn(tx, ty)
}

export function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y)
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }
}

/** Registra el estado previo de cada tile tocado por una operación. */
export class TileRecorder {
  readonly entries = new Map<TiledSurface, Map<number, TileData | null>>()

  /** Devuelve el array del tile listo para mutar (copiado si hace falta) y guarda el estado anterior. */
  mutable(s: TiledSurface, tx: number, ty: number): TileData {
    const key = tileKey(tx, ty)
    let m = this.entries.get(s)
    if (!m) this.entries.set(s, (m = new Map()))
    const tile = s.tiles.get(key)
    if (!m.has(key)) {
      m.set(key, tile ? tile.data : null)
      const data = tile ? tile.data.slice() : s.blankTile()
      s.tiles.set(key, { data, version: nextVersion() })
      return data
    }
    if (!tile) { // tocado y después borrado dentro de la misma operación
      const data = s.blankTile()
      s.tiles.set(key, { data, version: nextVersion() })
      return data
    }
    tile.version = nextVersion()
    return tile.data
  }

  /** Estado previo de un tile ya tocado (o el actual si no se tocó). */
  before(s: TiledSurface, key: number): TileData | null {
    const m = this.entries.get(s)
    if (m?.has(key)) return m.get(key)!
    return s.tiles.get(key)?.data ?? null
  }

  get touched() { let n = 0; for (const m of this.entries.values()) n += m.size; return n }
}

export class TiledSurface {
  readonly id = 's' + surfaceCounter++
  readonly tiles = new Map<number, Tile>()
  readonly channels: Channels
  /** Valor de los tiles que no existen: 0 en capas y selección; 255 en máscaras de capa ("mostrar todo"). */
  readonly fill: number
  constructor(channels: Channels = 4, fill = 0) { this.channels = channels; this.fill = fill }

  /** Tile nuevo con el valor de relleno. */
  blankTile(): TileData {
    const d = new Uint8ClampedArray(TILE * TILE * this.channels)
    if (this.fill) d.fill(this.fill)
    return d
  }

  get(tx: number, ty: number): Tile | undefined { return this.tiles.get(tileKey(tx, ty)) }

  /** Reemplaza el contenido de un tile (lo usan deshacer/rehacer). null lo borra. */
  setTile(key: number, data: TileData | null) {
    if (data) this.tiles.set(key, { data, version: nextVersion() })
    else this.tiles.delete(key)
  }

  getPixel(x: number, y: number, out: number[] = []): number[] {
    const t = this.get(Math.floor(x / TILE), Math.floor(y / TILE))
    const c = this.channels
    const o = ((y - Math.floor(y / TILE) * TILE) * TILE + (x - Math.floor(x / TILE) * TILE)) * c
    for (let i = 0; i < c; i++) out[i] = t ? t.data[o + i]! : this.fill
    out.length = c
    return out
  }

  /** Copia un rectángulo a un buffer contiguo (fila por fila). Lo que no existe vale 0. */
  readRect(r: Rect): Uint8ClampedArray {
    const c = this.channels, out = new Uint8ClampedArray(r.w * r.h * c)
    if (this.fill) out.fill(this.fill)
    tilesInRect(r, (tx, ty) => {
      const t = this.get(tx, ty)
      if (!t) return
      const ir = intersect(r, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })
      for (let y = ir.y; y < ir.y + ir.h; y++) {
        const src = ((y - ty * TILE) * TILE + (ir.x - tx * TILE)) * c
        out.set(t.data.subarray(src, src + ir.w * c), ((y - r.y) * r.w + (ir.x - r.x)) * c)
      }
    })
    return out
  }

  /** Escribe un buffer contiguo. Con `skipEmpty`, no crea tiles para zonas totalmente transparentes. */
  writeRect(r: Rect, data: Uint8ClampedArray, rec: TileRecorder, skipEmpty = true) {
    const c = this.channels
    tilesInRect(r, (tx, ty) => {
      const ir = intersect(r, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })
      if (skipEmpty && !this.fill && !this.get(tx, ty) && isEmpty(data, r, ir, c)) return
      const d = rec.mutable(this, tx, ty)
      for (let y = ir.y; y < ir.y + ir.h; y++) {
        const src = ((y - r.y) * r.w + (ir.x - r.x)) * c
        d.set(data.subarray(src, src + ir.w * c), ((y - ty * TILE) * TILE + (ir.x - tx * TILE)) * c)
      }
    })
  }

  /** Copia superficial: comparte los arrays (que son inmutables por la invariante). */
  clone(): TiledSurface {
    const s = new TiledSurface(this.channels, this.fill)
    for (const [k, t] of this.tiles) s.tiles.set(k, { data: t.data, version: t.version })
    return s
  }

  /** Rectángulo que cubre todos los tiles existentes (no ajustado al contenido). */
  tileBounds(): Rect | null {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const k of this.tiles.keys()) {
      const tx = keyTx(k), ty = keyTy(k)
      x0 = Math.min(x0, tx); y0 = Math.min(y0, ty); x1 = Math.max(x1, tx); y1 = Math.max(y1, ty)
    }
    return x0 === Infinity ? null : { x: x0 * TILE, y: y0 * TILE, w: (x1 - x0 + 1) * TILE, h: (y1 - y0 + 1) * TILE }
  }

  get bytes() { return this.tiles.size * TILE * TILE * this.channels }
}

function isEmpty(data: Uint8ClampedArray, r: Rect, ir: Rect, c: number) {
  const a = c === 4 ? 3 : 0
  for (let y = ir.y; y < ir.y + ir.h; y++) {
    const row = ((y - r.y) * r.w + (ir.x - r.x)) * c
    for (let i = row + a; i < row + ir.w * c; i += c) if (data[i] !== 0) return false
  }
  return true
}

/** Devuelve una superficie nueva desplazada (dx, dy) enteros. Los arrays nuevos son propios. */
export function translateSurface(s: TiledSurface, dx: number, dy: number): TiledSurface {
  const out = new TiledSurface(s.channels, s.fill)
  const rec = new TileRecorder()
  for (const [k, t] of s.tiles) {
    const r = { x: keyTx(k) * TILE + dx, y: keyTy(k) * TILE + dy, w: TILE, h: TILE }
    out.writeRect(r, t.data, rec)
  }
  return out
}

/** Borra todo lo que quede fuera del rectángulo. */
export function clipSurface(s: TiledSurface, r: Rect, rec: TileRecorder) {
  const c = s.channels
  for (const k of [...s.tiles.keys()]) {
    const tx = keyTx(k), ty = keyTy(k)
    const tr = { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE }
    const ir = intersect(r, tr)
    if (ir.w === TILE && ir.h === TILE) continue
    if (ir.w === 0 || ir.h === 0) { rec.mutable(s, tx, ty); s.tiles.delete(k); continue }
    const d = rec.mutable(s, tx, ty)
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const px = tr.x + x, py = tr.y + y
      if (px < ir.x || px >= ir.x + ir.w || py < ir.y || py >= ir.y + ir.h) d.fill(s.fill, (y * TILE + x) * c, (y * TILE + x + 1) * c)
    }
  }
}
