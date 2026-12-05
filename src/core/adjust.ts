// Ajustes de color. Referencia en CPU; render/shaders.ts los replica. Brillo/contraste, niveles y curvas se
// reducen a una LUT de 256 valores por canal (R, G, B); tono/saturación y equilibrio de color son fórmulas.

export interface LevelsChannel { inBlack: number; inWhite: number; gamma: number; outBlack: number; outWhite: number }
export type CurvePoint = [number, number] // 0..255

export type Adjustment =
  | { type: 'brightnessContrast'; brightness: number; contrast: number } // -150..150, -50..100
  | { type: 'levels'; rgb: LevelsChannel; r: LevelsChannel; g: LevelsChannel; b: LevelsChannel }
  | { type: 'curves'; rgb: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[] }
  | { type: 'hueSaturation'; hue: number; saturation: number; lightness: number } // -180..180, -100..100, -100..100
  | { type: 'colorBalance'; shadows: [number, number, number]; midtones: [number, number, number]; highlights: [number, number, number]; preserveLuminosity: boolean }

export type AdjustmentType = Adjustment['type']

export const ADJUSTMENT_LABELS: Record<AdjustmentType, string> = {
  brightnessContrast: 'Brillo/contraste', levels: 'Niveles', curves: 'Curvas', hueSaturation: 'Tono/saturación', colorBalance: 'Equilibrio de color',
}

const lv = (): LevelsChannel => ({ inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255 })
const line = (): CurvePoint[] => [[0, 0], [255, 255]]

export function defaultAdjustment(type: AdjustmentType): Adjustment {
  switch (type) {
    case 'brightnessContrast': return { type, brightness: 0, contrast: 0 }
    case 'levels': return { type, rgb: lv(), r: lv(), g: lv(), b: lv() }
    case 'curves': return { type, rgb: line(), r: line(), g: line(), b: line() }
    case 'hueSaturation': return { type, hue: 0, saturation: 0, lightness: 0 }
    case 'colorBalance': return { type, shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0], preserveLuminosity: true }
  }
}

/** ¿Se resuelve con una LUT por canal? */
export const isLutAdjustment = (a: Adjustment) => a.type === 'brightnessContrast' || a.type === 'levels' || a.type === 'curves'

const clamp255 = (v: number) => Math.min(255, Math.max(0, v))

function levels(v: number, c: LevelsChannel) {
  const span = Math.max(1, c.inWhite - c.inBlack)
  const t = Math.min(1, Math.max(0, (v - c.inBlack) / span))
  return clamp255(c.outBlack + Math.pow(t, 1 / Math.max(0.01, c.gamma)) * (c.outWhite - c.outBlack))
}

/** Interpolación monótona (Fritsch–Carlson) por los puntos de la curva: sin sobrepasos. */
export function curveLUT(pts: CurvePoint[]): Float64Array {
  const p = [...pts].sort((a, b) => a[0] - b[0])
  const out = new Float64Array(256)
  if (p.length < 2) { for (let i = 0; i < 256; i++) out[i] = i; return out }
  const n = p.length, d: number[] = [], m: number[] = []
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1]![1] - p[i]![1]) / Math.max(1e-6, p[i + 1]![0] - p[i]![0]))
  m.push(d[0]!)
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2)
  m.push(d[n - 2]!)
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i]! / d[i]!, b = m[i + 1]! / d[i]!, s = a * a + b * b
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]!; m[i + 1] = t * b * d[i]! }
  }
  for (let x = 0; x < 256; x++) {
    if (x <= p[0]![0]) { out[x] = p[0]![1]; continue }
    if (x >= p[n - 1]![0]) { out[x] = p[n - 1]![1]; continue }
    let i = 0
    while (x > p[i + 1]![0]) i++
    const [x0, y0] = p[i]!, [x1, y1] = p[i + 1]!, h = x1 - x0, t = (x - x0) / h
    const t2 = t * t, t3 = t2 * t
    out[x] = clamp255((2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1]!)
  }
  return out
}

