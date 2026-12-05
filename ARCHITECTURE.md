# Pixora — Arquitectura

Editor de imágenes por capas, 100 % en el navegador. Este documento es la Fase 0: decisiones, modelo de datos,
estrategia de tiles e historial, límites de memoria, riesgos y las mediciones del prototipo (`prototipo/`).

## Decisiones principales

| Decisión | Por qué | Alternativa descartada |
|---|---|---|
| **Píxeles en CPU (tiles de 256×256) como fuente de verdad; la GPU es una caché** | Deshacer, autoguardado, filtros en workers y exportación leen bytes sin `readPixels` sincrónico. El pincel en CPU midió 2–5 ms por cuadro. | Pintar en la GPU: más rápido para pinceles enormes, pero obliga a leer de vuelta cada tile para el historial (bloqueante). |
| **Tiles dispersos** (`Map` de clave numérica); un tile vacío no existe | 20 capas de 4000² llenas ocupan 1,28 GB; casi nunca están llenas. También permite píxeles fuera del lienzo (como Photoshop). | Un buffer por capa: memoria fija y mover capas obliga a copiar todo. |
| **Compuesto cacheado por tile en la GPU**; la vista solo dibuja tiles del compuesto | Paneo y zoom no recomponen: cuestan lo mismo con 1 o con 100 capas (medido: 6,9 ms con 20 capas). | Recomponer todas las capas en cada cuadro. |
| **Caché LRU de texturas por tile de capa con presupuesto** (por defecto 768 MiB) | En GPUs integradas no entra todo. Con 256 MiB el pincel sigue fluido (ver mediciones). | Subir todas las capas a la GPU. |
| **Compuesto partido durante el trazo**: por tile, se cachea «lo de abajo» de la capa activa y, si todas las de arriba son *normal*, «lo de arriba» en una sola textura | El operador *over* es asociativo: 20 pasadas por tile pasan a 3. Ataca el peor caso medido (p95 35 ms). | Siempre 20 pasadas. |
| **Fusión con alfa no premultiplicado en los tiles; fórmulas W3C en el shader** | Es lo que dan `ImageData`, PNG y PSD; evita pérdidas al ir y venir. | Premultiplicado: más simple en GPU, pero pierde precisión en alfas bajos de 8 bits. |
| **Acumuladores en RGBA16F** cuando existe `EXT_color_buffer_float` (casi universal en WebGL2) | Sin bandas al encadenar 20 fusiones; además es la base de los documentos de 16 bits. | RGBA8 en toda la cadena. |
| **Todo cambio del documento es un `Command` reversible**; el pincel guarda solo los tiles tocados (copia al primer toque) | Deshacer en menos de 200 ms medido (6–145 ms). | Instantáneas completas. |
| **Estado de UI**: el motor emite eventos y React se suscribe con `useSyncExternalStore` | Es nativo de React, sin otra dependencia. | Zustand: no hace falta para esto. |
| **Proyecto propio `.pixora`**: JSON + tiles comprimidos con `CompressionStream` (nativo) | Sin dependencias y guarda exacto. | ZIP con una librería. |
| **Autoguardado incremental en OPFS**: un archivo por tile, solo se reescribe lo cambiado | Guardar 1 GB entero cada vez es inviable. | IndexedDB con blobs enteros. |

## Capas del código (obligatorio)

```
src/
  core/     documento, capas, superficies por tiles, selección, historial, comandos. Sin DOM ni React.
  render/   compositor WebGL2 por tiles, shaders de fusión, vista (zoom/paneo), overlays.
  tools/    una herramienta = un objeto que cumple la interfaz `Tool`. Agregar una no toca el motor.
  filters/  funciones puras (ImageBuffer -> ImageBuffer) que corren en workers.
  io/       importar/exportar PNG/JPG/WebP, proyecto .pixora, PSD (fase 3), autoguardado.
  ui/       React: paneles, menús, atajos. Solo dibuja la interfaz y llama a comandos.
```

Reglas de dependencia: `ui → tools → core`, `ui → render → core`, `io → core`, `filters` no depende de nadie.
`core` y `filters` se testean en Node con Vitest.

## Modelo de datos

