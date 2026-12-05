import { useRef, useState } from 'react'
import { describeStep } from '../app/macros'
import type { ExportType } from '../io/image'
import { Dialog, field, primary, secondary } from './Dialog'
import { Panel } from './Panels'
import { downloadBlob, useEditor } from './store'

const small = 'rounded px-2 py-0.5 hover:bg-white/10 disabled:opacity-40'

export function ActionsPanel() {
  const ed = useEditor()
  const [name, setName] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const rec = ed.recording
  return (
    <Panel title="Acciones">
      <div className="flex flex-col gap-2 px-2 py-2">
        {rec ? (
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#e0533d]" aria-hidden="true" />
            <span className="flex-1 truncate">Grabando «{rec.name}» ({rec.steps.length} pasos)</span>
            <button type="button" className={small} onClick={() => ed.stopRecording()}>Detener</button>
          </div>
        ) : (
          <form className="flex gap-1" onSubmit={e => { e.preventDefault(); ed.startRecording(name); setName('') }}>
            <input aria-label="Nombre de la acción" placeholder="Nombre de la acción" value={name} onChange={e => setName(e.target.value)} className="min-w-0 flex-1 rounded bg-black/30 px-1" />
            <button type="submit" className={small}>Grabar</button>
          </form>
        )}
        <ul aria-label="Acciones guardadas" className="max-h-56 overflow-y-auto">
          {ed.macros.map(m => (
            <li key={m.id}>
              <div className={`flex items-center gap-1 rounded px-1 ${sel === m.id ? 'bg-[#e0533d]/25' : 'hover:bg-white/5'}`}>
                <button type="button" className="w-4 text-neutral-400" aria-label={open === m.id ? 'Ocultar pasos' : 'Ver pasos'} onClick={() => setOpen(open === m.id ? null : m.id)}>{open === m.id ? '▾' : '▸'}</button>
                <button type="button" className="flex-1 truncate py-1 text-left" onClick={() => setSel(m.id)}>{m.name}</button>
                <span className="text-neutral-500">{m.steps.length}</span>
              </div>
              {open === m.id && <ol className="ml-6 list-decimal text-neutral-400">{m.steps.map((s, i) => <li key={i}>{describeStep(s)}</li>)}</ol>}
            </li>
          ))}
          {!ed.macros.length && <li className="px-1 text-neutral-500">Sin acciones. Escribí un nombre y tocá Grabar.</li>}
        </ul>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={small} disabled={!sel || !!rec} onClick={() => sel && ed.play(sel).catch(e => ed.status((e as Error).message))}>Reproducir</button>
          <button type="button" className={small} disabled={!sel} onClick={() => { if (sel) { ed.deleteMacro(sel); setSel(null) } }}>Eliminar</button>
          <button type="button" className={small} disabled={!ed.macros.length} onClick={() => { downloadBlob(ed.exportMacros(), 'acciones-pixora.json').catch(e => ed.status((e as Error).message)) }}>Exportar</button>
          <button type="button" className={small} onClick={() => file.current?.click()}>Importar</button>
          <input ref={file} type="file" hidden accept=".json,application/json" data-testid="importar-acciones" onChange={async e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try { ed.status(`Se importaron ${ed.importMacros(await f.text())} acciones.`) } catch (err) { ed.status((err as Error).message) }
          }} />
        </div>
      </div>
    </Panel>
  )
}

export function ImageSizeDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor()
  const [w, setW] = useState(ed.doc.width)
  const [h, setH] = useState(ed.doc.height)
  const [keep, setKeep] = useState(true)
  const ratio = ed.doc.height / ed.doc.width
  const valid = w >= 1 && h >= 1 && w <= 30000 && h <= 30000
  return (
    <Dialog title="Tamaño de imagen" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (valid) { void ed.imageSize(w, h, keep); onClose() } }}>
        <div className="grid grid-cols-2 gap-2">
          <label>Ancho (px)<input type="number" min={1} max={30000} value={w} onChange={e => { const v = Number(e.target.value); setW(v); if (keep) setH(Math.max(1, Math.round(v * ratio))) }} className={field} /></label>
          <label>Alto (px)<input type="number" min={1} max={30000} value={h} onChange={e => { const v = Number(e.target.value); setH(v); if (keep) setW(Math.max(1, Math.round(v / ratio))) }} className={field} /></label>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} className="accent-[#e0533d]" />Mantener proporciones</label>
        <p className="text-neutral-400">Remuestreo bilineal. Textos y formas se escalan sin perder calidad.</p>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancelar</button><button type="submit" disabled={!valid} className={primary}>Aceptar</button></div>
      </form>
    </Dialog>
  )
}

const ANCHORS: [number, number][] = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]]

