# Pendientes

Lo que no se pudo cumplir después de intentarlo, o límites conocidos, con el motivo. Nada de esto aparece como
botón que no funcione.

| Tema | Estado | Motivo / plan |
|---|---|---|
| Presión de lápiz real | Probada solo con eventos `pointerType: 'pen'` sintéticos | No hay tableta en el equipo de prueba. El código usa `PointerEvent.pressure` estándar. |
| Hormigas de selección en documentos de más de `MAX_TEXTURE_SIZE` (16 384 px en la GPU de prueba) | No se dibujan; la selección funciona igual | La máscara se sube como una sola textura R8. Plan: subirla por tiles como las capas. |
| Precisión al abrir imágenes con semitransparencia | Pérdida de hasta ±1 nivel en píxeles muy transparentes | El decodificador pasa por un canvas 2D, que guarda premultiplicado. Plan: decodificar vía textura WebGL sin premultiplicar. |
| Mover capas enormes | Cada cuadro del arrastre reconstruye y vuelve a subir la capa entera (64 MiB en 4000²) | Funciona, pero puede ir a menos de 60 fps con capas llenas grandes. Plan: desplazamiento por uniform en el compositor durante el arrastre. |
| Exportar WebP en Firefox (test) | Funciona; el test verifica el blob | Firefox abre los `.webp` descargados en una pestaña y Playwright no ve el evento de descarga. |
| Selección rápida | Parcial | Crece por color parecido al que está bajo el pincel (región conexa, ventana de ~12 radios). No detecta bordes por gradiente ni refina como el original. |
| Transformar y máscara de capa | La transformación libre deforma los píxeles, no la máscara de la capa | Para no deformar una máscara de «mostrar todo» infinita. Plan: transformar la máscara cuando tenga tiles propios. |
| Transformar capas de texto, grupos y ajustes | No disponible | Las capas de texto se transforman después de rasterizar; grupos: transformar capa por capa. |
| Histograma en Niveles | No hay | El panel de niveles funciona con valores; falta dibujar el histograma. |
| Desenfoque de movimiento muy largo en documentos grandes | Lento (O(n·distancia)) | En 4000² con 400 px puede tardar varios segundos en el worker (no traba la interfaz). |
| Pincel corrector | Parcial | Ajusta el tono con el promedio bajo cada golpe (no resuelve la ecuación de Poisson como el parche). Bien en zonas parejas; en zonas con degradé fuerte puede dejar escalones. |
| Pluma: editar vértices ya puestos | No hay herramienta de selección directa | Se puede deshacer el último vértice (Retroceso) o borrar el trazado. El trazado de trabajo no se guarda en el proyecto. |
| Estilos de capa en grupos, ajustes y capas recortadas | No disponible | Solo en capas de píxeles, texto y forma no recortadas. |
| Modos de fusión dentro de los estilos | Siempre normal | Sombra en multiplicar y resplandor en trama dan casi lo mismo con negro y colores claros. |
| Estilos mientras se pinta | Llegan un instante después | Se recalculan en el worker al soltar (debounce de 120 ms); en capas enormes puede tardar 1–2 s. |
| PSD de Photoshop real | Probado solo con PSD generados por ag-psd | No hay Photoshop en el equipo de desarrollo. La lectura es la de ag-psd, que es la referencia de la comunidad. |
| Abrir PSD enormes | Bloquea la interfaz mientras decodifica | ag-psd corre en el hilo principal. Plan: moverlo al worker. |
| Grabar trazos a mano en acciones | No se graban | Pinceles, retoque, selecciones dibujadas y transformaciones dependen de la posición y el documento; una acción con ellos no sería reutilizable en lotes. Se graban operaciones con parámetros. |
| Lotes en Firefox | Descarga cada archivo | Firefox no tiene selector de carpetas (File System Access); el navegador puede pedir permiso para descargas múltiples. |
| Tamaño de imagen | Remuestreo bilineal | Al achicar mucho (menos de la mitad) conviene un filtro de área; se nota algo de aliasing en detalles finos. |
| **Documentos de 16 bits** | **No incluido** (no aparece en la interfaz) | Todos los tiles son `Uint8ClampedArray` y las 30 herramientas, filtros, estilos, remuestreo y E/S asumen 0–255. Soportarlo de verdad es reescribir el motor de píxeles, no sumar una opción. Lo que ya está previsto: formato de píxel en el diseño, acumuladores float32 en el compositor (no pierden precisión) y formato de proyecto versionado. Plan: (1) `TileData = Uint8ClampedArray \| Uint16Array` con valor máximo por superficie y escrituras con recorte explícito (`Uint16Array` no recorta: da la vuelta); (2) subir tiles de 16 bits como RGBA32F (o `EXT_texture_norm16` donde exista); (3) habilitar primero pincel, relleno, capas, ajustes y exportar PNG/PSD de 16 bits, y el resto desactivado con aviso hasta portarlo; (4) LUT de ajustes de 4096 entradas. RAW y PSD de 16 bits hoy se convierten a 8 bits al abrir (se informa). |
| Quitar fondo: calidad del borde | Parcial | U²-Netp trabaja a 320×320: en fotos grandes el borde queda suave (pelo, bordes finos). Se puede retocar la máscara con el pincel. Plan: refinar con un filtro guiado a resolución completa. |
| CMYK: perfiles incluidos | Ninguno | Los perfiles comerciales no se pueden redistribuir; el usuario carga el suyo. Solo intento colorimétrico relativo con compensación de punto negro. |
| RAW: cámaras reales | Probado solo con un DNG sintético | No hay archivos RAW de cámara en el equipo de prueba. La decodificación es la de LibRaw (cubre cientos de cámaras). |
| Plugins persistentes | Se cargan por sesión | Guardar y ejecutar código al iniciar sin que el usuario lo elija cada vez es un riesgo; queda para una versión con lista de plugins confiables. |
| Instalador de Windows sin firmar | SmartScreen avisa al instalar | Firmar exige comprar un certificado. El README explica cómo continuar. |
| Escritorio en macOS y Linux | No incluido | No hay equipo Mac para probarlo. electron-builder permite sumarlos. |
| Actualización automática | No hay | Se baja la versión nueva de Releases. |
| Avisos de `npm audit` en herramientas de desarrollo | 14 (13 moderados, 1 alto) en la cadena de electron-builder | Solo corren al construir el instalador; la app publicada tiene 0. Se resuelve al actualizar electron-builder. |
| Artefacto de Claude: selección de sujeto, RAW, CMYK y lotes | No incluidos (no aparecen en los menús) | No se publican sus modelos y binarios, y cada archivo de un lote pediría confirmación. Están en la web y el escritorio. |
| Artefacto de Claude dentro de claude.ai | Sin verificar | El navegador de pruebas no tiene sesión de Claude; se probó el mismo build en local. |
