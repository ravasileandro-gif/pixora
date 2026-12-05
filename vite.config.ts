/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/** Lista de archivos de public/ (recursiva), con rutas web. */
function publicFiles(dir = 'public'): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? publicFiles(p) : [relative('public', p).split(sep).join('/')]
  })
}

/**
 * Service worker propio (sin dependencias): precachea todo el build y public/ (modelo y WASM incluidos) para que la
 * app funcione sin conexión. La versión del caché cambia con cada build.
 */
function serviceWorker(): Plugin {
  return {
    name: 'pixora-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', ...Object.keys(bundle).map(f => './' + f), ...publicFiles().map(f => './' + f)].filter(f => !f.endsWith('.map') && f !== './sw.js')
      const version = Date.now().toString(36)
      this.emitFile({
        type: 'asset', fileName: 'sw.js',
        source: `// Generado en el build. Precachea la app entera para usarla sin conexión.
const CACHE = 'pixora-${version}'
const FILES = ${JSON.stringify(files)}
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())) })
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('pixora-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())) })
self.addEventListener('fetch', e => {
  const req = e.request
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return
  e.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(hit => hit || fetch(req).catch(() => req.mode === 'navigate' ? caches.match('./') : Response.error())))
})
`,
      })
    },
  }
}

// `--mode artifact`: build para publicar como artefacto de Claude (rutas relativas, sin service worker)
export default defineConfig(({ mode }) => ({
  base: mode === 'artifact' ? './' : '/',
  build: mode === 'artifact' ? { outDir: 'dist-artifact' } : undefined,
  plugins: [react(), tailwindcss(), ...(mode === 'artifact' ? [] : [serviceWorker()])],
  worker: { format: 'es' },
  // libraw-wasm crea su worker con una URL relativa al paquete: no se pre-empaqueta
  optimizeDeps: { exclude: ['libraw-wasm'], include: ['lcms-wasm', 'onnxruntime-web/wasm', 'ag-psd'] },
  test: { include: ['src/**/*.test.ts'], environment: 'node', passWithNoTests: true },
}))
