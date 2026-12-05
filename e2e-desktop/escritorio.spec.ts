import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 47891
let app: ElectronApplication, page: Page, dir: string

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pixora-e2e-'))
  // PIXORA_EXE=release/win-unpacked/Pixora.exe prueba la app empaquetada en vez del código
  const env = { ...process.env, PIXORA_USER_DATA: join(dir, 'datos') }
  app = await electron.launch(process.env.PIXORA_EXE ? { executablePath: process.env.PIXORA_EXE, args: [], env } : { args: ['.'], env })
  page = await app.firstWindow()
  await expect(page.getByRole('button', { name: 'Archivo', exact: true })).toBeVisible()
})
test.afterAll(async () => { await app?.close(); rmSync(dir, { recursive: true, force: true }) })

/** Pedido HTTP crudo (para probar las protecciones). */
const raw = (headers: Record<string, string>) => new Promise<number>((resolve, reject) => {
  const r = request({ host: '127.0.0.1', port: PORT, path: '/mcp', method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, res => { res.resume(); resolve(res.statusCode!) })
  r.on('error', reject)
  r.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
})

test('la app de escritorio carga desde app:// con WebGL, workers y modelo', async () => {
  expect(page.url()).toBe('app://pixora/index.html')
  await page.evaluate(() => { const ed = window.__pixora; ed.newDocument(200, 100, 'white'); ed.setFg([0, 0, 0]); ed.fill('fg') })
  await page.getByRole('button', { name: 'Filtro', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Añadir ruido…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click()
  await expect.poll(() => page.evaluate(() => window.__pixora.doc.history.stack.map(c => c.label))).toContain('Añadir ruido')
  // Modelo de sujeto (ONNX + WASM) servido desde app://
  await page.evaluate(() => window.__pixora.selectSubject())
  expect(await page.evaluate(() => window.__pixora.doc.history.stack.map(c => c.label))).toContain('Seleccionar sujeto')
  await page.screenshot({ path: 'docs/capturas/escritorio-app.png' })
})

test('una IA maneja Pixora por MCP (con token) y las protecciones funcionan', async () => {
  // Apagado por defecto
  await expect(raw({})).rejects.toThrow()
  await page.getByRole('button', { name: 'Archivo', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Conectar con una IA…' }).click()
  const dlg = page.getByRole('dialog', { name: 'Conectar con una IA' })
  await dlg.getByRole('spinbutton').fill(String(PORT))
  await dlg.getByRole('spinbutton').blur()
  await dlg.getByLabel('Permitir que una IA maneje Pixora').check()
  await page.screenshot({ path: 'docs/capturas/escritorio-ia.png' })
  const st = await page.evaluate(() => window.pixoraDesktop!.mcpStatus())
  expect(st).toMatchObject({ enabled: true, port: PORT })
  await dlg.getByRole('button', { name: 'Listo' }).click()

  // Protecciones: sin token, con token falso, desde un navegador (Origin), con Host ajeno
  expect(await raw({})).toBe(401)
  expect(await raw({ authorization: 'Bearer falso' })).toBe(401)
  expect(await raw({ authorization: `Bearer ${st.token}`, origin: 'https://sitio-malicioso.example' })).toBe(403)
  expect(await raw({ authorization: `Bearer ${st.token}`, host: 'evil.example' })).toBe(403)

  const client = new Client({ name: 'prueba', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(st.url), { requestInit: { headers: { authorization: `Bearer ${st.token}` } } }))
  const tools = (await client.listTools()).tools.map(t => t.name)
  expect(tools).toEqual(expect.arrayContaining(['estado_documento', 'ver_imagen', 'abrir_imagen', 'exportar', 'aplicar_filtro', 'quitar_fondo', 'texto', 'deshacer']))
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }) as { content: { type: string; text?: string; data?: string }[]; isError?: boolean }
    if (r.isError) throw new Error(r.content.map(c => c.text).join(' '))
    return r.content
  }
  await call('nuevo_documento', { ancho: 300, alto: 200, fondo: 'white' })
  await call('seleccionar', { tipo: 'rectangulo', x: 0, y: 0, ancho: 150, alto: 200 })
  await call('rellenar', { color: '#0055ff' })
  await call('seleccionar', { tipo: 'nada' })
  await call('capa_nueva', { nombre: 'Título' })
  await call('texto', { texto: 'Hola IA', x: 20, y: 20, tamano: 32, color: '#ffffff' })
  await call('aplicar_filtro', { filtro: 'gaussianBlur', parametros: { radius: 2 } })
  const estado = JSON.parse((await call('estado_documento'))[0]!.text!)
  expect(estado).toMatchObject({ ancho: 300, alto: 200 })
  expect(estado.historial).toEqual(expect.arrayContaining(['Rellenar', 'Texto']))
  const img = await call('ver_imagen', { lado_maximo: 256 })
  expect(img[0]).toMatchObject({ type: 'image' })
  expect(Buffer.from(img[0]!.data!, 'base64').subarray(1, 4).toString()).toBe('PNG')
  const png = join(dir, 'salida', 'resultado.png'), proyecto = join(dir, 'salida', 'resultado.pixora')
  await call('exportar', { ruta: png, formato: 'png' })
  await call('guardar_proyecto', { ruta: proyecto })
  expect(readFileSync(png).subarray(1, 4).toString()).toBe('PNG')
  expect(readFileSync(proyecto).subarray(0, 6).toString()).toBe('PIXORA')
  await call('deshacer', { pasos: 1 })
  await call('abrir_imagen', { ruta: png })
  expect(JSON.parse((await call('estado_documento'))[0]!.text!).ancho).toBe(300)
  // Errores claros
  await expect(call('exportar', { ruta: 'relativa.png', formato: 'png' })).rejects.toThrow()
  await expect(call('ejecutar_accion', { nombre: 'no existe' })).rejects.toThrow('No existe la acción')
  await client.close()

  // Apagar: deja de escuchar
  await page.evaluate(() => window.pixoraDesktop!.mcpSet({ enabled: false }))
  await expect(raw({ authorization: `Bearer ${st.token}` })).rejects.toThrow()
  expect(existsSync(join(dir, 'datos', 'mcp.json'))).toBe(true)
})
