import { TILE, TileRecorder, TiledSurface, intersect, tileKey, tilesInRect, type Rect, type TileData } from './surface'

export type RGB = [number, number, number]

export interface BrushOptions {
  size: number          // diámetro en px
  hardness: number      // 0..1
  opacity: number       // 0..1, techo del trazo
  spacing: number       // fracción del diámetro entre golpes
  pressureSize: boolean
  pressureOpacity: boolean
  erase: boolean
  aliased: boolean      // lápiz: sin antialias, dureza 1
  color: RGB            // 0..255
}

/**
 * Un trazo. Acumula la cobertura máxima por píxel (la opacidad no se suma dentro del mismo trazo) y recalcula
 * cada píxel desde su estado previo, así un trazo nunca supera su opacidad. El estado previo lo guarda el
 * TileRecorder, que además arma el diff para deshacer.
 */
export class Stroke {
  readonly rec = new TileRecorder()
  private readonly cover = new Map<number, Float32Array>()
  private readonly surface: TiledSurface
  private readonly opts: BrushOptions
  private readonly selection: TiledSurface | null
  private readonly clip: Rect
  private last: { x: number; y: number; p: number } | null = null
  private carry = 0

  constructor(surface: TiledSurface, opts: BrushOptions, selection: TiledSurface | null, clip: Rect) {
    this.surface = surface
    this.opts = opts
    this.selection = selection
    this.clip = clip
  }

  /** Agrega un punto del puntero y devuelve las claves de tile que cambiaron. */
  addPoint(x: number, y: number, pressure: number): Set<number> {
    const dirty = new Set<number>()
    if (!this.last) {
      this.dab(x, y, pressure, dirty)
      this.last = { x, y, p: pressure }
      return dirty
    }
    const { x: lx, y: ly, p: lp } = this.last
    const dist = Math.hypot(x - lx, y - ly)
    const step = Math.max(1, this.opts.size * this.opts.spacing)
    let t = step - this.carry
    while (t <= dist) {
      const f = t / dist
      this.dab(lx + (x - lx) * f, ly + (y - ly) * f, lp + (pressure - lp) * f, dirty)
      t += step
    }
    this.carry = dist - (t - step)
    this.last = { x, y, p: pressure }
    return dirty
  }

  private dab(cx: number, cy: number, pressure: number, dirty: Set<number>) {
    const o = this.opts
    const r = Math.max(0.5, (o.size / 2) * (o.pressureSize ? pressure : 1))
    const amount = o.pressureOpacity ? pressure : 1
    const area = intersect(this.clip, { x: Math.floor(cx - r), y: Math.floor(cy - r), w: Math.ceil(2 * r) + 2, h: Math.ceil(2 * r) + 2 })
    const inner = o.aliased ? r : r * o.hardness
    const ramp = Math.max(r - inner, 1)
    tilesInRect(area, (tx, ty) => {
      const key = tileKey(tx, ty)
      const ir = intersect(area, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })
      let cov = this.cover.get(key)
      if (!cov) this.cover.set(key, (cov = new Float32Array(TILE * TILE)))
      const sel = this.selection ? this.selection.tiles.get(key)?.data ?? null : undefined
      if (sel === null) return // fuera de la selección
      const before = this.rec.before(this.surface, key)
      let d: TileData | null = null
      for (let y = ir.y; y < ir.y + ir.h; y++) for (let x = ir.x; x < ir.x + ir.w; x++) {
        const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
        let f: number
        if (o.aliased) f = dist < r ? 1 : 0
        else { f = Math.min(1, Math.max(0, (r - dist) / ramp)); f = f * f * (3 - 2 * f) }
        if (f <= 0) continue
        const i = (y - ty * TILE) * TILE + (x - tx * TILE)
        const c = f * amount
        if (c <= cov[i]!) continue
        cov[i] = c
        d ??= this.rec.mutable(this.surface, tx, ty)
        writePixel(d, before, i, c * o.opacity * (sel ? sel[i]! / 255 : 1), o, this.surface)
      }
      if (d) dirty.add(key)
    })
  }
}