```ts
type PixelFormat = 'rgba8' | 'rgba16'          // 16 bits previsto desde ahora (fase 5)

interface Tile { data: Uint8ClampedArray | Uint16Array; version: number }   // 256×256×4, RGBA no premultiplicado

class TiledSurface {                            // superficie dispersa en coordenadas del documento
  format: PixelFormat; channels: 4 | 1          // 1 canal: máscaras de capa y selección
  tiles: Map<number, Tile>                      // clave = (ty + 32768) * 65536 + (tx + 32768)
  getPixel / setPixel / readRect / writeRect / tileAt(tx, ty, create?)
}

type LayerNode = RasterLayer | GroupLayer | AdjustmentLayer | TextLayer | ShapeLayer
interface LayerBase {
  id: string; name: string; visible: boolean; opacity: number /*0..1*/
  blendMode: BlendMode; locked: boolean
  mask?: TiledSurface /*1 canal*/; clipped: boolean /*máscara de recorte sobre la capa de abajo*/
}
interface RasterLayer extends LayerBase { kind: 'raster'; pixels: TiledSurface }
interface GroupLayer extends LayerBase { kind: 'group'; children: LayerNode[]; passThrough: boolean }
interface AdjustmentLayer extends LayerBase { kind: 'adjustment'; adjustment: Adjustment }   // fase 2
interface TextLayer  extends LayerBase { kind: 'text'; pixels: TiledSurface; text: TextSpec }  // rasteriza su texto
interface ShapeLayer extends LayerBase { kind: 'shape'; pixels: TiledSurface; path: PathSpec } // fase 3

class PixoraDocument {
  width; height; format; layers: LayerNode[] /*abajo → arriba*/; activeLayerId
  selection: TiledSurface | null                // null = todo seleccionado
  history: History
  events: EventTarget                           // 'change' con {dirtyTiles, structural}
}
```

## Historial

```ts
interface Command { label: string; do(doc): void; undo(doc): void; bytes: number }
```

- `TileDiffCommand`: por tile tocado guarda `antes` (o null si no existía) y `después`. Deshacer = cambiar el
  puntero `data` y subir `version`; el compositor recompone solo esos tiles.
- Las operaciones de píxel arman el diff con un `TileRecorder`: al primer toque de un tile en la operación
  copia su contenido (copy-on-write). Las operaciones estructurales (crear, borrar, reordenar capas, cambiar
  opacidad) son comandos chicos con su propio `undo`.
- Presupuesto del historial: 512 MiB o 100 pasos, lo que llegue primero; se descartan los pasos más viejos.
- El panel de historial permite saltar a cualquier paso (deshacer/rehacer en cadena).

## Render

1. **Compuesto por tile** (`render/compositor.ts`): para cada tile sucio, recorre el árbol de capas de abajo
   hacia arriba con ping-pong entre dos acumuladores. Cada capa es una pasada que aplica opacidad, máscara y
   modo de fusión en el shader. Los grupos no *pass-through* se componen en un acumulador propio. Las capas
   recortadas se componen contra el alfa de su base. Las capas de ajuste son pasadas que transforman el
   acumulador. El resultado va a la textura del compuesto de ese tile (con mipmaps).
2. **Vista** (`render/view.ts`): dibuja un quad por tile visible del compuesto, con zoom y paneo en uniforms
   y el damero de transparencia en el shader. Encima, overlays: hormigas de selección (borde del mask
   detectado en el shader), guías, cajas de transformación.
3. **Suciedad**: el documento emite qué tiles cambiaron; el compositor los recompone en el próximo
   `requestAnimationFrame` (una vez por cuadro aunque lleguen muchos eventos).

Modos de fusión: normal, disolver, oscurecer, multiplicar, subexposición de color, subexposición lineal,
color más oscuro, aclarar, trama, sobreexposición de color, sobreexposición lineal, color más claro,
superponer, luz suave, luz fuerte, luz intensa, luz lineal, luz focal, mezcla definida, diferencia,
exclusión, restar, dividir, tono, saturación, color y luminosidad (fórmulas W3C Compositing + las de PDF/PSD).

## Herramientas

```ts
interface Tool {
  id: string; label: string; shortcut?: string; cursor: string
  options: ToolOption[]                          // la UI arma el panel de opciones a partir de esto
  pointerDown(e: ToolPointer, ctx: ToolContext): void
  pointerMove(e: ToolPointer, ctx: ToolContext): void
  pointerUp(e: ToolPointer, ctx: ToolContext): void
  cancel(ctx: ToolContext): void                 // Escape: descarta la operación en curso sin dejar historial
}
```

