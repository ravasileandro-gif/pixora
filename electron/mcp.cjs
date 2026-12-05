'use strict'
// Servidor MCP local para que una IA (Claude Code, Claude Desktop, Codex, Cursor…) maneje Pixora.
// Seguridad: apagado por defecto; escucha solo en 127.0.0.1; exige el token (Authorization: Bearer …); rechaza
// pedidos con cabecera Origin (vienen de un navegador: evita que una página web lo use) y Host ajenos.
const http = require('node:http')
const { timingSafeEqual } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js')
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js')
const { z } = require('zod')

const MAX_FILE = 500 * 1024 * 1024

/** Describe las herramientas. `call(name, args, file)` las ejecuta en la ventana de la app. */
function buildServer(call) {
  const server = new McpServer({ name: 'pixora', version: '0.1.0' })
  const text = (t) => ({ content: [{ type: 'text', text: t }] })
  const run = async (name, args, file) => {
    const r = await call(name, args, file)
    const content = []
    if (r.image) content.push({ type: 'image', data: r.image.data, mimeType: r.image.mimeType })
    if (r.json !== undefined) content.push({ type: 'text', text: JSON.stringify(r.json, null, 2) })
    if (r.text) content.push({ type: 'text', text: r.text })
    return { content, bytes: r.bytes }
  }
  const absPath = z.string().min(1).refine(p => path.isAbsolute(p), 'Tiene que ser una ruta absoluta')
  const tool = (name, description, shape, handler) =>
    server.registerTool(name, { title: name, description, inputSchema: shape }, async (args) => {
      try { return await handler(args) } catch (e) { return { ...text('Error: ' + (e && e.message ? e.message : String(e))), isError: true } }
    })
  const simple = (name, description, shape = {}) => tool(name, description, shape, async (a) => { const r = await run(name, a); return { content: r.content } })

  simple('estado_documento', 'Describe el documento abierto: tamaño, capas (id, nombre, tipo, visibilidad, opacidad, modo), selección, historial, y qué filtros, ajustes, modos de fusión y acciones hay disponibles. Usala primero.')
  simple('ver_imagen', 'Devuelve la imagen compuesta (PNG reducido) para ver cómo está quedando.', { lado_maximo: z.number().int().min(64).max(2048).optional() })
  simple('nuevo_documento', 'Crea un documento nuevo (reemplaza el abierto; el anterior se puede recuperar del autoguardado).', {
    ancho: z.number().int().min(1).max(30000), alto: z.number().int().min(1).max(30000), fondo: z.enum(['white', 'transparent']).optional(),
  })
  tool('abrir_imagen', 'Abre un archivo del equipo: PNG, JPG, WebP, PSD, RAW (se revela con valores por defecto) o proyecto .pixora.', { ruta: absPath }, async ({ ruta }) => {
    const st = await fs.stat(ruta)
    if (!st.isFile() || st.size > MAX_FILE) throw new Error('No es un archivo o es demasiado grande.')
    const r = await run('abrir_imagen', {}, { name: path.basename(ruta), bytes: new Uint8Array(await fs.readFile(ruta)) })
    return { content: r.content }
  })
  const writer = (name, description, extra) => tool(name, description, { ruta: absPath, ...extra }, async ({ ruta, ...a }) => {
    const r = await run(name, a)
    if (!r.bytes) throw new Error('La app no devolvió datos.')
    await fs.mkdir(path.dirname(ruta), { recursive: true })
    await fs.writeFile(ruta, Buffer.from(r.bytes))
    return { content: [...r.content, { type: 'text', text: `Escrito: ${ruta} (${r.bytes.length} bytes)` }] }
  })
  writer('exportar', 'Exporta la imagen compuesta a un archivo (png, jpeg, webp o psd con capas).', { formato: z.enum(['png', 'jpeg', 'webp', 'psd']), calidad: z.number().min(1).max(100).optional() })
  writer('guardar_proyecto', 'Guarda el proyecto completo (.pixora) con capas, máscaras, ajustes, textos y estilos.', {})
  simple('capa_nueva', 'Crea una capa de píxeles vacía encima de la activa.', { nombre: z.string().max(200).optional() })
  simple('capa_seleccionar', 'Hace activa una capa (por id, ver estado_documento).', { id: z.string() })
  simple('capa_duplicar', 'Duplica una capa (la activa si no se indica id).', { id: z.string().optional() })
  simple('capa_eliminar', 'Elimina una capa (la activa si no se indica id).', { id: z.string().optional() })
  simple('capa_propiedades', 'Cambia opacidad (0–100), modo de fusión, visibilidad o nombre de una capa.', {
    id: z.string().optional(), opacidad: z.number().min(0).max(100).optional(), modo: z.string().optional(), visible: z.boolean().optional(), nombre: z.string().max(200).optional(),
  })
  simple('seleccionar', 'Selección: todo, nada, invertir, sujeto (detecta el sujeto principal), rectangulo o elipse (con x, y, ancho, alto en píxeles).', {
    tipo: z.enum(['todo', 'nada', 'invertir', 'sujeto', 'rectangulo', 'elipse']), x: z.number().optional(), y: z.number().optional(), ancho: z.number().positive().optional(), alto: z.number().positive().optional(),
  })
  simple('rellenar', 'Rellena la selección (o toda la capa activa) con un color #rrggbb.', { color: z.string() })
  simple('aplicar_filtro', 'Aplica un filtro a la capa activa (respeta la selección). Filtros: gaussianBlur {radius}, motionBlur {angle, distance}, sharpen {amount, radius, threshold}, noise {amount, mono, seed}, pixelate {size}.', {
    filtro: z.enum(['gaussianBlur', 'motionBlur', 'sharpen', 'noise', 'pixelate']), parametros: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
  })
  simple('capa_ajuste', 'Crea una capa de ajuste: brightnessContrast {brightness, contrast}, hueSaturation {hue, saturation, lightness}, levels, curves, colorBalance.', {
    tipo: z.enum(['brightnessContrast', 'levels', 'curves', 'hueSaturation', 'colorBalance']), parametros: z.record(z.string(), z.unknown()).optional(),
  })
  simple('quitar_fondo', 'Quita el fondo de la capa activa con una máscara (no destructivo; se puede editar).')
  simple('tamano_imagen', 'Cambia el tamaño de la imagen; sin alto mantiene la proporción.', { ancho: z.number().int().min(1).max(30000), alto: z.number().int().min(1).max(30000).optional() })
  simple('recortar', 'Recorta el lienzo al rectángulo indicado.', { x: z.number().int(), y: z.number().int(), ancho: z.number().int().min(1), alto: z.number().int().min(1) })
  simple('texto', 'Agrega una capa de texto editable.', {
    texto: z.string().min(1).max(10000), x: z.number(), y: z.number(), tamano: z.number().min(1).max(2000).optional(), color: z.string().optional(), fuente: z.string().max(100).optional(), negrita: z.boolean().optional(),
  })
  simple('deshacer', 'Deshace pasos del historial.', { pasos: z.number().int().min(1).max(100).optional() })
  simple('rehacer', 'Rehace pasos del historial.', { pasos: z.number().int().min(1).max(100).optional() })
  simple('ejecutar_accion', 'Ejecuta una acción grabada (por nombre).', { nombre: z.string() })
  return server
}

