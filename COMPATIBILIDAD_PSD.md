# Compatibilidad PSD

Pigmento lee y escribe PSD con [ag-psd](https://github.com/agamnentzar/ag-psd) (MIT). Esta tabla dice qué se
conserva, qué se rasteriza y qué se pierde. **Nada se pierde en silencio**: al abrir o exportar un PSD aparece un
informe con cada capa afectada (Archivo › Abrir… / Archivo › Exportar PSD).

## Al abrir un PSD

| Elemento | Resultado | Detalle |
|---|---|---|
| Capas de píxeles | ✅ Se conserva | Posición, píxeles en 8 bits. |
| Grupos | ✅ Se conserva | Paso a través o con modo propio; abierto/cerrado. |
| Modos de fusión | ✅ Se conservan los 27 de Pigmento | `linear height`, `height`, `subtraction` (de otros programas) quedan en Normal y se informan. |
| Opacidad | ✅ Se conserva | Photoshop la guarda en un byte (0–255): ±1 nivel. |
| Opacidad de relleno (*fill*) | ❌ Se pierde | Se informa. |
| Visibilidad, máscara de recorte | ✅ Se conserva | |
| Máscara de capa | ✅ Se conserva | Con su color por defecto y activada/desactivada. El calado de la máscara se pierde (se informa). |
| Máscara vectorial | 🟡 Se rasteriza | En capas de forma queda la imagen; en grupos se pierde (se informa). |
| Capas de ajuste | ✅ Brillo/contraste, niveles (por canal), curvas (por canal), tono/saturación (general), equilibrio de color | Tono/saturación por rango de colores o «colorear»: se pierde (se informa). Otros ajustes (exposición, mapa de degradado, corrección selectiva, filtro de fotografía, etc.): se omite la capa y se informa. |
| Estilos de capa | ✅ Sombra paralela (la primera), resplandor exterior, trazo de color (el primero) | Se componen en modo normal (multiplicar/trama habituales dan casi igual; otros modos se informan). Biselado, sombra interior, superposiciones, satinado, resplandor interior: se pierden (se informa). |
| Capas de texto | 🟡 Se rasteriza | Queda la imagen que guardó Photoshop; el texto deja de ser editable (se informa). |
| Objetos inteligentes | 🟡 Se rasteriza | Queda la imagen (se informa). |
| Capas de forma | 🟡 Se rasteriza | Queda la imagen (se informa). |
| 16 y 32 bits por canal | 🟡 Se convierte a 8 bits | Se informa. |
| CMYK, Lab, escala de grises, indexado, duotono | 🟡 Se convierte a RGB | Conversión de ag-psd, sin perfiles de color (se informa). |
| Canales alfa guardados, trazados del documento | ❌ Se pierden | Se informa. |
| Guías, cuadrícula, cortes, anotaciones, capas de vídeo/3D | ❌ Se pierden | No se leen. |

## Al exportar a PSD

| Elemento | Resultado | Detalle |
|---|---|---|
| Capas de píxeles, grupos, modos, opacidad, visibilidad, recorte | ✅ Se conserva | Recortadas al contenido. |
| Máscaras de capa | ✅ Se conserva | |
| Capas de ajuste | ✅ Se conserva | Los 5 tipos, como capas de ajuste nativas. |
| Estilos de capa | ✅ Se conserva | Sombra, resplandor y trazo como efectos nativos (modo normal). |
| Capas de texto | 🟡 Se rasteriza | Photoshop recibe la imagen, no el texto editable (se informa). |
| Capas de forma | 🟡 Se rasteriza | Se informa. |
| Imagen compuesta | ✅ Se incluye | Para miniaturas y visores que no leen capas. |
| Selección | ❌ No se guarda | Usar el formato propio `.pigmento` para conservarla. |

## Diferencias de cálculo conocidas

- **Brillo/contraste**: fórmula propia (desplazamiento + escala alrededor del gris medio). El modo «moderno» de
  Photoshop no está documentado; con valores moderados el resultado es parecido, no idéntico.
- **Tono/saturación y equilibrio de color**: fórmulas propias documentadas en `src/core/adjust.ts`; parecidas a
  Photoshop, no idénticas.
- **Estilos**: el tamaño se aproxima con un desenfoque gaussiano de sigma = tamaño/2; la «extensión» con una
  dilatación previa. Photoshop usa otro núcleo: bordes de sombras y resplandores pueden diferir levemente.
- **Niveles y curvas**: se aplican como LUT de 8 bits, igual que Photoshop en documentos de 8 bits.

Verificado con `src/io/psd.test.ts` (ida y vuelta) y el e2e `PSD: exportar y volver a abrir…`. No se probó contra
archivos generados por Photoshop real (no está disponible en el equipo de desarrollo): ver PENDIENTES.md.
