// Plugin de ejemplo para Pigmento: agrega el filtro «Invertir colores» y un comando que cuenta las capas.
// Cargarlo con Plugins › Cargar plugin… y elegir este archivo. Ver PLUGINS.md.
export default {
  id: 'invertir-colores',
  name: 'Invertir colores',
  version: '1.0.0',
  activate(api) {
    api.registerFilter({
      id: 'invertir',
      label: 'Invertir colores',
      run(img) {
        const out = new Uint8ClampedArray(img.data)
        const step = img.c
        for (let i = 0; i < out.length; i += step) {
          // RGB se invierte; el alfa (canal 4) queda igual. En máscaras (1 canal) se invierte el gris.
          for (let c = 0; c < Math.min(3, step); c++) out[i + c] = 255 - out[i + c]
        }
        return { ...img, data: out }
      },
    })
    api.addMenuItem({
      label: 'Contar capas',
      run() {
        const info = api.getDocumentInfo()
        api.status(`El documento tiene ${info.layers.length} capas (${info.width} × ${info.height} px).`)
      },
    })
  },
}
