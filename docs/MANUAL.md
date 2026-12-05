# Manual de Pigmento

Todo lo que modifica el documento se puede deshacer (Ctrl+Z) y aparece en el panel **Historial**. Las herramientas
que solo cambian la vista (Mano, Zoom) o el color elegido (Cuentagotas) no dejan pasos de historial.

**Atajos generales:** espacio = Mano temporal · X intercambia colores · D colores por defecto · [ y ] tamaño del
pincel · Esc cancela la operación en curso · Enter confirma (recortar, transformar, lazo poligonal, pluma) ·
Supr borra lo seleccionado · Alt+Retroceso rellena con el frontal · Ctrl+Retroceso con el de fondo ·
Ctrl+A / Ctrl+D seleccionar todo / deseleccionar · Ctrl+0 ajustar a la pantalla · Ctrl+1 tamaño real ·
Ctrl+rueda zoom · rueda desplaza.

Mayús+letra cambia entre herramientas que comparten letra (por ejemplo B: Pincel ↔ Lápiz).

## Herramientas

| Herramienta | Tecla | Uso | Opciones |
|---|---|---|---|
| **Mover** | V | Arrastrar mueve la capa activa (con su máscara; en un grupo, todo su contenido). Con selección, mueve solo lo seleccionado. Flechas: 1 px (Mayús: 10 px). Arrastrar una guía la mueve; soltarla en la regla la borra. Se ajusta a guías y bordes (Ctrl lo anula). | — |
| **Transformación libre** | Ctrl+T | Manijas: esquinas escalan (Mayús = proporción), bordes escalan en un eje, adentro mueve, afuera rota (Mayús = de a 15°). Ctrl+esquina distorsiona, Ctrl+borde sesga. Enter aplica, Esc cancela. Con selección, transforma solo eso. | Modo: escalar/rotar, sesgar, distorsionar, perspectiva |
| **Marco rectangular / elíptico** | M | Arrastrar define la selección; Mayús al empezar suma, Alt resta, ambos intersecan; Mayús durante el arrastre la hace cuadrada/circular. Un clic sin arrastrar deselecciona. | Modo, suavizar (elíptico) |
| **Lazo** | L | Dibujar a mano alzada; se cierra al soltar. | Modo, suavizar |
| **Lazo poligonal** | Mayús+L | Clic agrega vértices; clic en el primero, doble clic o Enter cierra; Retroceso quita el último. | Modo, suavizar |
| **Selección rápida** | W | «Pintar» sobre la zona: la selección crece hacia los colores parecidos. Alt resta. | Tamaño, tolerancia, todas las capas |
| **Varita mágica** | Mayús+W | Clic selecciona los píxeles de color parecido. | Modo, tolerancia, contiguo, todas las capas |
| **Recortar** | C | Arrastrar define el área (puede salir del lienzo y lo agranda). Enter aplica, Esc cancela. Mueve también textos, formas, selección y guías. | Eliminar píxeles recortados, Aplicar |
| **Cuentagotas** | I | Clic toma el color frontal; Alt+clic, el de fondo. | Muestra: todas las capas / capa actual |
| **Pincel corrector** | J | Alt+clic define el origen; al pintar trae la textura del origen con el tono del destino. | Tamaño, dureza, intensidad, alineado, muestra |
| **Parche** | Mayús+J | Seleccioná la zona a reparar; con el Parche arrastrá desde adentro hasta una zona limpia. | — |
| **Pincel** | B | Pinta con el color frontal. Con lápiz gráfico, la presión cambia tamaño y/o opacidad. | Tamaño, dureza, opacidad, flujo, presión; dinámicas en el panel **Pincel** (espaciado, variación de tamaño y opacidad, dispersión, redondez, ángulo) |
| **Lápiz** | Mayús+B | Como el pincel pero sin antialias (pixel art). | Tamaño, opacidad, flujo, presión |
| **Tampón de clonar** | S | Alt+clic define el origen; al pintar copia desde ahí. | Tamaño, dureza, intensidad, alineado, muestra |
| **Borrador** | E | Borra a transparente. Sobre una máscara pinta con el color de fondo. | Como el pincel |
| **Degradado** | G | Arrastrar de inicio a fin (Mayús: múltiplos de 45°). Respeta la selección. | Lineal/radial, frontal→fondo o →transparente, invertir, opacidad |
| **Bote de pintura** | Mayús+G | Clic rellena la zona de color parecido. | Tolerancia, opacidad, contiguo, todas las capas |
| **Desenfocar / Enfocar / Dedo** | R | Pintar suaviza, da nitidez o arrastra el color. Repasar acumula el efecto. | Tamaño, dureza, intensidad |
| **Sobreexponer / Subexponer / Esponja** | O | Pintar aclara, oscurece, o satura/desatura. | Tamaño, dureza, intensidad, rango (sombras/medios/iluminaciones), modo de la esponja |
| **Pluma** | P | Clic agrega vértices rectos; clic y arrastrar crea curvas. Clic en el primero cierra; Enter termina el subtrazado; Retroceso quita el último. | Hacer selección, rellenar, contornear con el pincel, crear forma, borrar trazado |
| **Texto** | T | Clic crea un texto (o edita la capa de texto activa si se clica encima). Ctrl+Enter o clic afuera confirma; Esc cancela. | Fuente, tamaño, negrita, cursiva, alineación (color: el frontal) |
| **Rectángulo / Elipse** | U | Arrastrar crea una capa de forma vectorial (Mayús: cuadrado/círculo). El color y el trazo se cambian después en **Propiedades**. | Trazo con el color de fondo, grosor |
| **Mano** | H (o espacio) | Arrastrar desplaza la vista. | — |
| **Zoom** | Z | Clic acerca, Alt+clic aleja. | — |

