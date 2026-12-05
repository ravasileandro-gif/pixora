# Progreso

## Fase 0 — Diseño ✅ (2026-12-05)

- `ARCHITECTURE.md`: decisiones, modelo de datos, tiles, historial, render, memoria, riesgos y mediciones.
- Prototipo descartable en `prototipo/` (abrir `/prototipo/index.html`; parámetros `?size=&layers=&gpuMiB=`).
- Mediciones reales (Intel UHD, Edge headless, 20 capas llenas de 4000²): pincel p50 7 ms (una corrida con la
  máquina ocupada: p50 21 / p95 35 ms), deshacer 6–145 ms, zoom/paneo p50 7 ms. Detalle en ARCHITECTURE.md.
- Captura: `docs/capturas/fase-0-prototipo.png`.

Dependencias (licencia, última publicación al 2026-12-05):

| Paquete | Licencia | Por qué |
|---|---|---|
| react, react-dom 19 | MIT | UI (requisito) |
| vite 8, @vitejs/plugin-react | MIT | build (requisito) |
| typescript 6.0 | Apache-2.0 | requisito; la 7 todavía no la soporta typescript-eslint |
| tailwindcss 4, @tailwindcss/vite | MIT | estilos (requisito) |
| vitest 5 | MIT | tests de lógica (requisito) |
| @playwright/test 1.65 | Apache-2.0 | flujos y píxeles (requisito) |
| eslint 10, typescript-eslint, eslint-plugin-react-hooks, globals | MIT | lint |
| @types/node 24 (fase 1) | MIT | tipos para e2e y configs (tsconfig.node.json); no entra en el bundle |

Verificado: `npm run lint`, `npm run typecheck`, `npm test` (sin tests todavía), `npm run build`.

## Fase 1 — Editor mínimo usable ✅ (2026-12-05)

**Funciona** (cada herramienta con test de flujo y deshacer, en Edge, Chrome y Firefox):

- Documento: nuevo (presets, fondo blanco/transparente/color), abrir PNG/JPG/WebP (también arrastrando), importar como
  capa, exportar PNG/JPEG/WebP con calidad, guardar y reabrir proyecto `.pixora` (validado al abrir).
- Capas: crear, duplicar, borrar, reordenar (botones, arrastrar, Ctrl+[ / Ctrl+]), ocultar, bloquear, renombrar
  (doble clic), opacidad (un solo paso de historial por arrastre) y **los 27 modos de fusión** (no solo los 4 pedidos),
  verificados píxel a píxel contra la referencia en CPU.
- Herramientas: mover (capa o selección; flechas), marco rectangular y elíptico, lazo (los tres con modos nueva/sumar/
  restar/intersecar y Mayús/Alt), recortar (Enter/Esc, puede agrandar el lienzo), pincel, lápiz, borrador, cuentagotas
  (todas las capas o la actual; Alt = fondo), bote de pintura (tolerancia, contiguo, todas las capas), mano, zoom.
- Pincel: tamaño, dureza, opacidad (techo por trazo, no se acumula), presión → tamaño y presión → opacidad.
- Deshacer/rehacer (Ctrl+Z, Ctrl+Mayús+Z, Ctrl+Y), panel de historial que salta a cualquier paso, presupuesto de
  512 MiB / 100 pasos.
- Atajos: herramientas (Mayús rota dentro del grupo), X/D colores, [ ] tamaño, espacio = mano, Supr/Retroceso borrar,
  Alt/Ctrl+Retroceso rellenar, Ctrl+A/D, zoom Ctrl+=/-/0/1, rueda (Ctrl = zoom).
- Autoguardado incremental en OPFS (en un worker) y diálogo de recuperación al abrir.

**Verificado:** `npm run lint`, `npm run typecheck`, `npm test` (21 unitarios), `npm run build`, e2e: 25 en Edge,
25 en Chrome, 25 en Firefox (`FIREFOX=1 CHROME=1 npx playwright test`).
Capturas: `docs/capturas/fase-1-*.png`.

**Rendimiento** (`node scripts/medir-app.mjs`, app real, Intel UHD, Edge sin ventana, 4000×4000 con 20 capas
llenas = 1280 MiB, eventos de mouse reales):

| Medición | Resultado (3 corridas) | Meta |
|---|---|---|
| Pincel 40 px: intervalo entre cuadros | p50 6,9 · p95 7,0–7,1 · máx 14–42 ms | 16,7 ms ✅ |
| Pincel 300 px dureza 0 | p50 6,9 · p95 7,1 · máx 42 ms | ✅ |
| Render por cuadro durante el trazo | p50 0,3 · p95 0,5–0,6 ms | — |
| Deshacer el trazo | 10–18 ms | < 200 ms ✅ |
| Zoom/paneo | p50 6,9 · p95 7,0 · máx 7–146 ms (un pico aislado en 1 de 3) | ✅ en p95 |
| Abrir (compuesto completo, progresivo) | 1,5–1,9 s | — |
| GPU estimada | 853 MiB (caché 768 + compuesto) | — |

