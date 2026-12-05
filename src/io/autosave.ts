// Autoguardado incremental en OPFS: un archivo por tile (nombre único por versión) + manifest.json.
// Solo se escriben los tiles nuevos o cambiados; al final se borran los que el manifiesto ya no usa.

import type { PigmentoDocument } from '../core/document'
import type { TiledSurface } from '../core/surface'
import type { AutosaveMsg } from './autosave.worker'
import { buildHeader, docFromHeader, validateHeader } from './project'

const DIR = 'autosave'
const session = Math.random().toString(36).slice(2, 8)

async function dir(create = true) {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle(DIR, { create })
}

export const autosaveSupported = () => typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory

export class Autosave {
  private written = new Set<string>()
  private running: Promise<void> | null = null
  lastSaved: Date | null = null

  /** Guarda el documento; si ya hay un guardado en curso, espera a que termine. */
  async save(doc: PigmentoDocument) {
    while (this.running) await this.running
    this.running = this.run(doc).finally(() => { this.running = null })
    return this.running
  }

  private worker: Worker | null = null
  private reqId = 0

  private async run(doc: PigmentoDocument) {
    // La compresión y las escrituras van en un worker; acá solo se arma la foto y se mandan copias en tandas
    this.worker ??= new Worker(new URL('./autosave.worker.ts', import.meta.url), { type: 'module' })
    const worker = this.worker
    const used = new Set<string>()
    const name = (s: TiledSurface, key: number) => `${session}_${s.id}_${key}_${s.tiles.get(key)!.version}.bin`
    const files: string[] = []
    const pending: { name: string; data: Uint8ClampedArray }[] = []
    const header = await buildHeader(doc, async (s, key) => {
      const n = name(s, key)
      used.add(n)
      if (!this.written.has(n)) pending.push({ name: n, data: s.tiles.get(key)!.data })
      files.push(n)
      // En el manifiesto, el "offset" es el índice del archivo en `files`
      return [key, files.length - 1, 0]
    })
    for (let i = 0; i < pending.length; i += 8) {
      const batch = pending.slice(i, i + 8).map(t => ({ name: t.name, data: t.data.slice() }))
      worker.postMessage({ type: 'tiles', tiles: batch } satisfies AutosaveMsg, batch.map(t => t.data.buffer))
      for (const t of batch) this.written.add(t.name)
      await new Promise(r => setTimeout(r, 0)) // ceder el hilo entre tandas
    }
    const id = ++this.reqId
    const done = new Promise<void>((resolve, reject) => {
      const on = (e: MessageEvent<{ id: number; ok: boolean; error?: string }>) => {
        if (e.data.id !== id) return
        worker.removeEventListener('message', on)
        if (e.data.ok) resolve()
        else reject(new Error(e.data.error))
      }
      worker.addEventListener('message', on)
    })
    worker.postMessage({ type: 'finish', id, keep: [...used], manifest: JSON.stringify({ header, files, savedAt: new Date().toISOString() }) } satisfies AutosaveMsg)
    await done
    for (const n of this.written) if (!used.has(n)) this.written.delete(n)
    this.lastSaved = new Date()
  }

  /** Fecha del último autoguardado disponible, o null. */
  static async peek(): Promise<Date | null> {
    if (!autosaveSupported()) return null
    try {
      const m = await (await (await dir(false)).getFileHandle('manifest.json')).getFile()
      return new Date((JSON.parse(await m.text()) as { savedAt: string }).savedAt)
    } catch { return null }
  }

  static async restore(): Promise<PigmentoDocument> {
    const d = await dir(false)
    const m = JSON.parse(await (await (await d.getFileHandle('manifest.json')).getFile()).text()) as { header: unknown; files: string[] }
    const header = validateHeader(m.header)
    return docFromHeader(header, async ([, idx]) => {
      const n = m.files[idx]
      if (typeof n !== 'string') throw new Error('Autoguardado dañado.')
      return new Uint8Array(await (await (await d.getFileHandle(n)).getFile()).arrayBuffer())
    })
  }

  static async clear() {
    if (!autosaveSupported()) return
    const root = await navigator.storage.getDirectory()
    await root.removeEntry(DIR, { recursive: true }).catch(() => {})
  }
}
