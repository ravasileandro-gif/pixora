// Worker de filtros: recibe un buffer (transferido), aplica la función pura y lo devuelve transferido.
import { growMask, runFilter, type FilterName, type Img } from './index'

export type FilterRequest =
  | { id: number; kind: 'filter'; name: FilterName; params: Record<string, unknown>; img: Img }
  | { id: number; kind: 'grow'; img: Img; radius: number }
  | { id: number; kind: 'feather'; img: Img; radius: number }

self.onmessage = (e: MessageEvent<FilterRequest>) => {
  const r = e.data
  try {
    let out: Img
    if (r.kind === 'filter') out = runFilter(r.name, r.img, r.params as never)
    else if (r.kind === 'grow') out = { ...r.img, data: growMask(r.img.data, r.img.w, r.img.h, r.radius) }
    else out = runFilter('gaussianBlur', r.img, { radius: r.radius })
    self.postMessage({ id: r.id, img: out }, { transfer: [out.data.buffer] })
  } catch (err) {
    self.postMessage({ id: r.id, error: (err as Error).message })
  }
}
