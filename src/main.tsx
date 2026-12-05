import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { runAiTool } from './app/ai-bridge'
import { ARTIFACT, initDesktop } from './app/artifact'
import { Editor } from './app/editor'
import './index.css'
import { App } from './ui/App'

const editor = new Editor()
// Gancho para pruebas de punta a punta y para medir rendimiento desde la consola.
;(window as unknown as { __pixora: Editor }).__pixora = editor

createRoot(document.getElementById('root')!).render(<StrictMode><App editor={editor} /></StrictMode>)

const desktop = window.pixoraDesktop
if (desktop) {
  // App de escritorio: la IA conectada por MCP ejecuta herramientas sobre este editor
  desktop.onMcpCall((name, args, file) => runAiTool(editor, name, args, file))
  desktop.onOpenFile(f => { editor.open(new File([f.bytes as Uint8Array<ArrayBuffer>], f.name)).catch(e => editor.status((e as Error).message)) })
} else if (ARTIFACT) {
  // Artefacto de Claude: sin service worker (el marco no lo permite); se instala como app desde Claude
  initDesktop().catch(console.error)
} else if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Web: app instalable y sin conexión (el service worker se genera en el build, ver vite.config.ts)
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Service worker no registrado:', e)) })
}