/** LUT de 256×3 (R, G, B) en 0..255, para los ajustes de tipo LUT. */
export function buildLUT(a: Adjustment): Uint8Array {
  const out = new Uint8Array(256 * 4)
  const set = (f: (v: number, ch: 0 | 1 | 2) => number) => {
    for (let v = 0; v < 256; v++) for (const ch of [0, 1, 2] as const) out[v * 4 + ch] = Math.round(clamp255(f(v, ch)))
    for (let v = 0; v < 256; v++) out[v * 4 + 3] = 255
  }
  if (a.type === 'brightnessContrast') {
    // Brillo desplaza; contraste escala alrededor del gris medio (fórmula propia, documentada en COMPATIBILIDAD_PSD.md)
    const k = a.contrast >= 0 ? 1 + a.contrast / 50 : 1 + a.contrast / 100
    set(v => (v + a.brightness * 0.5 - 127.5) * k + 127.5)
  } else if (a.type === 'levels') {
    const ch = [a.r, a.g, a.b]
    set((v, c) => levels(levels(v, a.rgb), ch[c]!))
  } else if (a.type === 'curves') {
    const m = curveLUT(a.rgb), ch = [curveLUT(a.r), curveLUT(a.g), curveLUT(a.b)]
    set((v, c) => ch[c]![Math.round(m[v]!)]!)
  } else set(v => v)
  return out
}

// ---- tono/saturación y equilibrio de color (misma fórmula que el shader) ----
type RGB = [number, number, number]

export function rgbToHsl([r, g, b]: RGB): RGB {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2
  if (mx === mn) return [0, 0, l]
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn)
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
function hue2rgb(p: number, q: number, t: number) {
  t = ((t % 1) + 1) % 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}
export function hslToRgb([h, s, l]: RGB): RGB {
  if (s === 0) return [l, l, l]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)]
}
const lum = (c: RGB) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
function setLum(c: RGB, l: number): RGB {
  const d = l - lum(c)
  let r: RGB = [c[0] + d, c[1] + d, c[2] + d]
  const L = lum(r), n = Math.min(...r), x = Math.max(...r)
  if (n < 0) r = r.map(v => L + ((v - L) * L) / (L - n)) as RGB
  if (x > 1) r = r.map(v => L + ((v - L) * (1 - L)) / (x - L)) as RGB
  return r
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** Aplica un ajuste a un color RGB en 0..1. */
export function applyAdjustment(a: Adjustment, c: RGB, lut = isLutAdjustment(a) ? buildLUT(a) : null): RGB {
  if (lut) return c.map((v, i) => lut[Math.round(v * 255) * 4 + i]! / 255) as RGB
  if (a.type === 'hueSaturation') {
    const hsl = rgbToHsl(c)
    let [h, s] = hsl
    const l = hsl[2]
    h += a.hue / 360
    const sat = a.saturation / 100
    s = Math.min(1, Math.max(0, sat >= 0 ? s + (1 - s) * sat * s /* × s: los grises no ganan color */ : s * (1 + sat)))
    let out = hslToRgb([h, s, l])
    const lt = a.lightness / 100
    if (lt > 0) out = out.map(v => v + (1 - v) * lt) as RGB
    else if (lt < 0) out = out.map(v => v * (1 + lt)) as RGB
    return out
  }
  if (a.type === 'colorBalance') {
    const l = lum(c), ws = 1 - smooth(0, 0.5, l), wh = smooth(0.5, 1, l), wm = 1 - ws - wh
    const out = c.map((v, i) => Math.min(1, Math.max(0, v + (ws * a.shadows[i]! + wm * a.midtones[i]! + wh * a.highlights[i]!) / 200))) as RGB
    return a.preserveLuminosity ? setLum(out, l) : out
  }
  return c
}
