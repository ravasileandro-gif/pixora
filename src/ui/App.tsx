import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { BackgroundFill, Editor } from '../app/editor'
import { Autosave } from '../io/autosave'
import type { ExportType } from '../io/image'
import { FILTERS, type FilterName } from '../filters'
import { MENUS, type DialogReq, type UiApi } from './actions'
import { PropertiesPanel } from './Properties'
import { HistoryPanel, LayersPanel, OptionsBar, StatusBar, Toolbar } from './Panels'
import { installShortcuts } from './shortcuts'
import { EditorContext, downloadBlob, useEditor } from './store'

type DialogName = DialogReq | 'recover' | null

export function App({ editor }: { editor: Editor }) {
  return (
    <EditorContext.Provider value={editor}>
      <Shell />
    </EditorContext.Provider>
  )
}

function Shell() {
  const ed = useEditor()
  const host = useRef<HTMLDivElement>(null)
  const openInput = useRef<HTMLInputElement>(null)
  const layerInput = useRef<HTMLInputElement>(null)
  const [dialog, setDialog] = useState<DialogName>(null)
  const [recoverDate, setRecoverDate] = useState<Date | null>(null)
  const dialogRef = useRef<DialogName>(null)
  useEffect(() => { dialogRef.current = dialog }, [dialog])

  const ui: UiApi = useMemo(() => ({
    openDialog: d => setDialog(d),
    pickFile: kind => (kind === 'open' ? openInput : layerInput).current?.click(),
    saveProject: async () => {
      const blob = await ed.saveProjectBlob()
      downloadBlob(blob, ed.fileName + '.pigmento')
      ed.status('Proyecto guardado.')
    },
  }), [ed])

  useEffect(() => ed.mount(host.current!), [ed])
  useEffect(() => installShortcuts(ed, ui, () => dialogRef.current !== null), [ed, ui])
  useEffect(() => {
    Autosave.peek().then(d => { if (d) { setRecoverDate(d); setDialog('recover') } })
  }, [])

  const onFile = (kind: 'open' | 'layer') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try { await (kind === 'open' ? ed.open(f) : ed.importAsLayer(f)) } catch (err) { ed.status((err as Error).message) }
  }

  return (
    <div className="grid h-full grid-rows-[auto_auto_1fr_auto]"
      onDragOver={e => e.preventDefault()}
      onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) ed.open(f).catch(() => {}) }}>
      <MenuBar ui={ui} />
      <OptionsBar />
      <div className="flex min-h-0">
        <Toolbar />
        <main ref={host} className="relative min-w-0 flex-1 overflow-hidden bg-[#1c1d22]" aria-label="Lienzo" />
        <aside className="flex w-64 flex-col border-l border-black/40 bg-[#25272d]">
          <PropertiesPanel />
          <LayersPanel />
          <HistoryPanel />
        </aside>
      </div>
      <StatusBar />
      <input ref={openInput} type="file" hidden accept="image/png,image/jpeg,image/webp,.pigmento" data-testid="abrir" onChange={onFile('open')} />
      <input ref={layerInput} type="file" hidden accept="image/png,image/jpeg,image/webp" data-testid="importar-capa" onChange={onFile('layer')} />
      {dialog === 'new' && <NewDialog onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'recover' && recoverDate && <RecoverDialog date={recoverDate} onClose={() => setDialog(null)} />}
      {typeof dialog === 'object' && dialog && 'filter' in dialog && <FilterDialog name={dialog.filter} onClose={() => setDialog(null)} />}
      {typeof dialog === 'object' && dialog && 'modify' in dialog && <ModifyDialog kind={dialog.modify} onClose={() => setDialog(null)} />}
    </div>
  )
}

