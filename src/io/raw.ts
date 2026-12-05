// Revelado RAW con LibRaw compilado a WASM (libraw-wasm, ISC; LibRaw: LGPL-2.1 o CDDL-1.0). Corre en un worker
// propio de la librería: la interfaz no se traba mientras decodifica.

export const RAW_EXT = /\.(dng|cr2|cr3|crw|nef|nrw|arw|srf|sr2|orf|rw2|raf|pef|srw|x3f|3fr|erf|kdc|mos|mrw|iiq|rwl|dcr)$/i

export interface RawSettings {
  whiteBalance: 'camera' | 'auto'
  /** Exposición en pasos (EV), −2..+3. */
  exposure: number
  /** Brillo general (1 = neutro). */
  brightness: number
  /** Altas luces: 0 recortar, 1 sin recortar, 2 mezclar. */
  highlights: 0 | 1 | 2
  halfSize: boolean
  /** Sin brillo automático (para revelar «plano»). */
  noAutoBright: boolean
}

export const DEFAULT_RAW: RawSettings = { whiteBalance: 'camera', exposure: 0, brightness: 1, highlights: 0, halfSize: false, noAutoBright: false }

export interface Developed { width: number; height: number; data: Uint8ClampedArray; camera: string }

export async function developRaw(bytes: Uint8Array, s: RawSettings): Promise<Developed> {
  const LibRaw = (await import('libraw-wasm')).default
  const raw = new LibRaw()
  try {
    await raw.open(bytes.slice(), {
      useCameraWb: s.whiteBalance === 'camera', useAutoWb: s.whiteBalance === 'auto',
      expCorrec: s.exposure !== 0, expShift: Math.pow(2, Math.max(-2, Math.min(3, s.exposure))), expPreser: 0.5,
      bright: s.brightness, highlight: s.highlights, halfSize: s.halfSize, noAutoBright: s.noAutoBright,
      outputBps: 8, outputColor: 1, userQual: 3,
    })
    const meta = (await raw.metadata()) as { make?: string; model?: string } | undefined
    const img = await raw.imageData()
    if (!img || !img.width || !img.height) throw new Error('No se pudo revelar el archivo RAW.')
    const n = img.width * img.height, out = new Uint8ClampedArray(n * 4), d = img.data, c = img.colors
    const k = img.bits === 16 ? 255 / 65535 : 1
    for (let i = 0; i < n; i++) {
      out[i * 4] = d[i * c]! * k
      out[i * 4 + 1] = d[i * c + (c > 1 ? 1 : 0)]! * k
      out[i * 4 + 2] = d[i * c + (c > 2 ? 2 : 0)]! * k
      out[i * 4 + 3] = 255
    }
    return { width: img.width, height: img.height, data: out, camera: [meta?.make, meta?.model].filter(Boolean).join(' ') }
  } catch (e) {
    throw new Error('No se pudo leer el RAW: ' + (e as Error).message, { cause: e })
  } finally { raw.dispose() }
}
