// API de plugins. Un plugin es un módulo ES con `export default { id, name, version, activate(api) }`.
// Corre con los mismos permisos que la app (no hay sandbox): solo se cargan plugins que el usuario elige.
// Documentación: PLUGINS.md. Ejemplo: plugins/invertir-colores.js.

import { commitPixels } from '../core/commands'
import { TileRecorder } from '../core/surface'
import type { Img } from '../filters'
import type { Tool } from '../tools/types'
import type { Editor } from './editor'

export const PLUGIN_API_VERSION = 1

export interface PluginFilter {
  id: string
  label: string
  /** Función pura: recibe el rectángulo afectado (RGBA o 1 canal) y devuelve uno del mismo tamaño. */
  run(img: Img): Img | Promise<Img>
}

export interface PluginMenuItem { label: string; run(): void | Promise<void> }

export interface PigmentoAPI {
  readonly version: number
  /** Agrega una herramienta a la barra (misma interfaz que las propias: src/tools/types.ts). */
  registerTool(tool: Tool): void
  /** Agrega un filtro al menú Plugins; se aplica con selección y deshacer como los propios. */
  registerFilter(f: PluginFilter): void
  /** Agrega un comando al menú Plugins. */
  addMenuItem(item: PluginMenuItem): void
  /** Lectura: tamaño del documento y capa activa. */
  getDocumentInfo(): { width: number; height: number; layers: { id: string; name: string; kind: string }[]; activeLayerId: string | null }
  /** Píxeles (RGBA) de la capa activa en un rectángulo del documento. */
  readActiveLayer(rect?: { x: number; y: number; w: number; h: number }): Img
  /** Escribe píxeles en la capa activa como un paso de historial (con nombre). */
  writeActiveLayer(img: Img, at: { x: number; y: number }, label: string): void
  /** Mensaje en la barra de estado. */
  status(msg: string): void
  /** Aviso cuando cambia el documento. Devuelve la función para dejar de escuchar. */
  onChange(fn: () => void): () => void
}

export interface PigmentoPlugin {
  id: string
  name: string
  version: string
  activate(api: PigmentoAPI): void | Promise<void>
}

export interface LoadedPlugin { id: string; name: string; version: string; filters: PluginFilter[]; menu: PluginMenuItem[] }

export function makeApi(ed: Editor, loaded: LoadedPlugin): PigmentoAPI {
  return {
    version: PLUGIN_API_VERSION,
    registerTool(tool) {
      if (ed.tools.some(t => t.id === tool.id)) throw new Error(`Ya existe una herramienta «${tool.id}».`)
      ed.tools.push(tool)
      ed.options[tool.id] = { ...tool.defaults }
      ed.bump()
    },
    registerFilter(f) { loaded.filters.push(f); ed.bump() },
    addMenuItem(item) { loaded.menu.push(item); ed.bump() },
    getDocumentInfo() {
      const d = ed.doc
      return { width: d.width, height: d.height, layers: d.allLayers().map(l => ({ id: l.id, name: l.name, kind: l.kind })), activeLayerId: d.activeLayerId }
    },
    readActiveLayer(rect) {
      const t = ed.doc.editSurface()
      if (!t) throw new Error('No hay una capa de píxeles activa.')
      const r = rect ?? ed.doc.bounds
      return { w: r.w, h: r.h, c: t.surface.channels, data: t.surface.readRect(r) }
    },
    writeActiveLayer(img, at, label) {
      const t = ed.doc.editSurface()
      if (!t || t.layer.locked) throw new Error('No se puede escribir en la capa activa.')
      if (img.c !== t.surface.channels || img.data.length !== img.w * img.h * img.c) throw new Error('Imagen de tamaño o canales incorrectos.')
      const rec = new TileRecorder()
      t.surface.writeRect({ x: at.x, y: at.y, w: img.w, h: img.h }, img.data, rec, false)
      ed.doc.emit({ tiles: [...(rec.entries.get(t.surface)?.keys() ?? [])] })
      commitPixels(ed.doc, label, rec)
    },
    status: m => ed.status(m),
    onChange(fn) { return ed.doc.subscribe(() => fn()) },
  }
}

/** Valida la forma del módulo de un plugin. */
export function checkPlugin(p: unknown): PigmentoPlugin {
  const o = p as Record<string, unknown>
  if (!o || typeof o.id !== 'string' || !/^[a-z0-9-]{1,50}$/.test(o.id) || typeof o.name !== 'string' || typeof o.version !== 'string' || typeof o.activate !== 'function')
    throw new Error('El archivo no es un plugin de Pigmento (falta id, name, version o activate).')
  return o as unknown as PigmentoPlugin
}
