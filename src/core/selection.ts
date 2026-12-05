import { TILE, TileRecorder, TiledSurface, intersect, keyTx, keyTy, tileKey, type Rect } from './surface'

export type SelMode = 'replace' | 'add' | 'subtract' | 'intersect'
export type Pt = [number, number]

/**
 * Rasteriza un polígono (regla de devanado no nulo) en una máscara de 1 canal recortada a `clip`.
 * Con antialias usa 4 sub-filas por píxel y cobertura horizontal exacta en los bordes de cada tramo.
 */
export function polygonMask(points: Pt[], clip: Rect, antialias = true): TiledSurface {
  return polygonsMask([points], clip, antialias)
}

/** Igual que polygonMask pero con varios contornos (agujeros y figuras separadas, regla no nula). */
export function polygonsMask(rings: Pt[][], clip: Rect, antialias = true): TiledSurface {
  const out = new TiledSurface(1)
  rings = rings.filter(r => r.length >= 3)
  if (!rings.length) return out
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const ring of rings) for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  const r = intersect(clip, { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1) - Math.floor(x0) + 1, h: Math.ceil(y1) - Math.floor(y0) + 1 })
  if (r.w <= 0 || r.h <= 0) return out
  const buf = new Uint8ClampedArray(r.w * r.h)
  const cov = new Float32Array(r.w)
  const subs = antialias ? 4 : 1
  const xs: { x: number; d: number }[] = []
  for (let y = r.y; y < r.y + r.h; y++) {
    cov.fill(0)
    for (let s = 0; s < subs; s++) {
      const sy = y + (s + 0.5) / subs
      xs.length = 0
      for (const points of rings) for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i]!, [bx, by] = points[(i + 1) % points.length]!
        if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) xs.push({ x: ax + ((sy - ay) / (by - ay)) * (bx - ax), d: by > ay ? 1 : -1 })
      }
      xs.sort((a, b) => a.x - b.x)
      let wind = 0
      for (let i = 0; i < xs.length - 1; i++) {
        wind += xs[i]!.d
        if (wind === 0) continue
        let a = xs[i]!.x - r.x, b = xs[i + 1]!.x - r.x
        if (!antialias) { a = Math.round(a); b = Math.round(b) }
        a = Math.max(0, a); b = Math.min(r.w, b)
        if (b <= a) continue
        const w = 1 / subs
        const ia = Math.floor(a), ib = Math.floor(b)
        if (ia === ib) { cov[ia]! += (b - a) * w; continue }
        cov[ia]! += (ia + 1 - a) * w
        for (let x = ia + 1; x < ib; x++) cov[x]! += w
        if (ib < r.w) cov[ib]! += (b - ib) * w
      }
    }
    const row = (y - r.y) * r.w
    for (let x = 0; x < r.w; x++) buf[row + x] = cov[x]! * 255
  }
  out.writeRect(r, buf, new TileRecorder())
  return out
}

export function rectPoints(x0: number, y0: number, x1: number, y1: number): Pt[] {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1)
  return [[ax, ay], [bx, ay], [bx, by], [ax, by]]
}

export function ellipsePoints(x0: number, y0: number, x1: number, y1: number): Pt[] {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2
  const n = Math.max(32, Math.ceil(Math.PI * (rx + ry) / 2))
  return Array.from({ length: n }, (_, i) => [cx + rx * Math.cos((i / n) * 2 * Math.PI), cy + ry * Math.sin((i / n) * 2 * Math.PI)] as Pt)
}

/** Máscara llena del documento (Seleccionar todo). */
export function fullMask(w: number, h: number): TiledSurface {
  const s = new TiledSurface(1)
  const rec = new TileRecorder()
  for (let ty = 0; ty < Math.ceil(h / TILE); ty++) for (let tx = 0; tx < Math.ceil(w / TILE); tx++) {
    const d = rec.mutable(s, tx, ty)
    const ir = intersect({ x: 0, y: 0, w, h }, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })
    for (let y = 0; y < ir.h; y++) d.fill(255, y * TILE, y * TILE + ir.w)
  }
  return s
}

