// Worker de filtros: recibe un buffer (transferido), aplica la función pura y lo devuelve transferido.
import { warp, type Quad, type Rect } from '../core/transform'
import type { EffectSpec } from '../core/document'
import { renderEffects } from './effects'
import { growMask, runFilter, type FilterName, type Img } from './index'

export type FilterRequest =
  | { id: number; kind: 'filter'; name: FilterName; params: Record<string, unknown>; img: Img }
  | { id: number; kind: 'grow'; img: Img; radius: number }
  | { id: number; kind: 'feather'; img: Img; radius: number }
  | { id: number; kind: 'warp'; img: Img; src: Rect; quad: Quad }
  | { id: number; kind: 'effects'; img: Img; effects: EffectSpec }

self.onmessage = (e: MessageEvent<FilterRequest>) => {
  const r = e.data
  try {
    let out: Img
    if (r.kind === 'filter') out = runFilter(r.name, r.img, r.params as never)
    else if (r.kind === 'grow') out = { ...r.img, data: growMask(r.img.data, r.img.w, r.img.h, r.radius) }
    else if (r.kind === 'feather') out = runFilter('gaussianBlur', r.img, { radius: r.radius })
    else if (r.kind === 'effects') {
      const fx = renderEffects(r.img.data, r.img.w, r.img.h, r.effects)
      out = { w: r.img.w, h: r.img.h, c: 4, data: fx.below }
      self.postMessage({ id: r.id, img: out, img2: { ...out, data: fx.above } }, { transfer: [fx.below.buffer, fx.above.buffer] })
      return
    } else {
      const w = warp(r.img.data, r.src, r.quad, r.img.c)
      out = { w: w.rect.w, h: w.rect.h, c: r.img.c, data: w.data }
      self.postMessage({ id: r.id, img: out, rect: w.rect }, { transfer: [out.data.buffer] })
      return
    }
    self.postMessage({ id: r.id, img: out }, { transfer: [out.data.buffer] })
  } catch (err) {
    self.postMessage({ id: r.id, error: (err as Error).message })
  }
}
