import { useEffect, useRef, useState } from 'react'
import { DEFAULT_RAW, type RawSettings } from '../io/raw'
import { Dialog, field, primary, secondary } from './Dialog'
import { useEditor } from './store'

/** Revelado RAW: vista previa a media resolución y ajustes básicos. */
export function RawDialog() {
  const ed = useEditor()
  const p = ed.rawPending!
  const [s, setS] = useState<RawSettings>(DEFAULT_RAW)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    const t = setTimeout(async () => {
      try {
        const { developRaw } = await import('../io/raw')
        const img = await developRaw(p.bytes, { ...s, halfSize: true })
        const c = canvas.current
        if (!alive || !c) return
        const k = Math.min(1, 360 / img.width)
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
        const bmp = await createImageBitmap(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height))
        c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
        setErr('')
      } catch (e) { if (alive) setErr((e as Error).message) }
    }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [p, s])
  const set = (patch: Partial<RawSettings>) => setS({ ...s, ...patch })
  return (
    <Dialog title={`Revelar RAW: ${p.name}`} onClose={() => { if (!busy) ed.cancelRaw() }}>
      <div className="flex flex-col gap-3">
        <canvas ref={canvas} aria-label="Vista previa del revelado" className="mx-auto max-h-60 rounded bg-black/40" />
        <label>Balance de blancos
          <select value={s.whiteBalance} onChange={e => set({ whiteBalance: e.target.value as 'camera' })} className={field}>
            <option value="camera">De la cámara</option><option value="auto">Automático</option>
          </select>
        </label>
        <label>Exposición: {s.exposure > 0 ? '+' : ''}{s.exposure} EV
          <input type="range" aria-label="Exposición" min={-2} max={3} step={0.25} value={s.exposure} onChange={e => set({ exposure: Number(e.target.value) })} className="w-full accent-[#e0533d]" />
        </label>
        <label>Brillo: {s.brightness.toFixed(2)}
          <input type="range" aria-label="Brillo" min={0.25} max={4} step={0.05} value={s.brightness} onChange={e => set({ brightness: Number(e.target.value) })} className="w-full accent-[#e0533d]" />
        </label>
        <label>Altas luces
          <select value={s.highlights} onChange={e => set({ highlights: Number(e.target.value) as 0 })} className={field}>
            <option value={0}>Recortar</option><option value={1}>Sin recortar</option><option value={2}>Mezclar</option>
          </select>
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.noAutoBright} onChange={e => set({ noAutoBright: e.target.checked })} className="accent-[#e0533d]" />Sin brillo automático</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.halfSize} onChange={e => set({ halfSize: e.target.checked })} className="accent-[#e0533d]" />Abrir a media resolución (más rápido)</label>
        {err && <p className="text-[#ff8a75]">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => ed.cancelRaw()} className={secondary}>Cancelar</button>
          <button type="button" disabled={busy} className={primary} onClick={async () => {
            setBusy(true)
            try { await ed.developPending(s) } catch (e) { setErr((e as Error).message); setBusy(false) }
          }}>{busy ? 'Revelando…' : 'Abrir'}</button>
        </div>
      </div>
    </Dialog>
  )
}