/** Combina una forma nueva con la selección existente. Devuelve una superficie nueva o null si queda vacía. */
export function combineSelection(existing: TiledSurface | null, shape: TiledSurface, mode: SelMode): TiledSurface | null {
  if (mode === 'replace' || (!existing && mode === 'add')) return isEmptyMask(shape) ? null : shape
  if (!existing) return null
  const out = new TiledSurface(1)
  const keys = new Set([...existing.tiles.keys(), ...shape.tiles.keys()])
  const zero = new Uint8ClampedArray(TILE * TILE)
  for (const k of keys) {
    const a = existing.tiles.get(k)?.data ?? zero, b = shape.tiles.get(k)?.data ?? zero
    const d = new Uint8ClampedArray(TILE * TILE)
    let any = false
    for (let i = 0; i < d.length; i++) {
      const v = mode === 'add' ? Math.max(a[i]!, b[i]!) : mode === 'subtract' ? (a[i]! * (255 - b[i]!)) / 255 : Math.min(a[i]!, b[i]!)
      d[i] = v
      if (d[i]) any = true
    }
    if (any) out.tiles.set(k, { data: d, version: 1 })
  }
  return isEmptyMask(out) ? null : out
}

export function isEmptyMask(s: TiledSurface) {
  for (const t of s.tiles.values()) for (let i = 0; i < t.data.length; i++) if (t.data[i]) return false
  return true
}

/** Rectángulo ajustado al contenido de una máscara (o de una capa RGBA por su alfa). */
export function contentBounds(s: TiledSurface): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const c = s.channels, a = c - 1
  for (const [k, t] of s.tiles) {
    const bx = keyTx(k) * TILE, by = keyTy(k) * TILE
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      if (!t.data[(y * TILE + x) * c + a]) continue
      x0 = Math.min(x0, bx + x); x1 = Math.max(x1, bx + x); y0 = Math.min(y0, by + y); y1 = Math.max(y1, by + y)
    }
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Valor de la máscara en un píxel (255 si no hay selección). */
export function maskAt(sel: TiledSurface | null, x: number, y: number) {
  if (!sel) return 255
  const t = sel.tiles.get(tileKey(Math.floor(x / TILE), Math.floor(y / TILE)))
  return t ? t.data[(y - Math.floor(y / TILE) * TILE) * TILE + (x - Math.floor(x / TILE) * TILE)]! : 0
}

/** Máscara (1 canal) desde un buffer del tamaño de `r`. */
export function maskFromBuffer(buf: ArrayLike<number>, r: Rect): TiledSurface {
  const s = new TiledSurface(1)
  s.writeRect(r, buf instanceof Uint8ClampedArray ? buf : Uint8ClampedArray.from(buf), new TileRecorder())
  return s
}

/** Invierte la selección dentro del documento. Sin selección no hace nada (como en Photoshop). */
export function invertSelection(sel: TiledSurface | null, w: number, h: number): TiledSurface | null {
  if (!sel) return null
  const r = { x: 0, y: 0, w, h }, buf = sel.readRect(r)
  for (let i = 0; i < buf.length; i++) buf[i] = 255 - buf[i]!
  const out = maskFromBuffer(buf, r)
  return isEmptyMask(out) ? null : out
}

/** Varita mágica: máscara de los píxeles parecidos al de (x, y) en `src` (RGBA del documento). */
export function magicWand(src: Uint8ClampedArray, w: number, h: number, x: number, y: number, tolerance: number, contiguous: boolean,
  flood: (src: Uint8ClampedArray, w: number, h: number, x: number, y: number, t: number, c: boolean) => Uint8Array): TiledSurface {
  return maskFromBuffer(flood(src, w, h, x, y, tolerance, contiguous), { x: 0, y: 0, w, h })
}
