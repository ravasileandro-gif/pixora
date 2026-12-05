// Operaciones de superficies completas usadas por mover y recortar.
import { TILE, TiledSurface } from './surface'

/** Copia de `s` multiplicando el alfa por la máscara (contenido seleccionado). */
export function maskedCopy(s: TiledSurface, mask: TiledSurface): TiledSurface {
  const out = new TiledSurface(4)
  for (const [k, t] of s.tiles) {
    const m = mask.tiles.get(k)?.data
    if (!m) continue
    const d = t.data.slice()
    for (let i = 0; i < TILE * TILE; i++) d[i * 4 + 3] = (d[i * 4 + 3]! * m[i]!) / 255
    out.tiles.set(k, { data: d, version: 1 })
  }
  return out
}

/** Copia de `s` con lo seleccionado borrado (alfa × (1 − máscara)). Comparte los tiles no afectados. */
export function cutMask(s: TiledSurface, mask: TiledSurface): TiledSurface {
  const out = s.clone()
  for (const [k, t] of s.tiles) {
    const m = mask.tiles.get(k)?.data
    if (!m) continue
    const d = t.data.slice()
    for (let i = 0; i < TILE * TILE; i++) d[i * 4 + 3] = (d[i * 4 + 3]! * (255 - m[i]!)) / 255
    out.tiles.set(k, { data: d, version: 1 })
  }
  return out
}

/** `src` en modo normal sobre `dst`, en una superficie nueva (los tiles sin solapamiento se comparten). */
export function overSurface(dst: TiledSurface, src: TiledSurface): TiledSurface {
  const out = dst.clone()
  for (const [k, t] of src.tiles) {
    const b = dst.tiles.get(k)?.data
    if (!b) { out.tiles.set(k, { data: t.data, version: t.version }); continue }
    const d = new Uint8ClampedArray(TILE * TILE * 4), s = t.data
    for (let p = 0; p < d.length; p += 4) {
      const as = s[p + 3]! / 255, ab = b[p + 3]! / 255, ao = as + ab * (1 - as)
      if (ao <= 0) continue
      for (let c = 0; c < 3; c++) d[p + c] = (s[p + c]! * as + b[p + c]! * ab * (1 - as)) / ao
      d[p + 3] = ao * 255
    }
    out.tiles.set(k, { data: d, version: 1 })
  }
  return out
}

/** Claves de tile de varias superficies (para avisar qué recomponer). */
export function unionKeys(...ss: (TiledSurface | null | undefined)[]) {
  const keys = new Set<number>()
  for (const s of ss) if (s) for (const k of s.tiles.keys()) keys.add(k)
  return keys
}

