import { buildLUT, isLutAdjustment, type Adjustment } from '../core/adjust'
import { blendIndex, type BlendMode } from '../core/blend'
import type { Layer, PigmentoDocument, RasterLayer } from '../core/document'
import { TILE, intersect, keyTx, keyTy, tileKey, tilesInRect, type Rect, type TiledSurface } from '../core/surface'
import { Program, makeQuad, makeTexture } from './gl'
import { ADJUST_FS, COMPOSITE_FS, COPY_FS, LERP_FS, QUAD_VS } from './shaders'

interface CacheEntry { tex: WebGLTexture; version: number; used: number; bytes: number }

const MIP_LEVELS = 9 // 256 → 1

/**
 * Compositor por tiles. Los píxeles viven en CPU; acá hay una caché LRU de texturas por tile de capa y un
 * compuesto de vista (premultiplicado, con mipmaps) por tile del documento. Solo recompone tiles sucios.
 * El árbol de capas se recorre por tile: grupos, máscaras, recortes y ajustes son pasadas sobre acumuladores.
 */
export class Compositor {
  private readonly gl: WebGL2RenderingContext
  private readonly getDoc: () => PigmentoDocument
  /** Compuesto de vista por clave de tile. Sin entrada = tile transparente. */
  readonly comp = new Map<number, WebGLTexture>()
  private readonly dirty = new Set<number>()
  private readonly cache = new Map<string, CacheEntry>()
  private cacheBytes = 0
  budgetBytes = 768 * 2 ** 20
  /** Sube con cada tile compuesto: la LRU puede desalojar todo lo que no usa el tile en curso. */
  private serial = 0
  private composite!: Program
  private copy!: Program
  private lerp!: Program
  private adjust!: Program
  private quad!: WebGLVertexArrayObject | null
  private fbo!: WebGLFramebuffer
  private scratch!: WebGLTexture
  private white!: WebGLTexture
  private black!: WebGLTexture
  private accFormat = 0
  private pool: WebGLTexture[] = []
  private luts = new Map<string, { adj: Adjustment; tex: WebGLTexture }>()
  private key = 0
  /** Medición: subidas de tile al GPU y tiles compuestos. */
  stats = { uploads: 0, composited: 0 }

  /** Estilos de capa ya calculados (los provee el editor). */
  private readonly getFx: (l: RasterLayer) => { below: TiledSurface | null; above: TiledSurface | null } | null

  constructor(gl: WebGL2RenderingContext, getDoc: () => PigmentoDocument, getFx: Compositor['getFx'] = () => null) {
    this.gl = gl
    this.getDoc = getDoc
    this.getFx = getFx
    this.init()
  }

