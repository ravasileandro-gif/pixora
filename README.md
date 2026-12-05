# Pixora

Editor de imágenes por capas que corre entero en el navegador. Las imágenes **nunca salen del equipo**: no hay
servidor, todo se procesa con WebGL2, Web Workers y WebAssembly. Funciona sin conexión y se puede instalar como app.

Navegadores de escritorio: Chrome, Edge y Firefox recientes (WebGL2 obligatorio). También hay **app de escritorio
para Windows** y se puede **manejar con una IA** (MCP).

## Descargar (Windows)

Bajá `Pixora-Setup-x.y.z.exe` de la página de [Releases](../../releases) e instalalo. El instalador no está
firmado: Windows SmartScreen va a mostrar «Windows protegió su PC»; tocá **Más información › Ejecutar de todas
formas**. Se instala en tu usuario (no pide permisos de administrador) y se puede desinstalar desde
Configuración › Aplicaciones.

## Manejarlo con una IA

En la app de escritorio: **Archivo › Conectar con una IA…**. Un asistente (Claude Code, Claude Desktop, Codex,
Cursor…) puede abrir imágenes, aplicar filtros, ajustes y selecciones, quitar fondos, agregar texto, exportar y
ver el resultado. Detalle y seguridad en [docs/IA.md](docs/IA.md).

## Desarrollar con IA

El repo está preparado para trabajar con agentes: [AGENTS.md](AGENTS.md) (Codex, Cursor, Copilot…) y
[CLAUDE.md](CLAUDE.md) (Claude Code) explican la arquitectura, los comandos y las reglas. Cada cambio se verifica
con `npm run typecheck`, `npm run lint`, `npm test` y los e2e.

## Instalación (desarrollo)

Requisitos: Node 24.

```powershell
npm install
```

```powershell
npm run dev
```

Abre en `http://localhost:5173` (o el puerto que indique Vite).

## Construir y publicar

```powershell
npm run build
```

Genera `dist/`: es un sitio estático (HTML, JS, WASM y el modelo de segmentación) que se puede servir desde
cualquier hosting de archivos. El service worker (`dist/sw.js`) precachea todo para el uso sin conexión.
Para probar el build localmente: `npx vite preview`.

## Instalar como app

En Chrome o Edge, abrí la app y usá el ícono de instalar de la barra de direcciones (o el menú › Instalar
Pixora). Queda como app de escritorio y abre sin conexión. Firefox de escritorio no instala PWAs, pero la app
funciona sin conexión igual una vez cargada.

## Uso rápido

- **Archivo › Nuevo** (Ctrl+N) o arrastrá una imagen a la ventana. Abre PNG, JPG, WebP, PSD, RAW (DNG, CR2, NEF,
  ARW…) y proyectos `.pixora`.
- Herramientas a la izquierda (atajos de una letra, Mayús+letra para cambiar dentro del grupo), opciones arriba,
  paneles a la derecha (Capas, Historial, Pincel, Propiedades, Acciones; se reordenan arrastrando el título).
- **Ctrl+Z / Ctrl+Mayús+Z** deshacer y rehacer; el panel Historial salta a cualquier paso.
- **Archivo › Guardar proyecto** (Ctrl+S) guarda todo (capas, máscaras, ajustes, textos, formas, estilos,
  selección y guías) en un `.pixora`. Además hay **autoguardado** en el navegador: si se cierra la pestaña, al
  volver ofrece recuperar el trabajo.
- **Exportar**: PNG/JPEG/WebP (Ctrl+Mayús+E), PSD y TIFF CMYK con perfil ICC.

El manual completo de herramientas está en [docs/MANUAL.md](docs/MANUAL.md).

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Chequeo de tipos + build de producción |
| `npm run typecheck` · `npm run lint` | Tipos y lint |
| `npm test` | Tests unitarios (Vitest) |
| `npm run e2e` | Tests de punta a punta en Edge (`CHROME=1 FIREFOX=1` para los tres) |
| `npm run e2e:pwa` | Build + prueba de la PWA sin conexión |
| `npm run e2e:desktop` | Build + app de escritorio y servidor MCP |
| `npm run desktop` | Abrir la app de escritorio |
| `npm run dist:win` | Instalador `.exe` en `release/` |
| `npm run build:artifact` | Build para publicar como artefacto de Claude (`dist-artifact/`) |
| `node scripts/medir-app.mjs` | Medición de rendimiento (4000×4000, 20 capas) |

## Documentación

- [ARCHITECTURE.md](ARCHITECTURE.md) — diseño, decisiones y mediciones
- [docs/MANUAL.md](docs/MANUAL.md) — manual de herramientas
- [COMPATIBILIDAD_PSD.md](COMPATIBILIDAD_PSD.md) — qué se conserva al abrir y exportar PSD
- [PLUGINS.md](PLUGINS.md) — API de plugins (ejemplo en `plugins/`)
- [INFORME_FINAL.md](INFORME_FINAL.md) — estado de cada función y rendimiento
- [PENDIENTES.md](PENDIENTES.md) — lo que no se incluyó y por qué
- [docs/IA.md](docs/IA.md) — manejar Pixora con una IA (MCP)
- [AGENTS.md](AGENTS.md) — guía para desarrollar con agentes de IA

## Licencia

[MIT](LICENSE). Componentes de terceros y sus licencias: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
