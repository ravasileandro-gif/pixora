# API de plugins de Pigmento (v1)

Un plugin es un **módulo JavaScript (ES)** que se carga desde **Plugins › Cargar plugin…**. Corre en la misma
página que Pigmento, **con los mismos permisos** (no hay sandbox): puede leer y cambiar tus documentos. Cargá solo
plugins de fuentes en las que confíes. Los plugins se cargan por sesión (hay que volver a cargarlos al abrir la app).

## Forma del módulo

```js
export default {
  id: 'mi-plugin',        // minúsculas, números y guiones (1–50)
  name: 'Mi plugin',      // nombre visible
  version: '1.0.0',
  activate(api) {         // se llama una vez al cargarlo (puede ser async)
    // registrar filtros, comandos o herramientas
  },
}
```

## `api` (PigmentoAPI)

| Miembro | Qué hace |
|---|---|
| `version` | Versión de la API (`1`). |
| `registerFilter({ id, label, run(img) })` | Agrega un filtro al menú **Plugins**. `run` recibe `{ w, h, c, data }` (RGBA no premultiplicado en `Uint8ClampedArray`, o 1 canal si se edita una máscara) y devuelve una imagen del **mismo tamaño y canales** (puede ser `async`). Pigmento lo aplica a la selección (o a toda la capa), mezcla el borde de la selección y lo registra en el historial (se deshace con Ctrl+Z). |
| `addMenuItem({ label, run() })` | Agrega un comando al menú **Plugins**. |
| `registerTool(tool)` | Agrega una herramienta a la barra. Usa la misma interfaz que las herramientas propias (`src/tools/types.ts`: `pointerDown/Move/Up`, `cancel`, `options`, `drawOverlay`…). |
| `getDocumentInfo()` | `{ width, height, layers: [{ id, name, kind }], activeLayerId }`. |
| `readActiveLayer(rect?)` | Píxeles de lo que se edita (capa activa o su máscara) en un rectángulo del documento. |
| `writeActiveLayer(img, { x, y }, label)` | Escribe píxeles en la capa activa como **un paso de historial** con ese nombre. |
| `status(msg)` | Mensaje en la barra de estado. |
| `onChange(fn)` | Aviso cuando cambia el documento; devuelve la función para dejar de escuchar. |

Errores: si `run` o `activate` lanzan una excepción, Pigmento la muestra en la barra de estado y no cambia nada.

## Ejemplo

`plugins/invertir-colores.js` agrega el filtro **Invertir colores** y el comando **Contar capas**:

```js
export default {
  id: 'invertir-colores', name: 'Invertir colores', version: '1.0.0',
  activate(api) {
    api.registerFilter({
      id: 'invertir', label: 'Invertir colores',
      run(img) {
        const out = new Uint8ClampedArray(img.data)
        for (let i = 0; i < out.length; i += img.c) for (let c = 0; c < Math.min(3, img.c); c++) out[i + c] = 255 - out[i + c]
        return { ...img, data: out }
      },
    })
    api.addMenuItem({ label: 'Contar capas', run() { api.status(`${api.getDocumentInfo().layers.length} capas`) } })
  },
}
```

## Compatibilidad

- La versión de la API sube solo con cambios incompatibles; los plugins pueden comprobar `api.version`.
- Los documentos son de 8 bits por canal.
- Prueba automática: `e2e/fase5.spec.ts` (carga el ejemplo, aplica el filtro, deshace, usa el comando y rechaza un
  archivo que no es un plugin).
