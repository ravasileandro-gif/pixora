// Filtros: funciones puras sobre buffers contiguos. Sin DOM ni dependencias: corren en el worker (y en Node, en
// los tests). Las imágenes RGBA vienen con alfa no premultiplicado; los que promedian vecinos premultiplican antes.

export interface Img { w: number; h: number; c: 1 | 4; data: Uint8ClampedArray }

export type FilterName = 'gaussianBlur' | 'motionBlur' | 'sharpen' | 'noise' | 'pixelate'
export interface FilterParams {
  gaussianBlur: { radius: number }
  motionBlur: { angle: number; distance: number }
  sharpen: { amount: number; radius: number; threshold: number }
  noise: { amount: number; mono: boolean; seed: number }
  pixelate: { size: number }
}

export const FILTERS: { [K in FilterName]: { label: string; params: { key: keyof FilterParams[K]; label: string; min: number; max: number; step?: number; unit?: string; bool?: boolean }[]; defaults: FilterParams[K]; margin: (p: FilterParams[K]) => number } } = {
  gaussianBlur: { label: 'Desenfoque gaussiano', params: [{ key: 'radius', label: 'Radio', min: 0.1, max: 250, step: 0.1, unit: 'px' }], defaults: { radius: 4 }, margin: p => Math.ceil(p.radius * 3) },
  motionBlur: {
    label: 'Desenfoque de movimiento',
    params: [{ key: 'angle', label: 'Ángulo', min: -180, max: 180, unit: '°' }, { key: 'distance', label: 'Distancia', min: 1, max: 400, unit: 'px' }],
    defaults: { angle: 0, distance: 20 }, margin: p => Math.ceil(p.distance),
  },
  sharpen: {
    label: 'Enfocar (máscara de enfoque)',
    params: [{ key: 'amount', label: 'Cantidad', min: 1, max: 500, unit: '%' }, { key: 'radius', label: 'Radio', min: 0.1, max: 100, step: 0.1, unit: 'px' }, { key: 'threshold', label: 'Umbral', min: 0, max: 255 }],
    defaults: { amount: 100, radius: 1.5, threshold: 0 }, margin: p => Math.ceil(p.radius * 3),
  },
  noise: {
    label: 'Añadir ruido',
    params: [{ key: 'amount', label: 'Cantidad', min: 0.1, max: 400, step: 0.1, unit: '%' }, { key: 'mono', label: 'Monocromático', min: 0, max: 1, bool: true }],
    defaults: { amount: 12, mono: false, seed: 1 }, margin: () => 0,
  },
  pixelate: { label: 'Pixelar (mosaico)', params: [{ key: 'size', label: 'Tamaño de celda', min: 2, max: 200, unit: 'px' }], defaults: { size: 10 }, margin: p => p.size },
}

// ---------- utilidades ----------
function premultiply(img: Img): Float32Array {
  const f = new Float32Array(img.data.length)
  if (img.c === 1) { for (let i = 0; i < f.length; i++) f[i] = img.data[i]!; return f }
  for (let p = 0; p < f.length; p += 4) {
    const a = img.data[p + 3]! / 255
    f[p] = img.data[p]! * a; f[p + 1] = img.data[p + 1]! * a; f[p + 2] = img.data[p + 2]! * a; f[p + 3] = img.data[p + 3]!
  }
  return f
}
function unpremultiply(f: Float32Array, c: 1 | 4): Uint8ClampedArray {
  const out = new Uint8ClampedArray(f.length)
  if (c === 1) { out.set(f); return out }
  for (let p = 0; p < f.length; p += 4) {
    const a = f[p + 3]!
    if (a > 0.5) { const k = 255 / a; out[p] = f[p]! * k; out[p + 1] = f[p + 1]! * k; out[p + 2] = f[p + 2]! * k }
    out[p + 3] = a
  }
  return out
}

/** Desenfoque de caja horizontal o vertical (suma móvil, O(n) sin importar el radio). Bordes: extienden el borde. */
function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, c: number, r: number, horizontal: boolean) {
  const len = horizontal ? w : h, lines = horizontal ? h : w
  const stride = horizontal ? c : w * c, step = horizontal ? w * c : c
  const k = 1 / (2 * r + 1)
  for (let line = 0; line < lines; line++) {
    const base = line * step
    for (let ch = 0; ch < c; ch++) {
      let acc = 0
      const at = (i: number) => src[base + Math.min(len - 1, Math.max(0, i)) * stride + ch]!
      for (let i = -r; i <= r; i++) acc += at(i)
      for (let i = 0; i < len; i++) {
        dst[base + i * stride + ch] = acc * k
        acc += at(i + r + 1) - at(i - r)
      }
    }
  }
}

/** Tres pasadas de caja con radios elegidos para aproximar una gaussiana de sigma dado (Kovesi). */
export function blurFloat(f: Float32Array, w: number, h: number, c: number, sigma: number) {
  if (sigma <= 0) return f
  const n = 3, wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1)
  let wl = Math.floor(wIdeal); if (wl % 2 === 0) wl--
  const wu = wl + 2, m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4))
  const tmp = new Float32Array(f.length)
  for (let i = 0; i < n; i++) {
    const r = ((i < m ? wl : wu) - 1) / 2
    if (r < 1) continue
    boxPass(f, tmp, w, h, c, r, true)
    boxPass(tmp, f, w, h, c, r, false)
  }
  return f
}

// ---------- filtros ----------
export function gaussianBlur(img: Img, p: FilterParams['gaussianBlur']): Img {
  // En Photoshop el «radio» se comporta como sigma
  return { ...img, data: unpremultiply(blurFloat(premultiply(img), img.w, img.h, img.c, p.radius), img.c) }
}

