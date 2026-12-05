// Une documento, render, herramientas, E/S y autoguardado. No usa React: la UI se suscribe con
// useSyncExternalStore (subscribe + version) y llama a estos métodos.

import { ADJUSTMENT_LABELS, defaultAdjustment, type Adjustment, type AdjustmentType } from '../core/adjust'
import type { BlendMode } from '../core/blend'
import { addLayer, commitPixels, deleteLayer, duplicateLayer, groupLayer, maskFromSelection, rasterizeLayer, setEffects, setShape, moveLayer, moveLayerTo, replaceSurfaces, revertPixels, setActiveLayer, setAdjustment, setLayerMask, setLayerProps, setSelection, ungroup } from '../core/commands'
import { PixoraDocument, newAdjustmentLayer, newGroup, newRasterLayer, type DocChange, type EditTarget, type EffectSpec, type ShapeSpec } from '../core/document'
import { fillMasked, type RGB } from '../core/paint'
import { contentBounds, fullMask, invertSelection, isEmptyMask, maskFromBuffer } from '../core/selection'
import { TileRecorder, TiledSurface, intersect } from '../core/surface'
import { FILTERS, type FilterName } from '../filters'
import { FilterWorker } from './filter-worker'
import { FxCache } from './fx'
import { loadMacros, saveMacros, validateMacros, type Macro, type Step } from './macros'
import { checkPlugin, makeApi, type LoadedPlugin, type PluginFilter } from './plugins'
import { Autosave, autosaveSupported } from '../io/autosave'
import { decodeImage, docFromImage, encodeImage, type ExportType } from '../io/image'
import { loadProject, saveProject } from '../io/project'
import type { PsdReport } from '../io/psd'
import type { CmykProfile } from '../io/cmyk'
import { RAW_EXT, type RawSettings } from '../io/raw'
import { unzipFind } from '../io/zip'
import { ARTIFACT } from './artifact'
import { Renderer } from '../render/renderer'
import { Viewport } from '../render/viewport'
import { TOOLS } from '../tools'
import { rasterizeShape } from '../tools/pen'
import { rasterizeText } from '../tools/text'
import { anchorOffset, changeCanvas, flatten, replaceDocData, scalePath, setGuides, type LayerChange } from '../core/canvas'
import type { Quad } from '../core/transform'
import { beginTransform } from '../tools/transform'
import type { OptionValue, Tool, ToolContext, ToolPointer } from '../tools/types'

export type BackgroundFill = 'white' | 'transparent' | 'background'

export class Editor {
  doc: PixoraDocument
  renderer: Renderer | null = null
  readonly tools: Tool[] = TOOLS
  toolId = 'brush'
  readonly options: Record<string, Record<string, OptionValue>> = Object.fromEntries(TOOLS.map(t => [t.id, { ...t.defaults }]))
  fg: RGB = [0, 0, 0]
  bg: RGB = [255, 255, 255]
  fileName = 'Sin título'
  message = ''
  /** Sube con cada cambio que la UI tiene que ver. */
  version = 0
  dirtySinceSave = false
  /** RAW elegido que espera revelado (la UI muestra el diálogo). */
  rawPending: { name: string; bytes: Uint8Array } | null = null
  /** Informe de compatibilidad del último PSD abierto o exportado (la UI lo muestra). */
  psdReport: (PsdReport & { title: string }) | null = null
  readonly autosave = new Autosave()
  private listeners = new Set<() => void>()
  private overlay: HTMLCanvasElement | null = null
  private host: HTMLElement | null = null
  private unsubDoc: () => void = () => {}
  private overlayQueued = false
  private pointerDown = false
  private spaceHand = false
  private autosaveTimer = 0
  private cleanup: (() => void)[] = []

  constructor() {
    this.doc = this.blankDocument(1920, 1080, 'white')
    this.attachDoc()
  }

  // ---------- suscripción de la UI ----------
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getVersion = () => this.version
  bump() { this.version++; for (const fn of this.listeners) fn() }

  get tool() { return this.tools.find(t => t.id === this.toolId)! }

  status(msg: string) { this.message = msg; this.bump() }

  // ---------- documento ----------
  private blankDocument(w: number, h: number, fill: BackgroundFill) {
    const doc = new PixoraDocument(w, h)
    const layer = newRasterLayer(fill === 'transparent' ? 'Capa 1' : 'Fondo')
    if (fill !== 'transparent') fillMasked(layer.pixels, new TileRecorder(), doc.bounds, null, null, fill === 'white' ? [255, 255, 255] : this.bg, 1)
    doc.layers.push(layer)
    doc.activeLayerId = layer.id
    return doc
  }

  private attachDoc() {
    this.unsubDoc()
    this.unsubDoc = this.doc.subscribe(c => this.onDocChange(c))
  }

  private onDocChange(c: DocChange) {
    if (c.size && this.renderer) { this.renderer.view.fit(this.doc.width, this.doc.height) }
    if (c.structure || c.history || c.selection || c.size) { this.bump(); this.requestOverlay() }
    if (c.tiles || c.structure || c.selection || c.size || c.history) this.scheduleAutosave()
    if (c.tiles || c.structure || c.all || c.history) this.fx.refresh(this.doc)
  }

  setDocument(doc: PixoraDocument, name: string) {
    this.tool.cancel(this.ctx())
    this.doc = doc
    this.fileName = name
    this.dirtySinceSave = false
    this.attachDoc()
    if (this.renderer) {
      this.renderer.setDocument(doc)
      this.renderer.view.fit(doc.width, doc.height)
    }
    this.scheduleAutosave()
    this.bump()
  }

  newDocument(w: number, h: number, fill: BackgroundFill) {
    this.setDocument(this.blankDocument(w, h, fill), 'Sin título')
  }

