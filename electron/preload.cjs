'use strict'
// Puente mínimo entre la app (sin Node) y el proceso principal. Solo expone lo necesario.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('pixoraDesktop', {
  isDesktop: true,
  /** Estado del servidor MCP: { enabled, autostart, port, url, token, error? } */
  mcpStatus: () => ipcRenderer.invoke('mcp:status'),
  mcpSet: (opts) => ipcRenderer.invoke('mcp:set', opts),
  /** La IA pide ejecutar una herramienta: el callback devuelve el resultado. */
  onMcpCall: (cb) => {
    ipcRenderer.on('mcp:call', async (_e, msg) => {
      let reply
      try { reply = { ok: true, result: await cb(msg.name, msg.args || {}, msg.file) } } catch (err) { reply = { ok: false, error: String((err && err.message) || err) } }
      ipcRenderer.send('mcp:result', { id: msg.id, ...reply })
    })
  },
  /** Archivo pasado al abrir la app (doble clic en un .pixora, .psd, imagen…). */
  onOpenFile: (cb) => ipcRenderer.on('open-file', (_e, f) => cb(f)),
})