`ToolPointer` trae coordenadas del documento, presión (`PointerEvent.pressure`) y modificadores. `ToolContext`
da acceso al documento, al historial, a la vista y al overlay. Las herramientas se registran en una lista;
el motor no las conoce.

## Filtros y workers

`filters/` son funciones puras `(src: ImageBuffer, params) => ImageBuffer` sin dependencias. Un pool de
workers (máx. `min(4, hardwareConcurrency - 1)`) recibe el rectángulo afectado (capa ∩ selección + margen
del radio) como `ArrayBuffer` transferido, sin copia. El resultado se escribe en los tiles con un
`TileDiffCommand` y, si hay selección, se mezcla con el mask.

## Memoria: límites

| Caso | RAM de píxeles | Comentario |
|---|---|---|
| 4000², 1 capa llena, 8 bits | 64 MiB | — |
| 4000², 20 capas llenas, 8 bits | 1,28 GiB | Medido: entra y anda. Es el techo práctico de una pestaña de 64 bits junto con el historial. |
| 4000², 20 capas llenas, 16 bits | 2,56 GiB | **Inviable** en una pestaña. En 16 bits se avisa al pasar de ~1,5 GiB estimados. |
| Compuesto en GPU, 4000² | 64 MiB + mipmaps (~85 MiB) | Siempre residente. |
| Caché de tiles de capa en GPU | presupuesto (768 MiB por defecto) | LRU; con 256 MiB sigue fluido. |
| Historial | ≤ 512 MiB | Se descartan pasos viejos. |

La app estima el uso (tiles × bytes) y lo muestra en la barra de estado; avisa antes de una operación que lo
dispare por encima de 2 GiB (8 bits) o 1,5 GiB (16 bits).

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Pérdida de contexto WebGL (driver, suspensión) | Como la GPU es solo caché, se recrea todo desde los tiles en `webglcontextrestored`. |
| GPUs integradas sin memoria suficiente | Caché LRU con presupuesto; el compuesto partido reduce pasadas. |
| Pico de 2–10 s al abrir documentos enormes (subida inicial de 5120 tiles) | Componer de forma progresiva (tiles visibles primero, en tandas por cuadro). |
| Presión del lápiz: no hay tableta para probar | Probada con eventos sintéticos; sin presión real (`pressure` 0,5 del mouse) se ignora. |
| Firefox: `OffscreenCanvas` y OPFS existen desde 105/111; sin `CompressionStream('deflate-raw')` en versiones viejas | Se usa `'deflate'`, disponible en los tres. |
| CMYK/ICC: no hay API del navegador | lcms2 compilado a WASM (MIT), y el usuario carga su propio `.icc`: los perfiles comerciales no se pueden redistribuir. |
| RAW: LibRaw es LGPL/CDDL | Se carga como módulo WASM aparte (enlace dinámico) y la licencia va en el repo. |
| Quitar fondo: RMBG-1.4 no permite uso comercial; @imgly es AGPL | U²-Net (Apache-2.0) con onnxruntime-web (MIT). |
| Mediciones en headless (Edge sin ventana, rAF a 144 Hz) | Se reportan como tales; las metas de 60 fps se evalúan contra 16,7 ms. |

## Mediciones del prototipo (Fase 0)

Equipo: Intel UHD Graphics (ANGLE/D3D11), Edge (Chromium) sin ventana vía Playwright, `scripts/medir.mjs`.
Documento 4000×4000, **20 capas llenas** (5120 tiles, 1,28 GiB), alfa 50 % para que la fusión trabaje.
Pincel en CPU de radio 40 px, 6 golpes por cuadro, sobre la capa 10 (9 abajo, 10 arriba).

| Medición | Corrida A | Corrida B | 1 capa | Meta |
|---|---|---|---|---|
| Compuesto completo inicial | 2247 ms | 2033 ms | 637 ms | — |
| Pincel: intervalo entre cuadros p50 / p95 / máx | 20,8 / 34,8 / 41,6 ms | 7,0 / 7,1 / 13,8 ms | 6,9 / 7,0 / 14,0 ms | 16,7 ms (60 fps) |
| Pincel: trabajo de CPU por cuadro p50 / p95 | 4,6 / 14,0 ms | 2,2 / 5,4 ms | 2,2 / 3,6 ms | — |
| Deshacer el trazo (17 tiles) | 144,5 ms | 44,9 ms | 6,1 ms | < 200 ms |
| Zoom/paneo p50 / p95 / máx | 13,9 / 27,8 / 62,6 ms | 6,9 / 7,0 / 7,4 ms | 6,9 / 7,0 / 7,1 ms | 16,7 ms |

