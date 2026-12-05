import type { DocChange, PigmentoDocument, RasterLayer } from '../core/document'
import { TILE, intersect, tileKey, tilesInRect, type TiledSurface } from '../core/surface'
import { Compositor } from './compositor'
import { Program, makeQuad } from './gl'
import { ANTS_FS, CHECKER_FS, QUAD_VS, TILE_FS } from './shaders'
import { Viewport } from './viewport'

/**
 * Dibuja el documento en un canvas WebGL2: damero, tiles del compuesto y hormigas de selección.
 * Separado de React: la UI solo le pasa el canvas y le avisa cambios.
 */
export class Renderer {
  readonly view = new Viewport()
  readonly canvas: HTMLCanvasElement
  readonly gl: WebGL2RenderingContext
  compositor!: Compositor
  private doc: PigmentoDocument
  private checker!: Program
  private tile!: Program
  private ants!: Program
  private quad!: WebGLVertexArrayObject | null
  private selTex: WebGLTexture | null = null
  private proofTex: WebGLTexture | null = null
  private proofData: Uint8Array | null = null
  private selDirty = true
  private samplers!: { nearest: WebGLSampler; linear: WebGLSampler }
  private raf = 0
  private antsTimer = 0
  private unsub: () => void = () => {}
  /** Para medir: duración de los últimos cuadros dibujados. */
  readonly frameTimes: number[] = []
  onFrame: (() => void) | null = null
  lost = false
  /** Estilos de capa calculados (los conecta el editor). */
  fx: (l: RasterLayer) => { below: TiledSurface | null; above: TiledSurface | null } | null = () => null

