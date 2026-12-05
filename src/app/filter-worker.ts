import type { FilterName, Img } from '../filters'
import type { FilterRequest } from '../filters/worker'

import type { Rect } from '../core/transform'

export type WorkerResult = Img & { rect?: Rect; img2?: Img }
type Pending = { resolve: (i: WorkerResult) => void; reject: (e: Error) => void }
type Payload = FilterRequest extends infer R ? R extends unknown ? Omit<R, 'id'> : never : never

/** Cliente del worker de filtros: una cola, buffers transferidos (sin copia). */
export class FilterWorker {
  private worker: Worker | null = null
  private pending = new Map<number, Pending>()
  private next = 1

  private get w() {
    if (!this.worker) {
      this.worker = new Worker(new URL('../filters/worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = (e: MessageEvent<{ id: number; img?: Img; img2?: Img; rect?: Rect; error?: string }>) => {
        const p = this.pending.get(e.data.id)
        if (!p) return
        this.pending.delete(e.data.id)
        if (e.data.img) p.resolve({ ...e.data.img, rect: e.data.rect, img2: e.data.img2 })
        else p.reject(new Error(e.data.error ?? 'Error en el filtro'))
      }
    }
    return this.worker
  }

  run(req: Payload): Promise<WorkerResult> {
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.w.postMessage({ ...req, id }, [req.img.data.buffer])
    })
  }

  filter(name: FilterName, params: Record<string, unknown>, img: Img) { return this.run({ kind: 'filter', name, params, img }) }
}
