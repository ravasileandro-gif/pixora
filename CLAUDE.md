# Pigmento

Editor de imágenes por capas, 100 % en el navegador (Chrome, Edge, Firefox de escritorio). Sin backend: las
imágenes nunca salen del equipo. Diseño en `ARCHITECTURE.md`; estado en `PROGRESS.md`; lo que no se pudo,
en `PENDIENTES.md`.

## Stack y comandos

TypeScript estricto, React 19, Vite, Tailwind 4, WebGL2 propio, Web Workers. Tests: Vitest (core/filters/io
en Node) y Playwright (flujos y píxeles, contra Edge instalado: canal `msedge`).

- `npm run dev` — servidor en el puerto que indiques (el launch.json de la carpeta padre usa 5199)
- `npm run build` · `npm run typecheck` · `npm run lint` · `npm test` · `npm run e2e`
- `node scripts/medir.mjs <url>` — abre una página de medición en Edge sin ventana con la GPU real y
  devuelve el texto de `#out` (`SHOT=ruta.png` guarda captura, `HEADED=1` con ventana).

## Reglas

- Capas de código: `core` y `filters` sin DOM ni React. `ui` solo dibuja y llama comandos. Ver ARCHITECTURE.md.
- Todo cambio del documento pasa por un `Command` reversible; píxeles con `TileDiffCommand` (solo tiles tocados).
- Agregar una herramienta = un archivo en `src/tools/` + registrarla. No tocar el motor.
- Nada simulado ni botones vacíos: lo que no funciona se oculta y va a `PENDIENTES.md` con el motivo.
- Antes de sumar una dependencia: licencia + mantenimiento + justificación en PROGRESS.md.
- Git: rama por fase (`feat/fase-N`), encadenadas; no hay remoto todavía. No commitear a `main`.
- `prototipo/` es descartable (Fase 0): no se importa desde `src/`.