  /** Abre una imagen o un proyecto .pixora como documento nuevo. */
  async open(file: File) {
    try {
      if (file.name.toLowerCase().endsWith('.zip')) { // proyecto guardado desde el artefacto de Claude
        const e = await unzipFind(await file.arrayBuffer(), n => n.toLowerCase().endsWith('.pixora'))
        if (!e) throw new Error('El ZIP no tiene un proyecto .pixora.')
        this.setDocument(await loadProject(e.data), e.name.replace(/.pixora$/i, ''))
      } else if (RAW_EXT.test(file.name)) { // se revela en el diálogo de RAW
        if (ARTIFACT) throw new Error('Los archivos RAW se abren en la app de escritorio o en la versión web completa de Pixora.')
        this.rawPending = { name: file.name.replace(/.[^.]+$/, ''), bytes: new Uint8Array(await file.arrayBuffer()) }
        this.bump()
        return
      } else if (file.name.toLowerCase().endsWith('.psd')) {
        const { importPsd } = await import('../io/psd') // ag-psd se carga solo cuando hace falta
        const { doc, report } = importPsd(await file.arrayBuffer())
        this.setDocument(doc, file.name.replace(/.psd$/i, ''))
        this.psdReport = { ...report, title: 'Abrir PSD: ' + file.name }
      } else if (file.name.toLowerCase().endsWith('.pixora')) {
        this.setDocument(await loadProject(await file.arrayBuffer()), file.name.replace(/\.pixora$/i, ''))
      } else {
        const img = await decodeImage(file)
        this.setDocument(docFromImage(img, file.name.replace(/\.[^.]+$/, '')), file.name.replace(/\.[^.]+$/, ''))
      }
      this.status(`Abierto: ${file.name}`)
    } catch (e) {
      this.status((e as Error).message)
      throw e
    }
  }

  /** Agrega una imagen como capa nueva del documento actual (esquina superior izquierda). */
  async importAsLayer(file: File) {
    const img = await decodeImage(file)
    const layer = newRasterLayer(file.name.replace(/\.[^.]+$/, ''))
    layer.pixels.writeRect({ x: 0, y: 0, w: img.width, h: img.height }, img.data, new TileRecorder())
    addLayer(this.doc, layer, undefined, 'Importar como capa')
  }

  async saveProjectBlob() {
    const blob = await saveProject(this.doc)
    this.dirtySinceSave = false
    return blob
  }

  /** Revela el RAW pendiente y lo abre como documento. */
  async developPending(settings: RawSettings) {
    const p = this.rawPending
    if (!p) return
    const { developRaw } = await import('../io/raw')
    const img = await developRaw(p.bytes, settings)
    this.rawPending = null
    this.setDocument(docFromImage(img, p.name), p.name)
    this.status(`RAW revelado${img.camera ? ' (' + img.camera + ')' : ''}: ${img.width} × ${img.height} px`)
  }
  cancelRaw() { this.rawPending = null; this.bump() }

  clearPsdReport() { this.psdReport = null; this.bump() }

  /** Exporta a PSD y deja el informe de lo que no se conservó igual. */
  async exportPsdBlob() {
    const { exportPsd } = await import('../io/psd')
    const composite = this.renderer!.compositor.readRegion(this.doc.bounds)
    const { data, report } = exportPsd(this.doc, composite)
    this.psdReport = { ...report, title: 'Exportar PSD' }
    this.bump()
    return new Blob([data], { type: 'image/vnd.adobe.photoshop' })
  }

  async exportBlob(type: ExportType, quality: number) {
    const data = this.renderer!.compositor.readRegion(this.doc.bounds)
    return encodeImage({ width: this.doc.width, height: this.doc.height, data }, type, quality)
  }

  // ---------- autoguardado ----------
  private scheduleAutosave() {
    this.dirtySinceSave = true
    if (!autosaveSupported()) return
    clearTimeout(this.autosaveTimer)
    this.autosaveTimer = window.setTimeout(() => this.runAutosave(), 2000)
  }

  private async runAutosave() {
    if (this.pointerDown) { this.scheduleAutosave(); return }
    try {
      await this.autosave.save(this.doc)
      this.bump()
    } catch (e) {
      this.message = 'No se pudo autoguardar: ' + (e as Error).message
      this.bump()
    }
  }

  // ---------- acciones ----------
  undo() { this.tool.cancel(this.ctx()); this.doc.history.undo() }
  redo() { this.tool.cancel(this.ctx()); this.doc.history.redo() }
  setTool(id: string) {
    if (id === this.toolId) return
    this.tool.cancel(this.ctx())
    this.toolId = id
    this.message = ''
    this.updateCursor()
    this.requestOverlay()
    this.bump()
  }
  setOption(key: string, value: OptionValue) { this.options[this.toolId]![key] = value; this.requestOverlay(); this.bump() }
  setFg(c: RGB) { this.fg = c; this.bump() }
  setBg(c: RGB) { this.bg = c; this.bump() }
  swapColors() { [this.fg, this.bg] = [this.bg, this.fg]; this.bump() }
  resetColors() { this.fg = [0, 0, 0]; this.bg = [255, 255, 255]; this.bump() }

