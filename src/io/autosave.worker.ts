// Worker del autoguardado: comprime y escribe en OPFS fuera del hilo principal.
import { deflate } from './project'

export type AutosaveMsg =
  | { type: 'tiles'; tiles: { name: string; data: Uint8ClampedArray }[] }
  | { type: 'finish'; manifest: string; keep: string[]; id: number }

const dirP = navigator.storage.getDirectory().then(r => r.getDirectoryHandle('autosave', { create: true }))
let queue = Promise.resolve()

async function write(d: FileSystemDirectoryHandle, name: string, data: BlobPart) {
  const w = await (await d.getFileHandle(name, { create: true })).createWritable()
  await w.write(data)
  await w.close()
}

self.onmessage = (e: MessageEvent<AutosaveMsg>) => {
  const m = e.data
  queue = queue.then(async () => {
    const d = await dirP
    if (m.type === 'tiles') {
      for (const t of m.tiles) await write(d, t.name, await deflate(t.data) as Uint8Array<ArrayBuffer>)
      return
    }
    try {
      await write(d, 'manifest.json', m.manifest)
      const keep = new Set(m.keep)
      for await (const n of (d as unknown as { keys(): AsyncIterable<string> }).keys())
        if (n !== 'manifest.json' && !keep.has(n)) await d.removeEntry(n).catch(() => {})
      self.postMessage({ id: m.id, ok: true })
    } catch (err) {
      self.postMessage({ id: m.id, ok: false, error: (err as Error).message })
    }
  })
}
