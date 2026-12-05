# Informe final — Pixora (2026-12-05)

Editor de imágenes por capas 100 % en el navegador. Fases 0 a 6 completadas, con una excepción declarada:
**documentos de 16 bits** (Fase 5) no se incluyeron. Motivo y plan en PENDIENTES.md.

## Verificación

| Qué | Resultado |
|---|---|
| Lint (ESLint + typescript-eslint + react-hooks) | ✅ sin errores |
| Tipos (TypeScript 6 estricto: app y tests) | ✅ sin errores |
| Tests unitarios (Vitest, Node) | ✅ 37/37 |
| Build de producción | ✅ |
| Tests de punta a punta (Playwright, navegador real) | ✅ 204/204: 68 en Edge, 68 en Chrome, 68 en Firefox |
| PWA construida, sin conexión | ✅ 3/3 (Edge, Chrome, Firefox): manifiesto e íconos, precache, recarga offline con filtros, modelo de sujeto y RAW |
| App de escritorio y servidor MCP | ✅ 2/2 con el código y 2/2 con la app empaquetada (el instalador no se ejecutó) |
| Capturas | `docs/capturas/` (una o más por fase y dos de escritorio) |

Cada herramienta tiene al menos un test de flujo que verifica píxeles y deshacer (las que no modifican el
documento, como Mano, Zoom y Cuentagotas, verifican que no dejan historial).

## Rendimiento (metas del pedido)

Equipo: Intel UHD Graphics (ANGLE/D3D11), Edge sin ventana vía Playwright (`node scripts/medir-app.mjs`).
Documento **4000 × 4000 con 20 capas llenas** (1280 MiB de píxeles), eventos de mouse reales.

| Medición | Resultado final (2 corridas) | Meta | Estado |
|---|---|---|---|
| Pincel 40 px — intervalo entre cuadros | p50 6,9 · p95 7,0–7,1 · máx 28 ms | 60 fps (16,7 ms) | ✅ |
| Pincel 300 px dureza 0 | p50 6,9 · p95 7,0 · máx 21–56 ms | 60 fps | ✅ |
| Render por cuadro durante el trazo | p50 0,3 · p95 0,6 ms | — | — |
| Zoom y paneo | p50 6,9 · p95 7,0–7,1 · máx 7–35 ms | sin tirones | ✅ |
| Deshacer el trazo | 21–23 ms | < 200 ms | ✅ |
| Abrir (compuesto completo, progresivo) | 1,8–1,9 s | — | — |
| Memoria de GPU | 853 MiB (caché de 768 MiB con LRU + compuesto) | — | — |

Honestidad sobre los números: el navegador sin ventana refresca a ~144 Hz (de ahí 6,9 ms); hubo picos aislados
(máximo observado en todas las fases: 174 ms en la Fase 4, 2,4 s una vez en la Fase 2, sin reproducir). Los
p95 cumplen siempre. No se midió con lápiz gráfico real ni en otras GPU.

## Estado de cada función

**Funciona** = implementado y probado de punta a punta. **Parcial** = funciona con límites documentados.
**No incluida** = no está en la interfaz.

### Documento y archivos

| Función | Estado | Nota |
|---|---|---|
| Nuevo documento (presets, fondo) | Funciona | |
| Abrir PNG/JPG/WebP (también arrastrando) | Funciona | Semitransparencias: ±1 nivel (decodificador del navegador) |
| Importar como capa | Funciona | |
| Exportar PNG/JPEG/WebP con calidad | Funciona | |
| Proyecto `.pixora` (guardar/abrir, validado) | Funciona | Guarda capas, grupos, máscaras, ajustes, textos, formas, estilos, selección y guías |
| Autoguardado y recuperación | Funciona | OPFS, incremental, en un worker |
| Abrir/exportar PSD con informe | Funciona | Detalle en COMPATIBILIDAD_PSD.md; no probado con PSD de Photoshop real |
| Revelado RAW | Funciona | Probado con DNG sintético; LibRaw cubre cientos de cámaras |
| CMYK: perfil ICC, prueba de color, TIFF CMYK | Funciona | El usuario aporta el perfil |
| Procesar por lotes | Funciona | En Firefox descarga cada archivo |
| PWA instalable y sin conexión | Funciona | Firefox de escritorio no instala PWAs (funciona offline) |
| Documentos de 16 bits | **No incluida** | Ver PENDIENTES.md |
| App de escritorio (Windows) | Funciona | Instalador sin firmar; sin actualización automática |
| Manejo con IA (MCP, solo escritorio) | Funciona | Probado con un cliente MCP real; ver docs/IA.md |
| Artefacto de Claude | Parcial | Sin selección de sujeto, RAW, CMYK ni lotes; probado en local con guardado simulado |