  newLayer() {
    const n = this.doc.allLayers().filter(l => l.kind === 'raster').length + 1
    addLayer(this.doc, newRasterLayer('Capa ' + n))
    this.record({ op: 'newLayer' })
  }
  newGroup() { addLayer(this.doc, newGroup('Grupo ' + (this.doc.allLayers().filter(l => l.kind === 'group').length + 1)), undefined, 'Nuevo grupo') }
  newAdjustment(type: AdjustmentType) { this.record({ op: 'newAdjustment', type }); addLayer(this.doc, newAdjustmentLayer(ADJUSTMENT_LABELS[type], defaultAdjustment(type)), undefined, 'Nueva capa de ajuste') }
  setAdjustment(id: string, adj: Adjustment) { setAdjustment(this.doc, id, adj); this.record({ op: 'setAdjustment', adjustment: adj }) }
  duplicateLayer() { if (this.doc.activeLayerId) { duplicateLayer(this.doc, this.doc.activeLayerId); this.record({ op: 'duplicateLayer' }) } }
  deleteLayer() {
    if (!this.doc.activeLayerId) return
    if (this.doc.allLayers().length === 1) { this.status('El documento tiene que tener al menos una capa.'); return }
    deleteLayer(this.doc, this.doc.activeLayerId)
    this.record({ op: 'deleteLayer' })
  }
  moveLayer(id: string, to: number) { moveLayer(this.doc, id, to) }
  /** Arrastrar en el panel: soltar `id` junto a `targetId` (encima o debajo) o adentro de un grupo. */
  dropLayer(id: string, targetId: string, where: 'above' | 'below' | 'inside') {
    const t = this.doc.locate(targetId)
    if (!t || id === targetId) return
    if (where === 'inside' && t.layer.kind === 'group') moveLayerTo(this.doc, id, t.layer.children, t.layer.children.length)
    else moveLayerTo(this.doc, id, t.list, where === 'above' ? t.index + 1 : t.index)
  }
  groupActive() { if (this.doc.activeLayerId) groupLayer(this.doc, this.doc.activeLayerId) }
  ungroupActive() { const l = this.doc.activeLayer; if (l?.kind === 'group') ungroup(this.doc, l.id) }
  setLayer(id: string, props: Parameters<typeof setLayerProps>[2], label?: string) {
    setLayerProps(this.doc, id, props, label)
    const rec: { opacity?: number; blendMode?: BlendMode; visible?: boolean } = {}
    if (props.opacity !== undefined) rec.opacity = props.opacity
    if (props.blendMode !== undefined) rec.blendMode = props.blendMode
    if (props.visible !== undefined) rec.visible = props.visible
    if (Object.keys(rec).length) this.record({ op: 'layerProps', props: rec })
  }
  selectLayer(id: string, target: EditTarget = 'pixels') { setActiveLayer(this.doc, id, target) }
  rasterize() { const l = this.doc.activeLayer; if (l) rasterizeLayer(this.doc, l.id) }
  setEffects(id: string, fx: EffectSpec | undefined) { setEffects(this.doc, id, fx) }
  /** Cambia color o grosor de una capa de forma (vuelve a rasterizar). */
  setShapeStyle(id: string, spec: ShapeSpec) { setShape(this.doc, id, spec, rasterizeShape(spec), 'Estilo de forma') }
  toggleClip() {
    const l = this.doc.activeLayer
    if (l) this.setLayer(l.id, { clipped: !l.clipped }, l.clipped ? 'Soltar máscara de recorte' : 'Crear máscara de recorte')
  }

  addMask(kind: 'reveal' | 'hide' | 'selection') {
    const l = this.doc.activeLayer
    if (!l) return
    if (l.mask) { this.status('La capa ya tiene máscara.'); return }
    if (kind === 'selection' && !this.doc.selection) { this.status('No hay selección.'); return }
    const m = kind === 'selection' ? maskFromSelection(this.doc.selection!) : new TiledSurface(1, kind === 'reveal' ? 255 : 0)
    this.record({ op: 'addMask', kind })
    setLayerMask(this.doc, l.id, m, kind === 'hide' ? 'Máscara: ocultar todo' : kind === 'selection' ? 'Máscara desde selección' : 'Máscara: mostrar todo')
  }
  deleteMask() { const l = this.doc.activeLayer; if (l?.mask) setLayerMask(this.doc, l.id, null, 'Eliminar máscara') }
  /** Aplica la máscara a los píxeles (multiplica el alfa) y la quita. */
  applyMask() {
    const l = this.doc.activeLayer
    if (!l || l.kind !== 'raster' || !l.mask) return
    const r = l.pixels.tileBounds()
    const after = l.pixels.clone()
    if (r) {
      const px = after.readRect(r), m = l.mask.readRect(r)
      for (let i = 0; i < m.length; i++) px[i * 4 + 3] = (px[i * 4 + 3]! * m[i]!) / 255
      after.writeRect(r, px, new TileRecorder(), false)
    }
    replaceSurfaces(this.doc, 'Aplicar máscara', [{ layer: l, field: 'pixels', before: l.pixels, after }, { layer: l, field: 'mask', before: l.mask, after: null }])
    this.doc.editTarget = 'pixels'
  }

  selectAll() { setSelection(this.doc, fullMask(this.doc.width, this.doc.height), 'Seleccionar todo'); this.record({ op: 'selectAll' }) }
  deselect() { if (this.doc.selection) { setSelection(this.doc, null, 'Deseleccionar'); this.record({ op: 'deselect' }) } }
  invertSelection() {
    if (!this.doc.selection) { this.status('No hay selección para invertir.'); return }
    setSelection(this.doc, invertSelection(this.doc.selection, this.doc.width, this.doc.height), 'Invertir selección')
    this.record({ op: 'invertSelection' })
  }
  /** Expandir, contraer o calar la selección (en el worker). */
  async modifySelection(kind: 'expand' | 'contract' | 'feather', radius: number) {
    const sel = this.doc.selection
    if (!sel) { this.status('No hay selección.'); return }
    this.record({ op: 'modifySelection', kind, radius })
    const r = this.doc.bounds
    const img = { w: r.w, h: r.h, c: 1 as const, data: sel.readRect(r) }
    this.status('Procesando selección…')
    const out = kind === 'feather' ? await this.filters.run({ kind: 'feather', img, radius }) : await this.filters.run({ kind: 'grow', img, radius: kind === 'expand' ? radius : -radius })
    const m = maskFromBuffer(out.data, r)
    setSelection(this.doc, isEmptyMask(m) ? null : m, { expand: 'Expandir selección', contract: 'Contraer selección', feather: 'Calar selección' }[kind])
    this.status('')
  }

  /** Borra lo seleccionado en lo que se edita (Supr). */
  clearSelected() {
    const t = this.doc.editSurface()
    if (!t || t.layer.locked) return
    if (!this.doc.selection) { this.status('No hay selección.'); return }
    const rec = new TileRecorder()
    // En una máscara, «borrar» es pintar con el color de fondo
    this.doc.emit({ tiles: t.isMask ? fillMasked(t.surface, rec, this.doc.bounds, null, this.doc.selection, this.bg, 1) : fillMasked(t.surface, rec, this.doc.bounds, null, this.doc.selection, [0, 0, 0], 1, true) })
    commitPixels(this.doc, 'Borrar', rec)
  }

  /** Rellena la selección (o toda la capa) con el color frontal o de fondo. */
  fill(which: 'fg' | 'bg') {
    const t = this.doc.editSurface()
    if (!t || t.layer.locked) return
    const rec = new TileRecorder()
    this.doc.emit({ tiles: fillMasked(t.surface, rec, this.doc.bounds, null, this.doc.selection, which === 'fg' ? this.fg : this.bg, 1) })
    commitPixels(this.doc, 'Rellenar', rec)
    this.record({ op: 'fill', color: which === 'fg' ? this.fg : this.bg })
  }

