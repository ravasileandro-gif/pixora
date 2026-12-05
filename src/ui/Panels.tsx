import { useState, type ReactNode } from 'react'
import { BLEND_MODES, type BlendMode } from '../core/blend'
import { Icon } from './icons'
import { fromHex, toHex, useEditor } from './store'

const btn = 'grid place-items-center rounded text-neutral-300 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent'

export function Toolbar() {
  const ed = useEditor()
  return (
    <nav aria-label="Herramientas" className="flex w-11 flex-col items-center gap-0.5 border-r border-black/40 bg-[#25272d] py-2">
      {ed.tools.map(t => (
        <button key={t.id} type="button" title={`${t.label} (${t.shortcut.toUpperCase()})`} aria-label={t.label} aria-pressed={ed.toolId === t.id}
          onClick={() => ed.setTool(t.id)}
          className={`${btn} h-8 w-8 ${ed.toolId === t.id ? 'bg-[#e0533d]/25 text-white ring-1 ring-[#e0533d]/70' : ''}`}>
          <Icon name={t.icon} />
        </button>
      ))}
      <div className="mt-3 flex flex-col items-center gap-1">
        <ColorSwatches />
      </div>
    </nav>
  )
}

function ColorSwatches() {
  const ed = useEditor()
  return (
    <div className="relative h-12 w-10">
      <label title="Color frontal" className="absolute left-0 top-0 h-6 w-6 cursor-pointer rounded-sm border border-white/60 shadow" style={{ background: toHex(ed.fg) }}>
        <input aria-label="Color frontal" type="color" className="sr-only" value={toHex(ed.fg)} onChange={e => ed.setFg(fromHex(e.target.value))} />
      </label>
      <label title="Color de fondo" className="absolute bottom-0 right-0 h-6 w-6 cursor-pointer rounded-sm border border-white/60 shadow" style={{ background: toHex(ed.bg) }}>
        <input aria-label="Color de fondo" type="color" className="sr-only" value={toHex(ed.bg)} onChange={e => ed.setBg(fromHex(e.target.value))} />
      </label>
      <button type="button" title="Intercambiar colores (X)" aria-label="Intercambiar colores" onClick={() => ed.swapColors()} className={`${btn} absolute -right-1 -top-1 h-4 w-4`}>
        <Icon name="swap" size={12} />
      </button>
    </div>
  )
}

export function OptionsBar() {
  const ed = useEditor()
  const tool = ed.tool
  const opts = ed.options[tool.id]!
  const ctx = ed.ctx()
  return (
    <div className="flex h-9 items-center gap-4 border-b border-black/40 bg-[#2b2d33] px-3" role="toolbar" aria-label="Opciones de herramienta">
      <span className="font-medium text-white">{tool.label}</span>
      {tool.options.map(o => {
        const v = opts[o.key]
        if (o.type === 'range') return (
          <label key={o.key} className="flex items-center gap-2">
            <span className="text-neutral-400">{o.label}</span>
            <input type="range" min={o.min} max={o.max} step={o.step ?? 1} value={Number(v)} onChange={e => ed.setOption(o.key, Number(e.target.value))} className="w-28 accent-[#e0533d]" />
            <input type="number" aria-label={o.label} min={o.min} max={o.max} value={Number(v)}
              onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) ed.setOption(o.key, Math.min(o.max, Math.max(o.min, n))) }}
              className="w-14 rounded bg-black/30 px-1 py-0.5 text-right" />
            {o.unit && <span className="text-neutral-500">{o.unit}</span>}
          </label>
        )
        if (o.type === 'checkbox') return (
          <label key={o.key} className="flex items-center gap-1.5">
            <input type="checkbox" checked={Boolean(v)} onChange={e => ed.setOption(o.key, e.target.checked)} className="accent-[#e0533d]" />
            <span>{o.label}</span>
          </label>
        )
        if (o.type === 'select') return (
          <label key={o.key} className="flex items-center gap-2">
            <span className="text-neutral-400">{o.label}</span>
            <select value={String(v)} onChange={e => ed.setOption(o.key, e.target.value)} className="rounded bg-black/30 px-1 py-0.5">
              {o.choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
        )
        return (
          <button key={o.key} type="button" disabled={o.enabled ? !o.enabled(ctx) : false} onClick={() => { o.run(ed.ctx()); ed.bump() }}
            className="rounded bg-[#e0533d] px-3 py-0.5 font-medium text-white hover:bg-[#ea6550] disabled:opacity-40">{o.label}</button>
        )
      })}
    </div>
  )
}

function Panel({ title, children, grow }: { title: string; children: ReactNode; grow?: boolean }) {
  return (
    <section aria-label={title} className={`flex min-h-0 flex-col border-b border-black/40 ${grow ? 'flex-1' : ''}`}>
      <h2 className="bg-[#2b2d33] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{title}</h2>
      {children}
    </section>
  )
}