Las capas de **texto** y de **forma** se editan como tales; para pintarles encima, **Capa › Rasterizar**.

## Capas

- Panel **Capas**: ojo (visible), candado (bloqueada), doble clic en el nombre para renombrar, arrastrar para
  reordenar o meter adentro de un grupo. Botones: subir/bajar, máscara, grupo, nueva, duplicar, eliminar.
- **Modo de fusión** (27 modos) y **opacidad** arriba del panel.
- **Grupos** (Ctrl+G / Ctrl+Mayús+G): «paso a través» funde los hijos con lo de abajo; desmarcado, el grupo se
  compone aparte con su modo.
- **Máscara de capa**: Capa › Máscara (mostrar todo, ocultar todo, desde la selección). Clic en la miniatura de
  máscara para pintarla (blanco muestra, negro oculta); Mayús+clic la desactiva. Aplicar o eliminar desde el menú.
- **Máscara de recorte** (Ctrl+Alt+G): la capa solo se ve donde hay píxeles en la capa de abajo.
- **Capas de ajuste** (Capa › Ajuste): brillo/contraste, niveles, curvas, tono/saturación, equilibrio de color;
  se editan en **Propiedades** (en curvas: clic agrega un punto, arrastrar lo mueve, doble clic lo quita).
- **Estilo de capa** (Capa › Estilo de capa…): sombra paralela, resplandor exterior y trazo, en vivo.
- **Quitar fondo** (Capa › Quitar fondo): crea una máscara con el sujeto detectado por un modelo que corre en el
  navegador.

## Menús

- **Archivo**: nuevo, abrir (imágenes, PSD, RAW, `.pigmento`), importar como capa, guardar proyecto, exportar
  imagen, exportar PSD (con informe de compatibilidad), exportar CMYK (TIFF), procesar por lotes.
- **Edición**: deshacer/rehacer, rellenar, borrar, transformación libre.
- **Imagen**: tamaño de imagen (bilineal; textos y formas se escalan sin perder calidad), tamaño de lienzo (con
  ancla), acoplar imagen.
- **Selección**: todo, deseleccionar, invertir, **sujeto** (modelo en el navegador), expandir, contraer, calar.
- **Filtro**: desenfoque gaussiano y de movimiento, enfocar (máscara de enfoque), añadir ruido, pixelar; con vista
  previa en vivo y respetando la selección.
- **Vista**: zoom, reglas (Ctrl+R), guías (Ctrl+;), ajuste magnético (Ctrl+Mayús+;), nueva guía, borrar guías,
  **perfil CMYK** y **prueba de color CMYK**.
- **Ventana**: mostrar u ocultar paneles, restablecer la disposición.
- **Plugins**: cargar un plugin (ver PLUGINS.md) y lo que agreguen los plugins cargados.

## RAW

Al abrir un RAW aparece el diálogo de **revelado**: balance de blancos (cámara o automático), exposición en pasos,
brillo, altas luces, brillo automático y media resolución, con vista previa. **Abrir** lo convierte en documento.

## CMYK

Cargá tu perfil con **Vista › Perfil CMYK…** (`.icc`/`.icm` de CMYK, por ejemplo el de tu imprenta). Con
**Prueba de color** ves en pantalla cómo quedará impreso; **Archivo › Exportar CMYK (TIFF)** genera un TIFF
CMYK con el perfil embebido.

## Acciones y lotes

En el panel **Acciones** (Ventana › Mostrar/ocultar Acciones) escribí un nombre y tocá **Grabar**; hacé las
operaciones (rellenar, filtros, ajustes, tamaño de imagen, etc.) y **Detener**. **Reproducir** la aplica al
documento abierto. **Archivo › Procesar por lotes** la aplica a muchas imágenes y las exporta. Las acciones se
exportan e importan como JSON. Los trazos a mano no se graban.

## Guardado

- **Proyecto `.pigmento`**: guarda todo para seguir después.
- **Autoguardado**: automático, en el almacenamiento del navegador; al volver se ofrece recuperar.