Problemas encontrados al medir y corregidos: la caché de GPU no respetaba el presupuesto dentro de un cuadro
(1365 MiB) y el autoguardado en el hilo principal metía pausas de hasta 2,3 s durante el trazo.

**Pendiente / límites conocidos:** ver PENDIENTES.md.

## Fase 2 — Edición real ✅ (2026-12-05)

**Funciona** (cada herramienta y función con test de flujo y deshacer, en Edge, Chrome y Firefox):

- **Capas en árbol**: grupos (paso a través o aislados, plegables, arrastrar adentro/afuera), Ctrl+G / Ctrl+Mayús+G.
- **Máscaras de capa**: mostrar todo, ocultar todo, desde la selección; pintar/rellenar/degradar/filtrar sobre la
  máscara (en gris); activar/desactivar (Mayús+clic); aplicar; eliminar. Mover lleva la máscara con la capa.
- **Máscaras de recorte** (Ctrl+Alt+G), incluidas capas de ajuste recortadas.
- **Modos de fusión**: los 27 (desde la Fase 1), también en grupos y ajustes.
- **Capas de ajuste** con panel de propiedades: brillo/contraste, niveles (por canal), curvas (editor propio, por
  canal), tono/saturación, equilibrio de color (sombras/medios/iluminaciones, conservar luminosidad). Verificadas
  contra la referencia en CPU (error ≤ 2 niveles).
- **Selección**: varita mágica, selección rápida (parcial, ver PENDIENTES), lazo poligonal, invertir (Ctrl+Mayús+I),
  expandir, contraer (transformada de distancia exacta), calar (Mayús+F6).
- **Transformación libre** (Ctrl+T): escalar (Mayús = proporción), rotar (Mayús = de a 15°), sesgar, distorsionar,
  perspectiva; vista previa en malla, resultado bilineal en un worker; con selección transforma solo eso.
- **Filtros** en un Web Worker con vista previa en vivo: desenfoque gaussiano, de movimiento, enfocar (máscara de
  enfoque), ruido, pixelar. Respetan la selección y funcionan sobre máscaras.
- **Degradado** lineal y radial (frontal→fondo, frontal→transparente, invertir, Mayús = 45°).
- **Texto**: capas de texto editables (fuente, tamaño, negrita, cursiva, alineación, varias líneas); rasterizar.
- Proyecto `.pixora` v2 (lee v1) con todo lo anterior.

**Verificado:** lint, typecheck, 27 unitarios, build, e2e: 45 en Edge, 45 en Chrome, 45 en Firefox (135 en total).
Capturas: `docs/capturas/fase-2-*.png`.

**Rendimiento** (mismo caso que la Fase 1, compositor nuevo con árbol): pincel p50 6,9 · p95 7,0–7,1 ms; pincel
300 px p95 7,1 ms (un pico aislado de 2,4 s en 1 de 2 corridas, sin reproducir); deshacer 22 ms; zoom/paneo
p95 7,0 ms; abrir 1,9–2,1 s.

Ajustes técnicos: acumuladores en float32 (antes float16: «Luz intensa» llegaba a 6,8 niveles de error);
bug corregido: la LUT de los ajustes se enlazaba en la unidad de textura del acumulador.

## Fase 3 — Herramientas avanzadas y PSD ✅ (2026-12-05)

**Funciona** (cada herramienta con test de flujo y deshacer):

- **Pluma Bézier**: vértices de esquina y curvos (arrastrar), cerrar en el primero, Enter, Retroceso; acciones:
  hacer selección, rellenar, contornear con el pincel, crear forma, borrar trazado.
- **Formas vectoriales**: rectángulo y elipse como capas de forma (trazado + relleno + trazo), estilo editable en
  Propiedades (se re-rasteriza), rasterizar.
- **Estilos de capa**: sombra paralela, resplandor exterior y trazo (fuera/dentro/centro), con diálogo en vivo;
  calculados en el worker desde el alfa (con la máscara) y compuestos debajo/encima de la capa.
- **Retoque**: tampón de clonar (Alt+clic, alineado, capa o todas), pincel corrector, parche (interpolación desde el
  borde, pull-push), desenfocar, enfocar, dedo, sobreexponer y subexponer (por rango), esponja (saturar/desaturar).