export function LayersPanel() {
  const ed = useEditor()
  const doc = ed.doc
  const active = doc.activeLayer
  const [editing, setEditing] = useState<string | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  return (
    <Panel title="Capas" grow>
      {active && (
        <div className="flex flex-col gap-1.5 px-2 py-2">
          <select aria-label="Modo de fusión" value={active.blendMode} onChange={e => ed.setLayer(active.id, { blendMode: e.target.value as BlendMode }, 'Modo de fusión')}
            className="rounded bg-black/30 px-1 py-1">
            {BLEND_MODES.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
          <label className="flex items-center gap-2">
            <span className="text-neutral-400">Opacidad</span>
            <input aria-label="Opacidad de capa" type="range" min={0} max={100} value={Math.round(active.opacity * 100)}
              onChange={e => ed.setLayer(active.id, { opacity: Number(e.target.value) / 100 }, 'Opacidad de capa')} className="flex-1 accent-[#e0533d]" />
            <span className="w-9 text-right">{Math.round(active.opacity * 100)} %</span>
          </label>
        </div>
      )}
      <ul role="listbox" aria-label="Lista de capas" className="min-h-0 flex-1 overflow-y-auto">
        {[...doc.layers].reverse().map(l => (
          <li key={l.id} role="option" aria-selected={l.id === doc.activeLayerId} draggable
            onDragStart={() => setDrag(l.id)} onDragOver={e => e.preventDefault()}
            onDrop={() => { if (drag && drag !== l.id) ed.moveLayer(drag, doc.indexOf(l.id)); setDrag(null) }}
            onClick={() => ed.selectLayer(l.id)}
            className={`flex h-9 cursor-default items-center gap-2 border-b border-black/20 px-2 ${l.id === doc.activeLayerId ? 'bg-[#e0533d]/20' : 'hover:bg-white/5'}`}>
            <button type="button" aria-label={l.visible ? 'Ocultar capa' : 'Mostrar capa'} onClick={e => { e.stopPropagation(); ed.setLayer(l.id, { visible: !l.visible }, l.visible ? 'Ocultar capa' : 'Mostrar capa') }}
              className={`${btn} h-6 w-6`}><Icon name={l.visible ? 'eye' : 'eyeOff'} size={15} /></button>
            {editing === l.id ? (
              <input autoFocus aria-label="Nombre de capa" defaultValue={l.name} className="min-w-0 flex-1 rounded bg-black/40 px-1"
                onBlur={e => { setEditing(null); if (e.target.value.trim() && e.target.value !== l.name) ed.setLayer(l.id, { name: e.target.value.trim() }, 'Renombrar capa') }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null) }} />
            ) : (
              <span className="min-w-0 flex-1 truncate" onDoubleClick={() => setEditing(l.id)}>{l.name}</span>
            )}
            <button type="button" aria-label={l.locked ? 'Desbloquear capa' : 'Bloquear capa'} onClick={e => { e.stopPropagation(); ed.setLayer(l.id, { locked: !l.locked }, l.locked ? 'Desbloquear capa' : 'Bloquear capa') }}
              className={`${btn} h-6 w-6 ${l.locked ? 'text-white' : 'opacity-40'}`}><Icon name="lock" size={14} /></button>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-1 border-t border-black/30 px-2 py-1">
        <button type="button" title="Subir capa" aria-label="Subir capa" disabled={!active || doc.indexOf(active.id) === doc.layers.length - 1} onClick={() => active && ed.moveLayer(active.id, doc.indexOf(active.id) + 1)} className={`${btn} h-7 w-7`}><Icon name="up" size={16} /></button>
        <button type="button" title="Bajar capa" aria-label="Bajar capa" disabled={!active || doc.indexOf(active.id) === 0} onClick={() => active && ed.moveLayer(active.id, doc.indexOf(active.id) - 1)} className={`${btn} h-7 w-7`}><Icon name="down" size={16} /></button>
        <button type="button" title="Nueva capa" aria-label="Nueva capa" onClick={() => ed.newLayer()} className={`${btn} h-7 w-7`}><Icon name="plus" size={16} /></button>
        <button type="button" title="Duplicar capa" aria-label="Duplicar capa" disabled={!active} onClick={() => ed.duplicateLayer()} className={`${btn} h-7 w-7`}><Icon name="copy" size={16} /></button>
        <button type="button" title="Eliminar capa" aria-label="Eliminar capa" disabled={doc.layers.length < 2} onClick={() => ed.deleteLayer()} className={`${btn} h-7 w-7`}><Icon name="trash" size={16} /></button>
      </div>
    </Panel>
  )
}

export function HistoryPanel() {
  const ed = useEditor()
  const h = ed.doc.history
  const rows = [h.dropped ? `Estado inicial (+${h.dropped} pasos descartados)` : 'Estado inicial', ...h.stack.map(c => c.label)]
  return (
    <Panel title="Historial">
      <ol aria-label="Pasos del historial" className="max-h-56 overflow-y-auto">
        {rows.map((label, i) => (
          <li key={i}>
            <button type="button" onClick={() => h.goto(i)} aria-current={i === h.index ? 'step' : undefined}
              className={`w-full px-3 py-1 text-left ${i === h.index ? 'bg-[#e0533d]/25 text-white' : i > h.index ? 'text-neutral-500 italic hover:bg-white/5' : 'hover:bg-white/5'}`}>
              {label}
            </button>
          </li>
        ))}
      </ol>
    </Panel>
  )
}

export function StatusBar() {
  const ed = useEditor()
  const v = ed.renderer?.view
  const mb = (n: number) => (n / 2 ** 20).toFixed(0) + ' MiB'
  return (
    <footer className="flex h-6 items-center gap-4 border-t border-black/40 bg-[#25272d] px-3 text-neutral-400" aria-live="polite">
      <span>{ed.fileName}</span>
      <span>{ed.doc.width} × {ed.doc.height} px</span>
      {v && <span>{Math.round(v.zoom * 1000) / 10} %</span>}
      <span title="Píxeles en memoria (capas + selección) / historial">Memoria: {mb(ed.doc.pixelBytes)} · historial {mb(ed.doc.history.bytes)}</span>
      <span className="ml-auto truncate text-neutral-300">{ed.message}</span>
      {ed.autosave.lastSaved && <span>Autoguardado {ed.autosave.lastSaved.toLocaleTimeString()}</span>}
    </footer>
  )
}
