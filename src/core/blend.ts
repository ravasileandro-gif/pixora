// Modos de fusión (fórmulas W3C Compositing y PDF). Esta es la referencia en CPU; render/shaders.ts tiene la
// misma lógica en GLSL y los tests de Playwright comparan ambas. El orden del array es el índice del shader.

export const BLEND_MODES = [
  { id: 'normal', label: 'Normal' },
  { id: 'dissolve', label: 'Disolver' },
  { id: 'darken', label: 'Oscurecer' },
  { id: 'multiply', label: 'Multiplicar' },
  { id: 'colorBurn', label: 'Subexposición de color' },
  { id: 'linearBurn', label: 'Subexposición lineal' },
  { id: 'darkerColor', label: 'Color más oscuro' },
  { id: 'lighten', label: 'Aclarar' },
  { id: 'screen', label: 'Trama' },
  { id: 'colorDodge', label: 'Sobreexposición de color' },
  { id: 'linearDodge', label: 'Sobreexposición lineal (añadir)' },
  { id: 'lighterColor', label: 'Color más claro' },
  { id: 'overlay', label: 'Superponer' },
  { id: 'softLight', label: 'Luz suave' },
  { id: 'hardLight', label: 'Luz fuerte' },
  { id: 'vividLight', label: 'Luz intensa' },
  { id: 'linearLight', label: 'Luz lineal' },
  { id: 'pinLight', label: 'Luz focal' },
  { id: 'hardMix', label: 'Mezcla definida' },
  { id: 'difference', label: 'Diferencia' },
  { id: 'exclusion', label: 'Exclusión' },
  { id: 'subtract', label: 'Restar' },
  { id: 'divide', label: 'Dividir' },
  { id: 'hue', label: 'Tono' },
  { id: 'saturation', label: 'Saturación' },
  { id: 'color', label: 'Color' },
  { id: 'luminosity', label: 'Luminosidad' },
] as const

export type BlendMode = (typeof BLEND_MODES)[number]['id']
export const blendIndex = (m: BlendMode) => BLEND_MODES.findIndex(b => b.id === m)

/** Ruido determinístico por píxel para Disolver (igual en el shader). */
export function dissolveNoise(x: number, y: number) {
  let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  h = (h ^ (h >>> 16)) >>> 0
  return (h & 0xffff) / 65536
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

function sep(mode: BlendMode, b: number, s: number): number {
  switch (mode) {
    case 'darken': return Math.min(b, s)
    case 'multiply': return b * s
    case 'colorBurn': return b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)
    case 'linearBurn': return clamp(b + s - 1)
    case 'lighten': return Math.max(b, s)
    case 'screen': return b + s - b * s
    case 'colorDodge': return b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s))
    case 'linearDodge': return Math.min(1, b + s)
    case 'overlay': return sep('hardLight', s, b)
    case 'softLight': {
      if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b)
      const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)
      return b + (2 * s - 1) * (d - b)
    }
    case 'hardLight': return s <= 0.5 ? b * 2 * s : sep('screen', b, 2 * s - 1)
    case 'vividLight': return s <= 0.5 ? sep('colorBurn', b, 2 * s) : sep('colorDodge', b, 2 * s - 1)
    case 'linearLight': return clamp(b + 2 * s - 1)
    case 'pinLight': return s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)
    case 'hardMix': return b + s >= 1 - 0.5 / 255 ? 1 : 0 // umbral a medio nivel de 8 bits: b + s = 1 es frecuente y la GPU no lo da exacto
    case 'difference': return Math.abs(b - s)
    case 'exclusion': return b + s - 2 * b * s
    case 'subtract': return Math.max(0, b - s)
    case 'divide': return s <= 0 ? (b <= 0 ? 0 : 1) : Math.min(1, b / s)
    default: return s
  }
}

type RGB = [number, number, number]
const lum = (c: RGB) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
function clipColor(c: RGB): RGB {
  const l = lum(c), n = Math.min(...c), x = Math.max(...c)
  let r: RGB = [...c]
  if (n < 0) r = r.map(v => l + ((v - l) * l) / (l - n)) as RGB
  if (x > 1) r = r.map(v => l + ((v - l) * (1 - l)) / (x - l)) as RGB
  return r
}
const setLum = (c: RGB, l: number) => { const d = l - lum(c); return clipColor([c[0] + d, c[1] + d, c[2] + d]) }
const sat = (c: RGB) => Math.max(...c) - Math.min(...c)
function setSat(c: RGB, s: number): RGB {
  const mx = Math.max(...c), mn = Math.min(...c)
  return c.map(v => (mx > mn ? ((v - mn) * s) / (mx - mn) : 0)) as RGB
}

/** B(Cb, Cs) para los 3 canales. */
export function blendRGB(mode: BlendMode, b: RGB, s: RGB): RGB {
  switch (mode) {
    case 'hue': return setLum(setSat(s, sat(b)), lum(b))
    case 'saturation': return setLum(setSat(b, sat(s)), lum(b))
    case 'color': return setLum(s, lum(b))
    case 'luminosity': return setLum(b, lum(s))
    case 'darkerColor': return lum(s) < lum(b) ? s : b
    case 'lighterColor': return lum(s) > lum(b) ? s : b
    default: return [sep(mode, b[0], s[0]), sep(mode, b[1], s[1]), sep(mode, b[2], s[2])]
  }
}

/**
 * Compone src sobre dst (RGBA no premultiplicado, 0..1). `x, y` solo los usa Disolver.
 * W3C: Cs' = (1 - ab) Cs + ab B(Cb, Cs);  co = as Cs' + ab Cb (1 - as);  ao = as + ab (1 - as)
 */
export function compositePixel(dst: number[], src: number[], mode: BlendMode, opacity: number, x = 0, y = 0): number[] {
  let as = src[3]! * opacity
  if (mode === 'dissolve') as = dissolveNoise(x, y) < as ? 1 : 0
  const ab = dst[3]!
  const ao = as + ab * (1 - as)
  if (ao <= 0) return [0, 0, 0, 0]
  const b: RGB = [dst[0]!, dst[1]!, dst[2]!], s: RGB = [src[0]!, src[1]!, src[2]!]
  const bl = mode === 'normal' || mode === 'dissolve' ? s : blendRGB(mode, b, s)
  const out = [0, 0, 0, ao]
  for (let i = 0; i < 3; i++) {
    const cs = (1 - ab) * s[i]! + ab * bl[i]!
    out[i] = (as * cs + ab * b[i]! * (1 - as)) / ao
  }
  return out
}
