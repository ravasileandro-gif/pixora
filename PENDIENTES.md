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
