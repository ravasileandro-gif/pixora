import { blendIndex } from '../core/blend'
import type { PigmentoDocument } from '../core/document'
import { TILE, intersect, keyTx, keyTy, tileKey, tilesInRect, type Rect, type TiledSurface } from '../core/surface'
import { Program, makeQuad, makeTexture } from './gl'
import { COMPOSITE_FS, QUAD_VS } from './shaders'

interface CacheEntry { tex: WebGLTexture; version: number; used: number; surface: TiledSurface | null; key: number; bytes: number }

const MIP_LEVELS = 9 // 256 → 1

/**
 * Compositor por tiles. Los píxeles viven en CPU; acá hay una caché LRU de texturas por tile de capa y un
 * compuesto de vista (premultiplicado, con mipmaps) por tile del documento. Solo recompone tiles sucios.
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
  private quad!: WebGLVertexArrayObject | null
  private ping!: [WebGLTexture, WebGLTexture]
  private fbo!: WebGLFramebuffer
  private scratch!: WebGLTexture
  private accFormat = 0
  /** Medición: subidas de tile al GPU desde el último reset. */
  stats = { uploads: 0, composited: 0 }

  constructor(gl: WebGL2RenderingContext, getDoc: () => PigmentoDocument) {
    this.gl = gl
    this.getDoc = getDoc
    this.init()
  }

  /** Crea (o recrea tras perder el contexto) los recursos de GPU. */
  init() {
    const gl = this.gl
    this.comp.clear()
    this.cache.clear()
    this.cacheBytes = 0
    this.composite = new Program(gl, QUAD_VS, COMPOSITE_FS)
    this.quad = makeQuad(gl)
    this.accFormat = gl.getExtension('EXT_color_buffer_float') ? gl.RGBA16F : gl.RGBA8
    this.ping = [makeTexture(gl, this.accFormat, TILE, TILE), makeTexture(gl, this.accFormat, TILE, TILE)]
    this.scratch = makeTexture(gl, gl.RGBA8, TILE, TILE)
    this.fbo = gl.createFramebuffer()!
    this.markAll()
  }

  markDirty(keys: Iterable<number>) { for (const k of keys) this.dirty.add(k) }

  markAll() {
    const d = this.getDoc()
    for (const k of this.comp.keys()) this.dirty.add(k)
    for (const l of d.layers) for (const k of l.pixels.tiles.keys()) this.dirty.add(k)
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
    // Descartar compuestos fuera del documento (tras recortar)
    for (const k of this.comp.keys()) if (keyTx(k) >= tx1 || keyTy(k) >= ty1) this.dropComp(k)
    return this.dirty.size > 0
  }

  private dropComp(key: number) {
    const t = this.comp.get(key)
    if (t) { this.gl.deleteTexture(t); this.comp.delete(key) }
  }

  /**
   * Compone un tile. Con `target` null escribe el compuesto de vista (premultiplicado + mipmaps);
   * con una textura RGBA8 escribe alfa no premultiplicado (exportar, cuentagotas).
   */
  private compositeTile(key: number, target: WebGLTexture | null) {
    const gl = this.gl, doc = this.getDoc()
    const layers = doc.layers.filter(l => l.visible && l.opacity > 0 && l.pixels.tiles.has(key))
    if (!target && !layers.length) { this.dropComp(key); return }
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
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.ping[0], 0)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    const premul = !target
    if (!layers.length) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dest, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    const p = this.composite.use()
    gl.uniform4f(p.u('uRect'), -1, -1, 2, 2)
    gl.uniform1i(p.u('uDst'), 0)
    gl.uniform1i(p.u('uSrc'), 1)
    gl.uniform2i(p.u('uOrigin'), keyTx(key) * TILE, keyTy(key) * TILE)
    let src = 0
    layers.forEach((l, i) => {
      const last = i === layers.length - 1
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, last ? dest : this.ping[1 - src]!, 0)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.ping[src]!)
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.surfaceTex(l.pixels, key))
      gl.uniform1f(p.u('uOpacity'), l.opacity)
      gl.uniform1i(p.u('uMode'), blendIndex(l.blendMode))
      gl.uniform1i(p.u('uPremulOut'), last && premul ? 1 : 0)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      src = 1 - src
    })
    if (premul) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, dest)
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
      e = { tex: makeTexture(gl, s.channels === 4 ? gl.RGBA8 : gl.R8, TILE, TILE), version: -1, used: 0, surface: s, key, bytes }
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
      const key = tileKey(tx, ty)
      this.compositeTile(key, this.scratch)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.scratch, 0)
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
