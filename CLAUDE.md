# Pixora

@AGENTS.md

## Trampas conocidas (para cualquier agente)

- Vite recarga la página la primera vez que descubre una dependencia: las de carga diferida van en
  `optimizeDeps.include` (y libraw-wasm en `exclude`, por su worker con URL relativa).
- La regla anti-TODO de ESLint también salta con la palabra «Todo» en castellano.
- Documentos de 16 bits: no implementados (ver PENDIENTES.md); todo asume tiles de 8 bits.
- La UI se re-renderiza con `editor.bump()`; los cambios solo de píxeles no la tocan.
- `window.__pixora` es el editor (lo usan los e2e y la medición). En escritorio, `window.pixoraDesktop` es el
  puente con Electron (`electron/preload.cjs`).
- Los e2e reusan un servidor de desarrollo en el puerto 5199 si ya hay uno; si no, lo levantan.
- En Windows, una carpeta abierta como directorio de trabajo no se puede renombrar.
