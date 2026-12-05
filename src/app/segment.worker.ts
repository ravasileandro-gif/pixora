// Worker de segmentación (selección de sujeto / quitar fondo) con U²-Netp (Apache-2.0) en onnxruntime-web (MIT).
// La inferencia corre completa en el navegador: la imagen no sale del equipo.
import * as ort from 'onnxruntime-web/wasm'

const SIZE = 320
const base = new URL(import.meta.env.BASE_URL, self.location.origin).href
ort.env.wasm.wasmPaths = base + 'ort/'
ort.env.wasm.numThreads = 1 // sin SharedArrayBuffer: no exige aislamiento de origen
let session: Promise<ort.InferenceSession> | null = null

export interface SegmentRequest { id: number; rgba: Uint8ClampedArray; w: number; h: number }

/** Muestreo bilineal de un canal (o RGB) a otro tamaño. */
function sample(src: Float32Array | Uint8ClampedArray, sw: number, sh: number, stride: number, x: number, y: number, ch: number) {
  const fx = Math.min(sw - 1, Math.max(0, x)), fy = Math.min(sh - 1, Math.max(0, y))
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1), tx = fx - x0, ty = fy - y0
  const at = (xx: number, yy: number) => src[(yy * sw + xx) * stride + ch]!
  return (at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty) + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty
}

self.onmessage = async (e: MessageEvent<SegmentRequest>) => {
  const { id, rgba, w, h } = e.data
  try {
    session ??= ort.InferenceSession.create(base + 'models/u2netp.onnx', { executionProviders: ['wasm'] })
    const s = await session
    // Entrada: 320×320, RGB normalizado como en el entrenamiento (ImageNet), dividido por el máximo
    const input = new Float32Array(3 * SIZE * SIZE)
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225]
    let max = 1
    for (let i = 0; i < rgba.length; i += 4) max = Math.max(max, rgba[i]!, rgba[i + 1]!, rgba[i + 2]!)
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) for (let c = 0; c < 3; c++) {
      const v = sample(rgba, w, h, 4, ((x + 0.5) * w) / SIZE - 0.5, ((y + 0.5) * h) / SIZE - 0.5, c) / max
      input[c * SIZE * SIZE + y * SIZE + x] = (v - mean[c]!) / std[c]!
    }
    const out = await s.run({ [s.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
    const pred = out[s.outputNames[0]!]!.data as Float32Array
    let lo = Infinity, hi = -Infinity
    for (const v of pred) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
    const span = hi - lo || 1
    const mask = new Uint8ClampedArray(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      mask[y * w + x] = ((sample(pred, SIZE, SIZE, 1, ((x + 0.5) * SIZE) / w - 0.5, ((y + 0.5) * SIZE) / h - 0.5, 0) - lo) / span) * 255
    self.postMessage({ id, mask }, { transfer: [mask.buffer] })
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message })
  }
}
