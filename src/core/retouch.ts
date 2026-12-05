// Herramientas de retoque por golpes (dabs). Cada golpe lee la zona actual, calcula el resultado y lo mezcla
// según la cobertura del pincel × intensidad × selección. A diferencia del pincel, el efecto se acumula al repasar.

import { TileRecorder, TiledSurface, intersect, tilesInRect, type Rect } from './surface'

export type RetouchKind = 'clone' | 'heal' | 'blur' | 'sharpen' | 'smudge' | 'dodge' | 'burn' | 'sponge'

export interface RetouchOptions {
  kind: RetouchKind
  size: number
  hardness: number // 0..1
  strength: number // 0..1
  /** Clonar y corregir: desplazamiento del origen respecto del destino. */
  offset?: [number, number]
  range?: 'shadows' | 'midtones' | 'highlights'
  sponge?: 'saturate' | 'desaturate'
}

/** Copia del documento para muestrear el origen (no cambia durante el trazo: sin realimentación). */
export interface Snapshot { w: number; h: number; data: Uint8ClampedArray }

type P4 = [number, number, number, number]
const lum = (r: number, g: number, b: number) => (0.3 * r + 0.59 * g + 0.11 * b) / 255

export class RetouchStroke {
  readonly rec = new TileRecorder()
  private last: { x: number; y: number } | null = null
  private carry = 0
  private carried: { buf: Uint8ClampedArray; r: Rect } | null = null
  private readonly s: TiledSurface
  private readonly o: RetouchOptions
  private readonly sel: TiledSurface | null
  private readonly clip: Rect
  private readonly src: Snapshot | null

  constructor(surface: TiledSurface, o: RetouchOptions, selection: TiledSurface | null, clip: Rect, source: Snapshot | null) {
    this.s = surface; this.o = o; this.sel = selection; this.clip = clip; this.src = source
  }

  addPoint(x: number, y: number, pressure: number): Set<number> {
    const dirty = new Set<number>()
    if (!this.last) { this.dab(x, y, pressure, dirty); this.last = { x, y }; return dirty }
    const { x: lx, y: ly } = this.last, dist = Math.hypot(x - lx, y - ly), step = Math.max(1, this.o.size * 0.2)
    let t = step - this.carry
    while (t <= dist) { this.dab(lx + ((x - lx) * t) / dist, ly + ((y - ly) * t) / dist, pressure, dirty); t += step }
    this.carry = dist - (t - step)
    this.last = { x, y }
    return dirty
  }

