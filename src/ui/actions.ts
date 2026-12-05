import { ARTIFACT, ARTIFACT_HIDDEN } from '../app/artifact'
import type { Editor } from '../app/editor'
import { ADJUSTMENT_LABELS, type AdjustmentType } from '../core/adjust'
import { FILTERS, type FilterName } from '../filters'

export type DialogReq = 'new' | 'export' | 'style' | 'psd-report' | 'imageSize' | 'canvasSize' | 'guide' | 'batch' | 'plugin' | 'ai' | { filter: FilterName } | { modify: 'expand' | 'contract' | 'feather' }

export interface UiApi {
  openDialog(d: DialogReq): void
  pickFile(kind: 'open' | 'layer' | 'plugin' | 'icc'): void
  exportCmyk(): void
  saveProject(): void
  exportPsd(): void
  togglePanel(id: string): void
  resetPanels(): void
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
      a('save', 'Guardar proyecto (.pixora)', ['Ctrl+S'], (_e, ui) => ui.saveProject()),
      a('export', 'Exportar imagen…', ['Ctrl+Shift+E'], (_e, ui) => ui.openDialog('export')),
      a('export-psd', 'Exportar PSD', undefined, (_e, ui) => ui.exportPsd()),
      a('export-cmyk', 'Exportar CMYK (TIFF)', undefined, (_e, ui) => ui.exportCmyk(), e => !!e.cmykProfile),
      '-',
      a('batch', 'Procesar por lotes…', undefined, (_e, ui) => ui.openDialog('batch')),
      // Solo en la app de escritorio (el servidor MCP vive en el proceso principal)
      ...(typeof window !== 'undefined' && window.pixoraDesktop ? [a('ai', 'Conectar con una IA…', undefined, (_e, ui) => ui.openDialog('ai'))] : []),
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
    label: 'Imagen', items: [
      a('image-size', 'Tamaño de imagen…', ['Ctrl+Alt+I'], (_e, ui) => ui.openDialog('imageSize')),
      a('canvas-size', 'Tamaño de lienzo…', ['Ctrl+Alt+C'], (_e, ui) => ui.openDialog('canvasSize')),
      a('flatten', 'Acoplar imagen', undefined, e => e.flatten(), e => e.doc.allLayers().length > 1),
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
      a('remove-bg', 'Quitar fondo', undefined, e => { e.removeBackground().catch(err => e.status('No se pudo quitar el fondo: ' + (err as Error).message)) }, e => e.doc.activeLayer?.kind === 'raster' && !e.doc.activeLayer.mask),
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
      a('subject', 'Sujeto', undefined, e => { e.selectSubject().catch(err => e.status('No se pudo detectar el sujeto: ' + (err as Error).message)) }),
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
      '-',
      a('rulers', 'Mostrar/ocultar reglas', ['Ctrl+R'], e => e.toggleView('showRulers')),
      a('guides', 'Mostrar/ocultar guías', ['Ctrl+;'], e => e.toggleView('showGuides')),
      a('snap', 'Activar/desactivar ajuste magnético', ['Ctrl+Shift+;'], e => e.toggleView('snapping')),
      a('icc', 'Perfil CMYK…', undefined, (_e, ui) => ui.pickFile('icc')),
      a('proof', 'Prueba de color CMYK (activar/desactivar)', undefined, e => { void e.setProofing(!e.proofing) }, e => !!e.cmykProfile),
      '-',
      a('guide-new', 'Nueva guía…', undefined, (_e, ui) => ui.openDialog('guide')),
      a('guide-clear', 'Borrar guías', undefined, e => e.clearGuides(), e => e.doc.guides.x.length + e.doc.guides.y.length > 0),
    ],
  },
  {
    label: 'Ventana', items: [
      ...([['properties', 'Propiedades'], ['brush', 'Pincel'], ['layers', 'Capas'], ['history', 'Historial'], ['actions', 'Acciones']] as const).map(([id, t]) => a('panel-' + id, 'Mostrar/ocultar ' + t, undefined, (_e, ui) => ui.togglePanel(id))),
      '-',
      a('panels-reset', 'Restablecer paneles', undefined, (_e, ui) => ui.resetPanels()),
    ],
  },
]

// En el artefacto de Claude no se publican el modelo de segmentación ni los WASM de LittleCMS y LibRaw
if (ARTIFACT) for (const m of MENUS) m.items = m.items.filter(i => i === '-' || !ARTIFACT_HIDDEN.has(i.id)).filter((i, k, l) => i !== '-' || (k > 0 && k < l.length - 1 && l[k - 1] !== '-'))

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

/** Menú Plugins: cargar y lo que registraron los plugins cargados. */
export function pluginsMenu(ed: Editor): { label: string; items: (Action | '-')[] } {
  const items: (Action | '-')[] = [a('plugin-load', 'Cargar plugin…', undefined, (_e, ui) => ui.openDialog('plugin'))]
  for (const p of ed.plugins) {
    items.push('-')
    for (const f of p.filters) items.push(a('pf-' + p.id + '-' + f.id, f.label, undefined, e => { e.applyPluginFilter(f).catch(err => e.status((err as Error).message)) }, e => !!e.doc.editSurface()))
    for (const [i, m] of p.menu.entries()) items.push(a('pm-' + p.id + '-' + i, m.label, undefined, e => { Promise.resolve(m.run()).catch(err => e.status((err as Error).message)) }))
  }
  return { label: 'Plugins', items }
}
