// Herramientas para que una IA maneje Pixora (vía el servidor MCP de la app de escritorio). Cada herramienta usa
// los mismos métodos que la interfaz: todo queda en el historial y se puede deshacer.
// El proceso principal (electron/mcp.cjs) valida los argumentos y lee/escribe archivos; acá solo hay edición.

import { ADJUSTMENT_LABELS, defaultAdjustment, type Adjustment, type AdjustmentType } from '../core/adjust'
import { BLEND_MODES, type BlendMode } from '../core/blend'
import { setSelection } from '../core/commands'
import { ellipsePoints, polygonMask, rectPoints } from '../core/selection'
import { FILTERS, type FilterName } from '../filters'
import { encodeImage, type ExportType } from '../io/image'
import { rasterizeText } from '../tools/text'
import { addLayer } from '../core/commands'
import { newRasterLayer } from '../core/document'
import type { Editor } from './editor'

export type ToolResult = { text?: string; image?: { data: string; mimeType: string }; bytes?: Uint8Array; json?: unknown }

const hex = (s: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim())
  if (!m) throw new Error(`Color inválido: «${s}» (usar #rrggbb).`)
  return [0, 2, 4].map(i => parseInt(m[1]!.slice(i, i + 2), 16)) as [number, number, number]
}
const toBase64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }
const wait = () => new Promise(r => setTimeout(r, 0))

/** Estado resumido del documento (lo que una IA necesita para decidir). */
export function docState(ed: Editor) {
  const d = ed.doc
  return {
    archivo: ed.fileName, ancho: d.width, alto: d.height,
    capaActiva: d.activeLayerId,
    capas: d.allLayers().map(l => ({ id: l.id, nombre: l.name, tipo: l.kind === 'raster' ? (l.text ? 'texto' : l.shape ? 'forma' : 'pixeles') : l.kind === 'group' ? 'grupo' : 'ajuste', visible: l.visible, opacidad: Math.round(l.opacity * 100), modo: l.blendMode, bloqueada: l.locked, mascara: !!l.mask })),
    haySeleccion: !!d.selection,
    historial: d.history.stack.slice(0, d.history.index).map(c => c.label),
    filtrosDisponibles: Object.fromEntries((Object.keys(FILTERS) as FilterName[]).map(k => [k, { nombre: FILTERS[k].label, parametros: FILTERS[k].defaults }])),
    ajustesDisponibles: Object.keys(ADJUSTMENT_LABELS),
    modosDeFusion: BLEND_MODES.map(b => b.id),
    acciones: ed.macros.map(m => m.name),
  }
}

