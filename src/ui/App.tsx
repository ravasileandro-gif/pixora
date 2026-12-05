import { useEffect, useMemo, useRef, useState } from 'react'
import type { BackgroundFill, Editor } from '../app/editor'
import { Autosave } from '../io/autosave'
import type { ExportType } from '../io/image'
import { FILTERS, type FilterName } from '../filters'
import { MENUS, pluginsMenu, type DialogReq, type UiApi } from './actions'
import { PropertiesPanel } from './Properties'
import { Dialog, field, primary, secondary } from './Dialog'
import { BrushPanel, HistoryPanel, LayersPanel, OptionsBar, StatusBar, Toolbar } from './Panels'
import { DEFAULT_LAYOUT, Dock, useDockLayout } from './Dock'
import { ActionsPanel, BatchDialog, CanvasSizeDialog, GuideDialog, ImageSizeDialog } from './Phase4'
import { RulerFrame } from './Rulers'
import { RawDialog } from './Phase5'
import { AiDialog } from './AiDialog'
import { installShortcuts } from './shortcuts'
import { ARTIFACT } from '../app/artifact'
import { zipOne } from '../io/zip'
import { EditorContext, downloadBlob, fromHex, toHex, useEditor } from './store'
import type { EffectSpec } from '../core/document'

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
  const pluginInput = useRef<HTMLInputElement>(null)
  const iccInput = useRef<HTMLInputElement>(null)
  const [dialog, setDialog] = useState<DialogName>(null)
  const [recoverDate, setRecoverDate] = useState<Date | null>(null)
  const dialogRef = useRef<DialogName>(null)
  useEffect(() => { dialogRef.current = dialog }, [dialog])

  const dock = useDockLayout()
  const dockRef = useRef(dock)
  useEffect(() => { dockRef.current = dock })
  const ui: UiApi = useMemo(() => ({
    openDialog: d => setDialog(d),
    togglePanel: id => {
      const l = structuredClone(dockRef.current.layout)
      l.hidden = l.hidden.includes(id) ? l.hidden.filter(x => x !== id) : [...l.hidden, id]
      dockRef.current.set(l)
    },
    resetPanels: () => dockRef.current.set(structuredClone(DEFAULT_LAYOUT)),
    pickFile: kind => ({ open: openInput, layer: layerInput, plugin: pluginInput, icc: iccInput })[kind].current?.click(),
    exportCmyk: async () => {
      try { if (await downloadBlob(await ed.exportCmykTiff(), ed.fileName + '-cmyk.tif')) ed.status('TIFF CMYK exportado.') } catch (e) { ed.status((e as Error).message) }
    },
    saveProject: async () => {
      try {
        const blob = await ed.saveProjectBlob()
        // El artefacto de Claude no deja guardar .pixora: va dentro de un .zip, que Abrir también lee
        const ok = ARTIFACT
          ? await downloadBlob(new Blob([zipOne(ed.fileName + '.pixora', new Uint8Array(await blob.arrayBuffer()))]), ed.fileName + '.pixora.zip')
          : await downloadBlob(blob, ed.fileName + '.pixora')
        if (ok) ed.status('Proyecto guardado.')
      } catch (e) { ed.status((e as Error).message) }
    },
    exportPsd: async () => {
      try { if (await downloadBlob(await ed.exportPsdBlob(), ed.fileName + '.psd')) ed.status('PSD exportado.') } catch (e) { ed.status((e as Error).message) }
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
        <RulerFrame>
          <main ref={host} className="relative min-w-0 flex-1 overflow-hidden bg-[#1c1d22]" aria-label="Lienzo" />
        </RulerFrame>
        <Dock api={dock} panels={{
          properties: () => <PropertiesPanel />, brush: () => <BrushPanel />, layers: () => <LayersPanel />,
          history: () => <HistoryPanel />, actions: () => <ActionsPanel />,
        }} />
      </div>
      <StatusBar />
      <input ref={openInput} type="file" hidden accept={ARTIFACT ? 'image/png,image/jpeg,image/webp,.pixora,.zip,.psd' : 'image/png,image/jpeg,image/webp,.pixora,.zip,.psd,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,.raf,.pef,.srw'} data-testid="abrir" onChange={onFile('open')} />
      <input ref={iccInput} type="file" hidden accept=".icc,.icm" data-testid="cargar-icc" onChange={async e => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        try { await ed.setCmykProfile(new Uint8Array(await f.arrayBuffer())) } catch (err) { ed.status('Perfil no válido: ' + (err as Error).message) }
      }} />
      <input ref={pluginInput} type="file" hidden accept=".js,.mjs,text/javascript" data-testid="cargar-plugin" onChange={async e => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        try { await ed.loadPlugin(await f.text()) } catch (err) { ed.status('No se pudo cargar el plugin: ' + (err as Error).message) }
      }} />
      <input ref={layerInput} type="file" hidden accept="image/png,image/jpeg,image/webp" data-testid="importar-capa" onChange={onFile('layer')} />
      {dialog === 'new' && <NewDialog onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'recover' && recoverDate && <RecoverDialog date={recoverDate} onClose={() => setDialog(null)} />}
      {dialog === 'style' && <StyleDialog onClose={() => setDialog(null)} />}
      {dialog === 'imageSize' && <ImageSizeDialog onClose={() => setDialog(null)} />}
      {dialog === 'canvasSize' && <CanvasSizeDialog onClose={() => setDialog(null)} />}
      {dialog === 'guide' && <GuideDialog onClose={() => setDialog(null)} />}
      {dialog === 'batch' && <BatchDialog onClose={() => setDialog(null)} />}
      {dialog === 'ai' && <AiDialog onClose={() => setDialog(null)} />}
      {dialog === 'plugin' && (
        <Dialog title="Cargar plugin" onClose={() => setDialog(null)}>
          <p className="mb-2">Un plugin es un archivo JavaScript que corre con los mismos permisos que Pixora: puede leer y cambiar tus documentos. Cargá solo plugins de fuentes en las que confíes.</p>
          <p className="mb-3 text-neutral-400">Cómo escribir uno: PLUGINS.md. Ejemplo: plugins/invertir-colores.js.</p>
          <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setDialog(null)}>Cancelar</button><button type="button" className={primary} onClick={() => { setDialog(null); ui.pickFile('plugin') }}>Elegir archivo…</button></div>
        </Dialog>
      )}
      {ed.psdReport && <PsdReportDialog />}
      {ed.rawPending && <RawDialog />}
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
      <span className="mr-3 font-semibold tracking-wide text-white">Pixora</span>
      <nav aria-label="Menú principal" className="flex">
        {[...MENUS, pluginsMenu(ed)].map(m => (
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
        try { if (await downloadBlob(await ed.exportBlob(type, q / 100), `${ed.fileName}.${ext}`)) { ed.status('Imagen exportada.'); onClose() } }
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

const DEFAULT_FX: Required<EffectSpec> = {
  dropShadow: { enabled: false, color: [0, 0, 0], opacity: 0.75, angle: 120, distance: 10, size: 10, spread: 0 },
  outerGlow: { enabled: false, color: [255, 240, 170], opacity: 0.75, size: 12, spread: 0 },
  stroke: { enabled: false, color: [0, 0, 0], opacity: 1, size: 3, position: 'outside' },
}

function StyleDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor()
  const layer = ed.doc.activeLayer
  const [startIndex] = useState(() => ed.doc.history.index)
  if (!layer || layer.kind !== 'raster') return (
    <Dialog title="Estilo de capa" onClose={onClose}><p className="mb-3">Los estilos se aplican a capas de píxeles, texto o forma.</p><div className="flex justify-end"><button type="button" onClick={onClose} className={primary}>Aceptar</button></div></Dialog>
  )
  const fx: Required<EffectSpec> = { ...DEFAULT_FX, ...structuredClone(layer.effects ?? {}) } as Required<EffectSpec>
  const set = <K extends keyof EffectSpec>(k: K, v: Partial<Required<EffectSpec>[K]>) => ed.setEffects(layer.id, { ...fx, [k]: { ...fx[k], ...v } })
  const cancel = () => { if (ed.doc.history.index > startIndex) ed.undo(); onClose() }
  const num = (label: string, value: number, min: number, max: number, on: (v: number) => void, unit = '') => (
    <label className="grid grid-cols-[7rem_1fr_3rem] items-center gap-2">
      <span className="text-neutral-400">{label}</span>
      <input type="range" aria-label={label} min={min} max={max} value={value} onChange={e => on(Number(e.target.value))} className="accent-[#e0533d]" />
      <span className="text-right">{value}{unit}</span>
    </label>
  )
  const color = (label: string, c: [number, number, number], on: (c: [number, number, number]) => void) => (
    <label className="flex items-center gap-2"><span className="w-28 text-neutral-400">{label}</span><input type="color" aria-label={label} value={toHex(c)} onChange={e => on(fromHex(e.target.value))} /></label>
  )
  const head = (k: keyof EffectSpec, label: string) => (
    <label className="flex items-center gap-2 font-medium text-white">
      <input type="checkbox" aria-label={label} checked={fx[k].enabled} onChange={e => set(k, { enabled: e.target.checked })} className="accent-[#e0533d]" />{label}
    </label>
  )
  return (
    <Dialog title="Estilo de capa" onClose={cancel}>
      <div className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto pr-1">
        <section className="flex flex-col gap-1.5">
          {head('dropShadow', 'Sombra paralela')}
          {fx.dropShadow.enabled && (<>
            {color('Color de sombra', fx.dropShadow.color, c => set('dropShadow', { color: c }))}
            {num('Opacidad sombra', Math.round(fx.dropShadow.opacity * 100), 0, 100, v => set('dropShadow', { opacity: v / 100 }), ' %')}
            {num('Ángulo', fx.dropShadow.angle, -180, 180, v => set('dropShadow', { angle: v }), '°')}
            {num('Distancia', fx.dropShadow.distance, 0, 200, v => set('dropShadow', { distance: v }), ' px')}
            {num('Tamaño sombra', fx.dropShadow.size, 0, 100, v => set('dropShadow', { size: v }), ' px')}
            {num('Extensión sombra', fx.dropShadow.spread, 0, 100, v => set('dropShadow', { spread: v }), ' %')}
          </>)}
        </section>
        <section className="flex flex-col gap-1.5">
          {head('outerGlow', 'Resplandor exterior')}
          {fx.outerGlow.enabled && (<>
            {color('Color de resplandor', fx.outerGlow.color, c => set('outerGlow', { color: c }))}
            {num('Opacidad resplandor', Math.round(fx.outerGlow.opacity * 100), 0, 100, v => set('outerGlow', { opacity: v / 100 }), ' %')}
            {num('Tamaño resplandor', fx.outerGlow.size, 0, 100, v => set('outerGlow', { size: v }), ' px')}
            {num('Extensión resplandor', fx.outerGlow.spread, 0, 100, v => set('outerGlow', { spread: v }), ' %')}
          </>)}
        </section>
        <section className="flex flex-col gap-1.5">
          {head('stroke', 'Trazo')}
          {fx.stroke.enabled && (<>
            {color('Color de trazo', fx.stroke.color, c => set('stroke', { color: c }))}
            {num('Tamaño trazo', fx.stroke.size, 1, 100, v => set('stroke', { size: v }), ' px')}
            {num('Opacidad trazo', Math.round(fx.stroke.opacity * 100), 0, 100, v => set('stroke', { opacity: v / 100 }), ' %')}
            <label className="flex items-center gap-2"><span className="w-28 text-neutral-400">Posición</span>
              <select aria-label="Posición del trazo" value={fx.stroke.position} onChange={e => set('stroke', { position: e.target.value as 'outside' })} className="rounded bg-black/30 px-1">
                <option value="outside">Fuera</option><option value="inside">Dentro</option><option value="center">Centro</option>
              </select>
            </label>
          </>)}
        </section>
      </div>
      <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={cancel} className={secondary}>Cancelar</button><button type="button" onClick={onClose} className={primary}>Aceptar</button></div>
    </Dialog>
  )
}

function PsdReportDialog() {
  const ed = useEditor()
  const r = ed.psdReport!
  const close = () => ed.clearPsdReport()
  const list = (title: string, items: string[], cls: string) => items.length ? (
    <section><h3 className={'mb-1 font-medium ' + cls}>{title} ({items.length})</h3><ul className="ml-4 list-disc space-y-0.5">{items.map((t, i) => <li key={i}>{t}</li>)}</ul></section>
  ) : null
  const clean = !r.lost.length && !r.rasterized.length
  return (
    <Dialog title={r.title} onClose={close}>
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto" role="region" aria-label="Informe de compatibilidad">
        {clean && <p>Se conservó todo sin cambios.</p>}
        {list('No se conservó', r.lost, 'text-[#ff8a75]')}
        {list('Quedó como imagen (no editable)', r.rasterized, 'text-[#ffd27a]')}
        <p className="text-neutral-400">Detalle completo en COMPATIBILIDAD_PSD.md.</p>
      </div>
      <div className="mt-3 flex justify-end"><button type="button" onClick={close} className={primary}>Entendido</button></div>
    </Dialog>
  )
}