/** Escribe el píxel i mezclando su estado previo con el color a cobertura a. En máscaras (1 canal) pinta el gris del color. */
function writePixel(d: TileData, before: TileData | null, i: number, a: number, o: BrushOptions, s: TiledSurface) {
  if (s.channels === 1) {
    const b = before ? before[i]! : s.fill, v = 0.3 * o.color[0] + 0.59 * o.color[1] + 0.11 * o.color[2]
    d[i] = b + (v - b) * a
    return
  }
  const p = i * 4
  const br = before ? before[p]! : 0, bg = before ? before[p + 1]! : 0, bb = before ? before[p + 2]! : 0
  const ba = before ? before[p + 3]! / 255 : 0
  if (o.erase) {
    d[p] = br; d[p + 1] = bg; d[p + 2] = bb; d[p + 3] = ba * (1 - a) * 255
    return
  }
  const ao = a + ba * (1 - a)
  if (ao <= 0) return
  d[p] = (o.color[0] * a + br * ba * (1 - a)) / ao
  d[p + 1] = (o.color[1] * a + bg * ba * (1 - a)) / ao
  d[p + 2] = (o.color[2] * a + bb * ba * (1 - a)) / ao
  d[p + 3] = ao * 255
}

/**
 * Rellena con color donde `mask` (del tamaño de `r`, 0..255) lo indique, multiplicado por la selección.
 * `mask` null = todo el rectángulo. Con `erase` borra en vez de pintar.
 */
export function fillMasked(surface: TiledSurface, rec: TileRecorder, r: Rect, mask: Uint8Array | null, selection: TiledSurface | null,
  color: RGB, opacity: number, erase = false): Set<number> {
  const dirty = new Set<number>()
  const o = { color, erase } as BrushOptions
  tilesInRect(r, (tx, ty) => {
    const key = tileKey(tx, ty)
    const sel = selection ? selection.tiles.get(key)?.data ?? null : undefined
    if (sel === null) return
    if (erase && !surface.tiles.has(key)) return
    const ir = intersect(r, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })
    const before = rec.before(surface, key)
    let d: TileData | null = null
    for (let y = ir.y; y < ir.y + ir.h; y++) for (let x = ir.x; x < ir.x + ir.w; x++) {
      const m = mask ? mask[(y - r.y) * r.w + (x - r.x)]! : 255
      if (!m) continue
      const i = (y - ty * TILE) * TILE + (x - tx * TILE)
      const a = (m / 255) * opacity * (sel ? sel[i]! / 255 : 1)
      if (a <= 0) continue
      d ??= rec.mutable(surface, tx, ty)
      writePixel(d, before, i, a, o, surface)
    }
    if (d) dirty.add(key)
  })
  return dirty
}

/**
 * Máscara del bote de pintura sobre un buffer RGBA del tamaño w×h. Tolerancia: diferencia máxima por canal
 * (0..255). `contiguous` = relleno por inundación desde (sx, sy); si no, todos los píxeles parecidos.
 */
export function floodMask(src: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, tolerance: number, contiguous: boolean): Uint8Array {
  const mask = new Uint8Array(w * h)
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return mask
  const s = (sy * w + sx) * 4
  const r0 = src[s]!, g0 = src[s + 1]!, b0 = src[s + 2]!, a0 = src[s + 3]!
  const match = (i: number) => {
    const p = i * 4
    // con alfa 0 el color no importa
    if (a0 === 0 && src[p + 3]! <= tolerance) return true
    return Math.abs(src[p]! - r0) <= tolerance && Math.abs(src[p + 1]! - g0) <= tolerance &&
      Math.abs(src[p + 2]! - b0) <= tolerance && Math.abs(src[p + 3]! - a0) <= tolerance
  }
  if (!contiguous) {
    for (let i = 0; i < w * h; i++) if (match(i)) mask[i] = 255
    return mask
  }
  const stack = [sx, sy]
  while (stack.length) {
    const y = stack.pop()!, x0 = stack.pop()!
    let x = x0
    while (x > 0 && !mask[y * w + x - 1] && match(y * w + x - 1)) x--
    let up = false, down = false
    for (; x < w && !mask[y * w + x] && match(y * w + x); x++) {
      mask[y * w + x] = 255
      if (y > 0) {
        const m = !mask[(y - 1) * w + x] && match((y - 1) * w + x)
        if (m && !up) stack.push(x, y - 1)
        up = m
      }
      if (y < h - 1) {
        const m = !mask[(y + 1) * w + x] && match((y + 1) * w + x)
        if (m && !down) stack.push(x, y + 1)
        down = m
      }
    }
  }
  return mask
}
