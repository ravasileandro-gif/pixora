import { useRef, useState } from 'react'
import { ADJUSTMENT_LABELS, curveLUT, type Adjustment, type CurvePoint, type LevelsChannel } from '../core/adjust'
import type { AdjustmentLayer, RasterLayer, ShapeSpec } from '../core/document'
import { Panel } from './Panels'
import { fromHex, toHex, useEditor } from './store'

function Slider({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5">
      <span className="text-neutral-400">{label}</span>
      <input type="number" aria-label={label} value={Math.round(value * 100) / 100} min={min} max={max} step={step}
        onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))) }} className="w-14 rounded bg-black/30 px-1 text-right" />
      <input type="range" aria-label={label + ' (deslizador)'} value={value} min={min} max={max} step={step} onChange={e => onChange(Number(e.target.value))} className="col-span-2 accent-[#e0533d]" />
    </label>
  )
}

const CHANNELS = [{ v: 'rgb', l: 'RGB' }, { v: 'r', l: 'Rojo' }, { v: 'g', l: 'Verde' }, { v: 'b', l: 'Azul' }] as const
type Ch = (typeof CHANNELS)[number]['v']

function CurveEditor({ points, onChange }: { points: CurvePoint[]; onChange: (p: CurvePoint[]) => void }) {
  const S = 200, ref = useRef<SVGSVGElement>(null)
  const [dragI, setDragI] = useState<number | null>(null)
  const toPt = (e: React.PointerEvent): CurvePoint => {
    const r = ref.current!.getBoundingClientRect()
    return [Math.round(Math.min(255, Math.max(0, ((e.clientX - r.left) / r.width) * 255))), Math.round(Math.min(255, Math.max(0, (1 - (e.clientY - r.top) / r.height) * 255)))]
  }
  const lut = curveLUT(points)
  const path = Array.from({ length: 64 }, (_, i) => { const x = (i / 63) * 255; return `${i ? 'L' : 'M'}${(x / 255) * S},${S - (lut[Math.round(x)]! / 255) * S}` }).join('')
  return (
    <svg ref={ref} viewBox={`0 0 ${S} ${S}`} className="aspect-square w-full touch-none rounded bg-black/30" role="img" aria-label="Editor de curva (clic agrega, arrastrar mueve, doble clic quita)"
      onPointerDown={e => {
        const p = toPt(e)
        let i = points.findIndex(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 10)
        if (i < 0) { const next = [...points, p].sort((a, b) => a[0] - b[0]); i = next.indexOf(p); onChange(next) }
        setDragI(i)
        ref.current!.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (dragI === null) return
        const p = toPt(e), next = points.map(q => [...q] as CurvePoint)
        const lo = dragI > 0 ? next[dragI - 1]![0] + 1 : 0, hi = dragI < next.length - 1 ? next[dragI + 1]![0] - 1 : 255
        next[dragI] = [Math.min(hi, Math.max(lo, p[0])), p[1]]
        onChange(next)
      }}
      onPointerUp={() => setDragI(null)}
      onDoubleClick={e => {
        const p = toPt(e as unknown as React.PointerEvent), i = points.findIndex(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 10)
        if (i > 0 && i < points.length - 1) onChange(points.filter((_, j) => j !== i))
      }}>
      {[1, 2, 3].map(k => <g key={k} stroke="rgba(255,255,255,.08)"><line x1={(k * S) / 4} y1={0} x2={(k * S) / 4} y2={S} /><line y1={(k * S) / 4} x1={0} y2={(k * S) / 4} x2={S} /></g>)}
      <line x1={0} y1={S} x2={S} y2={0} stroke="rgba(255,255,255,.15)" />
      <path d={path} fill="none" stroke="#e0533d" strokeWidth={2} />
      {points.map((q, i) => <circle key={i} cx={(q[0] / 255) * S} cy={S - (q[1] / 255) * S} r={4} fill="#fff" stroke="#000" />)}
    </svg>
  )
}

