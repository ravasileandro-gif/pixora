import { useState, type ReactNode } from 'react'
import { BLEND_MODES, type BlendMode } from '../core/blend'
import type { Layer } from '../core/document'
import { useDock } from './Dock'
import { Icon } from './icons'
import { fromHex, toHex, useEditor } from './store'

const btn = 'grid place-items-center rounded text-neutral-300 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent'

export function Toolbar() {
  const ed = useEditor()
  return (
    <nav aria-label="Herramientas" className="flex w-[74px] flex-col items-center gap-0.5 overflow-y-auto border-r border-black/40 bg-[#25272d] py-2">
      <div className="grid grid-cols-2 gap-0.5">
      {ed.tools.map(t => (
        <button key={t.id} type="button" title={t.shortcut ? `${t.label} (${t.shortcut.toUpperCase()})` : t.label} aria-label={t.label} aria-pressed={ed.toolId === t.id}
          onClick={() => ed.setTool(t.id)}
          className={`${btn} h-8 w-8 ${ed.toolId === t.id ? 'bg-[#e0533d]/25 text-white ring-1 ring-[#e0533d]/70' : ''}`}>
          <Icon name={t.icon} />
        </button>
      ))}
      </div>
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
      {tool.options.filter(o => !(o.type === 'range' && o.panel)).map(o => {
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

export function Panel({ title, children, grow }: { title: string; children: ReactNode; grow?: boolean }) {
  const dock = useDock()
  const collapsed = dock?.collapsed ?? false
  return (
    <section aria-label={title} className={`flex flex-col border-b border-black/40 ${grow && !collapsed ? 'min-h-48 flex-1' : 'shrink-0'}`}
      onDragOver={e => { if (dock) e.preventDefault() }} onDrop={() => dock?.onDrop()}>
      <h2 className="flex items-center gap-1 bg-[#2b2d33] px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-400"
        draggable={!!dock} onDragStart={() => dock?.onDragStart()} title={dock ? 'Arrastrar para reordenar' : undefined}>
        {dock && (
          <button type="button" aria-label={collapsed ? `Desplegar ${title}` : `Plegar ${title}`} aria-expanded={!collapsed} onClick={dock.toggle}
            className={`${btn} h-5 w-5 transition-transform ${collapsed ? '' : 'rotate-90'}`}><Icon name="chevron" size={12} /></button>
        )}
        <span className="flex-1 cursor-grab">{title}</span>
        {dock && <button type="button" aria-label={`Cerrar panel ${title}`} onClick={dock.close} className={`${btn} h-5 w-5 text-base leading-none`}>×</button>}
      </h2>
      {!collapsed && children}
    </section>
  )
}

/** Dinámicas del pincel (las opciones marcadas para el panel de la herramienta activa). */
export function BrushPanel() {
  const ed = useEditor()
  const tool = ed.tool
  const opts = tool.options.filter(o => o.type === 'range' && o.panel)
  return (
    <Panel title="Pincel">
      <div className="flex flex-col gap-1.5 px-3 py-2">
        {!opts.length && <p className="text-neutral-500">Elegí el pincel, el lápiz o el borrador para ver sus dinámicas.</p>}
        {opts.map(o => o.type === 'range' && (
          <label key={o.key} className="grid grid-cols-[1fr_auto] items-center gap-x-2">
            <span className="text-neutral-400">{o.label}</span>
            <span>{String(ed.options[tool.id]![o.key])} {o.unit}</span>
            <input type="range" aria-label={o.label} min={o.min} max={o.max} value={Number(ed.options[tool.id]![o.key])} onChange={e => ed.setOption(o.key, Number(e.target.value))} className="col-span-2 accent-[#e0533d]" />
          </label>
        ))}
      </div>
    </Panel>
  )
}

export function LayersPanel() {
  const ed = useEditor()
  const doc = ed.doc
  const active = doc.activeLayer
  const [editing, setEditing] = useState<string | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<{ id: string; where: 'above' | 'below' | 'inside' } | null>(null)

  const rows: { l: Layer; depth: number }[] = []
  const walk = (list: Layer[], depth: number) => {
    for (const l of [...list].reverse()) { // arriba en la lista = arriba en la pila
      rows.push({ l, depth })
      if (l.kind === 'group' && l.expanded) walk(l.children, depth + 1)
    }
  }
  walk(doc.layers, 0)

  const zone = (e: React.DragEvent, l: Layer): 'above' | 'below' | 'inside' => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), t = (e.clientY - r.top) / r.height
    if (l.kind === 'group' && t > 0.3 && t < 0.7) return 'inside'
    return t < 0.5 ? 'above' : 'below'
  }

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
          {active.kind === 'group' && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={active.passThrough} onChange={e => ed.setLayer(active.id, { passThrough: e.target.checked }, 'Paso a través')} className="accent-[#e0533d]" />
              Paso a través
            </label>
          )}
        </div>
      )}
      <ul role="tree" aria-label="Lista de capas" className="min-h-0 flex-1 overflow-y-auto">
        {rows.map(({ l, depth }) => {
          const sel = l.id === doc.activeLayerId
          const dz = dropAt?.id === l.id ? dropAt.where : null
          return (
            <li key={l.id} role="treeitem" aria-selected={sel} aria-expanded={l.kind === 'group' ? l.expanded : undefined} aria-label={l.name} draggable
              onDragStart={() => setDrag(l.id)} onDragEnd={() => { setDrag(null); setDropAt(null) }}
              onDragOver={e => { e.preventDefault(); if (drag && drag !== l.id) setDropAt({ id: l.id, where: zone(e, l) }) }}
              onDrop={e => { if (drag && drag !== l.id) ed.dropLayer(drag, l.id, zone(e, l)); setDrag(null); setDropAt(null) }}
              onClick={() => ed.selectLayer(l.id, sel ? doc.editTarget : 'pixels')}
              style={{ paddingLeft: 8 + depth * 14 }}
              className={`flex h-9 cursor-default items-center gap-1.5 border-b border-black/20 pr-2 ${sel ? 'bg-[#e0533d]/20' : 'hover:bg-white/5'} ${dz === 'above' ? 'border-t-2 border-t-[#e0533d]' : ''} ${dz === 'below' ? 'border-b-2 border-b-[#e0533d]' : ''} ${dz === 'inside' ? 'ring-1 ring-inset ring-[#e0533d]' : ''}`}>
              <button type="button" aria-label={l.visible ? 'Ocultar capa' : 'Mostrar capa'} onClick={e => { e.stopPropagation(); ed.setLayer(l.id, { visible: !l.visible }, l.visible ? 'Ocultar capa' : 'Mostrar capa') }}
                className={`${btn} h-6 w-6 shrink-0`}><Icon name={l.visible ? 'eye' : 'eyeOff'} size={15} /></button>
              {l.kind === 'group' ? (
                <button type="button" aria-label={l.expanded ? 'Plegar grupo' : 'Desplegar grupo'} onClick={e => { e.stopPropagation(); ed.setLayer(l.id, { expanded: !l.expanded }, 'Plegar grupo') }}
                  className={`${btn} h-5 w-5 shrink-0 transition-transform ${l.expanded ? 'rotate-90' : ''}`}><Icon name="chevron" size={12} /></button>
              ) : null}
              {l.clipped && <span title="Máscara de recorte" className="shrink-0 text-neutral-400"><Icon name="clip" size={13} /></span>}
              <span className={`shrink-0 ${sel && doc.editTarget === 'pixels' ? 'text-white' : 'text-neutral-400'}`}>
                <Icon name={l.kind === 'group' ? 'folder' : l.kind === 'adjustment' ? 'adjust' : l.text ? 'text' : 'marquee'} size={15} />
              </span>
              {editing === l.id ? (
                <input autoFocus aria-label="Nombre de capa" defaultValue={l.name} className="min-w-0 flex-1 rounded bg-black/40 px-1"
                  onClick={e => e.stopPropagation()}
                  onBlur={e => { setEditing(null); if (e.target.value.trim() && e.target.value !== l.name) ed.setLayer(l.id, { name: e.target.value.trim() }, 'Renombrar capa') }}
                  onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null) }} />
              ) : (
                <span className={`min-w-0 flex-1 truncate ${l.visible ? '' : 'text-neutral-500'}`} onDoubleClick={() => setEditing(l.id)}>{l.name}</span>
              )}
              {l.mask && (
                <button type="button" aria-label="Editar máscara de capa" aria-pressed={sel && doc.editTarget === 'mask'}
                  title={l.maskEnabled ? 'Máscara (clic: editar; Mayús+clic: desactivar)' : 'Máscara desactivada (Mayús+clic: activar)'}
                  onClick={e => { e.stopPropagation(); if (e.shiftKey) ed.setLayer(l.id, { maskEnabled: !l.maskEnabled }, l.maskEnabled ? 'Desactivar máscara' : 'Activar máscara'); else ed.selectLayer(l.id, 'mask') }}
                  className={`relative grid h-6 w-6 shrink-0 place-items-center rounded border ${sel && doc.editTarget === 'mask' ? 'border-white' : 'border-white/20'} ${l.mask.fill ? 'bg-white' : 'bg-black'}`}>
                  <Icon name="mask" size={13} />
                  {!l.maskEnabled && <span className="absolute inset-0 grid place-items-center text-base font-bold text-[#e0533d]">×</span>}
                </button>
              )}
              <button type="button" aria-label={l.locked ? 'Desbloquear capa' : 'Bloquear capa'} onClick={e => { e.stopPropagation(); ed.setLayer(l.id, { locked: !l.locked }, l.locked ? 'Desbloquear capa' : 'Bloquear capa') }}
                className={`${btn} h-6 w-6 shrink-0 ${l.locked ? 'text-white' : 'opacity-30'}`}><Icon name="lock" size={14} /></button>
            </li>
          )
        })}
      </ul>
      <div className="flex justify-end gap-1 border-t border-black/30 px-2 py-1">
        <button type="button" title="Subir capa" aria-label="Subir capa" disabled={!active} onClick={() => active && ed.moveLayer(active.id, doc.indexOf(active.id) + 1)} className={`${btn} h-7 w-7`}><Icon name="up" size={16} /></button>
        <button type="button" title="Bajar capa" aria-label="Bajar capa" disabled={!active || doc.indexOf(active.id) === 0} onClick={() => active && ed.moveLayer(active.id, doc.indexOf(active.id) - 1)} className={`${btn} h-7 w-7`}><Icon name="down" size={16} /></button>
        <button type="button" title="Agregar máscara de capa" aria-label="Agregar máscara de capa" disabled={!active || !!active.mask} onClick={() => ed.addMask(doc.selection ? 'selection' : 'reveal')} className={`${btn} h-7 w-7`}><Icon name="mask" size={16} /></button>
        <button type="button" title="Nuevo grupo" aria-label="Nuevo grupo" onClick={() => ed.newGroup()} className={`${btn} h-7 w-7`}><Icon name="folder" size={16} /></button>
        <button type="button" title="Nueva capa" aria-label="Nueva capa" onClick={() => ed.newLayer()} className={`${btn} h-7 w-7`}><Icon name="plus" size={16} /></button>
        <button type="button" title="Duplicar capa" aria-label="Duplicar capa" disabled={!active} onClick={() => ed.duplicateLayer()} className={`${btn} h-7 w-7`}><Icon name="copy" size={16} /></button>
        <button type="button" title="Eliminar capa" aria-label="Eliminar capa" disabled={doc.allLayers().length < 2} onClick={() => ed.deleteLayer()} className={`${btn} h-7 w-7`}><Icon name="trash" size={16} /></button>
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
      {ed.proofing && ed.cmykProfile && <span className="rounded bg-[#20c4e8]/20 px-1.5 text-[#9fe6f5]" title="Prueba de color CMYK">CMYK: {ed.cmykProfile.name}</span>}
      <span className="ml-auto truncate text-neutral-300">{ed.message}</span>
      {ed.autosave.lastSaved && <span>Autoguardado {ed.autosave.lastSaved.toLocaleTimeString()}</span>}
    </footer>
  )
}