  // ---------- filtros con vista previa ----------
  readonly filters = new FilterWorker()
  readonly fx = new FxCache(this.filters, (doc, keys) => { if (doc === this.doc) doc.emit({ tiles: keys }) })
  private filterSession: { name: FilterName; rec: TileRecorder; run: number; params: Record<string, unknown> } | null = null

  canFilter() { const t = this.doc.editSurface(); return !!t && !t.layer.locked }

  /** Aplica el filtro como vista previa (reemplaza la anterior). */
  async previewFilter(name: FilterName, params: Record<string, unknown>) {
    const t = this.doc.editSurface()
    if (!t) throw new Error('No hay qué filtrar en la capa activa.')
    const s = this.filterSession ?? { name, rec: new TileRecorder(), run: 0, params }
    s.params = params
    this.filterSession = s
    const run = ++s.run
    const margin = FILTERS[name].margin(params as never)
    const sel = this.doc.selection
    const sb = sel ? contentBounds(sel) : null
    const area = sb ? intersect(this.doc.bounds, { x: sb.x - margin, y: sb.y - margin, w: sb.w + 2 * margin, h: sb.h + 2 * margin }) : this.doc.bounds
    if (area.w <= 0 || area.h <= 0) return
    const c = t.surface.channels
    const before = (() => { // estado sin vista previa
      const tmp = new TiledSurface(c, t.surface.fill)
      for (const k of t.surface.tiles.keys()) { const b = s.rec.before(t.surface, k); if (b) tmp.tiles.set(k, { data: b, version: 0 }) }
      for (const [k, b] of s.rec.entries.get(t.surface) ?? []) { if (b) tmp.tiles.set(k, { data: b, version: 0 }); else tmp.tiles.delete(k) }
      return tmp.readRect(area)
    })()
    const out = await this.filters.filter(name, params, { w: area.w, h: area.h, c, data: before.slice() })
    if (run !== s.run || this.filterSession !== s) return // llegó otra vista previa o se canceló
    const res = out.data
    if (sel) { // mezclar con la selección
      const m = sel.readRect(area)
      for (let i = 0; i < m.length; i++) for (let ch = 0; ch < c; ch++) {
        const j = i * c + ch
        res[j] = before[j]! + (res[j]! - before[j]!) * (m[i]! / 255)
      }
    }
    revertPixels(this.doc, s.rec)
    t.surface.writeRect(area, res, s.rec)
    this.doc.emit(t.isMask ? { all: true } : { tiles: [...(s.rec.entries.get(t.surface)?.keys() ?? [])] })
  }
  commitFilter(label: string) {
    const s = this.filterSession
    this.filterSession = null
    if (s) {
      commitPixels(this.doc, label, s.rec)
      this.record({ op: 'filter', name: s.name, params: s.params as Record<string, number | boolean> })
    }
  }
  cancelFilter() {
    const s = this.filterSession
    this.filterSession = null
    if (s) revertPixels(this.doc, s.rec)
  }

  /** Ctrl+T: herramienta de transformación sobre la capa activa (o lo seleccionado). */
  async freeTransform() {
    this.setTool('transform')
    await beginTransform(this.ctx())
    this.bump()
  }

  zoomStep(dir: 1 | -1) {
    const v = this.renderer?.view
    if (!v) return
    v.zoomAt(Viewport.step(v.zoom, dir), v.width / 2, v.height / 2)
    this.viewChanged()
  }
  zoomFit() { this.renderer?.view.fit(this.doc.width, this.doc.height); this.viewChanged() }
  zoomActual() { this.renderer?.view.center(this.doc.width, this.doc.height, 1); this.viewChanged() }
  private viewChanged() { this.renderer?.request(); this.requestOverlay(); this.bump() }

  // ---------- CMYK ----------
  cmykProfile: CmykProfile | null = null
  proofing = false

  /** Carga un perfil ICC CMYK (lo recuerda para la próxima vez). */
  async setCmykProfile(bytes: Uint8Array) {
    const { readCmykProfile } = await import('../io/cmyk')
    this.cmykProfile = await readCmykProfile(bytes)
    try { localStorage.setItem('pixora:perfil-cmyk', btoa(String.fromCharCode(...bytes))) } catch { /* perfil demasiado grande para recordarlo: se usa en esta sesión */ }
    if (this.proofing) await this.setProofing(true)
    this.status(`Perfil CMYK: ${this.cmykProfile.name}`)
  }

  /** Recupera el perfil guardado (si hay). */
  async restoreCmykProfile() {
    try {
      const b64 = localStorage.getItem('pixora:perfil-cmyk')
      if (!b64 || this.cmykProfile) return
      const { readCmykProfile } = await import('../io/cmyk')
      this.cmykProfile = await readCmykProfile(Uint8Array.from(atob(b64), c => c.charCodeAt(0)))
      this.bump()
    } catch { try { localStorage.removeItem('pixora:perfil-cmyk') } catch { /* sin almacenamiento */ } }
  }

  /** Prueba de color en pantalla con el perfil CMYK. */
  async setProofing(on: boolean) {
    if (on && !this.cmykProfile) { this.status('Primero cargá un perfil CMYK (Vista › Perfil CMYK…).'); return }
    this.proofing = on
    if (on) {
      const { proofLut } = await import('../io/cmyk')
      this.renderer?.setProof(await proofLut(this.cmykProfile!))
    } else this.renderer?.setProof(null)
    this.bump()
  }

  /** TIFF CMYK con el perfil embebido (sin transparencia: se compone sobre blanco). */
  async exportCmykTiff() {
    if (!this.cmykProfile) throw new Error('Primero cargá un perfil CMYK (Vista › Perfil CMYK…).')
    const { rgbaToCmyk, writeCmykTiff } = await import('../io/cmyk')
    const rgba = this.renderer!.compositor.readRegion(this.doc.bounds)
    const cmyk = await rgbaToCmyk(rgba, this.cmykProfile)
    return new Blob([writeCmykTiff(cmyk, this.doc.width, this.doc.height, this.cmykProfile.bytes) as Uint8Array<ArrayBuffer>], { type: 'image/tiff' })
  }

