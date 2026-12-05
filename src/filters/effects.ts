// Estilos de capa a partir del alfa: sombra paralela, resplandor exterior y trazo. Puro (corre en el worker).
import type { EffectSpec } from '../core/document'
import { blurFloat, growMask } from './index'

/** Margen que necesitan los efectos alrededor del contenido. */
export function effectsMargin(e: EffectSpec): number {
  let m = 0
  if (e.dropShadow?.enabled) m = Math.max(m, e.dropShadow.distance + e.dropShadow.size * 2)
  if (e.outerGlow?.enabled) m = Math.max(m, e.outerGlow.size * 2)
  if (e.stroke?.enabled) m = Math.max(m, e.stroke.size)
  return Math.ceil(m) + 2
}

function blurAlpha(a: Uint8ClampedArray, w: number, h: number, sigma: number) {
  if (sigma <= 0) return a
  const f = Float32Array.from(a)
  blurFloat(f, w, h, 1, sigma)
  return Uint8ClampedArray.from(f)
}

/** Compone `color` con alfa `a × opacidad` sobre `dst` (RGBA, modo normal). */
function paint(dst: Uint8ClampedArray, a: Uint8ClampedArray, color: [number, number, number], opacity: number) {
  for (let i = 0; i < a.length; i++) {
    const sa = (a[i]! / 255) * opacity
    if (sa <= 0) continue
    const p = i * 4, da = dst[p + 3]! / 255, ao = sa + da * (1 - sa)
    for (let c = 0; c < 3; c++) dst[p + c] = (color[c]! * sa + dst[p + c]! * da * (1 - sa)) / ao
    dst[p + 3] = ao * 255
  }
}

/** Devuelve los buffers RGBA de lo que va debajo (sombra, resplandor) y encima (trazo) de la capa. */
export function renderEffects(alpha: Uint8ClampedArray, w: number, h: number, e: EffectSpec): { below: Uint8ClampedArray; above: Uint8ClampedArray } {
  const below = new Uint8ClampedArray(w * h * 4), above = new Uint8ClampedArray(w * h * 4)
  if (e.dropShadow?.enabled) {
    const s = e.dropShadow
    let a = s.spread > 0 ? growMask(alpha, w, h, (s.spread / 100) * s.size) : alpha
    a = blurAlpha(a, w, h, s.size / 2)
    const rad = (s.angle * Math.PI) / 180, dx = Math.round(-Math.cos(rad) * s.distance), dy = Math.round(Math.sin(rad) * s.distance)
    const shifted = new Uint8ClampedArray(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = x - dx, sy = y - dy
      if (sx >= 0 && sy >= 0 && sx < w && sy < h) shifted[y * w + x] = a[sy * w + sx]!
    }
    paint(below, shifted, s.color, s.opacity)
  }
  if (e.outerGlow?.enabled) {
    const g = e.outerGlow
    let a = g.spread > 0 ? growMask(alpha, w, h, (g.spread / 100) * g.size) : alpha
    a = blurAlpha(a, w, h, g.size / 2)
    paint(below, a, g.color, g.opacity)
  }
  if (e.stroke?.enabled) {
    const s = e.stroke, ring = new Uint8ClampedArray(w * h)
    const out = s.position === 'outside' ? s.size : s.position === 'center' ? s.size / 2 : 0
    const inn = s.position === 'inside' ? s.size : s.position === 'center' ? s.size / 2 : 0
    const dil = out ? growMask(alpha, w, h, out) : alpha, ero = inn ? growMask(alpha, w, h, -inn) : alpha
    for (let i = 0; i < ring.length; i++) ring[i] = s.position === 'outside' ? dil[i]! - alpha[i]! : dil[i]! - ero[i]!
    // Por fuera el trazo va debajo de la capa (no la tapa); por dentro o centrado, encima
    paint(s.position === 'outside' ? below : above, ring, s.color, s.opacity)
  }
  return { below, above }
}