- **PSD**: importar y exportar con informe de compatibilidad; ver `COMPATIBILIDAD_PSD.md`.
- `.pixora` guarda formas y estilos (validados al abrir).

Dependencia nueva: **ag-psd 34** (MIT, publicada el 2026-12-04) — requisito del pedido para PSD.

Bug encontrado al probar: el parche tomaba las bajas frecuencias del interior del destino y la mancha
sobrevivía; ahora la diferencia destino−origen se interpola solo desde el borde (membrana, pull-push).

**Verificado:** lint, typecheck, 29 unitarios, build (ag-psd en un chunk aparte, se carga al abrir/exportar PSD), e2e: 58 en Edge, 58 en Chrome, 58 en Firefox (174).
Capturas: `docs/capturas/fase-3-*.png`.

**Rendimiento** (mismo caso): pincel p95 7,0 ms (máx 35); pincel 300 px p95 7,1 ms; deshacer 30 ms; zoom/paneo p95 7,0 ms; abrir 1,9 s.

## Fase 4 — Productividad ✅ (2026-12-05)

**Funciona** (con test de flujo y deshacer donde modifica el documento):

- **Dinámicas de pincel** (panel Pincel): espaciado, flujo (acumulación), variación de tamaño y de opacidad,
  dispersión, redondez y ángulo; semilla por trazo (determinístico en tests).
- **Acciones grabables** (panel Acciones): grabar, detener, reproducir, eliminar, exportar e importar (JSON
  validado). Se graban operaciones de alto nivel: capas, rellenar, selección, filtros con parámetros, ajustes,
  propiedades de capa, tamaño de imagen/lienzo, máscaras, acoplar. Los trazos a mano no se graban (ver PENDIENTES).
- **Procesamiento por lotes** (Archivo › Procesar por lotes…): varias imágenes + acción + formato; escribe en una
  carpeta (Chrome/Edge) o descarga; restaura el documento abierto; informa errores por archivo.
- **Reglas** (Ctrl+R), **guías** (arrastrar desde la regla, mover con Mover, sacar a la regla para borrar,
  Nueva guía…, Borrar guías, Ctrl+;) y **ajuste magnético** a guías, bordes y centro (Ctrl+Mayús+;; Ctrl al
  arrastrar lo anula) en marcos, lazo poligonal, recortar, pluma, formas, degradado, texto y Mover (bordes del
  contenido).
- **Paneles reorganizables**: arrastrar para reordenar, plegar, cerrar, reabrir desde Ventana, ancho ajustable,
  restablecer; la disposición se guarda.
- Nuevos: **Imagen › Tamaño de imagen** (bilineal en el worker; textos y formas se escalan como vector),
  **Tamaño de lienzo** (con ancla), **Acoplar imagen**. Recortar ahora también mueve textos, formas y guías
  (antes los dejaba en la posición vieja: bug corregido).

**Verificado:** lint, typecheck, 35 unitarios, build, e2e: 64 en Edge, 64 en Chrome, 64 en Firefox (192).
Capturas: `docs/capturas/fase-4-*.png`.

**Rendimiento:** pincel p50 6,9 · p95 7,1 ms (máx 174 ms, un pico); pincel 300 px p95 7,1 ms; deshacer 25 ms;
zoom/paneo p95 7,1 ms; abrir 2,2 s.

## Fase 5 — Utilidades extendidas ⚠️ parcial (2026-12-05)

**Funciona** (con test de punta a punta):

- **CMYK con perfiles ICC** (LittleCMS en WASM): Vista › Perfil CMYK… (el usuario carga su `.icc`, se valida que sea
  CMYK y se recuerda), **prueba de color en pantalla** (LUT 3D de 33³ en el shader, sRGB → CMYK → sRGB,
  colorimétrico relativo con compensación de punto negro) y **Archivo › Exportar CMYK (TIFF)** con el perfil
  embebido. Probado con `RSWOP.icm` de Windows (no se distribuye con la app).
- **Revelado RAW** (LibRaw en WASM, en su propio worker): abrir DNG/CR2/CR3/NEF/ARW/ORF/RW2/RAF/PEF/SRW con un
  diálogo de revelado (balance de blancos de cámara/automático, exposición en EV, brillo, altas luces, sin brillo
  automático, media resolución) y vista previa. Probado con un DNG generado por el test (no hay RAW de cámara real
  en el equipo).
- **Seleccionar sujeto** (Selección › Sujeto) y **Quitar fondo** (Capa › Quitar fondo, como máscara de capa, no
  destructivo) con el modelo U²-Netp en onnxruntime-web, en un worker. La imagen no sale del equipo.
