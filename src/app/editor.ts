// Une documento, render, herramientas, E/S y autoguardado. No usa React: la UI se suscribe con
// useSyncExternalStore (subscribe + version) y llama a estos métodos.

import { addLayer, commitPixels, deleteLayer, duplicateLayer, moveLayer, setLayerProps, setSelection } from '../core/commands'
import { PigmentoDocument, newRasterLayer, type DocChange } from '../core/document'
import { fillMasked, type RGB } from '../core/paint'
import { fullMask } from '../core/selection'
import { TileRecorder } from '../core/surface'
import { Autosave, autosaveSupported } from '../io/autosave'
import { decodeImage, docFromImage, encodeImage, type ExportType } from '../io/image'
import { loadProject, saveProject } from '../io/project'
import { Renderer } from '../render/renderer'
import { Viewport } from '../render/viewport'
import { TOOLS } from '../tools'
import type { OptionValue, Tool, ToolContext, ToolPointer } from '../tools/types'

export type BackgroundFill = 'white' | 'transparent' | 'background'

export class Editor {
  doc: PigmentoDocument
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
    const doc = new PigmentoDocument(w, h)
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
    if (c.structure || c.history || c.selection || c.size) this.bump()
    if (c.tiles || c.structure || c.selection || c.size || c.history) this.scheduleAutosave()
  }

  setDocument(doc: PigmentoDocument, name: string) {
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

  /** Abre una imagen o un proyecto .pigmento como documento nuevo. */
  async open(file: File) {
    try {
      if (file.name.toLowerCase().endsWith('.pigmento')) {
        this.setDocument(await loadProject(await file.arrayBuffer()), file.name.replace(/\.pigmento$/i, ''))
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
    const n = this.doc.layers.length + 1
    addLayer(this.doc, newRasterLayer('Capa ' + n))
  }
  duplicateLayer() { if (this.doc.activeLayerId) duplicateLayer(this.doc, this.doc.activeLayerId, newRasterLayer) }
  deleteLayer() {
    if (!this.doc.activeLayerId) return
    if (this.doc.layers.length === 1) { this.status('El documento tiene que tener al menos una capa.'); return }
    deleteLayer(this.doc, this.doc.activeLayerId)
  }
  moveLayer(id: string, to: number) { moveLayer(this.doc, id, to) }
  setLayer(id: string, props: Parameters<typeof setLayerProps>[2], label?: string) { setLayerProps(this.doc, id, props, label) }
  selectLayer(id: string) { this.doc.activeLayerId = id; this.bump() }

  selectAll() { setSelection(this.doc, fullMask(this.doc.width, this.doc.height), 'Seleccionar todo') }
  deselect() { if (this.doc.selection) setSelection(this.doc, null, 'Deseleccionar') }

  /** Borra lo seleccionado en la capa activa (Supr). */
  clearSelected() {
    const l = this.doc.activeLayer
    if (!l || l.locked) return
    if (!this.doc.selection) { this.status('No hay selección.'); return }
    const rec = new TileRecorder()
    this.doc.emit({ tiles: fillMasked(l.pixels, rec, this.doc.bounds, null, this.doc.selection, [0, 0, 0], 1, true) })
    commitPixels(this.doc, 'Borrar', rec)
  }

  /** Rellena la selección (o toda la capa) con el color frontal o de fondo. */
  fill(which: 'fg' | 'bg') {
    const l = this.doc.activeLayer
    if (!l || l.locked) return
    const rec = new TileRecorder()
    this.doc.emit({ tiles: fillMasked(l.pixels, rec, this.doc.bounds, null, this.doc.selection, which === 'fg' ? this.fg : this.bg, 1) })
    commitPixels(this.doc, 'Rellenar', rec)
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
    return { x, y, sx, sy, pressure, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, pressed: phase === 'down' || (e.buttons & 1) === 1 }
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
      this.toolForInput().drawOverlay?.(g, { ...this.ctx(), options: this.options[this.toolForInput().id]! })
    })
  }

  get hostElement() { return this.host }
}