function AdjustmentControls({ layer }: { layer: AdjustmentLayer }) {
  const ed = useEditor()
  const a = layer.adjustment
  const set = (next: Adjustment) => ed.setAdjustment(layer.id, next)
  const [ch, setCh] = useState<Ch>('rgb')
  const [tone, setTone] = useState<'shadows' | 'midtones' | 'highlights'>('midtones')
  const chSelect = (
    <select aria-label="Canal" value={ch} onChange={e => setCh(e.target.value as Ch)} className="rounded bg-black/30 px-1 py-0.5">
      {CHANNELS.map(c => <option key={c.v} value={c.v}>{c.l}</option>)}
    </select>
  )
  switch (a.type) {
    case 'brightnessContrast': return (<>
      <Slider label="Brillo" value={a.brightness} min={-150} max={150} onChange={v => set({ ...a, brightness: v })} />
      <Slider label="Contraste" value={a.contrast} min={-50} max={100} onChange={v => set({ ...a, contrast: v })} />
    </>)
    case 'levels': {
      const c = a[ch], up = (p: Partial<LevelsChannel>) => set({ ...a, [ch]: { ...c, ...p } })
      return (<>
        {chSelect}
        <Slider label="Negro de entrada" value={c.inBlack} min={0} max={253} onChange={v => up({ inBlack: Math.min(v, c.inWhite - 2) })} />
        <Slider label="Gamma" value={c.gamma} min={0.1} max={9.99} step={0.01} onChange={v => up({ gamma: v })} />
        <Slider label="Blanco de entrada" value={c.inWhite} min={2} max={255} onChange={v => up({ inWhite: Math.max(v, c.inBlack + 2) })} />
        <Slider label="Negro de salida" value={c.outBlack} min={0} max={255} onChange={v => up({ outBlack: v })} />
        <Slider label="Blanco de salida" value={c.outWhite} min={0} max={255} onChange={v => up({ outWhite: v })} />
      </>)
    }
    case 'curves': return (<>
      {chSelect}
      <CurveEditor points={a[ch]} onChange={p => set({ ...a, [ch]: p })} />
      <button type="button" className="self-start rounded px-2 py-0.5 hover:bg-white/10" onClick={() => set({ ...a, [ch]: [[0, 0], [255, 255]] })}>Restablecer canal</button>
    </>)
    case 'hueSaturation': return (<>
      <Slider label="Tono" value={a.hue} min={-180} max={180} onChange={v => set({ ...a, hue: v })} />
      <Slider label="Saturación" value={a.saturation} min={-100} max={100} onChange={v => set({ ...a, saturation: v })} />
      <Slider label="Luminosidad" value={a.lightness} min={-100} max={100} onChange={v => set({ ...a, lightness: v })} />
    </>)
    case 'colorBalance': {
      const v = a[tone], up = (i: number, val: number) => { const n = [...v] as [number, number, number]; n[i] = val; set({ ...a, [tone]: n }) }
      return (<>
        <select aria-label="Tono" value={tone} onChange={e => setTone(e.target.value as typeof tone)} className="rounded bg-black/30 px-1 py-0.5">
          <option value="shadows">Sombras</option><option value="midtones">Medios tonos</option><option value="highlights">Iluminaciones</option>
        </select>
        <Slider label="Cian ↔ Rojo" value={v[0]} min={-100} max={100} onChange={x => up(0, x)} />
        <Slider label="Magenta ↔ Verde" value={v[1]} min={-100} max={100} onChange={x => up(1, x)} />
        <Slider label="Amarillo ↔ Azul" value={v[2]} min={-100} max={100} onChange={x => up(2, x)} />
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={a.preserveLuminosity} onChange={e => set({ ...a, preserveLuminosity: e.target.checked })} className="accent-[#e0533d]" />Conservar luminosidad</label>
      </>)
    }
  }
}

function ShapeControls({ layer }: { layer: RasterLayer & { shape: ShapeSpec } }) {
  const ed = useEditor()
  const s = layer.shape
  const set = (p: Partial<ShapeSpec>) => ed.setShapeStyle(layer.id, { ...s, ...p })
  return (<>
    <label className="flex items-center gap-2"><input type="checkbox" aria-label="Relleno" checked={!!s.fill} onChange={e => set({ fill: e.target.checked ? ed.fg : null })} className="accent-[#e0533d]" />Relleno
      {s.fill && <input type="color" aria-label="Color de relleno" value={toHex(s.fill)} onChange={e => set({ fill: fromHex(e.target.value) })} />}</label>
    <label className="flex items-center gap-2"><input type="checkbox" aria-label="Trazo de forma" checked={!!s.stroke} onChange={e => set({ stroke: e.target.checked ? ed.bg : null, strokeWidth: s.strokeWidth || 4 })} className="accent-[#e0533d]" />Trazo
      {s.stroke && <input type="color" aria-label="Color de trazo de forma" value={toHex(s.stroke)} onChange={e => set({ stroke: fromHex(e.target.value) })} />}</label>
    {s.stroke && <Slider label="Grosor de trazo" value={s.strokeWidth} min={0} max={100} onChange={v => set({ strokeWidth: v })} />}
  </>)
}

export function PropertiesPanel() {
  const ed = useEditor()
  const l = ed.doc.activeLayer
  if (l?.kind === 'raster' && l.shape) return (
    <Panel title="Propiedades · Forma"><div className="flex flex-col gap-2 px-3 py-2" key={l.id}><ShapeControls layer={l as RasterLayer & { shape: ShapeSpec }} /></div></Panel>
  )
  if (!l || l.kind !== 'adjustment') return null
  return (
    <Panel title={'Propiedades · ' + ADJUSTMENT_LABELS[l.adjustment.type]}>
      <div className="flex flex-col gap-2 px-3 py-2" key={l.id}><AdjustmentControls layer={l} /></div>
    </Panel>
  )
}
