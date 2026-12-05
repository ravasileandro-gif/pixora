import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from './app/editor'
import './index.css'
import { App } from './ui/App'

const editor = new Editor()
// Gancho para pruebas de punta a punta y para medir rendimiento desde la consola.
;(window as unknown as { __pigmento: Editor }).__pigmento = editor

createRoot(document.getElementById('root')!).render(<StrictMode><App editor={editor} /></StrictMode>)

// App instalable y sin conexión: el service worker se genera en el build (vite.config.ts)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Service worker no registrado:', e)) })
}