/** Crea el servidor HTTP. Devuelve { start(port), stop(), token, running }. */
function createMcpHost({ call, token }) {
  let httpServer = null
  const allowedHost = (h) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h || '')
  const authed = (req) => {
    const got = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))
    const want = Buffer.from(token)
    return got.length === want.length && timingSafeEqual(got, want)
  }
  const handler = async (req, res) => {
    const deny = (code, msg) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: msg })) }
    if (req.headers.origin) return deny(403, 'Pedidos desde un navegador no permitidos')
    if (!allowedHost(req.headers.host)) return deny(403, 'Host no permitido')
    if (!authed(req)) return deny(401, 'Falta el token (Authorization: Bearer …)')
    if (!req.url || !req.url.startsWith('/mcp')) return deny(404, 'Usar /mcp')
    let body
    if (req.method === 'POST') {
      const chunks = []
      let size = 0
      for await (const c of req) { size += c.length; if (size > 10 * 1024 * 1024) return deny(413, 'Pedido demasiado grande'); chunks.push(c) }
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return deny(400, 'JSON inválido') }
    }
    // Sin sesiones: un servidor y un transporte por pedido
    const server = buildServer(call)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => { transport.close(); server.close() })
    await server.connect(transport)
    await transport.handleRequest(req, res, body)
  }
  return {
    get running() { return !!httpServer },
    start(port) {
      return new Promise((resolve, reject) => {
        if (httpServer) return resolve()
        const s = http.createServer((req, res) => { handler(req, res).catch(e => { if (!res.headersSent) { res.writeHead(500); res.end(String(e && e.message)) } }) })
        s.once('error', reject)
        s.listen(port, '127.0.0.1', () => { httpServer = s; resolve() })
      })
    },
    stop() { return new Promise(r => { if (!httpServer) return r(); httpServer.close(() => r()); httpServer = null }) },
  }
}

module.exports = { createMcpHost, buildServer }
