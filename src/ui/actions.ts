import type { Editor } from '../app/editor'
import { ADJUSTMENT_LABELS, type AdjustmentType } from '../core/adjust'
import { FILTERS, type FilterName } from '../filters'

export type DialogReq = 'new' | 'export' | 'style' | 'psd-report' | { filter: FilterName } | { modify: 'expand' | 'contract' | 'feather' }

export interface UiApi {
  openDialog(d: DialogReq): void
  pickFile(kind: 'open' | 'layer'): void
  saveProject(): void
  exportPsd(): void
}

export interface Action {
  id: string
  label: string
  /** Atajo, p. ej. "Ctrl+Shift+Z". Se muestra en el menú y lo usa el manejador de teclado. */
  keys?: string[]
  run(ed: Editor, ui: UiApi): void
  enabled?(ed: Editor): boolean
}

const a = (id: string, label: string, keys: string[] | undefined, run: Action['run'], enabled?: Action['enabled']): Action => ({ id, label, keys, run, enabled })

export const MENUS: { label: string; items: (Action | '-')[] }[] = [
  {
    label: 'Archivo', items: [
      a('new', 'Nuevo…', ['Ctrl+N'], (_e, ui) => ui.openDialog('new')),
      a('open', 'Abrir…', ['Ctrl+O'], (_e, ui) => ui.pickFile('open')),
      a('import-layer', 'Importar como capa…', ['Ctrl+Shift+O'], (_e, ui) => ui.pickFile('layer')),
      '-',
      a('save', 'Guardar proyecto (.pigmento)', ['Ctrl+S'], (_e, ui) => ui.saveProject()),
      a('export', 'Exportar imagen…', ['Ctrl+Shift+E'], (_e, ui) => ui.openDialog('export')),
      a('export-psd', 'Exportar PSD', undefined, (_e, ui) => ui.exportPsd()),
    ],
  },
  {
    label: 'Edición', items: [
      a('undo', 'Deshacer', ['Ctrl+Z'], e => e.undo(), e => e.doc.history.canUndo),
      a('redo', 'Rehacer', ['Ctrl+Shift+Z', 'Ctrl+Y'], e => e.redo(), e => e.doc.history.canRedo),
      '-',
      a('fill-fg', 'Rellenar con color frontal', ['Alt+Backspace'], e => e.fill('fg')),
      a('fill-bg', 'Rellenar con color de fondo', ['Ctrl+Backspace'], e => e.fill('bg')),
      a('clear', 'Borrar selección', ['Delete'], e => e.clearSelected(), e => !!e.doc.selection),
      '-',
      a('transform', 'Transformación libre', ['Ctrl+T'], e => { void e.freeTransform() }, e => e.doc.activeLayer?.kind === 'raster'),
    ],
  },
  {
    label: 'Capa', items: [
      a('layer-new', 'Nueva capa', ['Ctrl+Shift+N'], e => e.newLayer()),
      a('layer-dup', 'Duplicar capa', ['Ctrl+J'], e => e.duplicateLayer()),
      a('layer-del', 'Eliminar capa', undefined, e => e.deleteLayer(), e => e.doc.allLayers().length > 1),
      a('group-new', 'Nuevo grupo', undefined, e => e.newGroup()),
      a('group', 'Agrupar capa', ['Ctrl+G'], e => e.groupActive(), e => !!e.doc.activeLayer),
      a('ungroup', 'Desagrupar', ['Ctrl+Shift+G'], e => e.ungroupActive(), e => e.doc.activeLayer?.kind === 'group'),
      a('rasterize', 'Rasterizar (texto o forma)', undefined, e => e.rasterize(), e => e.doc.activeLayer?.kind === 'raster' && !!(e.doc.activeLayer.text || e.doc.activeLayer.shape)),
      a('style', 'Estilo de capa…', undefined, (_e, ui) => ui.openDialog('style'), e => e.doc.activeLayer?.kind === 'raster'),
      a('clip', 'Crear/soltar máscara de recorte', ['Ctrl+Alt+G'], e => e.toggleClip(), e => !!e.doc.activeLayer),
      '-',
      a('mask-reveal', 'Máscara: mostrar todo', undefined, e => e.addMask('reveal'), e => !!e.doc.activeLayer && !e.doc.activeLayer.mask),
      a('mask-hide', 'Máscara: ocultar todo', undefined, e => e.addMask('hide'), e => !!e.doc.activeLayer && !e.doc.activeLayer.mask),
      a('mask-sel', 'Máscara desde la selección', undefined, e => e.addMask('selection'), e => !!e.doc.selection && !!e.doc.activeLayer && !e.doc.activeLayer.mask),
      a('mask-apply', 'Aplicar máscara', undefined, e => e.applyMask(), e => e.doc.activeLayer?.kind === 'raster' && !!e.doc.activeLayer.mask),
      a('mask-del', 'Eliminar máscara', undefined, e => e.deleteMask(), e => !!e.doc.activeLayer?.mask),
      '-',
      ...(Object.keys(ADJUSTMENT_LABELS) as AdjustmentType[]).map(t => a('adj-' + t, 'Ajuste: ' + ADJUSTMENT_LABELS[t], undefined, e => e.newAdjustment(t))),
      '-',
      a('layer-up', 'Subir capa', ['Ctrl+]'], e => { const id = e.doc.activeLayerId; if (id) e.moveLayer(id, e.doc.indexOf(id) + 1) }),
      a('layer-down', 'Bajar capa', ['Ctrl+['], e => { const id = e.doc.activeLayerId; if (id) e.moveLayer(id, e.doc.indexOf(id) - 1) }),
    ],
  },
  {
    label: 'Selección', items: [
      a('select-all', 'Todo', ['Ctrl+A'], e => e.selectAll()),
      a('deselect', 'Deseleccionar', ['Ctrl+D'], e => e.deselect(), e => !!e.doc.selection),
      a('invert', 'Invertir', ['Ctrl+Shift+I'], e => e.invertSelection(), e => !!e.doc.selection),
      '-',
      a('expand', 'Expandir…', undefined, (_e, ui) => ui.openDialog({ modify: 'expand' }), e => !!e.doc.selection),
      a('contract', 'Contraer…', undefined, (_e, ui) => ui.openDialog({ modify: 'contract' }), e => !!e.doc.selection),
      a('feather', 'Calar…', ['Shift+F6'], (_e, ui) => ui.openDialog({ modify: 'feather' }), e => !!e.doc.selection),
    ],
  },
  {
    label: 'Filtro', items: (Object.keys(FILTERS) as FilterName[]).map(n => a('filter-' + n, FILTERS[n].label + '…', undefined, (_e, ui) => ui.openDialog({ filter: n }), e => e.canFilter())),
  },
  {
    label: 'Vista', items: [
      a('zoom-in', 'Acercar', ['Ctrl+=', 'Ctrl++'], e => e.zoomStep(1)),
      a('zoom-out', 'Alejar', ['Ctrl+-'], e => e.zoomStep(-1)),
      a('zoom-fit', 'Ajustar a la pantalla', ['Ctrl+0'], e => e.zoomFit()),
      a('zoom-100', 'Tamaño real (100 %)', ['Ctrl+1'], e => e.zoomActual()),
    ],
  },
]

export const ALL_ACTIONS = MENUS.flatMap(m => m.items.filter((i): i is Action => i !== '-'))

/** ¿El evento coincide con un atajo tipo "Ctrl+Shift+Z"? */
export function matches(spec: string, e: KeyboardEvent) {
  const parts = spec.split('+')
  let key = parts.pop()!
  if (key === '' && spec.endsWith('++')) { key = '+'; parts.pop() }
  const want = { ctrl: parts.includes('Ctrl'), shift: parts.includes('Shift'), alt: parts.includes('Alt') }
  if ((e.ctrlKey || e.metaKey) !== want.ctrl || e.altKey !== want.alt) return false
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key
  const code = /^[0-9]$/.test(key) ? 'Digit' + key : /^[A-Z]$/i.test(key) ? 'Key' + key.toUpperCase() : null
  if (k.toUpperCase() !== key.toUpperCase() && !(code && e.code === code)) return false
  // Mayús solo cuenta en letras y teclas con nombre: en símbolos cambia el carácter (= / +)
  return key.length > 1 || /^[A-Z]$/i.test(key) ? e.shiftKey === want.shift : true
}