export function motionBlur(img: Img, p: FilterParams['motionBlur']): Img {
  const { w, h, c } = img, f = premultiply(img), out = new Float32Array(f.length)
  const a = (p.angle * Math.PI) / 180, dx = Math.cos(a), dy = -Math.sin(a)
  const samples = Math.max(2, Math.round(p.distance)), half = (samples - 1) / 2
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * c
    for (let s = 0; s < samples; s++) {
      const t = s - half
      const sx = Math.min(w - 1, Math.max(0, Math.round(x + dx * t))), sy = Math.min(h - 1, Math.max(0, Math.round(y + dy * t)))
      const q = (sy * w + sx) * c
      for (let ch = 0; ch < c; ch++) out[o + ch]! += f[q + ch]!
    }
    for (let ch = 0; ch < c; ch++) out[o + ch]! /= samples
  }
  return { ...img, data: unpremultiply(out, c) }
}

export function sharpen(img: Img, p: FilterParams['sharpen']): Img {
  const blurred = gaussianBlur(img, { radius: p.radius }).data, d = img.data, out = new Uint8ClampedArray(d.length)
  const k = p.amount / 100, c = img.c
  for (let i = 0; i < d.length; i++) {
    if (c === 4 && i % 4 === 3) { out[i] = d[i]!; continue }
    const diff = d[i]! - blurred[i]!
    out[i] = Math.abs(diff) >= p.threshold ? d[i]! + diff * k : d[i]!
  }
  return { ...img, data: out }
}

/** Generador determinístico (mulberry32): mismo resultado en vista previa y al aplicar. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

export function noise(img: Img, p: FilterParams['noise']): Img {
  const r = rng(p.seed), d = img.data, out = new Uint8ClampedArray(d), c = img.c, amp = (p.amount / 100) * 128
  const gauss = () => { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }
  for (let px = 0; px < d.length; px += c) {
    if (c === 4 && d[px + 3] === 0) continue
    const m = gauss() * amp
    for (let ch = 0; ch < Math.min(3, c); ch++) out[px + ch] = d[px + ch]! + (p.mono ? m : gauss() * amp)
  }
  return { ...img, data: out }
}

export function pixelate(img: Img, p: FilterParams['pixelate']): Img {
  const { w, h, c } = img, s = Math.max(1, Math.round(p.size)), f = premultiply(img), out = new Float32Array(f.length)
  for (let by = 0; by < h; by += s) for (let bx = 0; bx < w; bx += s) {
    const ex = Math.min(w, bx + s), ey = Math.min(h, by + s), n = (ex - bx) * (ey - by)
    const acc = [0, 0, 0, 0]
    for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) for (let ch = 0; ch < c; ch++) acc[ch]! += f[(y * w + x) * c + ch]!
    for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) for (let ch = 0; ch < c; ch++) out[(y * w + x) * c + ch] = acc[ch]! / n
  }
  return { ...img, data: unpremultiply(out, c) }
}

export function runFilter<K extends FilterName>(name: K, img: Img, params: FilterParams[K]): Img {
  switch (name) {
    case 'gaussianBlur': return gaussianBlur(img, params as FilterParams['gaussianBlur'])
    case 'motionBlur': return motionBlur(img, params as FilterParams['motionBlur'])
    case 'sharpen': return sharpen(img, params as FilterParams['sharpen'])
    case 'noise': return noise(img, params as FilterParams['noise'])
    case 'pixelate': return pixelate(img, params as FilterParams['pixelate'])
  }
  throw new Error('Filtro desconocido: ' + String(name))
}

// ---------- morfología de máscaras (selección: expandir, contraer) ----------
/** Distancia euclídea exacta al conjunto `on` (Felzenszwalb–Huttenlocher), O(n). */
export function distanceTransform(on: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e20, d = new Float32Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? 0 : INF
  const n = Math.max(w, h), f = new Float64Array(n), z = new Float64Array(n + 1), v = new Int32Array(n), out = new Float64Array(n)
  const pass = (len: number, get: (i: number) => number, set: (i: number, x: number) => void) => {
    for (let i = 0; i < len; i++) f[i] = get(i)
    let k = 0
    v[0] = 0; z[0] = -INF; z[1] = INF
    for (let q = 1; q < len; q++) {
      let s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
      while (s <= z[k]!) { k--; s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!) }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF
    }
    k = 0
    for (let q = 0; q < len; q++) { while (z[k + 1]! < q) k++; out[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]! }
    for (let i = 0; i < len; i++) set(i, out[i]!)
  }
  for (let x = 0; x < w; x++) pass(h, y => d[y * w + x]!, (y, val) => { d[y * w + x] = val })
  for (let y = 0; y < h; y++) pass(w, x => d[y * w + x]!, (x, val) => { d[y * w + x] = val })
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]!)
  return d
}

/** Expande (r > 0) o contrae (r < 0) una máscara 0..255 con borde suavizado. */
export function growMask(m: Uint8ClampedArray, w: number, h: number, r: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h)
  if (r >= 0) {
    const dist = distanceTransform(Uint8Array.from(m, v => (v >= 128 ? 1 : 0)), w, h)
    for (let i = 0; i < out.length; i++) out[i] = Math.max(m[i]!, Math.min(1, Math.max(0, r - dist[i]! + 0.5)) * 255)
  } else {
    const dist = distanceTransform(Uint8Array.from(m, v => (v < 128 ? 1 : 0)), w, h)
    for (let i = 0; i < out.length; i++) out[i] = Math.min(m[i]!, Math.min(1, Math.max(0, dist[i]! + r + 0.5)) * 255)
  }
  return out
}