  // ---------- sujeto y fondo (modelo en el navegador) ----------
  private segWorker: Worker | null = null
  private segId = 0

  /** Máscara del sujeto principal (0..255) a partir de la imagen visible o de la capa activa. */
  async subjectMask(source: 'composite' | 'layer' = 'composite') {
    const r = this.doc.bounds, l = this.doc.activeLayer
    const rgba = source === 'layer' && l?.kind === 'raster' ? l.pixels.readRect(r) : this.renderer!.compositor.readRegion(r)
    this.segWorker ??= new Worker(new URL('./segment.worker.ts', import.meta.url), { type: 'module' })
    const w = this.segWorker, id = ++this.segId
    this.status('Detectando el sujeto…')
    const mask = await new Promise<Uint8ClampedArray>((resolve, reject) => {
      const on = (e: MessageEvent<{ id: number; mask?: Uint8ClampedArray; error?: string }>) => {
        if (e.data.id !== id) return
        w.removeEventListener('message', on)
        if (e.data.mask) resolve(e.data.mask); else reject(new Error(e.data.error ?? 'Falló el modelo'))
      }
      w.addEventListener('message', on)
      w.postMessage({ id, rgba, w: r.w, h: r.h }, [rgba.buffer])
    })
    this.status('')
    return maskFromBuffer(mask, r)
  }

  /** Selección › Sujeto. */
  async selectSubject() {
    const m = await this.subjectMask('composite')
    setSelection(this.doc, isEmptyMask(m) ? null : m, 'Seleccionar sujeto')
  }

  /** Capa › Quitar fondo: máscara de capa con el sujeto de la capa activa (no destructivo). */
  async removeBackground() {
    const l = this.doc.activeLayer
    if (!l || l.kind !== 'raster') { this.status('Elegí una capa de píxeles.'); return }
    if (l.mask) { this.status('La capa ya tiene máscara: eliminala primero.'); return }
    const m = await this.subjectMask('layer')
    const mask = new TiledSurface(1, 0)
    for (const [k, t] of m.tiles) mask.tiles.set(k, t)
    setLayerMask(this.doc, l.id, mask, 'Quitar fondo')
  }

  // ---------- plugins ----------
  readonly plugins: LoadedPlugin[] = []

  /** Carga un plugin desde el código de un módulo ES (lo elige el usuario). */
  async loadPlugin(code: string) {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    try {
      const mod = (await import(/* @vite-ignore */ url)) as { default?: unknown }
      const p = checkPlugin(mod.default)
      if (this.plugins.some(x => x.id === p.id)) throw new Error(`El plugin «${p.name}» ya está cargado.`)
      const loaded: LoadedPlugin = { id: p.id, name: p.name, version: p.version, filters: [], menu: [] }
      await p.activate(makeApi(this, loaded))
      this.plugins.push(loaded)
      this.status(`Plugin «${p.name}» ${p.version} cargado.`)
    } finally { URL.revokeObjectURL(url) }
  }

  /** Aplica un filtro de plugin sobre lo seleccionado (o toda la capa), como un paso de historial. */
  async applyPluginFilter(f: PluginFilter) {
    const t = this.doc.editSurface()
    if (!t || t.layer.locked) { this.status('No hay qué filtrar en la capa activa.'); return }
    const sel = this.doc.selection, sb = sel ? contentBounds(sel) : null
    const r = sb ? intersect(this.doc.bounds, sb) : this.doc.bounds
    const before = t.surface.readRect(r), c = t.surface.channels
    const out = await f.run({ w: r.w, h: r.h, c, data: before.slice() })
    if (out.w !== r.w || out.h !== r.h || out.c !== c || out.data.length !== before.length) throw new Error(`El filtro «${f.label}» devolvió una imagen de otro tamaño.`)
    const res = out.data
    if (sel) {
      const m = sel.readRect(r)
      for (let i = 0; i < m.length; i++) for (let ch = 0; ch < c; ch++) { const j = i * c + ch; res[j] = before[j]! + (res[j]! - before[j]!) * (m[i]! / 255) }
    }
    const rec = new TileRecorder()
    t.surface.writeRect(r, res, rec, false)
    this.doc.emit({ tiles: [...(rec.entries.get(t.surface)?.keys() ?? [])] })
    commitPixels(this.doc, f.label, rec)
  }

  // ---------- acciones grabables y lotes ----------
  macros: Macro[] = loadMacros()
  recording: Macro | null = null
  private playing = false

  /** Agrega un paso a la acción que se está grabando (los ajustes y propiedades seguidos se funden). */
  private record(step: Step) {
    if (!this.recording || this.playing) return
    const steps = this.recording.steps, last = steps[steps.length - 1]
    if (last && last.op === step.op && (step.op === 'setAdjustment' || step.op === 'layerProps')) {
      steps[steps.length - 1] = step.op === 'layerProps' && last.op === 'layerProps' ? { op: 'layerProps', props: { ...last.props, ...step.props } } : step
    } else steps.push(step)
    this.bump()
  }
  startRecording(name: string) {
    this.recording = { id: 'A' + Date.now().toString(36), name: name.trim() || 'Acción', steps: [] }
    this.status('Grabando acción…')
  }
  stopRecording() {
    if (!this.recording) return
    if (this.recording.steps.length) { this.macros = [...this.macros, this.recording]; saveMacros(this.macros) }
    this.recording = null
    this.status('')
  }
  deleteMacro(id: string) { this.macros = this.macros.filter(m => m.id !== id); saveMacros(this.macros); this.bump() }
  importMacros(json: string) {
    const list = validateMacros(JSON.parse(json))
    this.macros = [...this.macros, ...list.map(m => ({ ...m, id: 'A' + Math.random().toString(36).slice(2, 10) }))]
    saveMacros(this.macros)
    this.bump()
    return list.length
  }
  exportMacros() { return new Blob([JSON.stringify(this.macros, null, 2)], { type: 'application/json' }) }

