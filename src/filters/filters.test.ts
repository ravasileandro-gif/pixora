import { describe, expect, it } from 'vitest'
import { distanceTransform, gaussianBlur, growMask, motionBlur, noise, pixelate, sharpen, type Img } from './index'

const rgba = (w: number, h: number, f: (x: number, y: number) => number[]): Img => {
  const d = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), (y * w + x) * 4)
  return { w, h, c: 4, data: d }
}
const px = (img: Img, x: number, y: number) => [...img.data.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)]

describe('filtros', () => {
  it('desenfoque gaussiano: conserva el promedio y no oscurece bordes transparentes', () => {
    const img = rgba(64, 64, x => (x < 32 ? [255, 0, 0, 255] : [0, 0, 0, 0]))
    const out = gaussianBlur(img, { radius: 4 })
    expect(px(out, 32, 10)[3]).toBeGreaterThan(80)
    expect(px(out, 32, 10)[3]).toBeLessThan(180)
    expect(px(out, 33, 10)[0]).toBe(255) // color intacto donde se esparce: sin halo oscuro
    expect(px(out, 10, 10)).toEqual([255, 0, 0, 255])
  })

  it('desenfoque de movimiento horizontal no afecta en vertical', () => {
    const img = rgba(40, 40, (x, y) => (y === 20 && x === 20 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
    const out = motionBlur(img, { angle: 0, distance: 10 })
    expect(px(out, 24, 20)[0]).toBeGreaterThan(0)
    expect(px(out, 20, 23)[0]).toBe(0)
  })

  it('enfocar aumenta el contraste del borde; con umbral alto no hace nada', () => {
    const img = rgba(20, 4, x => (x < 10 ? [100, 100, 100, 255] : [150, 150, 150, 255]))
    expect(px(sharpen(img, { amount: 200, radius: 1, threshold: 0 }), 9, 1)[0]).toBeLessThan(100)
    expect(px(sharpen(img, { amount: 200, radius: 1, threshold: 255 }), 9, 1)[0]).toBe(100)
  })

  it('ruido determinístico y pixelar en celdas uniformes', () => {
    const img = rgba(16, 16, (x, y) => [x * 16, y * 16, 128, 255])
    expect(noise(img, { amount: 20, mono: true, seed: 7 }).data).toEqual(noise(img, { amount: 20, mono: true, seed: 7 }).data)
    const p = pixelate(img, { size: 8 })
    expect(px(p, 0, 0)).toEqual(px(p, 7, 7))
    expect(px(p, 0, 0)).not.toEqual(px(p, 8, 0))
  })

  it('transformada de distancia exacta y expandir/contraer', () => {
    const w = 50, h = 50, on = new Uint8Array(w * h)
    on[25 * w + 25] = 1
    const d = distanceTransform(on, w, h)
    expect(d[25 * w + 28]).toBeCloseTo(3)
    expect(d[29 * w + 28]).toBeCloseTo(5)
    const m = new Uint8ClampedArray(w * h)
    for (let y = 20; y < 30; y++) for (let x = 20; x < 30; x++) m[y * w + x] = 255
    expect(growMask(m, w, h, 5)[25 * w + 33]).toBe(255)
    expect(growMask(m, w, h, 5)[25 * w + 36]).toBe(0)
    expect(growMask(m, w, h, -3)[25 * w + 21]).toBe(0)
    expect(growMask(m, w, h, -3)[25 * w + 25]).toBe(255)
  })
})
