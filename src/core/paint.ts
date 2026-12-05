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
  // ---- dinámicas (opcionales) ----
  /** 0..1: cuánto se acumula cada golpe; 1 = la opacidad es un techo (sin acumular). */
  flow?: number
  sizeJitter?: number    // 0..1
  opacityJitter?: number // 0..1
  scatter?: number       // desplazamiento al azar, en diámetros (0..2)
  roundness?: number     // 0.05..1 (elipse)
  angle?: number         // grados
  seed?: number
}

/** Generador determinístico (mulberry32): el mismo trazo con la misma semilla da el mismo resultado. */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/**
 * Un trazo. Acumula la cobertura máxima por píxel (la opacidad no se suma dentro del mismo trazo) y recalcula
 * cada píxel desde su estado previo, así un trazo nunca supera su opacidad. El estado previo lo guarda el
 * TileRecorder, que además arma el diff para deshacer.
 */
export class Stroke {
  readonly rec: TileRecorder
  private readonly cover = new Map<number, Float32Array>()
  private readonly surface: TiledSurface
  private readonly opts: BrushOptions
  private readonly selection: TiledSurface | null
  private readonly clip: Rect
  private last: { x: number; y: number; p: number } | null = null
  private readonly rand: () => number
  private carry = 0

  /** `rec` permite juntar varios trazos en un solo paso de historial. */
  constructor(surface: TiledSurface, opts: BrushOptions, selection: TiledSurface | null, clip: Rect, rec = new TileRecorder()) {
    this.rec = rec
    this.rand = rng(opts.seed ?? 1)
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
    const o = this.opts, rand = this.rand
    let r = Math.max(0.5, (o.size / 2) * (o.pressureSize ? pressure : 1))
    let amount = o.pressureOpacity ? pressure : 1
    if (o.sizeJitter) r = Math.max(0.5, r * (1 - o.sizeJitter * rand()))
    if (o.opacityJitter) amount *= 1 - o.opacityJitter * rand()
    if (o.scatter) { const a = rand() * Math.PI * 2, d = rand() * o.scatter * o.size; cx += Math.cos(a) * d; cy += Math.sin(a) * d }
    const round = Math.min(1, Math.max(0.05, o.roundness ?? 1)), ang = ((o.angle ?? 0) * Math.PI) / 180
    const cs = Math.cos(ang), sn = Math.sin(ang)
    const flow = o.flow ?? 1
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
        let dx = x + 0.5 - cx, dy = y + 0.5 - cy
        if (round < 1) { const u = dx * cs + dy * sn, v = -dx * sn + dy * cs; dx = u; dy = v / round }
        const dist = Math.hypot(dx, dy)
        let f: number
        if (o.aliased) f = dist < r ? 1 : 0
        else { f = Math.min(1, Math.max(0, (r - dist) / ramp)); f = f * f * (3 - 2 * f) }
        if (f <= 0) continue
        const i = (y - ty * TILE) * TILE + (x - tx * TILE)
        // Flujo 100 %: la opacidad es un techo (cobertura máxima). Menos flujo: cada golpe suma un poco
        const c = flow >= 1 ? f * amount : cov[i]! + (1 - cov[i]!) * f * amount * flow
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

export type RGBA = [number, number, number, number]

/** Degradé lineal o radial de c0 (en p0) a c1 (en p1), como buffer RGBA del rectángulo. */
export function gradientBuffer(r: Rect, p0: [number, number], p1: [number, number], type: 'linear' | 'radial', c0: RGBA, c1: RGBA): Uint8ClampedArray {
  const out = new Uint8ClampedArray(r.w * r.h * 4)
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len2 = Math.max(1e-9, dx * dx + dy * dy), len = Math.sqrt(len2)
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const px = r.x + x + 0.5 - p0[0], py = r.y + y + 0.5 - p0[1]
    const t = Math.min(1, Math.max(0, type === 'linear' ? (px * dx + py * dy) / len2 : Math.hypot(px, py) / len))
    // Interpolación en premultiplicado: un degradé a transparente no se oscurece en el medio
    const a = c0[3] + (c1[3] - c0[3]) * t, o = (y * r.w + x) * 4
    if (a <= 0) continue
    for (let c = 0; c < 3; c++) out[o + c] = (c0[c]! * c0[3] + (c1[c]! * c1[3] - c0[c]! * c0[3]) * t) / a
    out[o + 3] = a * 255
  }
  return out
}

/** Compone un buffer RGBA en modo normal sobre la superficie (o en gris si es una máscara), con selección y opacidad. */
export function compositeBuffer(surface: TiledSurface, rec: TileRecorder, r: Rect, buf: Uint8ClampedArray, selection: TiledSurface | null, opacity: number): Set<number> {
  const dirty = new Set<number>()
  tilesInRect(r, (tx, ty) => {
    const key = tileKey(tx, ty)
    const sel = selection ? selection.tiles.get(key)?.data ?? null : undefined
    if (sel === null) return
    const ir = intersect(r, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })
    const before = rec.before(surface, key)
    const d = rec.mutable(surface, tx, ty)
    for (let y = ir.y; y < ir.y + ir.h; y++) for (let x = ir.x; x < ir.x + ir.w; x++) {
      const i = (y - ty * TILE) * TILE + (x - tx * TILE), s = ((y - r.y) * r.w + (x - r.x)) * 4
      const a = (buf[s + 3]! / 255) * opacity * (sel ? sel[i]! / 255 : 1)
      if (a <= 0) continue
      writePixel(d, before, i, a, { color: [buf[s]!, buf[s + 1]!, buf[s + 2]!], erase: false } as BrushOptions, surface)
    }
    dirty.add(key)
  })
  return dirty
}

/**
 * Crecimiento de región para la selección rápida: desde los píxeles del disco (cx, cy, radio), inunda los
 * vecinos cuyo color está a menos de `tolerance` del promedio del disco, dentro de `window`. Devuelve máscara del window.
 */
export function growRegion(src: Uint8ClampedArray, w: number, cx: number, cy: number, radius: number, tolerance: number, win: Rect): Uint8Array {
  const mask = new Uint8Array(win.w * win.h)
  let n = 0
  const mean = [0, 0, 0]
  const seeds: number[] = []
  for (let y = Math.max(win.y, Math.floor(cy - radius)); y <= Math.min(win.y + win.h - 1, Math.ceil(cy + radius)); y++)
    for (let x = Math.max(win.x, Math.floor(cx - radius)); x <= Math.min(win.x + win.w - 1, Math.ceil(cx + radius)); x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > radius) continue
      const p = (y * w + x) * 4
      mean[0]! += src[p]!; mean[1]! += src[p + 1]!; mean[2]! += src[p + 2]!; n++
      seeds.push(x, y)
    }
  if (!n) return mask
  const m0 = mean[0]! / n, m1 = mean[1]! / n, m2 = mean[2]! / n
  const ok = (x: number, y: number) => {
    const p = (y * w + x) * 4
    return Math.max(Math.abs(src[p]! - m0), Math.abs(src[p + 1]! - m1), Math.abs(src[p + 2]! - m2)) <= tolerance
  }
  const stack = seeds
  while (stack.length) {
    const y = stack.pop()!, x = stack.pop()!
    const i = (y - win.y) * win.w + (x - win.x)
    if (mask[i]) continue
    mask[i] = 255
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const)
      if (nx >= win.x && ny >= win.y && nx < win.x + win.w && ny < win.y + win.h && !mask[(ny - win.y) * win.w + (nx - win.x)] && ok(nx, ny)) stack.push(nx, ny)
  }
  return mask
}
