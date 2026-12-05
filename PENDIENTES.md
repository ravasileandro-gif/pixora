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
