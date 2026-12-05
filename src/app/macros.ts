// Acciones grabables: secuencias de operaciones de alto nivel (no trazos a mano) que se pueden reproducir sobre
// cualquier documento y usar en lotes. Se guardan en localStorage y se exportan/importan como JSON validado.

import { ADJUSTMENT_LABELS, type Adjustment, type AdjustmentType } from '../core/adjust'
import { BLEND_MODES, type BlendMode } from '../core/blend'
import type { RGB } from '../core/paint'
import { FILTERS, type FilterName } from '../filters'

export type Step =
  | { op: 'newLayer' } | { op: 'duplicateLayer' } | { op: 'deleteLayer' } | { op: 'flatten' }
  | { op: 'fill'; color: RGB }
  | { op: 'selectAll' } | { op: 'deselect' } | { op: 'invertSelection' }
  | { op: 'modifySelection'; kind: 'expand' | 'contract' | 'feather'; radius: number }
  | { op: 'filter'; name: FilterName; params: Record<string, number | boolean> }
  | { op: 'newAdjustment'; type: AdjustmentType }
  | { op: 'setAdjustment'; adjustment: Adjustment }
  | { op: 'layerProps'; props: { opacity?: number; blendMode?: BlendMode; visible?: boolean } }
  | { op: 'imageSize'; w: number; h: number; keep: boolean }
  | { op: 'canvasSize'; w: number; h: number; ax: number; ay: number }
  | { op: 'addMask'; kind: 'reveal' | 'hide' | 'selection' }

export interface Macro { id: string; name: string; steps: Step[] }

export const STEP_LABELS: Record<Step['op'], string> = {
  newLayer: 'Nueva capa', duplicateLayer: 'Duplicar capa', deleteLayer: 'Eliminar capa', flatten: 'Acoplar imagen', fill: 'Rellenar',
  selectAll: 'Seleccionar todo', deselect: 'Deseleccionar', invertSelection: 'Invertir selección', modifySelection: 'Modificar selección',
  filter: 'Filtro', newAdjustment: 'Nueva capa de ajuste', setAdjustment: 'Ajuste', layerProps: 'Propiedades de capa',
  imageSize: 'Tamaño de imagen', canvasSize: 'Tamaño de lienzo', addMask: 'Máscara de capa',
}

export function describeStep(s: Step): string {
  switch (s.op) {
    case 'filter': return `${FILTERS[s.name].label}`
    case 'newAdjustment': return `Ajuste: ${ADJUSTMENT_LABELS[s.type]}`
    case 'imageSize': return `Tamaño de imagen: ${s.w}${s.keep ? ' px de ancho (proporcional)' : ` × ${s.h} px`}`
    case 'canvasSize': return `Tamaño de lienzo: ${s.w} × ${s.h} px`
    case 'modifySelection': return `${{ expand: 'Expandir', contract: 'Contraer', feather: 'Calar' }[s.kind]} selección ${s.radius} px`
    case 'fill': return `Rellenar con rgb(${s.color.join(', ')})`
    case 'layerProps': return 'Capa: ' + Object.entries(s.props).map(([k, v]) => `${k} ${String(v)}`).join(', ')
    default: return STEP_LABELS[s.op]
  }
}

const KEY = 'pixora:acciones'

export function loadMacros(): Macro[] {
  try { return validateMacros(JSON.parse(localStorage.getItem(KEY) ?? '[]')) } catch { return [] }
}
export function saveMacros(m: Macro[]) {
  try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* sin almacenamiento: las acciones duran esta sesión */ }
}

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

/** Valida acciones que vienen de un archivo: solo operaciones conocidas con parámetros sanos. */
export function validateMacros(v: unknown): Macro[] {
  if (!Array.isArray(v) || v.length > 500) throw new Error('El archivo de acciones no es válido.')
  return v.map((m: Record<string, unknown>) => {
    if (!m || typeof m.name !== 'string' || m.name.length > 200 || !Array.isArray(m.steps) || m.steps.length > 1000) throw new Error('Acción inválida.')
    const steps = (m.steps as Record<string, unknown>[]).map(validateStep)
    return { id: typeof m.id === 'string' ? m.id.slice(0, 50) : 'A' + Math.random().toString(36).slice(2), name: m.name, steps }
  })
}

function validateStep(s: Record<string, unknown>): Step {
  const bad = (): never => { throw new Error('Paso de acción inválido: ' + JSON.stringify(s).slice(0, 80)) }
  if (!s || typeof s.op !== 'string' || !(s.op in STEP_LABELS)) bad()
  switch (s.op) {
    case 'fill': if (!Array.isArray(s.color) || s.color.length !== 3 || !s.color.every(c => num(c, 0, 255))) bad(); break
    case 'modifySelection': if (!['expand', 'contract', 'feather'].includes(s.kind as string) || !num(s.radius, 1, 500)) bad(); break
    case 'filter': {
      if (!(String(s.name) in FILTERS) || !s.params || typeof s.params !== 'object') bad()
      for (const v of Object.values(s.params as object)) if (typeof v !== 'boolean' && !num(v, -1e9, 1e9)) bad()
      break
    }
    case 'newAdjustment': if (!(String(s.type) in ADJUSTMENT_LABELS)) bad(); break
    case 'setAdjustment': if (!s.adjustment || typeof s.adjustment !== 'object' || !(String((s.adjustment as { type: string }).type) in ADJUSTMENT_LABELS)) bad(); break
    case 'layerProps': {
      const p = s.props as Record<string, unknown>
      if (!p || typeof p !== 'object' || Object.keys(p).some(k => !['opacity', 'blendMode', 'visible'].includes(k))) bad()
      if ('opacity' in p && !num(p.opacity, 0, 1)) bad()
      if ('blendMode' in p && !BLEND_MODES.some(b => b.id === p.blendMode)) bad()
      if ('visible' in p && typeof p.visible !== 'boolean') bad()
      break
    }
    case 'imageSize': if (!num(s.w, 1, 30000) || !num(s.h, 1, 30000) || typeof s.keep !== 'boolean') bad(); break
    case 'canvasSize': if (!num(s.w, 1, 30000) || !num(s.h, 1, 30000) || !num(s.ax, 0, 1) || !num(s.ay, 0, 1)) bad(); break
    case 'addMask': if (!['reveal', 'hide', 'selection'].includes(s.kind as string)) bad(); break
  }
  return s as Step
}