function MenuBar({ ui }: { ui: UiApi }) {
  const ed = useEditor()
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <header className="flex h-8 items-center gap-1 border-b border-black/40 bg-[#1f2126] px-2">
      <img src="/logo.svg" alt="" className="mr-2 h-5 w-5" />
      <span className="mr-3 font-semibold tracking-wide text-white">Pigmento</span>
      <nav aria-label="Menú principal" className="flex">
        {MENUS.map(m => (
          <div key={m.label} className="relative" onPointerDown={e => e.stopPropagation()}>
            <button type="button" aria-haspopup="menu" aria-expanded={open === m.label}
              onClick={() => setOpen(open === m.label ? null : m.label)} onMouseEnter={() => open && setOpen(m.label)}
              className={`rounded px-2.5 py-1 ${open === m.label ? 'bg-white/10 text-white' : 'text-neutral-300 hover:bg-white/5'}`}>{m.label}</button>
            {open === m.label && (
              <div role="menu" className="absolute left-0 top-full z-50 mt-0.5 min-w-64 rounded-md border border-black/50 bg-[#2b2d33] py-1 shadow-xl">
                {m.items.map((it, i) => it === '-' ? <hr key={i} className="my-1 border-white/10" /> : (
                  <button key={it.id} type="button" role="menuitem" disabled={it.enabled ? !it.enabled(ed) : false}
                    onClick={() => { setOpen(null); it.run(ed, ui) }}
                    className="flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left hover:bg-[#e0533d]/30 disabled:opacity-40 disabled:hover:bg-transparent">
                    <span>{it.label}</span><span className="text-neutral-500">{it.keys?.[0]}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </nav>
    </header>
  )
}

function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onPointerDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-96 rounded-lg border border-black/50 bg-[#2b2d33] p-4 shadow-2xl" onPointerDown={e => e.stopPropagation()}>
        <h2 className="mb-3 text-sm font-semibold text-white">{title}</h2>
        {children}
      </div>
    </div>
  )
}

const field = 'w-full rounded bg-black/30 px-2 py-1'
const primary = 'rounded bg-[#e0533d] px-4 py-1.5 font-medium text-white hover:bg-[#ea6550]'
const secondary = 'rounded px-4 py-1.5 text-neutral-300 hover:bg-white/10'

function NewDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor()
  const [w, setW] = useState(1920)
  const [h, setH] = useState(1080)
  const [fill, setFill] = useState<BackgroundFill>('white')
  const valid = w >= 1 && h >= 1 && w <= 30000 && h <= 30000
  const presets: [string, number, number][] = [['HD 1920×1080', 1920, 1080], ['Cuadrado 1080', 1080, 1080], ['A4 300 ppp', 2480, 3508], ['4000×4000', 4000, 4000]]
  return (
    <Dialog title="Nuevo documento" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (valid) { ed.newDocument(w, h, fill); onClose() } }}>
        <div className="flex flex-wrap gap-1">
          {presets.map(([n, pw, ph]) => <button key={n} type="button" onClick={() => { setW(pw); setH(ph) }} className="rounded bg-white/5 px-2 py-1 hover:bg-white/10">{n}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label>Ancho (px)<input type="number" min={1} max={30000} value={w} onChange={e => setW(Number(e.target.value))} className={field} /></label>
          <label>Alto (px)<input type="number" min={1} max={30000} value={h} onChange={e => setH(Number(e.target.value))} className={field} /></label>
        </div>
        <label>Fondo
          <select value={fill} onChange={e => setFill(e.target.value as BackgroundFill)} className={field}>
            <option value="white">Blanco</option><option value="transparent">Transparente</option><option value="background">Color de fondo</option>
          </select>
        </label>
        <p className="text-neutral-400">Memoria por capa llena: {((w * h * 4) / 2 ** 20).toFixed(0)} MiB</p>
        {!valid && <p className="text-[#ff8a75]">El tamaño tiene que estar entre 1 y 30 000 px.</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancelar</button><button type="submit" disabled={!valid} className={primary}>Crear</button></div>
      </form>
    </Dialog>
  )
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor()
  const [type, setType] = useState<ExportType>('image/png')
  const [q, setQ] = useState(90)
  const [busy, setBusy] = useState(false)
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type]
  return (
    <Dialog title="Exportar imagen" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={async e => {
        e.preventDefault()
        setBusy(true)
        try { downloadBlob(await ed.exportBlob(type, q / 100), `${ed.fileName}.${ext}`); ed.status('Imagen exportada.'); onClose() }
        catch (err) { ed.status('No se pudo exportar: ' + (err as Error).message); setBusy(false) }
      }}>
        <label>Formato
          <select value={type} onChange={e => setType(e.target.value as ExportType)} className={field}>
            <option value="image/png">PNG (con transparencia)</option><option value="image/jpeg">JPEG (sin transparencia, fondo blanco)</option><option value="image/webp">WebP</option>
          </select>
        </label>
        {type !== 'image/png' && <label>Calidad: {q}<input type="range" min={1} max={100} value={q} onChange={e => setQ(Number(e.target.value))} className="w-full accent-[#e0533d]" /></label>}
        <p className="text-neutral-400">{ed.doc.width} × {ed.doc.height} px, todas las capas visibles.</p>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancelar</button><button type="submit" disabled={busy} className={primary}>{busy ? 'Exportando…' : 'Exportar'}</button></div>
      </form>
    </Dialog>
  )
}

function RecoverDialog({ date, onClose }: { date: Date; onClose: () => void }) {
  const ed = useEditor()
  const [err, setErr] = useState('')
  return (
    <Dialog title="Recuperar trabajo" onClose={onClose}>
      <p className="mb-4">Hay un documento autoguardado el {date.toLocaleString()}. ¿Querés recuperarlo?</p>
      {err && <p className="mb-2 text-[#ff8a75]">{err}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondary} onClick={async () => { await Autosave.clear(); onClose() }}>Descartar</button>
        <button type="button" className={primary} onClick={async () => {
          try { ed.setDocument(await Autosave.restore(), 'Recuperado'); onClose() } catch (e) { setErr('No se pudo recuperar: ' + (e as Error).message) }
        }}>Recuperar</button>
      </div>
    </Dialog>
  )
}

function FilterDialog({ name, onClose }: { name: FilterName; onClose: () => void }) {
  const ed = useEditor()
  const def = FILTERS[name]
  const [params, setParams] = useState<Record<string, unknown>>(() => ({ ...def.defaults, seed: Math.floor(Math.random() * 1e9) }))
  const [preview, setPreview] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const timer = useRef(0)
  // Vista previa en el documento, con un respiro de 150 ms entre cambios
  useEffect(() => {
    clearTimeout(timer.current)
    if (!preview) { ed.cancelFilter(); return }
    timer.current = window.setTimeout(() => {
      setBusy(true)
      ed.previewFilter(name, params).then(() => setErr('')).catch(e => setErr((e as Error).message)).finally(() => setBusy(false))
    }, 150)
  }, [ed, name, params, preview])
  const close = (ok: boolean) => {
    clearTimeout(timer.current)
    if (ok) ed.previewFilter(name, params).then(() => ed.commitFilter(def.label)).catch(e => setErr((e as Error).message))
    else ed.cancelFilter()
    onClose()
  }
  return (
    <Dialog title={def.label} onClose={() => close(false)}>
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); close(true) }}>
        {def.params.map(p => p.bool ? (
          <label key={String(p.key)} className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(params[p.key as string])} onChange={e => setParams({ ...params, [p.key]: e.target.checked })} className="accent-[#e0533d]" />{p.label}
          </label>
        ) : (
          <label key={String(p.key)} className="flex flex-col gap-1">
            <span className="flex justify-between"><span>{p.label}</span><span className="text-neutral-400">{String(params[p.key as string])} {p.unit}</span></span>
            <input type="range" aria-label={p.label} min={p.min} max={p.max} step={p.step ?? 1} value={Number(params[p.key as string])} onChange={e => setParams({ ...params, [p.key]: Number(e.target.value) })} className="accent-[#e0533d]" />
          </label>
        ))}
        <label className="flex items-center gap-2"><input type="checkbox" checked={preview} onChange={e => setPreview(e.target.checked)} className="accent-[#e0533d]" />Vista previa {busy && <span className="text-neutral-400">(calculando…)</span>}</label>
        {err && <p className="text-[#ff8a75]">{err}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={() => close(false)} className={secondary}>Cancelar</button><button type="submit" className={primary}>Aplicar</button></div>
      </form>
    </Dialog>
  )
}

function ModifyDialog({ kind, onClose }: { kind: 'expand' | 'contract' | 'feather'; onClose: () => void }) {
  const ed = useEditor()
  const [r, setR] = useState(kind === 'feather' ? 5 : 4)
  const title = { expand: 'Expandir selección', contract: 'Contraer selección', feather: 'Calar selección' }[kind]
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); void ed.modifySelection(kind, r); onClose() }}>
        <label>{kind === 'feather' ? 'Radio de calado (px)' : 'Cantidad (px)'}<input type="number" min={1} max={500} value={r} onChange={e => setR(Math.max(1, Math.min(500, Number(e.target.value))))} className={field} /></label>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={secondary}>Cancelar</button><button type="submit" className={primary}>Aceptar</button></div>
      </form>
    </Dialog>
  )
}
