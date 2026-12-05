// Prototipo DESCARTABLE de la Fase 0. Mide la hipótesis de arquitectura:
// tiles RGBA8 en CPU (fuente de verdad) + caché de texturas en GPU + compuesto por tile.
// No se importa desde src/. Se abre en /prototipo/index.html.

const TILE = 256
const DOC = Number(new URLSearchParams(location.search).get('size') ?? 4000)
const LAYERS = Number(new URLSearchParams(location.search).get('layers') ?? 20)
const TX = Math.ceil(DOC / TILE)
const NT = TX * TX

const out = document.getElementById('out')!
const log = (s: string) => { out.textContent += s + '\n'; console.log(s) }

// ---------- CPU: capas como tiles ----------
type Tile = { data: Uint8ClampedArray; version: number }
const layers: Tile[][] = []
let t0 = performance.now()
for (let l = 0; l < LAYERS; l++) {
  const tiles: Tile[] = []
  for (let i = 0; i < NT; i++) {
    const data = new Uint8ClampedArray(TILE * TILE * 4)
    // color distinto por capa/tile, alfa ~50% para que la fusión trabaje de verdad
    new Uint32Array(data.buffer).fill(((0x80) << 24) | (((l * 37) & 255) << 16) | (((i * 13) & 255) << 8) | ((l * 11 + i) & 255))
    tiles.push({ data, version: 1 })
  }
  layers.push(tiles)
}
log(`Documento ${DOC}x${DOC}, ${LAYERS} capas llenas, ${NT} tiles/capa`)
log(`RAM de píxeles: ${(LAYERS * NT * TILE * TILE * 4 / 2 ** 20).toFixed(0)} MiB, asignada en ${(performance.now() - t0).toFixed(0)} ms`)

// ---------- GPU ----------
const canvas = document.getElementById('c') as HTMLCanvasElement
canvas.width = innerWidth * devicePixelRatio
canvas.height = innerHeight * devicePixelRatio
const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false })!
log(`GPU: ${gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)}`)

function prog(vs: string, fs: string) {
  const p = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)!)
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)!)
  return p
}
const QUAD_VS = `#version 300 es
in vec2 a; uniform vec4 uRect; out vec2 v;
void main(){ v=a; gl_Position=vec4(uRect.xy + a*uRect.zw, 0., 1.); }`
const compProg = prog(QUAD_VS, `#version 300 es
precision highp float; in vec2 v; out vec4 o;
uniform sampler2D uDst, uSrc; uniform float uOp;
void main(){
  vec4 d=texture(uDst,v), s=texture(uSrc,v); s.a*=uOp;
  float a=s.a+d.a*(1.-s.a);
  o = a<=0. ? vec4(0) : vec4((s.rgb*s.a + d.rgb*d.a*(1.-s.a))/a, a);
}`)
const viewProg = prog(QUAD_VS, `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uUV;
void main(){
  vec4 c=texture(uTex,v*uUV);
  float k=mod(floor(gl_FragCoord.x/8.)+floor(gl_FragCoord.y/8.),2.);
  o=vec4(mix(vec3(.8+.2*k), c.rgb, c.a),1.);
}`)
const vbo = gl.createBuffer()
gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
const vao = gl.createVertexArray(); gl.bindVertexArray(vao)
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

