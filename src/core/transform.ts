// Transformación libre: homografía que lleva el rectángulo origen a un cuadrilátero, y remuestreo bilineal.
// Escalar, rotar y sesgar son casos afines; distorsionar y perspectiva usan la homografía completa.

export type Pt = [number, number]
export type Quad = [Pt, Pt, Pt, Pt] // sup-izq, sup-der, inf-der, inf-izq
export type Mat3 = number[] // 9 valores, fila por fila

/** Homografía que lleva el cuadrado unidad (0,0)(1,0)(1,1)(0,1) a `q` (Heckbert). */
function unitToQuad(q: Quad): Mat3 {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
  if (Math.abs(sx) < 1e-12 && Math.abs(sy) < 1e-12) return [x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0, 1]
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2
  const den = dx1 * dy2 - dx2 * dy1
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1]
}

export function invert3(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number]
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-12) throw new Error('Transformación degenerada')
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det]
}

export function mul3(m: Mat3, n: Mat3): Mat3 {
  const o: number[] = []
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(m[r * 3]! * n[c]! + m[r * 3 + 1]! * n[3 + c]! + m[r * 3 + 2]! * n[6 + c]!)
  return o
}

export function apply3(m: Mat3, x: number, y: number): Pt {
  const w = m[6]! * x + m[7]! * y + m[8]!
  return [(m[0]! * x + m[1]! * y + m[2]!) / w, (m[3]! * x + m[4]! * y + m[5]!) / w]
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Homografía del rectángulo `src` al cuadrilátero `q`. */
export function rectToQuad(src: Rect, q: Quad): Mat3 {
  const toUnit: Mat3 = [1 / src.w, 0, -src.x / src.w, 0, 1 / src.h, -src.y / src.h, 0, 0, 1]
  return mul3(unitToQuad(q), toUnit)
}

export const rectQuad = (r: Rect): Quad => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]

export function quadBounds(q: Quad): Rect {
  const xs = q.map(p => p[0]), ys = q.map(p => p[1])
  const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys))
  return { x, y, w: Math.ceil(Math.max(...xs)) - x, h: Math.ceil(Math.max(...ys)) - y }
}

/**
 * Remuestrea `data` (RGBA del rectángulo `src`) sobre `q`. Devuelve el buffer del rectángulo envolvente.
 * Bilineal en alfa premultiplicado (sin halos), con borde transparente fuera del origen.
 */
export function warp(data: Uint8ClampedArray, src: Rect, q: Quad, channels: 1 | 4 = 4): { rect: Rect; data: Uint8ClampedArray } {
  const rect = quadBounds(q)
  const out = new Uint8ClampedArray(Math.max(0, rect.w * rect.h * channels))
  const inv = invert3(rectToQuad(src, q))
  const c = channels
  const at = (x: number, y: number, ch: number) => {
    if (x < 0 || y < 0 || x >= src.w || y >= src.h) return 0
    const o = (y * src.w + x) * c
    if (c === 1) return data[o]!
    return ch === 3 ? data[o + 3]! : (data[o + ch]! * data[o + 3]!) / 255
  }
  for (let y = 0; y < rect.h; y++) for (let x = 0; x < rect.w; x++) {
    const [u, v] = apply3(inv, rect.x + x + 0.5, rect.y + y + 0.5)
    const fx = u - src.x - 0.5, fy = v - src.y - 0.5
    if (fx < -1 || fy < -1 || fx > src.w || fy > src.h) continue
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0
    const o = (y * rect.w + x) * c
    const val = (ch: number) =>
      at(x0, y0, ch) * (1 - tx) * (1 - ty) + at(x0 + 1, y0, ch) * tx * (1 - ty) + at(x0, y0 + 1, ch) * (1 - tx) * ty + at(x0 + 1, y0 + 1, ch) * tx * ty
    if (c === 1) { out[o] = val(0); continue }
    const a = val(3)
    if (a <= 0) continue
    out[o] = (val(0) * 255) / a; out[o + 1] = (val(1) * 255) / a; out[o + 2] = (val(2) * 255) / a; out[o + 3] = a
  }
  return { rect, data: out }
}