  /** Crea (o recrea tras perder el contexto) los recursos de GPU. */
  init() {
    const gl = this.gl
    this.comp.clear()
    this.cache.clear()
    this.luts.clear()
    this.pool = []
    this.cacheBytes = 0
    this.composite = new Program(gl, QUAD_VS, COMPOSITE_FS)
    this.copy = new Program(gl, QUAD_VS, COPY_FS)
    this.lerp = new Program(gl, QUAD_VS, LERP_FS)
    this.adjust = new Program(gl, QUAD_VS, ADJUST_FS)
    this.quad = makeQuad(gl)
    // Acumuladores en float32: son pocas texturas de 256² (1 MiB c/u) y evitan errores al encadenar pasadas
    this.accFormat = gl.getExtension('EXT_color_buffer_float') ? gl.RGBA32F : gl.RGBA8
    this.scratch = makeTexture(gl, gl.RGBA8, TILE, TILE)
    this.fbo = gl.createFramebuffer()!
    const solid = (v: number) => {
      const t = makeTexture(gl, gl.R8, TILE, TILE)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TILE, TILE, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(TILE * TILE).fill(v))
      return t
    }
    this.white = solid(255)
    this.black = solid(0)
    this.markAll()
  }

  markDirty(keys: Iterable<number>) { for (const k of keys) this.dirty.add(k) }

  /** Todo el documento (más lo que haya en caché fuera de él). */
  markAll() {
    const d = this.getDoc()
    for (const k of this.comp.keys()) this.dirty.add(k)
    for (let ty = 0; ty < Math.ceil(d.height / TILE); ty++) for (let tx = 0; tx < Math.ceil(d.width / TILE); tx++) this.dirty.add(tileKey(tx, ty))
  }

  get pending() { return this.dirty.size }

  /**
   * Recompone tiles sucios, primero los visibles, hasta `maxMs` (siempre al menos uno). Lo que no entra sigue en el
   * próximo cuadro: abrir un documento enorme se ve progresivo en vez de congelar la página.
   * Devuelve true si quedan pendientes.
   */
  update(visible: Set<number> | null, maxMs = 20): boolean {
    if (!this.dirty.size) return false
    const t0 = performance.now()
    const doc = this.getDoc()
    const tx1 = Math.ceil(doc.width / TILE), ty1 = Math.ceil(doc.height / TILE)
    const order = visible ? [...this.dirty].sort((a, b) => Number(visible.has(b)) - Number(visible.has(a))) : [...this.dirty]
    for (const key of order) {
      this.dirty.delete(key)
      const tx = keyTx(key), ty = keyTy(key)
      if (tx < 0 || ty < 0 || tx >= tx1 || ty >= ty1) { this.dropComp(key); continue }
      this.compositeTile(key, null)
      if (performance.now() - t0 > maxMs) break
    }
    for (const k of this.comp.keys()) if (keyTx(k) >= tx1 || keyTy(k) >= ty1) this.dropComp(k)
    return this.dirty.size > 0
  }

  private dropComp(key: number) {
    const t = this.comp.get(key)
    if (t) { this.gl.deleteTexture(t); this.comp.delete(key) }
  }

  // ---------- acumuladores ----------
  private acquire(clear: boolean): WebGLTexture {
    const t = this.pool.pop() ?? makeTexture(this.gl, this.accFormat, TILE, TILE)
    if (clear) {
      const gl = this.gl
      this.target(t)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    return t
  }
  private release(t: WebGLTexture) { if (this.pool.length < 32) this.pool.push(t); else this.gl.deleteTexture(t) }
  private target(t: WebGLTexture) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
  }
  private bind(unit: number, t: WebGLTexture) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t) }

  /** Textura de la máscara de una capa en este tile (blanca si no tiene o está desactivada). */
  private maskTex(l: Layer): WebGLTexture {
    if (!l.mask || !l.maskEnabled) return this.white
    if (!l.mask.tiles.has(this.key)) return l.mask.fill ? this.white : this.black
    return this.surfaceTex(l.mask, this.key)
  }

  /** dst ← src sobre dst. Devuelve la textura nueva y libera `dst`. */
  private compositePass(dst: WebGLTexture, src: WebGLTexture, mode: BlendMode, opacity: number, mask: WebGLTexture, keepAlpha: boolean): WebGLTexture {
    const gl = this.gl, out = this.acquire(false), p = this.composite.use()
    this.target(out)
    this.bind(0, dst); this.bind(1, src); this.bind(2, mask)
    gl.uniform1i(p.u('uDst'), 0); gl.uniform1i(p.u('uSrc'), 1); gl.uniform1i(p.u('uMask'), 2)
    gl.uniform4f(p.u('uRect'), -1, -1, 2, 2)
    gl.uniform2i(p.u('uOrigin'), keyTx(this.key) * TILE, keyTy(this.key) * TILE)
    gl.uniform1f(p.u('uOpacity'), opacity)
    gl.uniform1i(p.u('uMode'), blendIndex(mode))
    gl.uniform1i(p.u('uKeepAlpha'), keepAlpha ? 1 : 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    this.release(dst)
    return out
  }

  private lutTex(id: string, adj: Adjustment) {
    const gl = this.gl
    let e = this.luts.get(id)
    if (!e) { e = { adj, tex: makeTexture(gl, gl.RGBA8, 256, 1) }; this.luts.set(id, e); e.adj = null as unknown as Adjustment }
    if (e.adj !== adj) {
      gl.bindTexture(gl.TEXTURE_2D, e.tex)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, buildLUT(adj))
      e.adj = adj
    }
    return e.tex
  }

  /** Copia del acumulador con el ajuste aplicado (no libera `src`). */
  private adjustPass(src: WebGLTexture, id: string, a: Adjustment): WebGLTexture {
    // La LUT se sube antes de enlazar las unidades: lutTex() usa la unidad activa
    const lut = isLutAdjustment(a) ? this.lutTex(id, a) : null
    const gl = this.gl, out = this.acquire(false), p = this.adjust.use()
    this.target(out)
    this.bind(0, src)
    gl.uniform1i(p.u('uSrc'), 0)
    gl.uniform4f(p.u('uRect'), -1, -1, 2, 2)
    if (lut) {
      this.bind(1, lut)
      gl.uniform1i(p.u('uLut'), 1)
      gl.uniform1i(p.u('uType'), 0)
    } else if (a.type === 'hueSaturation') {
      gl.uniform1i(p.u('uType'), 1)
      gl.uniform3f(p.u('uHSL'), a.hue, a.saturation / 100, a.lightness / 100)
    } else if (a.type === 'colorBalance') {
      gl.uniform1i(p.u('uType'), 2)
      gl.uniform3f(p.u('uShadows'), ...a.shadows)
      gl.uniform3f(p.u('uMidtones'), ...a.midtones)
      gl.uniform3f(p.u('uHighlights'), ...a.highlights)
      gl.uniform1i(p.u('uPreserve'), a.preserveLuminosity ? 1 : 0)
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return out
  }

  /** ¿Hay píxeles visibles en este tile en la lista (recursivo)? */
  private hasContent(list: Layer[]): boolean {
    return list.some(l => l.visible && l.opacity > 0 && (l.kind === 'raster' ? l.pixels.tiles.has(this.key) || this.fxHas(l) : l.kind === 'group' && this.hasContent(l.children)))
  }

  private fxHas(l: RasterLayer) {
    const fx = l.effects ? this.getFx(l) : null
    return !!fx && (!!fx.below?.tiles.has(this.key) || !!fx.above?.tiles.has(this.key))
  }

  /** Dibuja una capa sobre `acc` (lo libera) y devuelve el nuevo acumulador. */
  private drawLayer(l: Layer, acc: WebGLTexture, keepAlpha: boolean, asBase = false): WebGLTexture {
    const mode = asBase ? 'normal' : l.blendMode, opacity = asBase ? 1 : l.opacity
    if (l.kind === 'raster') {
      const has = l.pixels.tiles.has(this.key)
      if (!keepAlpha && this.fxHas(l)) {
        // Estilos: debajo + capa (con su máscara) + encima en un acumulador propio; después con modo y opacidad
        const fx = this.getFx(l)!
        let tmp = this.acquire(true)
        const k = this.key
        if (fx.below?.tiles.has(k)) tmp = this.compositePass(tmp, this.surfaceTex(fx.below, k), 'normal', 1, this.white, false)
        if (has) tmp = this.compositePass(tmp, this.surfaceTex(l.pixels, k), 'normal', 1, this.maskTex(l), false)
        if (fx.above?.tiles.has(k)) tmp = this.compositePass(tmp, this.surfaceTex(fx.above, k), 'normal', 1, this.white, false)
        const out = this.compositePass(acc, tmp, mode, opacity, this.white, false)
        this.release(tmp)
        return out
      }
      if (!has) return acc
      return this.compositePass(acc, this.surfaceTex(l.pixels, this.key), mode, opacity, this.maskTex(l), keepAlpha)
    }
    if (l.kind === 'adjustment') {
      const adjusted = this.adjustPass(acc, l.id, l.adjustment)
      const out = this.compositePass(acc, adjusted, mode, opacity, this.maskTex(l), keepAlpha)
      this.release(adjusted)
      return out
    }
    // Grupo
    if (l.passThrough && !asBase && !keepAlpha) {
      const after = this.renderList(l.children, acc, true)
      if (opacity >= 1 && (!l.mask || !l.maskEnabled)) { this.release(acc); return after }
      const gl = this.gl, out = this.acquire(false), p = this.lerp.use()
      this.target(out)
      this.bind(0, acc); this.bind(1, after); this.bind(2, this.maskTex(l))
      gl.uniform1i(p.u('uA'), 0); gl.uniform1i(p.u('uB'), 1); gl.uniform1i(p.u('uMask'), 2)
      gl.uniform4f(p.u('uRect'), -1, -1, 2, 2)
      gl.uniform1f(p.u('uOpacity'), opacity)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      this.release(acc); this.release(after)
      return out
    }
    const inner = this.renderList(l.children, this.acquire(true), false)
    const out = this.compositePass(acc, inner, mode, opacity, this.maskTex(l), keepAlpha)
    this.release(inner)
    return out
  }

  /**
   * Compone una lista de capas sobre `acc`. Una capa no recortada seguida de capas recortadas forma un grupo de
   * recorte: se compone aparte (base en normal y recortadas con alfa conservado) y después con el modo de la base.
   * Con `keepInput`, no libera `acc`.
   */
  private renderList(list: Layer[], acc: WebGLTexture, keepInput: boolean): WebGLTexture {
    let cur = acc, owned = !keepInput
    const step = (next: WebGLTexture) => { cur = next; owned = true }
    for (let i = 0; i < list.length; i++) {
      const base = list[i]!
      let j = i + 1
      while (j < list.length && list[j]!.clipped) j++
      const clips = list.slice(i + 1, j).filter(c => c.visible && c.opacity > 0)
      const skip = !base.visible || base.opacity <= 0
      if (!skip) {
        const input = owned ? cur : this.copyOf(cur)
        if (!clips.length || base.clipped) step(this.drawLayer(base, input, false))
        else {
          let clip = this.drawLayer(base, this.acquire(true), false, true)
          for (const c of clips) clip = this.drawLayer(c, clip, true)
          step(this.compositePass(input, clip, base.blendMode, base.opacity, this.white, false))
          this.release(clip)
        }
      }
      if (!base.clipped) i = j - 1 // las recortadas ya se usaron (o se ocultan con su base)
    }
    return owned ? cur : this.copyOf(cur)
  }

  private copyOf(t: WebGLTexture): WebGLTexture {
    const gl = this.gl, out = this.acquire(false), p = this.copy.use()
    this.target(out)
    this.bind(0, t)
    gl.uniform1i(p.u('uDst'), 0)
    gl.uniform1i(p.u('uPremulOut'), 0)
    gl.uniform4f(p.u('uRect'), -1, -1, 2, 2)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return out
  }

  /**
   * Compone un tile. Con `target` null escribe el compuesto de vista (premultiplicado + mipmaps);
   * con una textura RGBA8 escribe alfa no premultiplicado (exportar, cuentagotas).
   */
  private compositeTile(key: number, target: WebGLTexture | null) {
    const gl = this.gl, doc = this.getDoc()
    this.key = key
    if (!target && !this.hasContent(doc.layers)) { this.dropComp(key); return }
    this.stats.composited++
    this.serial++
    let dest = target
    if (!dest) {
      dest = this.comp.get(key) ?? null
      if (!dest) this.comp.set(key, (dest = makeTexture(gl, gl.RGBA8, TILE, TILE, MIP_LEVELS)))
    }
    gl.bindVertexArray(this.quad)
    gl.disable(gl.BLEND)
    gl.viewport(0, 0, TILE, TILE)
    const acc = this.renderList(doc.layers, this.acquire(true), false)
    const p = this.copy.use()
    this.target(dest)
    this.bind(0, acc)
    gl.uniform1i(p.u('uDst'), 0)
    gl.uniform1i(p.u('uPremulOut'), target ? 0 : 1)
    gl.uniform4f(p.u('uRect'), -1, -1, 2, 2)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    this.release(acc)
    if (!target) {
      this.bind(0, dest)
      gl.generateMipmap(gl.TEXTURE_2D)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  /** Textura de un tile de una superficie, subida si cambió. */
  surfaceTex(s: TiledSurface, key: number): WebGLTexture {
    const gl = this.gl, id = s.id + ':' + key, tile = s.tiles.get(key)!
    let e = this.cache.get(id)
    if (!e) {
      const bytes = TILE * TILE * s.channels
      while (this.cacheBytes + bytes > this.budgetBytes && this.evictOne());
      e = { tex: makeTexture(gl, s.channels === 4 ? gl.RGBA8 : gl.R8, TILE, TILE), version: -1, used: 0, bytes }
      this.cache.set(id, e)
      this.cacheBytes += bytes
    }
    e.used = this.serial
    if (e.version !== tile.version) {
      gl.bindTexture(gl.TEXTURE_2D, e.tex)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TILE, TILE, s.channels === 4 ? gl.RGBA : gl.RED, gl.UNSIGNED_BYTE, tile.data)
      e.version = tile.version
      this.stats.uploads++
    }
    return e.tex
  }

  private evictOne() {
    let oldId: string | null = null, oldUsed = Infinity
    for (const [id, e] of this.cache) if (e.used < oldUsed && e.used < this.serial) { oldUsed = e.used; oldId = id }
    if (!oldId) return false
    const e = this.cache.get(oldId)!
    this.gl.deleteTexture(e.tex)
    this.cache.delete(oldId)
    this.cacheBytes -= e.bytes
    return true
  }

  get gpuBytes() {
    return this.cacheBytes + this.comp.size * TILE * TILE * 4 * 4 / 3
  }

  /** Lee el compuesto (alfa no premultiplicado) de un rectángulo del documento. Componer de nuevo es exacto. */
  readRegion(r: Rect): Uint8ClampedArray {
    const gl = this.gl, out = new Uint8ClampedArray(r.w * r.h * 4), buf = new Uint8Array(TILE * TILE * 4)
    const doc = this.getDoc()
    tilesInRect(intersect(r, doc.bounds), (tx, ty) => {
      this.compositeTile(tileKey(tx, ty), this.scratch)
      this.target(this.scratch)
      gl.readPixels(0, 0, TILE, TILE, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      const ir = intersect(r, { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE })
      for (let y = ir.y; y < ir.y + ir.h; y++) {
        const s = ((y - ty * TILE) * TILE + (ir.x - tx * TILE)) * 4
        out.set(buf.subarray(s, s + ir.w * 4), ((y - r.y) * r.w + (ir.x - r.x)) * 4)
      }
    })
    return out
  }
}