function tex(mip = false) {
  const t = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texStorage2D(gl.TEXTURE_2D, mip ? 9 : 1, gl.RGBA8, TILE, TILE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mip ? gl.LINEAR : gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return t
}

// Caché LRU de texturas de tiles de capa, con presupuesto
const BUDGET = Number(new URLSearchParams(location.search).get('gpuMiB') ?? 768) * 2 ** 20 / (TILE * TILE * 4)
type Entry = { tex: WebGLTexture; version: number; used: number }
const cache = new Map<string, Entry>()
let frame = 0, uploads = 0
function layerTex(l: number, i: number) {
  const key = l + ':' + i, tile = layers[l]![i]!
  let e = cache.get(key)
  if (!e) {
    if (cache.size >= BUDGET) { // desalojar el menos usado
      let oldK = '', oldU = Infinity
      for (const [k, v] of cache) if (v.used < oldU) { oldU = v.used; oldK = k }
      e = cache.get(oldK)!; cache.delete(oldK); e.version = -1
    } else e = { tex: tex(), version: -1, used: 0 }
    cache.set(key, e)
  }
  e.used = frame
  if (e.version !== tile.version) {
    gl.bindTexture(gl.TEXTURE_2D, e.tex)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TILE, TILE, gl.RGBA, gl.UNSIGNED_BYTE, tile.data)
    e.version = tile.version; uploads++
  }
  return e.tex
}

const comp = Array.from({ length: NT }, () => tex(true))
const ping = [tex(), tex()]
const fbo = gl.createFramebuffer()
function compositeTile(i: number) {
  gl.useProgram(compProg)
  gl.uniform1i(gl.getUniformLocation(compProg, 'uDst'), 0)
  gl.uniform1i(gl.getUniformLocation(compProg, 'uSrc'), 1)
  gl.uniform1f(gl.getUniformLocation(compProg, 'uOp'), 1)
  gl.uniform4f(gl.getUniformLocation(compProg, 'uRect'), -1, -1, 2, 2)
  gl.viewport(0, 0, TILE, TILE)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ping[0]!, 0)
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
  let src = 0
  for (let l = 0; l < LAYERS; l++) {
    const target = l === LAYERS - 1 ? comp[i]! : ping[1 - src]!
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ping[src]!)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, layerTex(l, i))
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    src = 1 - src
  }
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, comp[i]!)
  gl.generateMipmap(gl.TEXTURE_2D)
}

let zoom = Math.min(canvas.width, canvas.height) / DOC * 0.9, panX = 40, panY = 40
function render() {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.clearColor(0.15, 0.15, 0.16, 1); gl.clear(gl.COLOR_BUFFER_BIT)
  gl.useProgram(viewProg)
  gl.uniform1i(gl.getUniformLocation(viewProg, 'uTex'), 0)
  const uRect = gl.getUniformLocation(viewProg, 'uRect'), uUV = gl.getUniformLocation(viewProg, 'uUV')
  gl.activeTexture(gl.TEXTURE0)
  for (let ty = 0; ty < TX; ty++) for (let tx = 0; tx < TX; tx++) {
    const w = Math.min(TILE, DOC - tx * TILE), h = Math.min(TILE, DOC - ty * TILE)
    const x = panX + tx * TILE * zoom, y = panY + ty * TILE * zoom
    if (x > canvas.width || y > canvas.height || x + w * zoom < 0 || y + h * zoom < 0) continue
    // a coordenadas de clip con Y hacia abajo
    gl.uniform4f(uRect, x / canvas.width * 2 - 1, 1 - y / canvas.height * 2, w * zoom / canvas.width * 2, -h * zoom / canvas.height * 2)
    gl.uniform2f(uUV, w / TILE, h / TILE)
    gl.bindTexture(gl.TEXTURE_2D, comp[ty * TX + tx]!)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
}
const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)) // fuerza sync real