/** Imagen compuesta en PNG, reducida a `max` px de lado (para que la IA «vea» el documento). */
async function snapshot(ed: Editor, max: number) {
  const r = ed.doc.bounds
  const rgba = ed.renderer!.compositor.readRegion(r)
  const k = Math.min(1, max / Math.max(r.w, r.h))
  const c = new OffscreenCanvas(r.w, r.h)
  c.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), 0, 0)
  const out = new OffscreenCanvas(Math.max(1, Math.round(r.w * k)), Math.max(1, Math.round(r.h * k)))
  out.getContext('2d')!.drawImage(c, 0, 0, out.width, out.height)
  return new Uint8Array(await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

type Args = Record<string, unknown>

/** Ejecuta una herramienta. `file` trae los bytes ya leídos por el proceso principal (abrir_imagen). */
export async function runAiTool(ed: Editor, name: string, a: Args, file?: { name: string; bytes: Uint8Array }): Promise<ToolResult> {
  const layer = (id?: unknown) => {
    const l = id ? ed.doc.layerById(String(id)) : ed.doc.activeLayer
    if (!l) throw new Error(id ? `No existe la capa «${String(id)}».` : 'No hay capa activa.')
    return l
  }
  switch (name) {
    case 'estado_documento': return { json: docState(ed) }
    case 'ver_imagen': {
      const png = await snapshot(ed, Number(a.lado_maximo ?? 1024))
      return { image: { data: toBase64(png), mimeType: 'image/png' }, text: `${ed.doc.width} × ${ed.doc.height} px` }
    }
    case 'nuevo_documento':
      ed.newDocument(Number(a.ancho), Number(a.alto), (a.fondo as 'white' | 'transparent') ?? 'white')
      return { text: `Documento nuevo de ${String(a.ancho)} × ${String(a.alto)} px.` }
    case 'abrir_imagen': {
      if (!file) throw new Error('Falta el archivo.')
      await ed.open(new File([file.bytes as Uint8Array<ArrayBuffer>], file.name))
      if (ed.rawPending) await ed.developPending({ whiteBalance: 'camera', exposure: 0, brightness: 1, highlights: 0, halfSize: false, noAutoBright: false })
      ed.clearPsdReport()
      return { text: `Abierto ${file.name}: ${ed.doc.width} × ${ed.doc.height} px, ${ed.doc.allLayers().length} capas.` }
    }
    case 'guardar_proyecto': return { bytes: new Uint8Array(await (await ed.saveProjectBlob()).arrayBuffer()), text: 'Proyecto guardado.' }
    case 'exportar': {
      const f = String(a.formato)
      if (f === 'psd') return { bytes: new Uint8Array(await (await ed.exportPsdBlob()).arrayBuffer()), text: 'PSD exportado.' }
      const type = ({ png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', webp: 'image/webp' } as Record<string, ExportType>)[f]
      if (!type) throw new Error(`Formato no soportado: ${f}.`)
      const r = ed.doc.bounds
      const blob = await encodeImage({ width: r.w, height: r.h, data: ed.renderer!.compositor.readRegion(r) }, type, Number(a.calidad ?? 90) / 100)
      return { bytes: new Uint8Array(await blob.arrayBuffer()), text: `Exportado en ${f.toUpperCase()}.` }
    }
    case 'capa_nueva': {
      const l = newRasterLayer(String(a.nombre ?? `Capa ${ed.doc.allLayers().length + 1}`))
      addLayer(ed.doc, l)
      return { text: `Capa creada: ${l.name} (${l.id}).` }
    }
    case 'capa_duplicar': ed.selectLayer(layer(a.id).id); ed.duplicateLayer(); return { text: 'Capa duplicada.' }
    case 'capa_eliminar': ed.selectLayer(layer(a.id).id); ed.deleteLayer(); return { text: 'Capa eliminada.' }
    case 'capa_seleccionar': ed.selectLayer(layer(a.id).id); return { text: `Capa activa: ${layer(a.id).name}.` }
    case 'capa_propiedades': {
      const l = layer(a.id), props: Parameters<Editor['setLayer']>[1] = {}
      if (a.opacidad !== undefined) props.opacity = Math.min(100, Math.max(0, Number(a.opacidad))) / 100
      if (a.modo !== undefined) { if (!BLEND_MODES.some(b => b.id === a.modo)) throw new Error(`Modo desconocido: ${String(a.modo)}.`); props.blendMode = a.modo as BlendMode }
      if (a.visible !== undefined) props.visible = Boolean(a.visible)
      if (a.nombre !== undefined) props.name = String(a.nombre)
      ed.setLayer(l.id, props)
      return { text: `Capa «${l.name}» actualizada.` }
    }
    case 'seleccionar': {
      const d = ed.doc, t = String(a.tipo)
      if (t === 'todo') ed.selectAll()
      else if (t === 'nada') ed.deselect()
      else if (t === 'invertir') ed.invertSelection()
      else if (t === 'sujeto') await ed.selectSubject()
      else if (t === 'rectangulo' || t === 'elipse') {
        const x = Number(a.x), y = Number(a.y), w = Number(a.ancho), h = Number(a.alto)
        const pts = t === 'elipse' ? ellipsePoints(x, y, x + w, y + h) : rectPoints(x, y, x + w, y + h)
        setSelection(d, polygonMask(pts, d.bounds, true), t === 'elipse' ? 'Marco elíptico' : 'Marco rectangular')
      } else throw new Error(`Tipo de selección desconocido: ${t}.`)
      return { text: d.selection ? 'Selección hecha.' : 'Sin selección.' }
    }
    case 'rellenar': { const fg = ed.fg; ed.fg = hex(String(a.color)); ed.fill('fg'); ed.fg = fg; return { text: 'Relleno aplicado.' } }
    case 'aplicar_filtro': {
      const f = String(a.filtro) as FilterName
      if (!(f in FILTERS)) throw new Error(`Filtro desconocido: ${f}. Disponibles: ${Object.keys(FILTERS).join(', ')}.`)
      await ed.previewFilter(f, { ...FILTERS[f].defaults, ...(a.parametros as object | undefined) })
      ed.commitFilter(FILTERS[f].label)
      return { text: `Filtro aplicado: ${FILTERS[f].label}.` }
    }
    case 'capa_ajuste': {
      const t = String(a.tipo) as AdjustmentType
      if (!(t in ADJUSTMENT_LABELS)) throw new Error(`Ajuste desconocido: ${t}.`)
      ed.newAdjustment(t)
      const l = ed.doc.activeLayer
      if (a.parametros && l?.kind === 'adjustment') ed.setAdjustment(l.id, { ...defaultAdjustment(t), ...(a.parametros as object), type: t } as Adjustment)
      return { text: `Capa de ajuste creada: ${ADJUSTMENT_LABELS[t]}.` }
    }
    case 'quitar_fondo': await ed.removeBackground(); return { text: 'Fondo quitado (máscara de capa).' }
    case 'tamano_imagen': {
      const w = Number(a.ancho), h = a.alto ? Number(a.alto) : Math.max(1, Math.round((w * ed.doc.height) / ed.doc.width))
      await ed.imageSize(w, h, !a.alto)
      return { text: `Tamaño: ${w} × ${h} px.` }
    }
    case 'recortar': {
      const { changeCanvas } = await import('../core/canvas')
      changeCanvas(ed.doc, 'Recortar', Number(a.ancho), Number(a.alto), -Number(a.x), -Number(a.y), true)
      return { text: `Recortado a ${String(a.ancho)} × ${String(a.alto)} px.` }
    }
    case 'texto': {
      const spec = { text: String(a.texto), x: Number(a.x), y: Number(a.y), font: String(a.fuente ?? 'sans-serif'), size: Number(a.tamano ?? 48), bold: Boolean(a.negrita), italic: false, align: 'left' as const, color: hex(String(a.color ?? '#000000')) }
      const l = newRasterLayer(spec.text.slice(0, 30), rasterizeText(spec))
      l.text = spec
      addLayer(ed.doc, l, undefined, 'Texto')
      return { text: 'Texto agregado.' }
    }
    case 'deshacer': { const n = Number(a.pasos ?? 1); for (let i = 0; i < n; i++) ed.undo(); return { text: `Deshechos ${n} pasos.` } }
    case 'rehacer': { const n = Number(a.pasos ?? 1); for (let i = 0; i < n; i++) ed.redo(); return { text: `Rehechos ${n} pasos.` } }
    case 'ejecutar_accion': {
      const m = ed.macros.find(x => x.name === a.nombre)
      if (!m) throw new Error(`No existe la acción «${String(a.nombre)}».`)
      await ed.play(m.id)
      return { text: `Acción «${m.name}» aplicada.` }
    }
  }
  await wait()
  throw new Error(`Herramienta desconocida: ${name}.`)
}