  private dab(cx: number, cy: number, pressure: number, dirty: Set<number>) {
    const o = this.o, r = Math.max(0.5, o.size / 2)
    const area = intersect(this.clip, { x: Math.floor(cx - r) - 1, y: Math.floor(cy - r) - 1, w: Math.ceil(2 * r) + 3, h: Math.ceil(2 * r) + 3 })
    if (area.w <= 0 || area.h <= 0) return
    const cur = this.s.readRect(area), out = cur.slice()
    const sel = this.sel ? this.sel.readRect(area) : null
    const inner = r * o.hardness, ramp = Math.max(r - inner, 1)
    const cov = new Float32Array(area.w * area.h)
    for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
      const d = Math.hypot(area.x + x + 0.5 - cx, area.y + y + 0.5 - cy)
      let f = Math.min(1, Math.max(0, (r - d) / ramp)); f = f * f * (3 - 2 * f)
      cov[y * area.w + x] = f * o.strength * pressure * (sel ? sel[y * area.w + x]! / 255 : 1)
    }
    const W = area.w, get = (b: Uint8ClampedArray, x: number, y: number, c: number) => b[(Math.min(area.h - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4 + c]!

    // Cambio de color medio para el pincel corrector (destino − origen bajo el golpe)
    let shift = [0, 0, 0]
    if (o.kind === 'heal' && this.src) {
      const m = [0, 0, 0, 0, 0, 0]; let n = 0
      for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
        if (cov[y * W + x]! <= 0) continue
        const p = (y * W + x) * 4, sp = this.srcIndex(area.x + x, area.y + y)
        if (sp < 0) continue
        for (let c = 0; c < 3; c++) { m[c]! += cur[p + c]!; m[3 + c]! += this.src.data[sp + c]! }
        n++
      }
      if (n) shift = [0, 1, 2].map(c => (m[c]! - m[3 + c]!) / n)
    }
    if (o.kind === 'smudge') { // arrastra el color que traía del golpe anterior
      if (!this.carried) this.carried = { buf: cur.slice(), r: area }
    }

    for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
      const k = cov[y * W + x]!
      if (k <= 0) continue
      const p = (y * W + x) * 4
      let t: P4 | null = null
      switch (o.kind) {
        case 'clone': case 'heal': {
          const sp = this.srcIndex(area.x + x, area.y + y)
          if (sp < 0) break
          const d = this.src!.data
          t = [d[sp]! + shift[0]!, d[sp + 1]! + shift[1]!, d[sp + 2]! + shift[2]!, d[sp + 3]!]
          break
        }
        case 'blur': case 'sharpen': {
          const a = [0, 0, 0, 0]
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (let c = 0; c < 4; c++) a[c]! += get(cur, x + dx, y + dy, c)
          t = o.kind === 'blur' ? (a.map(v => v / 9) as P4) : ([0, 1, 2].map(c => cur[p + c]! + (cur[p + c]! - a[c]! / 9) * 1.5).concat(cur[p + 3]!) as P4)
          break
        }
        case 'smudge': {
          const cb = this.carried!.buf, cr = this.carried!.r
          // el píxel toma el color que había en la misma posición relativa del golpe anterior: arrastra
          const ox = x, oy = y
          const q = (Math.min(cr.h - 1, Math.max(0, oy)) * cr.w + Math.min(cr.w - 1, Math.max(0, ox))) * 4
          t = [cb[q]!, cb[q + 1]!, cb[q + 2]!, cb[q + 3]!]
          break
        }
        case 'dodge': case 'burn': {
          const l = lum(cur[p]!, cur[p + 1]!, cur[p + 2]!)
          const w = o.range === 'shadows' ? (1 - l) * (1 - l) : o.range === 'highlights' ? l * l : 1 - Math.abs(2 * l - 1)
          const e = 0.5 * w
          t = [0, 1, 2].map(c => (o.kind === 'dodge' ? cur[p + c]! + (255 - cur[p + c]!) * e : cur[p + c]! * (1 - e))).concat(cur[p + 3]!) as P4
          break
        }
        case 'sponge': {
          const g = lum(cur[p]!, cur[p + 1]!, cur[p + 2]!) * 255, f = o.sponge === 'desaturate' ? 0.5 : 1.5
          t = [0, 1, 2].map(c => g + (cur[p + c]! - g) * f).concat(cur[p + 3]!) as P4
          break
        }
      }
      if (!t) continue
      if (o.kind === 'clone' || o.kind === 'heal') { // el origen se compone encima (con su alfa)
        const sa = (t[3] / 255) * k, da = cur[p + 3]! / 255, ao = sa + da * (1 - sa)
        if (ao <= 0) continue
        for (let c = 0; c < 3; c++) out[p + c] = (t[c]! * sa + cur[p + c]! * da * (1 - sa)) / ao
        out[p + 3] = ao * 255
      } else for (let c = 0; c < 4; c++) out[p + c] = cur[p + c]! + (t[c]! - cur[p + c]!) * k
    }
    if (o.kind === 'smudge') this.carried = { buf: out.slice(), r: area }
    this.s.writeRect(area, out, this.rec, true)
    tilesInRect(area, (tx, ty) => dirty.add((ty + 32768) * 65536 + (tx + 32768)))
  }

  /** Índice RGBA en la copia de origen para el píxel destino (x, y), o -1 si cae afuera. */
  private srcIndex(x: number, y: number) {
    const s = this.src, off = this.o.offset ?? [0, 0]
    if (!s) return -1
    const sx = x + off[0], sy = y + off[1]
    if (sx < 0 || sy < 0 || sx >= s.w || sy >= s.h) return -1
    return (sy * s.w + sx) * 4
  }
}

/**
 * Interpolación pull-push (Gortler et al.): rellena los valores sin peso promediando en una pirámide y volviendo
 * a subir. Aproxima la membrana (Laplace) que usa la corrección: suave y guiada solo por los bordes. O(n).
 */
export function pullPush(val: Float32Array, wt: Float32Array, w: number, h: number, c: number): Float32Array {
  if (w <= 1 && h <= 1) return val
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2)
  const v2 = new Float32Array(w2 * h2 * c), t2 = new Float32Array(w2 * h2)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = wt[y * w + x]!
    if (!k) continue
    const j = (y >> 1) * w2 + (x >> 1)
    t2[j]! += k
    for (let ch = 0; ch < c; ch++) v2[j * c + ch]! += val[(y * w + x) * c + ch]! * k
  }
  for (let j = 0; j < t2.length; j++) if (t2[j]) { for (let ch = 0; ch < c; ch++) v2[j * c + ch]! /= t2[j]!; t2[j] = Math.min(1, t2[j]!) }
  const filled = pullPush(v2, t2, w2, h2, c)
  const out = val.slice()
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = Math.min(1, wt[y * w + x]!), j = (y >> 1) * w2 + (x >> 1), i = y * w + x
    for (let ch = 0; ch < c; ch++) out[i * c + ch] = val[i * c + ch]! * k + filled[j * c + ch]! * (1 - k)
  }
  return out
}

/**
 * Parche / corrección por zona: resultado = origen + diferencia (destino − origen) interpolada desde el borde de
 * la selección hacia adentro. Así se lleva la textura del origen y el tono del entorno del destino, sin la mancha.
 */
export function healRegion(dest: Uint8ClampedArray, src: Uint8ClampedArray, mask: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const diff = new Float32Array(w * h * 3), wt = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    wt[i] = mask[i]! < 128 ? 1 : 0
    for (let c = 0; c < 3; c++) diff[i * 3 + c] = dest[i * 4 + c]! - src[i * 4 + c]!
  }
  const smooth = pullPush(diff, wt, w, h, 3)
  const out = dest.slice()
  for (let i = 0; i < w * h; i++) {
    const m = mask[i]! / 255
    if (!m) continue
    for (let c = 0; c < 3; c++) out[i * 4 + c] = dest[i * 4 + c]! + (src[i * 4 + c]! + smooth[i * 3 + c]! - dest[i * 4 + c]!) * m
  }
  return out
}