// ---------- Pincel en CPU ----------
const active = Math.floor(LAYERS / 2)
let strokeBefore = new Map<number, Uint8ClampedArray>()
function dab(cx: number, cy: number, r: number, hardness: number, rgba: [number, number, number, number], dirty: Set<number>) {
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(DOC - 1, Math.ceil(cx + r))
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(DOC - 1, Math.ceil(cy + r))
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor(y1 / TILE); ty++)
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) {
      const ti = ty * TX + tx, tile = layers[active]![ti]!
      if (!strokeBefore.has(ti)) strokeBefore.set(ti, tile.data.slice()) // copy-on-write para deshacer
      dirty.add(ti)
      const d = tile.data
      const ax = Math.max(x0, tx * TILE), bx = Math.min(x1, tx * TILE + TILE - 1)
      const ay = Math.max(y0, ty * TILE), by = Math.min(y1, ty * TILE + TILE - 1)
      for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
        const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r
        if (dist >= 1) continue
        const f = dist <= hardness ? 1 : 1 - (dist - hardness) / (1 - hardness)
        const sa = rgba[3] * f
        const o = ((y - ty * TILE) * TILE + (x - tx * TILE)) * 4
        const da = d[o + 3]! / 255, a = sa + da * (1 - sa)
        for (let c = 0; c < 3; c++) d[o + c] = (rgba[c]! * sa + d[o + c]! * da * (1 - sa)) / a
        d[o + 3] = a * 255
      }
    }
}

function stats(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b)
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]!.toFixed(1)
  return `p50 ${q(0.5)} ms · p95 ${q(0.95)} ms · máx ${q(1)} ms`
}
const nextFrame = () => new Promise<number>(r => requestAnimationFrame(r))

async function main() {
  t0 = performance.now()
  for (let i = 0; i < NT; i++) { frame++; compositeTile(i) }
  render(); finish()
  log(`Compuesto completo inicial (sube ${uploads} tiles): ${(performance.now() - t0).toFixed(0)} ms`)

  // Asentamiento: la GPU termina de digerir el compuesto inicial
  t0 = performance.now()
  for (let f = 0; f < 30; f++) await nextFrame()
  log(`Asentamiento tras abrir (30 cuadros): ${(performance.now() - t0).toFixed(0)} ms`)
  // Pincel: 120 cuadros, 6 golpes por cuadro, radio 40 px, en zoom 1:1
  zoom = 1; panX = 0; panY = 0
  const frameTimes: number[] = [], workTimes: number[] = []
  let last = await nextFrame(), k = 0
  uploads = 0
  for (let f = 0; f < 120; f++) {
    const w0 = performance.now(), dirty = new Set<number>()
    for (let j = 0; j < 6; j++, k++) {
      const t = k / 720
      dab(100 + t * 1400, 400 + Math.sin(t * 12) * 250, 40, 0.5, [220, 40, 40, 0.8], dirty)
    }
    frame++
    for (const ti of dirty) { layers[active]![ti]!.version++; compositeTile(ti) }
    render()
    workTimes.push(performance.now() - w0)
    const now = await nextFrame(); frameTimes.push(now - last); last = now
  }
  log(`Pincel r=40 (6 golpes/cuadro): intervalo entre cuadros ${stats(frameTimes)}`)
  log(`  trabajo de CPU por cuadro ${stats(workTimes)} · ${uploads} subidas de tile`)

  // Deshacer: restaurar tiles tocados y recomponer, con sync de GPU
  t0 = performance.now()
  for (const [ti, before] of strokeBefore) { layers[active]![ti]!.data = before; layers[active]![ti]!.version++; compositeTile(ti) }
  render(); finish()
  log(`Deshacer el trazo (${strokeBefore.size} tiles): ${(performance.now() - t0).toFixed(1)} ms`)
  strokeBefore = new Map()

  // Zoom y paneo: 120 cuadros animando
  const zt: number[] = []
  last = await nextFrame()
  for (let f = 0; f < 120; f++) {
    zoom = 0.15 + 1.5 * (0.5 + 0.5 * Math.sin(f / 20)); panX = -f * 10; panY = -f * 5
    render()
    const now = await nextFrame(); zt.push(now - last); last = now
  }
  log(`Zoom/paneo: ${stats(zt)}`)
  log(`Tiles en caché de GPU: ${cache.size} (presupuesto ${BUDGET}) + ${NT} del compuesto`)
  ;(window as unknown as { __done: boolean }).__done = true
}
main().catch(e => log('ERROR: ' + (e as Error).message))