### Capas

| Función | Estado | Nota |
|---|---|---|
| Crear, duplicar, borrar, reordenar, ocultar, bloquear, renombrar | Funciona | |
| Opacidad y 27 modos de fusión | Funciona | GPU verificada contra la referencia en CPU |
| Grupos (paso a través y aislados) | Funciona | |
| Máscaras de capa | Funciona | |
| Máscaras de recorte | Funciona | |
| Capas de ajuste (brillo/contraste, niveles, curvas, tono/saturación, equilibrio de color) | Funciona | Fórmulas de tono/saturación y equilibrio propias (parecidas a Photoshop) |
| Estilos de capa (sombra, resplandor exterior, trazo) | Funciona | Solo en capas de píxeles/texto/forma no recortadas; siempre en modo normal |
| Capas de texto | Funciona | |
| Capas de forma vectorial | Funciona | |
| Acoplar, tamaño de imagen, tamaño de lienzo | Funciona | Tamaño de imagen bilineal |

### Herramientas

| Herramienta | Estado | Nota |
|---|---|---|
| Mover | Funciona | Con capas enormes el arrastre puede bajar de 60 fps |
| Transformación libre (escalar, rotar, sesgar, distorsionar, perspectiva) | Funciona | No deforma la máscara de la capa |
| Marco rectangular y elíptico | Funciona | |
| Lazo y lazo poligonal | Funciona | |
| Varita mágica | Funciona | |
| Selección rápida | Parcial | Crece por color parecido; no detecta bordes por gradiente |
| Selección de sujeto | Parcial | Modelo a 320×320: borde suave en fotos grandes |
| Invertir, expandir, contraer, calar | Funciona | |
| Recortar | Funciona | |
| Cuentagotas | Funciona | |
| Pincel, lápiz, borrador (tamaño, dureza, opacidad, flujo, presión) | Funciona | Presión probada con eventos sintéticos (sin tableta) |
| Dinámicas de pincel | Funciona | |
| Bote de pintura | Funciona | |
| Degradado | Funciona | |
| Texto | Funciona | |
| Pluma Bézier | Parcial | Sin herramienta para editar vértices ya puestos; el trazado no se guarda |
| Rectángulo y elipse (formas) | Funciona | |
| Tampón de clonar | Funciona | |
| Pincel corrector | Parcial | Ajuste de tono por golpe (no Poisson) |
| Parche | Funciona | Interpolación desde el borde (pull-push) |
| Desenfocar, enfocar, dedo | Funciona | |
| Sobreexponer, subexponer, esponja | Funciona | |
| Mano y zoom | Funciona | |

### Filtros y productividad

| Función | Estado | Nota |
|---|---|---|
| Desenfoque gaussiano, de movimiento, enfocar, ruido, pixelar | Funciona | En worker, con vista previa |
| Quitar fondo | Parcial | Como máscara de capa (editable) |
| Deshacer/rehacer y panel de historial | Funciona | Presupuesto 512 MiB / 100 pasos |
| Atajos de teclado | Funciona | |
| Acciones grabables (exportar/importar) | Funciona | No graban trazos a mano |
| Reglas, guías, ajuste magnético | Funciona | |
| Paneles reorganizables | Funciona | |
| API de plugins + ejemplo | Funciona | Se cargan por sesión, sin sandbox (se avisa) |

## Fuera de alcance (no implementado, sin botones)

IA generativa, 32 bits, 3D, video, colaboración y móvil.

## Dependencias de terceros

react, react-dom, vite, tailwindcss (MIT) · ag-psd (MIT) · lcms-wasm/LittleCMS (MIT) · libraw-wasm (ISC) con
LibRaw (LGPL-2.1/CDDL) · onnxruntime-web (MIT) · modelo U²-Netp (Apache-2.0). Detalle y justificación en
PROGRESS.md.
Escritorio e IA: electron, electron-builder, @modelcontextprotocol/sdk y zod (MIT). Ver THIRD_PARTY_NOTICES.md.

## Git

Las fases se entregaron en ramas encadenadas `feat/fase-0` … `feat/fase-6` (un commit o más por fase). El repositorio
público (MIT) y la publicación del instalador se hicieron después, con autorización.