- **API de plugins** documentada (`PLUGINS.md`) con plugin de ejemplo (`plugins/invertir-colores.js`): filtros,
  comandos de menú y herramientas; los filtros de plugin respetan la selección y se deshacen.

**No incluido: documentos de 16 bits.** Ver PENDIENTES.md (motivo y plan).

Dependencias nuevas (licencia · última publicación · por qué):

| Paquete / archivo | Licencia | Notas |
|---|---|---|
| lcms-wasm 1.0.5 | MIT (LittleCMS: MIT) | 2025-01; estable. Requisito: CMYK con ICC. Se carga solo al usarlo. |
| libraw-wasm 1.6.0 | ISC (LibRaw: LGPL-2.1 o CDDL-1.0) | 2026-07. Requisito: RAW en WASM. Va en su propio worker y `.wasm` aparte (enlace dinámico). Se descartaron `dcraw` (GPL-2.0) y `libraw.js` (sin mantenimiento desde 2023). |
| onnxruntime-web 1.31 | MIT | 2026-11. Inferencia del modelo. Se usa la variante WASM sin hilos (no exige aislamiento de origen); Vite emite su `.wasm` y el service worker lo precachea. |
| `public/models/u2netp.onnx` (4,57 MB) | Apache-2.0 (U²-Net, Qin et al.) | Descargado de las *releases* públicas de rembg en GitHub. Se descartaron RMBG-1.4 (no comercial) y @imgly/background-removal (AGPL). |

**Verificado:** lint, typecheck, 35 unitarios, build, e2e: 68 en Edge, 68 en Chrome, 68 en Firefox (204).
Capturas: `docs/capturas/fase-5-*.png`.

## Fase 6 — Entrega ✅ (2026-12-05)

- **PWA**: manifiesto, íconos (`scripts/iconos.mjs`), service worker propio generado en el build (precachea todo,
  incluidos el modelo y los WASM; `ignoreVary` para los módulos). Probado sin conexión en Edge, Chrome y Firefox
  (`npm run e2e:pwa`).
- **README.md**, **docs/MANUAL.md** (manual de herramientas en español), **INFORME_FINAL.md**.
- Prueba completa final: lint, tipos, 35 unitarios, build, 204 e2e (68 × 3 navegadores), 3 e2e de PWA.
- Bug encontrado: sin conexión, los scripts de módulo no salían del caché por la cabecera `Vary: Origin`.
- Se eliminó la copia duplicada del runtime de onnxruntime (8 MB menos de precache).

## Después de las fases — Escritorio, IA y artefacto ✅ (2026-12-05)

- **Renombrado a Pixora** (código, formato `.pixora`, documentos).
- **App de escritorio para Windows** (Electron): sirve el build por un protocolo propio `app://`, con aislamiento de
  contexto y sandbox, instancia única y asociación de `.pixora` y `.psd`. Instalador NSIS (`npm run dist:win`).
- **Manejo con IA (MCP)**: servidor HTTP local en la app de escritorio, apagado por defecto, con token. Detalle en
  docs/IA.md.
- **Desarrollo con IA**: AGENTS.md y CLAUDE.md. **Licencia MIT** y THIRD_PARTY_NOTICES.md.
- **Artefacto de Claude** (`npm run build:artifact`): guarda por la capacidad `downloads`, el proyecto va dentro de un
  `.zip` y la app se puede instalar desde Claude. Sin selección de sujeto, RAW, CMYK ni lotes.

Dependencias nuevas (licencia · versión publicada · por qué):

| Paquete | Licencia | Notas |
|---|---|---|
| electron 45.6.1 | MIT | 2026-12-03. App de escritorio; mismo motor Chromium que ya se prueba en la web. |
| electron-builder 26.18.0 | MIT | 2026-10-20. Arma el instalador `.exe`. Solo desarrollo. |
| @modelcontextprotocol/sdk 1.32.2 | MIT | 2026-10-23. SDK oficial de MCP; implementarlo a mano es reescribir el protocolo. |
| zod 4.6.7 | MIT | 2026-10-12. Ya la exige el SDK; valida los argumentos de cada herramienta. |

`npm audit --omit=dev`: 0 vulnerabilidades. La cadena de desarrollo (electron-builder) tiene 14 avisos
(13 moderados, 1 alto, en `tar`/`glob`/`minimatch`): solo se usan al construir el instalador.

**Verificado:** lint, typecheck, 37 unitarios, 204 e2e (68 × Edge, Chrome, Firefox), 3 e2e de PWA, 2 de escritorio
con el código y 2 con la app empaquetada. El artefacto se probó en local (vista previa del build) con la capacidad de
guardado simulada: filtro, proyecto en `.zip` y reapertura, PSD y PNG.
