'use strict'
// Pixora de escritorio: sirve la app construida (dist/) desde el protocolo app://, abre archivos pasados por
// línea de comandos y aloja el servidor MCP local (apagado por defecto).
const { app, BrowserWindow, Menu, ipcMain, net, protocol, shell } = require('electron')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { createMcpHost } = require('./mcp.cjs')

const DEV_URL = process.env.PIXORA_DEV_URL // npm run desktop:dev
const DIST = path.join(__dirname, '..', 'dist')
const DEFAULT_PORT = 47800

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
])

// Carpeta de datos propia para pruebas (no toca la de la app instalada)
if (process.env.PIXORA_USER_DATA) app.setPath('userData', process.env.PIXORA_USER_DATA)

// Una sola instancia: un segundo doble clic en un archivo lo abre en la ventana existente
if (!app.requestSingleInstanceLock()) app.quit()

let win = null
let mcp = null
let mcpError = null
let nextId = 1
const pending = new Map()

// ---------- configuración del servidor MCP (token propio por instalación) ----------
const cfgPath = () => path.join(app.getPath('userData'), 'mcp.json')
function loadCfg() {
  let c = {}
  try { c = JSON.parse(fs.readFileSync(cfgPath(), 'utf8')) } catch { /* primera vez */ }
  if (typeof c.token !== 'string' || c.token.length < 32) c.token = randomBytes(24).toString('base64url')
  if (!Number.isInteger(c.port) || c.port < 1024 || c.port > 65535) c.port = DEFAULT_PORT
  c.autostart = c.autostart === true
  saveCfg(c)
  return c
}
function saveCfg(c) { fs.mkdirSync(path.dirname(cfgPath()), { recursive: true }); fs.writeFileSync(cfgPath(), JSON.stringify(c, null, 2)) }
let cfg = null

/** Ejecuta una herramienta en la ventana y espera el resultado. */
function callRenderer(name, args, file) {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) return reject(new Error('La ventana de Pixora no está abierta.'))
    const id = nextId++
    const t = setTimeout(() => { pending.delete(id); reject(new Error('La app tardó demasiado en responder.')) }, 120000)
    pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v) }, reject: (e) => { clearTimeout(t); reject(e) } })
    win.webContents.send('mcp:call', { id, name, args, file })
  })
}
ipcMain.on('mcp:result', (_e, m) => {
  const p = pending.get(m.id)
  if (!p) return
  pending.delete(m.id)
  if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error))
})

const status = () => ({
  enabled: !!(mcp && mcp.running), autostart: cfg.autostart, port: cfg.port,
  url: `http://127.0.0.1:${cfg.port}/mcp`, token: cfg.token, error: mcpError,
})
async function setMcp(enabled) {
  mcpError = null
  mcp ??= createMcpHost({ call: callRenderer, token: cfg.token })
  try { if (enabled) await mcp.start(cfg.port); else await mcp.stop() } catch (e) { mcpError = e.code === 'EADDRINUSE' ? `El puerto ${cfg.port} está ocupado.` : String(e.message || e) }
}
ipcMain.handle('mcp:status', () => status())
ipcMain.handle('mcp:set', async (_e, o) => {
  if (o && typeof o.autostart === 'boolean') { cfg.autostart = o.autostart; saveCfg(cfg) }
  if (o && Number.isInteger(o.port) && o.port >= 1024 && o.port <= 65535 && o.port !== cfg.port) {
    await mcp?.stop(); mcp = null; cfg.port = o.port; saveCfg(cfg)
  }
  if (o && o.regenerate) { await mcp?.stop(); mcp = null; cfg.token = randomBytes(24).toString('base64url'); saveCfg(cfg) }
  if (o && typeof o.enabled === 'boolean') await setMcp(o.enabled)
  return status()
})

// ---------- archivos pasados al abrir ----------
const OPENABLE = /\.(png|jpe?g|webp|psd|pixora|dng|cr2|cr3|nef|arw|orf|rw2|raf|pef|srw)$/i
function fileFromArgv(argv) { return argv.slice(1).find(a => OPENABLE.test(a) && fs.existsSync(a)) }
function sendFile(p) {
  if (!p || !win) return
  try {
    const st = fs.statSync(p)
    if (st.size > 500 * 1024 * 1024) return
    win.webContents.send('open-file', { name: path.basename(p), bytes: new Uint8Array(fs.readFileSync(p)) })
  } catch { /* archivo inaccesible */ }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640, show: false, backgroundColor: '#1b1d22', title: 'Pixora',
    icon: path.join(DIST, 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  })
  win.once('ready-to-show', () => win.show())
  win.loadURL(DEV_URL || 'app://pixora/index.html')
  const startFile = fileFromArgv(process.argv)
  if (startFile) win.webContents.once('did-finish-load', () => setTimeout(() => sendFile(startFile), 600))
  // Solo se navega dentro de la app; los enlaces se abren en el navegador del sistema
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) e.preventDefault() })
  win.on('closed', () => { win = null })
}

app.on('second-instance', (_e, argv) => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
  sendFile(fileFromArgv(argv))
})

app.whenReady().then(async () => {
  cfg = loadCfg()
  // app://pixora/… → archivos de dist/ (sin salir de esa carpeta)
  protocol.handle('app', (req) => {
    const u = new URL(req.url)
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html'
    const file = path.normalize(path.join(DIST, rel))
    if (!file.startsWith(DIST)) return new Response('Prohibido', { status: 403 })
    return net.fetch(pathToFileURL(fs.existsSync(file) ? file : path.join(DIST, 'index.html')).toString())
  })
  // La barra de menús es la propia de la app; en desarrollo quedan las herramientas del navegador
  Menu.setApplicationMenu(DEV_URL || process.env.PIXORA_DEVTOOLS ? Menu.buildFromTemplate([{ label: 'Desarrollo', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }] }]) : null)
  createWindow()
  if (cfg.autostart) await setMcp(true)
})

app.on('window-all-closed', () => { mcp?.stop(); app.quit() })