Con presupuesto de GPU de 256 MiB: pincel p50 6,9 / p95 7,1 ms, deshacer 16,6 ms.

**Conclusiones.** La hipótesis se sostiene: en una GPU integrada, con 20 capas llenas, el pincel y la vista
quedan en 60 fps en la mayoría de las corridas y deshacer está muy por debajo de 200 ms. La corrida A (con la
máquina ocupada) bajó a ~30 fps en el pincel: el peor caso son las 20 pasadas por tile, de ahí la decisión del
compuesto partido. El pico al abrir (hasta 10 s cuando la caché de GPU desaloja durante la subida inicial)
se ataca con el compuesto progresivo. Estos números se vuelven a medir con el motor real en cada fase.

## Ajustes al implementar (Fase 1)

- **`src/app/editor.ts`**: une documento, render, herramientas, E/S y autoguardado, sin React. La UI se suscribe con
  `useSyncExternalStore(editor.subscribe, editor.getVersion)`. No estaba en la lista de capas; es el «cableado».
- **Compuesto de vista premultiplicado** (RGBA8 + mipmaps, sin halos oscuros al alejar). Exportar y el cuentagotas
  recomponen el tile a una textura temporal con alfa no premultiplicado y leen de ahí (`readRegion`): exacto.
- **LRU por tile compuesto, no por cuadro**: con todo el documento visible, un solo cuadro podía pedir las 5120
  texturas y pasarse del presupuesto (medido: 1365 MiB). Ahora se puede desalojar todo lo que no usa el tile en curso.
- **Compuesto progresivo también para lo visible** (20 ms por cuadro, mínimo un tile): abrir 4000² con 20 capas se
  ve llenarse en ~1,6 s en vez de congelar la página.
- **Autoguardado en un worker** (`io/autosave.worker.ts`): el hilo principal solo manda copias de tiles en tandas de 8
  y cede el hilo entre tandas. Antes, comprimir en el hilo principal metía pausas de hasta 2,3 s en el trazo.
- **Redondeo**: `Uint8ClampedArray` ya redondea (al par) al asignar; sumar 0,5 corría los valores un nivel.
- **Mezcla definida** usa umbral `b + s ≥ 1 − 0,5/255` en CPU y GPU: en 8 bits `b + s = 1` es común y la GPU no lo
  da exacto.

## Ajustes al implementar (Fase 2)

- **Árbol de capas** (`core/document.ts`): `RasterLayer | GroupLayer | AdjustmentLayer`; las capas de texto son
  `RasterLayer` con `text` (los píxeles se rasterizan con canvas 2D en `tools/text.ts`). `doc.editTarget` elige si
  las herramientas editan los píxeles o la máscara.
- **`TiledSurface.fill`**: valor de los tiles ausentes. Las máscaras de capa usan 255 («mostrar todo» no ocupa
  memoria); «ocultar todo» es fill 0.
- **Compositor recursivo por tile** (`render/compositor.ts`): `renderList` recorre la lista; una capa no recortada
  seguida de recortadas forma un grupo de recorte que se compone aparte (base en normal, recortadas con
  `uKeepAlpha`) y después con el modo y la opacidad de la base. Grupos aislados: acumulador propio. Paso a través:
  los hijos sobre el acumulador y, si hay opacidad o máscara, mezcla premultiplicada antes/después (`LERP_FS`).
  Ajustes: pasada `ADJUST_FS` sobre una copia del acumulador, compuesta con modo/opacidad/máscara de la capa.
  Pool de acumuladores RGBA32F. La pasada final copia al compuesto (premultiplicado) o a la textura de lectura.
- **Ajustes** (`core/adjust.ts`): brillo/contraste, niveles y curvas → LUT 256×1 por canal (textura); curvas con
  interpolación monótona Fritsch–Carlson (sin sobrepasos); tono/saturación y equilibrio de color en el shader.
- **Filtros** (`filters/`): puros, en un worker (`app/filter-worker.ts` es el cliente, buffers transferidos).
  Gaussiano = 3 cajas (Kovesi), O(n) para cualquier radio, en alfa premultiplicado. Vista previa: se aplica al
  documento con un `TileRecorder` sin registrar; cada cambio revierte y reaplica; Aplicar registra el diff.