export function CanvasSizeDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor()
  const [w, setW] = useState(ed.doc.width)
  const [h, setH] = useState(ed.doc.height)
  const [anchor, setAnchor] = useState(4)
  const valid = w >= 1 && h >= 1 && w <= 30000 && h <= 30000
  return (
    <Dialog title="Tamaño de lienzo" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (valid) { const [ax, ay] = ANCHORS[anchor]!; ed.canvasSize(w, h, ax, ay); onClose() } }}>
        <div className="grid grid-cols-2 gap-2">
          <label>Ancho (px)<input type="number" min={1} max={30000} value={w} onChange={e => setW(Number(e.target.value))} className={field} /></label>
          <label>Alto (px)<input type="number" min={1} max={30000} value={h} onChange={e => setH(Number(e.target.value))} className={field} /></label>
        </div>
        <fieldset className="flex items-center gap-3"><legend className="mb-1">Ancla</legend>
          <div className="grid grid-cols-3 gap-0.5" role="radiogroup" aria-label="Ancla">
            {ANCHORS.map((_, i) => <button key={i} type="button" role="radio" aria-checked={anchor === i} aria-label={`Ancla ${i + 1}`} onClick={() => setAnchor(i)} className={`h-5 w-5 rounded-sm ${anchor === i ? 'bg-[#e0533d]' : 'bg-white/10 hover:bg-white/20'}`} />)}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancelar</button><button type="submit" disabled={!valid} className={primary}>Aceptar</button></div>
      </form>
    </Dialog>
  )
}

export function GuideDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor()
  const [axis, setAxis] = useState<'x' | 'y'>('x')
  const [pos, setPos] = useState(0)
  return (
    <Dialog title="Nueva guía" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); ed.addGuide(axis, pos); onClose() }}>
        <label>Orientación<select value={axis} onChange={e => setAxis(e.target.value as 'x')} className={field}><option value="x">Vertical</option><option value="y">Horizontal</option></select></label>
        <label>Posición (px)<input type="number" value={pos} onChange={e => setPos(Number(e.target.value))} className={field} /></label>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancelar</button><button type="submit" className={primary}>Aceptar</button></div>
      </form>
    </Dialog>
  )
}

type DirHandle = { getFileHandle(n: string, o: { create: boolean }): Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }> }

export function BatchDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor()
  const [files, setFiles] = useState<File[]>([])
  const [macro, setMacro] = useState(ed.macros[0]?.id ?? '')
  const [type, setType] = useState<ExportType>('image/png')
  const [q, setQ] = useState(90)
  const [dir, setDir] = useState<DirHandle | null>(null)
  const [state, setState] = useState<{ i: number; name: string } | null>(null)
  const [errors, setErrors] = useState<string[] | null>(null)
  const canPickDir = 'showDirectoryPicker' in window
  const run = async () => {
    const write = async (name: string, blob: Blob) => {
      if (dir) { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(blob); await w.close() }
      else await downloadBlob(blob, name)
    }
    setErrors(await ed.batch(files, macro, type, q / 100, write, (i, name) => setState({ i, name })))
  }
  const busy = state !== null && errors === null
  return (
    <Dialog title="Procesar por lotes" onClose={() => { if (!busy) onClose() }}>
      <div className="flex flex-col gap-3">
        {!ed.macros.length && <p className="text-[#ffd27a]">Primero grabá una acción en el panel Acciones (Ventana › Acciones).</p>}
        <label>Acción<select value={macro} onChange={e => setMacro(e.target.value)} className={field} aria-label="Acción a aplicar">{ed.macros.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Imágenes<input type="file" multiple accept="image/png,image/jpeg,image/webp,.psd,.pixora" data-testid="lote-archivos" onChange={e => setFiles([...(e.target.files ?? [])])} className={field} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label>Formato<select value={type} onChange={e => setType(e.target.value as ExportType)} className={field}><option value="image/png">PNG</option><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option></select></label>
          {type !== 'image/png' && <label>Calidad: {q}<input type="range" min={1} max={100} value={q} onChange={e => setQ(Number(e.target.value))} className="w-full accent-[#e0533d]" /></label>}
        </div>
        {canPickDir ? (
          <div className="flex items-center gap-2">
            <button type="button" className={secondary} onClick={async () => { try { setDir(await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ mode: 'readwrite' })) } catch { /* cancelado */ } }}>Elegir carpeta de salida…</button>
            <span className="text-neutral-400">{dir ? 'Carpeta elegida' : 'Sin carpeta: se descargan'}</span>
          </div>
        ) : <p className="text-neutral-400">Los resultados se descargan (este navegador no permite elegir carpeta).</p>}
        {state && <p aria-live="polite">{errors === null ? `Procesando ${state.i + 1} de ${files.length}: ${state.name}` : `Listo: ${files.length - errors.length} de ${files.length} procesadas.`}</p>}
        {errors?.map((e, i) => <p key={i} className="text-[#ff8a75]">{e}</p>)}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={secondary}>{errors ? 'Cerrar' : 'Cancelar'}</button>
          {!errors && <button type="button" disabled={busy || !files.length || !macro} onClick={() => { void run() }} className={primary}>Procesar</button>}
        </div>
      </div>
    </Dialog>
  )
}