  /** Reproduce una acción sobre el documento actual. Cada paso queda en el historial. */
  async play(id: string) {
    const m = this.macros.find(x => x.id === id)
    if (!m) return
    this.playing = true
    try {
      for (const s of m.steps) await this.runStep(s)
      this.status(`Acción «${m.name}» aplicada.`)
    } finally { this.playing = false }
  }

  private async runStep(s: Step) {
    const active = () => this.doc.activeLayer
    switch (s.op) {
      case 'newLayer': return this.newLayer()
      case 'duplicateLayer': return this.duplicateLayer()
      case 'deleteLayer': return this.deleteLayer()
      case 'flatten': return this.flatten()
      case 'fill': { const fg = this.fg; this.fg = s.color; this.fill('fg'); this.fg = fg; return }
      case 'selectAll': return this.selectAll()
      case 'deselect': return this.deselect()
      case 'invertSelection': return this.invertSelection()
      case 'modifySelection': return this.modifySelection(s.kind, s.radius)
      case 'filter': await this.previewFilter(s.name, s.params); return this.commitFilter(FILTERS[s.name].label)
      case 'newAdjustment': return this.newAdjustment(s.type)
      case 'setAdjustment': { const l = active(); if (l?.kind === 'adjustment' && l.adjustment.type === s.adjustment.type) this.setAdjustment(l.id, s.adjustment); return }
      case 'layerProps': { const l = active(); if (l) this.setLayer(l.id, s.props); return }
      case 'imageSize': return this.imageSize(s.w, s.keep ? Math.max(1, Math.round((s.w * this.doc.height) / this.doc.width)) : s.h, s.keep)
      case 'canvasSize': return this.canvasSize(s.w, s.h, s.ax, s.ay)
      case 'addMask': return this.addMask(s.kind)
    }
  }