- **Selección**: expandir/contraer con transformada de distancia euclídea exacta (Felzenszwalb, O(n)) y borde
  suavizado; calar = desenfoque gaussiano de la máscara.
- **Transformación libre** (`core/transform.ts`, `tools/transform.ts`): homografía rectángulo→cuadrilátero
  (Heckbert); remuestreo bilineal premultiplicado en el worker; vista previa con malla de 8×8×2 triángulos afines
  en el overlay 2D.

## Ajustes al implementar (Fase 3)

- **Retoque** (`core/retouch.ts`): golpes acumulativos (a diferencia del pincel, repasar suma). Clonar y corregir
  muestrean una copia del documento tomada al empezar el trazo (sin realimentación). El parche usa `healRegion`:
  origen + diferencia (destino − origen) interpolada desde el borde con pull-push (aproximación O(n) de Laplace).
- **Trazados** (`core/path.ts`): Bézier cúbicas con manejadores absolutos; aplanado adaptativo por planitud;
  `polygonsMask` admite varios contornos (regla no nula). Las capas de forma y de texto son `RasterLayer` con
  `shape`/`text`: los píxeles se rasterizan con canvas 2D (`Path2D`, `fillText`) y se guardan junto al vector.
- **Estilos de capa** (`filters/effects.ts`, `app/fx.ts`): se calculan en el worker desde alfa × máscara; la caché
  (WeakMap por capa) usa una firma de versiones de tiles + parámetros. El compositor compone, por tile,
  «debajo + capa + encima» en un acumulador propio y lo funde con el modo y la opacidad de la capa.
- **PSD** (`io/psd.ts`): ag-psd con `useImageData` (sin premultiplicar). Cada pérdida se acumula en un informe que la
  UI muestra; detalle en `COMPATIBILIDAD_PSD.md`.

## Ajustes al implementar (Fases 4 y 5)

- **Lienzo** (`core/canvas.ts`): `replaceDocData` es el único camino para recortar, tamaño de lienzo/imagen y
  acoplar: guarda antes/después de píxeles, máscaras, texto, forma, selección, guías y tamaño en un paso.
- **Paneles** (`ui/Dock.tsx`): orden/ocultos/plegados/ancho en localStorage; `Panel` toma los controles del dock
  por contexto. Las reglas no cambian la estructura del DOM al ocultarse (el lienzo no se vuelve a montar).
- **Acciones** (`app/macros.ts`): pasos de alto nivel (no trazos), validados al importar; lotes reproducen la
  acción sobre cada archivo y restauran el documento abierto.
- **Carga diferida**: ag-psd, LittleCMS, LibRaw y onnxruntime se importan solo al usarse (chunks aparte).
- **CMYK**: la prueba de color es una LUT 3D (RGB8, 33³) aplicada en `TILE_FS` sobre el color despremultiplicado.
- **Sujeto/fondo**: `app/segment.worker.ts` (U²-Netp 320×320, normalización ImageNet, salida min-max, reescalado
  bilineal). **RAW**: `io/raw.ts` delega en el worker de libraw-wasm (excluido del pre-empaquetado de Vite).
- **Plugins** (`app/plugins.ts`): módulo ES cargado desde un Blob URL; API mínima con escrituras siempre por el
  historial.

## Escritorio, IA y artefacto

- **Electron** (`electron/main.cjs`): el build se sirve por `app://pixora/` (protocolo privilegiado) para que workers,
  WASM y módulos funcionen como en un servidor. Ventana con `contextIsolation`, `sandbox` y sin integración de Node.
- **MCP** (`electron/mcp.cjs`): HTTP sin estado en 127.0.0.1, token comparado en tiempo constante, rechaza `Origin` y
  `Host` ajenos, cuerpo de hasta 10 MB. Las herramientas corren en la ventana (`app/ai-bridge.ts`) por IPC, sobre los
  mismos métodos del editor que usa la interfaz; el proceso principal lee y escribe los archivos.
- **Artefacto** (`app/artifact.ts`, modo `artifact` de Vite): rutas relativas, sin service worker, guardado por la
  capacidad `downloads` y proyecto dentro de un ZIP (`io/zip.ts`) porque la extensión `.pixora` no se permite.
