# Pigmento

Editor de imágenes por capas que corre entero en el navegador. Las imágenes **nunca salen del equipo**: no hay
servidor, todo se procesa con WebGL2, Web Workers y WebAssembly. Funciona sin conexión y se puede instalar como app.

Navegadores de escritorio: Chrome, Edge y Firefox recientes (WebGL2 obligatorio).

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
Pigmento). Queda como app de escritorio y abre sin conexión. Firefox de escritorio no instala PWAs, pero la app
funciona sin conexión igual una vez cargada.

## Uso rápido

- **Archivo › Nuevo** (Ctrl+N) o arrastrá una imagen a la ventana. Abre PNG, JPG, WebP, PSD, RAW (DNG, CR2, NEF,
  ARW…) y proyectos `.pigmento`.
- Herramientas a la izquierda (atajos de una letra, Mayús+letra para cambiar dentro del grupo), opciones arriba,
  paneles a la derecha (Capas, Historial, Pincel, Propiedades, Acciones; se reordenan arrastrando el título).
- **Ctrl+Z / Ctrl+Mayús+Z** deshacer y rehacer; el panel Historial salta a cualquier paso.
- **Archivo › Guardar proyecto** (Ctrl+S) guarda todo (capas, máscaras, ajustes, textos, formas, estilos,
  selección y guías) en un `.pigmento`. Además hay **autoguardado** en el navegador: si se cierra la pestaña, al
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
| `node scripts/medir-app.mjs` | Medición de rendimiento (4000×4000, 20 capas) |

## Documentación

- [ARCHITECTURE.md](ARCHITECTURE.md) — diseño, decisiones y mediciones
- [docs/MANUAL.md](docs/MANUAL.md) — manual de herramientas
- [COMPATIBILIDAD_PSD.md](COMPATIBILIDAD_PSD.md) — qué se conserva al abrir y exportar PSD
- [PLUGINS.md](PLUGINS.md) — API de plugins (ejemplo en `plugins/`)
- [INFORME_FINAL.md](INFORME_FINAL.md) — estado de cada función y rendimiento
- [PENDIENTES.md](PENDIENTES.md) — lo que no se incluyó y por qué

## Licencias de terceros

React, Vite, Tailwind (MIT); ag-psd (MIT); LittleCMS vía lcms-wasm (MIT); LibRaw vía libraw-wasm (LibRaw:
LGPL-2.1 o CDDL-1.0, cargado como módulo WASM aparte; envoltorio ISC); onnxruntime-web (MIT); modelo U²-Netp
(Apache-2.0, Qin et al., «U²-Net: Going Deeper with Nested U-Structure for Salient Object Detection»).
