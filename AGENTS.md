# Pixora — instrucciones para agentes de IA

Este archivo lo leen Codex, Cursor, Copilot y otros agentes. Claude Code lee `CLAUDE.md`, que dice lo mismo.
Respondé y escribí en **español** (código, comentarios, commits y documentos).

## Qué es

Editor de imágenes por capas, 100 % del lado del cliente: web (PWA sin conexión) y escritorio (Electron, Windows).
Las imágenes nunca salen del equipo. Diseño y decisiones en `ARCHITECTURE.md`; estado en `PROGRESS.md` e
`INFORME_FINAL.md`; lo que falta y por qué en `PENDIENTES.md`.

## Antes de tocar código

1. Leé `ARCHITECTURE.md` (modelo de tiles, historial, compositor) y la parte de `src/` que vas a cambiar.
2. Corré los tests de lo que toques antes y después.
3. Nada simulado ni botones vacíos: si algo no funciona, se oculta y se anota en `PENDIENTES.md` con el motivo.

## Comandos

| Comando | Para qué |
|---|---|
| `npm install` | Dependencias (Node 24) |
| `npm run dev` | Web en desarrollo |
| `npm run typecheck` · `npm run lint` · `npm test` | Tipos, lint, unitarios (Vitest) |
| `npm run e2e` | Flujos en navegador real (Playwright; `CHROME=1 FIREFOX=1` para los tres) |
| `npm run e2e:pwa` | Build + PWA sin conexión |
| `npm run e2e:desktop` | Build + app de escritorio y servidor MCP |
| `npm run desktop` | Abrir la app de escritorio |
| `npm run dist:win` | Instalador `.exe` en `release/` |
| `npm run build:artifact` | Build para artefacto de Claude (sin sujeto, RAW, CMYK ni lotes) |
| `node scripts/medir-app.mjs` | Rendimiento (4000², 20 capas) |

Definición de terminado de cualquier cambio: typecheck, lint, unitarios y los e2e afectados en verde.

## Mapa del código

```
src/core/     documento, superficies por tiles, historial, comandos, selección, pintura, ajustes (sin DOM)
src/render/   compositor WebGL2 por tiles, shaders, vista
src/tools/    una herramienta por archivo, misma interfaz (types.ts); se registran en index.ts
src/filters/  funciones puras que corren en un worker
src/io/       proyecto .pixora, PNG/JPG/WebP, PSD, CMYK, RAW, autoguardado
src/app/      editor (une todo, sin React), worker de filtros, efectos, acciones, plugins, puente de IA
src/ui/       React: paneles, menús, diálogos, atajos
electron/     app de escritorio y servidor MCP (mcp.cjs)
e2e*/         pruebas de punta a punta (web, PWA, escritorio)
```

## Reglas que no se negocian

- `core/` y `filters/` no dependen del DOM ni de React.
- Todo cambio del documento pasa por un comando reversible (`core/commands.ts`); los píxeles, con
  `TileRecorder.mutable()` (nunca mutar un array de tile que ya está en el historial).
- `Uint8ClampedArray` ya redondea al asignar: no sumar 0,5.
- Una herramienta nueva = un archivo en `src/tools/` + registrarla en `src/tools/index.ts` + un test de flujo con
  deshacer.
- Dependencia nueva: verificar licencia y mantenimiento, justificarla en `PROGRESS.md`, y si es pesada cargarla
  bajo demanda (`import()`).
- Seguridad: los archivos que vienen de afuera (`.pixora`, PSD, acciones, plugins) se validan antes de usarse. El
  servidor MCP escucha solo en 127.0.0.1, exige token y rechaza pedidos con `Origin`.

## Git y PR

Rama por tarea (`feat/…`, `fix/…`), commits en español con formato conventional (`feat:`, `fix:`, `docs:`…),
PR contra `main` con los tests en verde.

## Probar la app manejándola con IA

La app de escritorio expone herramientas MCP (ver `docs/IA.md`). Con eso un agente puede abrir una imagen,
aplicar operaciones y mirar el resultado (`ver_imagen`) para verificar cambios de comportamiento.
