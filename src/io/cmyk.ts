// CMYK con perfiles ICC (LittleCMS compilado a WASM, MIT). El usuario carga su perfil CMYK: los perfiles
// comerciales (FOGRA, SWOP, etc.) no se pueden redistribuir con la app.

import type { Lcms } from 'lcms-wasm'

let lcmsP: Promise<{ lcms: Lcms; m: typeof import('lcms-wasm') }> | null = null

async function getLcms() {
  lcmsP ??= (async () => {
    const m = await import('lcms-wasm')
    const wasm = (await import('lcms-wasm/dist/lcms.wasm?url')).default
    return { lcms: await m.instantiate({ locateFile: () => wasm }), m }
  })()
  return lcmsP
}

export interface CmykProfile { name: string; bytes: Uint8Array }

/** Valida que sea un perfil ICC de CMYK y devuelve su nombre. */
export async function readCmykProfile(bytes: Uint8Array): Promise<CmykProfile> {
  const { lcms, m } = await getLcms()
  const p = lcms.cmsOpenProfileFromMem(bytes, bytes.byteLength)
  if (!p) throw new Error('No es un perfil ICC válido.')
  try {
    const space = lcms.cmsGetColorSpaceASCII(p).trim()
    if (space !== 'CMYK') throw new Error(`El perfil es de ${space}, no de CMYK.`)
    return { name: lcms.cmsGetProfileInfoASCII(p, m.cmsInfoDescription, 'en', 'US') || 'Perfil CMYK', bytes }
  } finally { lcms.cmsCloseProfile(p) }
}

/** Ejecuta `fn` con transformaciones sRGB→CMYK y CMYK→sRGB (relativo colorimétrico + compensación de punto negro). */
async function withTransforms<T>(profile: CmykProfile, fn: (toCmyk: (rgb: Uint8Array, n: number) => Uint8Array, toRgb: (cmyk: Uint8Array, n: number) => Uint8Array) => T): Promise<T> {
  const { lcms, m } = await getLcms()
  const srgb = lcms.cmsCreate_sRGBProfile(), cmyk = lcms.cmsOpenProfileFromMem(profile.bytes, profile.bytes.byteLength)
  const flags = m.cmsFLAGS_BLACKPOINTCOMPENSATION, intent = m.INTENT_RELATIVE_COLORIMETRIC
  const t1 = lcms.cmsCreateTransform(srgb, m.TYPE_RGB_8, cmyk, m.TYPE_CMYK_8, intent, flags)
  const t2 = lcms.cmsCreateTransform(cmyk, m.TYPE_CMYK_8, srgb, m.TYPE_RGB_8, intent, flags)
  try {
    if (!t1 || !t2) throw new Error('No se pudo crear la transformación de color con ese perfil.')
    return fn((rgb, n) => lcms.cmsDoTransform(t1, rgb, n).slice(), (c, n) => lcms.cmsDoTransform(t2, c, n).slice())
  } finally {
    if (t1) lcms.cmsDeleteTransform(t1)
    if (t2) lcms.cmsDeleteTransform(t2)
    lcms.cmsCloseProfile(srgb); lcms.cmsCloseProfile(cmyk)
  }
}

/** LUT 3D (N³, RGB) para la prueba de color en pantalla: sRGB → CMYK del perfil → sRGB. */
export async function proofLut(profile: CmykProfile, n = 33): Promise<Uint8Array> {
  const rgb = new Uint8Array(n * n * n * 3)
  let i = 0
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    rgb[i++] = Math.round((r * 255) / (n - 1)); rgb[i++] = Math.round((g * 255) / (n - 1)); rgb[i++] = Math.round((b * 255) / (n - 1))
  }
  return withTransforms(profile, (toCmyk, toRgb) => toRgb(toCmyk(rgb, n * n * n), n * n * n))
}

/** Convierte RGBA (compuesto sobre blanco: CMYK no tiene transparencia) a CMYK de 8 bits. */
export async function rgbaToCmyk(rgba: Uint8ClampedArray, profile: CmykProfile): Promise<Uint8Array> {
  const n = rgba.length / 4, rgb = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3]! / 255
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(rgba[i * 4 + c]! * a + 255 * (1 - a))
  }
  return withTransforms(profile, toCmyk => toCmyk(rgb, n))
}

/** TIFF CMYK de 8 bits sin compresión con el perfil ICC embebido (lo abren Photoshop, InDesign, Affinity, GIMP). */
export function writeCmykTiff(cmyk: Uint8Array, w: number, h: number, icc: Uint8Array): Uint8Array {
  const entries: [tag: number, type: number, count: number, value: number | Uint8Array][] = []
  const header = 8, nTags = 14, ifdSize = 2 + nTags * 12 + 4
  let extra = header + ifdSize
  const blobs: { at: number; data: Uint8Array }[] = []
  const put = (data: Uint8Array) => { const at = extra; blobs.push({ at, data }); extra += data.length + (data.length & 1); return at }
  const u16 = (...v: number[]) => { const b = new Uint8Array(v.length * 2); const dv = new DataView(b.buffer); v.forEach((x, i) => dv.setUint16(i * 2, x, true)); return b }
  const rational = (n: number, d: number) => { const b = new Uint8Array(8); const dv = new DataView(b.buffer); dv.setUint32(0, n, true); dv.setUint32(4, d, true); return b }
  const bps = put(u16(8, 8, 8, 8)), xres = put(rational(72, 1)), yres = put(rational(72, 1)), iccAt = put(icc)
  const pixelsAt = extra
  entries.push(
    [256, 4, 1, w], [257, 4, 1, h], [258, 3, 4, bps], [259, 3, 1, 1], [262, 3, 1, 5], [273, 4, 1, pixelsAt], [277, 3, 1, 4],
    [278, 4, 1, h], [279, 4, 1, cmyk.length], [282, 5, 1, xres], [283, 5, 1, yres], [284, 3, 1, 1], [332, 3, 1, 1], [34675, 7, icc.length, iccAt],
  )
  const out = new Uint8Array(pixelsAt + cmyk.length)
  const dv = new DataView(out.buffer)
  out.set([0x49, 0x49]); dv.setUint16(2, 42, true); dv.setUint32(4, header, true)
  dv.setUint16(header, nTags, true)
  entries.sort((a, b) => a[0] - b[0]).forEach(([tag, type, count, value], i) => {
    const o = header + 2 + i * 12
    dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, count, true)
    if (type === 3 && count === 1) dv.setUint16(o + 8, value as number, true)
    else dv.setUint32(o + 8, value as number, true)
  })
  dv.setUint32(header + 2 + nTags * 12, 0, true)
  for (const b of blobs) out.set(b.data, b.at)
  out.set(cmyk, pixelsAt)
  return out
}