  /**
   * Lote: abre cada archivo, aplica la acción y exporta. Con carpeta (Chrome/Edge) escribe ahí; si no, descarga.
   * El documento abierto se restaura al terminar.
   */
  async batch(files: File[], macroId: string, type: ExportType, quality: number, write: (name: string, blob: Blob) => Promise<void>, progress: (i: number, name: string) => void) {
    const original = this.doc, name = this.fileName
    const errors: string[] = []
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]!
        progress(i, f.name)
        try {
          await this.open(f)
          await this.play(macroId)
          // esperar a que el compuesto esté al día antes de exportar
          await new Promise(r => setTimeout(r, 0))
          const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type]
          await write(f.name.replace(/\.[^.]+$/, '') + '.' + ext, await this.exportBlob(type, quality))
        } catch (e) { errors.push(`${f.name}: ${(e as Error).message}`) }
      }
    } finally {
      this.setDocument(original, name)
      this.psdReport = null
    }
    progress(files.length, '')
    return errors
  }

  // ---------- reglas, guías y ajuste magnético ----------
  showRulers = true
  showGuides = true
  snapping = true
  /** Guía que se está arrastrando (nueva o existente). */
  guideDrag: { axis: 'x' | 'y'; index: number | null; pos: number } | null = null

  toggleView(k: 'showRulers' | 'showGuides' | 'snapping') { this[k] = !this[k]; this.requestOverlay(); this.bump() }
  addGuide(axis: 'x' | 'y', pos: number) {
    const g = structuredClone(this.doc.guides)
    g[axis].push(Math.round(pos))
    setGuides(this.doc, g, 'Nueva guía')
  }
  clearGuides() { if (this.doc.guides.x.length || this.doc.guides.y.length) setGuides(this.doc, { x: [], y: [] }, 'Borrar guías') }

  /** Umbral de ajuste: 8 px de pantalla, en unidades del documento. */
  private snapDist() { const v = this.renderer?.view; return v ? (8 * (v.width / Math.max(1, this.overlay?.getBoundingClientRect().width ?? 1))) / v.zoom : 0 }
  private snapCandidates(axis: 'x' | 'y') {
    const size = axis === 'x' ? this.doc.width : this.doc.height
    return [...(this.showGuides ? this.doc.guides[axis] : []), 0, size, size / 2]
  }
  /** Lleva un valor a la guía o borde más cercano si está a menos del umbral. */
  snapValue(axis: 'x' | 'y', v: number) {
    if (!this.snapping) return v
    const d = this.snapDist()
    let best = v, bestD = d
    for (const c of this.snapCandidates(axis)) if (Math.abs(c - v) <= bestD) { best = c; bestD = Math.abs(c - v) }
    return best
  }
  /** Ajusta un desplazamiento para que algún borde del rectángulo caiga en una guía o borde. */
  snapDelta(r: { x: number; y: number; w: number; h: number }, dx: number, dy: number): [number, number] {
    if (!this.snapping) return [dx, dy]
    const fix = (axis: 'x' | 'y', a: number, len: number, d: number) => {
      const dist = this.snapDist()
      let best = d, bestD = dist
      for (const c of this.snapCandidates(axis)) for (const edge of [a, a + len, a + len / 2]) {
        const nd = c - edge
        if (Math.abs(nd - d) <= bestD) { best = nd; bestD = Math.abs(nd - d) }
      }
      return Math.round(best)
    }
    return [fix('x', r.x, r.w, dx), fix('y', r.y, r.h, dy)]
  }

  /** Empieza a arrastrar una guía desde la regla (nueva) o una existente. */
  beginGuideDrag(axis: 'x' | 'y', index: number | null, clientX: number, clientY: number) {
    this.guideDrag = { axis, index, pos: this.clientToDoc(clientX, clientY)[axis === 'x' ? 0 : 1] }
    const move = (e: PointerEvent) => { if (this.guideDrag) { this.guideDrag.pos = this.snapValue(axis, this.clientToDoc(e.clientX, e.clientY)[axis === 'x' ? 0 : 1]); this.requestOverlay() } }
    const up = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      const g = this.guideDrag
      this.guideDrag = null
      if (!g) return
      const r = this.overlay!.getBoundingClientRect()
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
      const guides = structuredClone(this.doc.guides)
      if (g.index !== null) guides[g.axis].splice(g.index, 1)
      if (inside) guides[g.axis].push(Math.round(g.pos))
      if (inside || g.index !== null) setGuides(this.doc, guides, !inside ? 'Borrar guía' : g.index === null ? 'Nueva guía' : 'Mover guía')
      this.requestOverlay()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    this.requestOverlay()
  }

  clientToDoc(clientX: number, clientY: number): [number, number] {
    const r = this.overlay!.getBoundingClientRect(), v = this.renderer!.view, dpr = v.width / Math.max(1, r.width)
    return v.toDoc((clientX - r.left) * dpr, (clientY - r.top) * dpr)
  }

  /** Guía bajo el puntero (a menos de 4 px de pantalla), para moverla con la herramienta Mover. */
  private guideAt(sx: number, sy: number): { axis: 'x' | 'y'; index: number } | null {
    if (!this.showGuides || !this.renderer) return null
    const v = this.renderer.view, tol = 4 * (v.width / Math.max(1, this.overlay!.getBoundingClientRect().width))
    for (const axis of ['x', 'y'] as const) {
      const i = this.doc.guides[axis].findIndex(g => Math.abs((axis === 'x' ? v.toScreen(g, 0)[0] : v.toScreen(0, g)[1]) - (axis === 'x' ? sx : sy)) <= tol)
      if (i >= 0) return { axis, index: i }
    }
    return null
  }

  private drawGuides(g: CanvasRenderingContext2D) {
    if (!this.renderer) return
    const v = this.renderer.view
    const line = (axis: 'x' | 'y', pos: number, color: string) => {
      g.strokeStyle = color; g.lineWidth = 1; g.beginPath()
      if (axis === 'x') { const x = Math.round(v.toScreen(pos, 0)[0]) + 0.5; g.moveTo(x, 0); g.lineTo(x, g.canvas.height) }
      else { const y = Math.round(v.toScreen(0, pos)[1]) + 0.5; g.moveTo(0, y); g.lineTo(g.canvas.width, y) }
      g.stroke()
    }
    if (this.showGuides) for (const axis of ['x', 'y'] as const) this.doc.guides[axis].forEach((p, i) => {
      if (this.guideDrag?.index === i && this.guideDrag.axis === axis) return
      line(axis, p, '#20c4e8')
    })
    if (this.guideDrag) line(this.guideDrag.axis, this.guideDrag.pos, '#e0533d')
  }

  // ---------- tamaño de imagen y de lienzo, acoplar ----------
  canvasSize(w: number, h: number, ax: number, ay: number) {
    this.record({ op: 'canvasSize', w, h, ax, ay })
    const [dx, dy] = anchorOffset(this.doc.width, this.doc.height, w, h, ax, ay)
    changeCanvas(this.doc, 'Tamaño de lienzo', w, h, dx, dy, true)
  }

  /** Remuestrea todo el documento (en el worker). Textos y formas se escalan y se vuelven a rasterizar. */
  async imageSize(w: number, h: number, keep = false) {
    this.record({ op: 'imageSize', w, h, keep })
    const doc = this.doc, kx = w / doc.width, ky = h / doc.height
    const quad = (r: { x: number; y: number; w: number; h: number }) => [[r.x * kx, r.y * ky], [(r.x + r.w) * kx, r.y * ky], [(r.x + r.w) * kx, (r.y + r.h) * ky], [r.x * kx, (r.y + r.h) * ky]] as Quad
    const resample = async (s: TiledSurface) => {
      const b = s.tileBounds()
      const out = new TiledSurface(s.channels, s.fill)
      if (!b) return out
      const res = await this.filters.run({ kind: 'warp', img: { w: b.w, h: b.h, c: s.channels, data: s.readRect(b) }, src: b, quad: quad(b) })
      out.writeRect(res.rect!, res.data, new TileRecorder(), s.fill === 0)
      return out
    }
    this.status('Cambiando el tamaño…')
    const changes: LayerChange[] = []
    for (const l of doc.allLayers()) {
      if (l.kind !== 'raster' && !l.mask) continue
      const before = { pixels: l.kind === 'raster' ? l.pixels : undefined, mask: l.mask, text: l.kind === 'raster' ? l.text : undefined, shape: l.kind === 'raster' ? l.shape : undefined }
      const after = { ...before, mask: l.mask ? await resample(l.mask) : l.mask } as typeof before
      if (l.kind === 'raster') {
        if (l.text) { after.text = { ...l.text, x: l.text.x * kx, y: l.text.y * ky, size: Math.max(1, l.text.size * Math.min(kx, ky)) }; after.pixels = rasterizeText(after.text) }
        else if (l.shape) { after.shape = { ...l.shape, path: scalePath(l.shape.path, kx, ky), strokeWidth: l.shape.strokeWidth * Math.min(kx, ky) }; after.pixels = rasterizeShape(after.shape) }
        else after.pixels = await resample(l.pixels)
      }
      changes.push({ layer: l, before, after })
    }
    const sel = doc.selection ? await resample(doc.selection) : null
    replaceDocData(doc, 'Tamaño de imagen', changes, {
      size: [[doc.width, doc.height], [w, h]], selection: [doc.selection, sel],
      guides: [doc.guides, { x: doc.guides.x.map(g => Math.round(g * kx)), y: doc.guides.y.map(g => Math.round(g * ky)) }],
    })
    this.status('')
  }

  flatten() {
    this.record({ op: 'flatten' })
    const r = this.doc.bounds
    const s = new TiledSurface(4)
    s.writeRect(r, this.renderer!.compositor.readRegion(r), new TileRecorder())
    flatten(this.doc, s)
  }

  // ---------- contexto de herramientas ----------
  ctx(): ToolContext {
    return {
      doc: this.doc,
      view: this.renderer?.view ?? new Viewport(),
      fg: this.fg,
      bg: this.bg,
      setFg: c => this.setFg(c),
      setBg: c => this.setBg(c),
      options: this.options[this.toolId]!,
      requestRender: () => { this.renderer?.request(); this.bump() },
      requestOverlay: () => this.requestOverlay(),
      readComposite: (x, y) => [...this.renderer!.compositor.readRegion({ x, y, w: 1, h: 1 })],
      readCompositeAll: () => this.renderer!.compositor.readRegion(this.doc.bounds),
      status: m => this.status(m),
      host: this.host,
      worker: this.filters,
      snapDelta: (r, dx, dy) => this.snapDelta(r, dx, dy),
      brushOptions: () => {
        const b = this.options.brush!
        return { size: Number(b.size), hardness: Number(b.hardness) / 100, opacity: Number(b.opacity) / 100, spacing: 0.15, pressureSize: false, pressureOpacity: false, erase: false, aliased: false, color: this.fg }
      },
      dpr: this.renderer && this.overlay ? this.renderer.view.width / Math.max(1, this.overlay.getBoundingClientRect().width) : 1,
    }
  }

  // ---------- lienzo ----------
  /** Crea los canvas dentro de `host` y engancha la entrada. Devuelve la función de limpieza. */
  mount(host: HTMLElement) {
    this.host = host
    const gl = document.createElement('canvas')
    const ov = document.createElement('canvas')
    for (const c of [gl, ov]) Object.assign(c.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' })
    ov.style.touchAction = 'none'
    gl.dataset.testid = 'lienzo'
    ov.dataset.testid = 'lienzo-entrada'
    host.append(gl, ov)
    this.overlay = ov
    this.renderer = new Renderer(gl, this.doc)
    this.renderer.fx = this.fx.get
    void this.restoreCmykProfile()
    this.renderer.onFrame = () => this.requestOverlay()
    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect()
      const first = this.renderer!.view.width <= 1
      this.renderer!.resize(r.width, r.height)
      ov.width = this.renderer!.view.width
      ov.height = this.renderer!.view.height
      if (first) this.renderer!.view.fit(this.doc.width, this.doc.height)
      this.requestOverlay()
      this.bump()
    })
    ro.observe(host)
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, ev: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(ev, fn as EventListener, opts)
      this.cleanup.push(() => el.removeEventListener(ev, fn as EventListener))
    }
    on(ov, 'pointerdown', e => this.onPointer(e, 'down'))
    on(ov, 'pointermove', e => this.onPointer(e, 'move'))
    on(ov, 'pointerup', e => this.onPointer(e, 'up'))
    on(ov, 'pointercancel', e => this.onPointer(e, 'up'))
    on(ov, 'pointerleave', () => { if (!this.pointerDown) this.requestOverlay() })
    on(ov, 'wheel', e => this.onWheel(e), { passive: false })
    on(ov, 'contextmenu', e => e.preventDefault())
    this.updateCursor()
    return () => {
      ro.disconnect()
      for (const c of this.cleanup) c()
      this.cleanup = []
      this.renderer?.dispose()
      this.renderer = null
      gl.remove(); ov.remove()
    }
  }

  private toolForInput(): Tool { return this.spaceHand ? this.tools.find(t => t.id === 'hand')! : this.tool }

  private onPointer(e: PointerEvent, phase: 'down' | 'move' | 'up') {
    if (!this.renderer || !this.overlay) return
    const tool = this.toolForInput()
    const ctx = { ...this.ctx(), options: this.options[tool.id]! }
    const events = phase === 'move' && this.pointerDown && 'getCoalescedEvents' in e ? e.getCoalescedEvents() : [e]
    for (const ev of events.length ? events : [e]) {
      const p = this.pointer(ev, phase)
      if (phase === 'down') {
        if (e.button !== 0) return
        const hit = tool.id === 'move' ? this.guideAt(p.sx, p.sy) : null
        if (hit) { this.beginGuideDrag(hit.axis, hit.index, e.clientX, e.clientY); return }
        ;(document.activeElement as HTMLElement | null)?.blur?.() // que los atajos vuelvan al lienzo
        try { this.overlay.setPointerCapture(e.pointerId) } catch { /* puntero sin registrar (eventos sintéticos): se pinta igual */ }
        this.pointerDown = true
        tool.pointerDown(p, ctx)
      } else if (phase === 'move') tool.pointerMove(p, ctx)
      else if (this.pointerDown) {
        this.pointerDown = false
        tool.pointerUp(p, ctx)
      }
    }
  }

  private pointer(e: PointerEvent, phase: string): ToolPointer {
    const r = this.overlay!.getBoundingClientRect()
    const dpr = this.renderer!.view.width / Math.max(1, r.width)
    const sx = (e.clientX - r.left) * dpr, sy = (e.clientY - r.top) * dpr
    const [x, y] = this.renderer!.view.toDoc(sx, sy)
    // El mouse informa 0,5 al apretar: no es presión real. Un lápiz en 0 (al apoyar) cuenta como mínimo.
    const pressure = e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1
    const tool = this.toolForInput()
    const snap = tool.snaps && !e.ctrlKey
    return { x: snap ? this.snapValue('x', x) : x, y: snap ? this.snapValue('y', y) : y, sx, sy, pressure, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, pressed: phase === 'down' || (e.buttons & 1) === 1 }
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault()
    const v = this.renderer!.view, r = this.overlay!.getBoundingClientRect(), dpr = v.width / r.width
    if (e.ctrlKey || e.altKey) {
      const f = Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002))
      v.zoomAt(v.zoom * f, (e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr)
    } else {
      v.panX -= (e.shiftKey ? e.deltaY : e.deltaX) * dpr
      v.panY -= (e.shiftKey ? 0 : e.deltaY) * dpr
    }
    this.viewChanged()
  }

  /** Barra espaciadora: mano temporal. */
  setSpaceHand(on: boolean) {
    if (this.spaceHand === on || this.pointerDown) return
    this.spaceHand = on
    this.updateCursor()
  }

  updateCursor() { if (this.overlay) this.overlay.style.cursor = this.toolForInput().cursor }

  /** Teclas propias de la herramienta activa. */
  toolKey(e: KeyboardEvent) {
    if (e.key === 'Escape') { this.tool.cancel(this.ctx()); return true }
    return this.tool.key?.(e, this.ctx()) ?? false
  }

  requestOverlay() {
    if (this.overlayQueued) return
    this.overlayQueued = true
    requestAnimationFrame(() => {
      this.overlayQueued = false
      const ov = this.overlay
      if (!ov) return
      const g = ov.getContext('2d')!
      g.clearRect(0, 0, ov.width, ov.height)
      this.drawGuides(g)
      this.toolForInput().drawOverlay?.(g, { ...this.ctx(), options: this.options[this.toolForInput().id]! })
    })
  }

  get hostElement() { return this.host }
}