  constructor(canvas: HTMLCanvasElement, doc: PigmentoDocument) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: true, preserveDrawingBuffer: true })
    if (!gl) throw new Error('Este navegador no tiene WebGL2.')
    this.gl = gl
    this.doc = doc
    this.init()
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; cancelAnimationFrame(this.raf) })
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.init(); this.request() })
    this.setDocument(doc)
  }

  private init() {
    const gl = this.gl
    this.compositor = new Compositor(gl, () => this.doc, l => this.fx(l))
    this.checker = new Program(gl, QUAD_VS, CHECKER_FS)
    this.tile = new Program(gl, QUAD_VS, TILE_FS)
    this.ants = new Program(gl, QUAD_VS, ANTS_FS)
    this.quad = makeQuad(gl)
    const mk = (min: number, mag: number) => {
      const s = gl.createSampler()!
      gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, min)
      gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, mag)
      gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return s
    }
    this.samplers = { nearest: mk(gl.NEAREST, gl.NEAREST), linear: mk(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR) }
    this.selTex = null
    this.selDirty = true
    this.proofTex = null
    if (this.proofData) this.setProof(this.proofData) // tras perder el contexto
  }

  setDocument(doc: PigmentoDocument) {
    this.unsub()
    this.doc = doc
    this.compositor.markAll()
    this.selDirty = true
    this.unsub = doc.subscribe(c => this.onChange(c))
    this.request()
  }

  private onChange(c: DocChange) {
    if (c.all) this.compositor.markAll()
    if (c.tiles) this.compositor.markDirty(c.tiles)
    if (c.selection || c.size) this.selDirty = true
    if (c.tiles || c.all || c.selection || c.size) this.request()
  }

  /** Ajusta el tamaño del buffer al del elemento (en píxeles de dispositivo). */
  resize(cssW: number, cssH: number) {
    const dpr = devicePixelRatio || 1
    const w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr))
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w
      this.canvas.height = h
    }
    this.view.width = w
    this.view.height = h
    this.request()
  }

  request() {
    if (!this.raf && !this.lost) this.raf = requestAnimationFrame(t => { this.raf = 0; this.draw(t) })
  }

  /** Claves de tile visibles en pantalla. */
  visibleKeys() {
    const v = this.view, [x0, y0] = v.toDoc(0, 0), [x1, y1] = v.toDoc(v.width, v.height)
    const r = intersect({ x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0) + 1, h: Math.ceil(y1 - y0) + 1 }, this.doc.bounds)
    const keys = new Set<number>()
    tilesInRect(r, (tx, ty) => keys.add(tileKey(tx, ty)))
    return keys
  }

  draw(time = performance.now()) {
    if (this.lost) return
    const t0 = performance.now()
    const gl = this.gl, v = this.view, doc = this.doc
    const visible = this.visibleKeys()
    const pending = this.compositor.update(visible)
    if (this.selDirty) this.uploadSelection()

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, v.width, v.height)
    gl.clearColor(0.11, 0.115, 0.13, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.bindVertexArray(this.quad)
    const clip = (x: number, y: number, w: number, h: number) =>
      [(x / v.width) * 2 - 1, 1 - (y / v.height) * 2, (w / v.width) * 2, (-h / v.height) * 2] as const

    // Damero bajo el documento
    gl.disable(gl.BLEND)
    this.checker.use()
    gl.uniform4f(this.checker.u('uRect'), ...clip(v.panX, v.panY, doc.width * v.zoom, doc.height * v.zoom))
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    // Tiles del compuesto (premultiplicados)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const p = this.tile.use()
    gl.uniform1i(p.u('uTex'), 0)
    gl.uniform1i(p.u('uLut'), 1)
    gl.uniform1i(p.u('uProof'), this.proofTex ? 1 : 0)
    if (this.proofTex) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.proofTex) }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindSampler(0, v.zoom >= 1 ? this.samplers.nearest : this.samplers.linear)
    for (const key of visible) {
      const tex = this.compositor.comp.get(key)
      if (!tex) continue
      const tx = (key % 65536) - 32768, ty = Math.floor(key / 65536) - 32768
      const w = Math.min(TILE, doc.width - tx * TILE), h = Math.min(TILE, doc.height - ty * TILE)
      const [sx, sy] = v.toScreen(tx * TILE, ty * TILE)
      gl.uniform4f(p.u('uRect'), ...clip(sx, sy, w * v.zoom, h * v.zoom))
      gl.uniform2f(p.u('uUV'), w / TILE, h / TILE)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    gl.bindSampler(0, null)
    gl.disable(gl.BLEND)

    // Hormigas
    if (doc.selection && this.selTex) {
      const a = this.ants.use()
      gl.uniform4f(a.u('uRect'), ...clip(v.panX - 2, v.panY - 2, doc.width * v.zoom + 4, doc.height * v.zoom + 4))
      gl.uniform1i(a.u('uSel'), 0)
      gl.uniform2f(a.u('uDocSize'), doc.width, doc.height)
      gl.uniform2f(a.u('uPan'), v.panX, v.panY)
      gl.uniform1f(a.u('uZoom'), v.zoom)
      gl.uniform1f(a.u('uScreenH'), v.height)
      gl.uniform1f(a.u('uTime'), Math.floor(time / 120) % 8)
      gl.bindTexture(gl.TEXTURE_2D, this.selTex)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    this.frameTimes.push(performance.now() - t0)
    if (this.frameTimes.length > 240) this.frameTimes.shift()
    this.onFrame?.()
    if (pending) this.request()
    else if (doc.selection && !this.antsTimer) { // animar hormigas a ~8 fps, un solo temporizador
      this.antsTimer = window.setTimeout(() => { this.antsTimer = 0; this.request() }, 120)
    }
  }

  /** Prueba de color: LUT 3D (33³ RGB) o null para apagarla. */
  setProof(lut: Uint8Array | null) {
    const gl = this.gl
    this.proofData = lut
    if (this.proofTex) { gl.deleteTexture(this.proofTex); this.proofTex = null }
    if (lut) {
      const t = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_3D, t)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 33, 33, 33, 0, gl.RGB, gl.UNSIGNED_BYTE, lut)
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR)
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE)
      this.proofTex = t
    }
    this.request()
  }

  private uploadSelection() {
    const gl = this.gl, doc = this.doc
    this.selDirty = false
    if (this.selTex) { gl.deleteTexture(this.selTex); this.selTex = null }
    if (!doc.selection) return
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    if (doc.width > max || doc.height > max) return // ver PENDIENTES.md: hormigas en documentos enormes
    const data = doc.selection.readRect(doc.bounds)
    this.selTex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.selTex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, doc.width, doc.height)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, doc.width, doc.height, gl.RED, gl.UNSIGNED_BYTE, data)
  }

  dispose() {
    this.unsub()
    cancelAnimationFrame(this.raf)
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
