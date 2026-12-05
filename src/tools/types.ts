import type { PigmentoDocument } from '../core/document'
import type { BrushOptions, RGB } from '../core/paint'
import type { FilterWorker } from '../app/filter-worker'
import type { Viewport } from '../render/viewport'

export interface ToolPointer {
  /** Coordenadas del documento (con decimales). */
  x: number
  y: number
  /** Coordenadas de pantalla en píxeles de dispositivo. */
  sx: number
  sy: number
  /** 0..1. El mouse siempre da 1; un lápiz da su presión real. */
  pressure: number
  shift: boolean
  alt: boolean
  ctrl: boolean
  /** true mientras hay un botón apretado (pointerMove también se llama al pasar por encima). */
  pressed: boolean
}

export type OptionValue = number | boolean | string

export type ToolOption =
  | { key: string; label: string; type: 'range'; min: number; max: number; step?: number; unit?: string; /** Se muestra en el panel Pincel, no en la barra. */ panel?: boolean }
  | { key: string; label: string; type: 'checkbox' }
  | { key: string; label: string; type: 'select'; choices: { value: string; label: string }[] }
  | { key: string; label: string; type: 'action'; run: (ctx: ToolContext) => void; enabled?: (ctx: ToolContext) => boolean }

export interface ToolContext {
  doc: PigmentoDocument
  view: Viewport
  fg: RGB
  bg: RGB
  setFg(c: RGB): void
  setBg(c: RGB): void
  /** Opciones de esta herramienta. */
  options: Record<string, OptionValue>
  /** Pide redibujar el lienzo (tras mover la vista). */
  requestRender(): void
  /** Pide redibujar la capa de overlay (llama a drawOverlay). */
  requestOverlay(): void
  /** Color compuesto (RGBA 0..255) en un píxel del documento. */
  readComposite(x: number, y: number): number[]
  /** Compuesto de todo el documento (RGBA), para muestrear todas las capas. */
  readCompositeAll(): Uint8ClampedArray
  /** Mensaje para la barra de estado. */
  status(msg: string): void
  /** Elemento que contiene el lienzo (controles flotantes, como el editor de texto). */
  host: HTMLElement | null
  /** Cálculos pesados (deformar, filtrar) fuera del hilo principal. */
  worker: FilterWorker
  /** Píxeles de dispositivo por píxel CSS del lienzo. */
  dpr: number
  /** Ajusta un desplazamiento para que un borde del rectángulo caiga en una guía o borde. */
  snapDelta(r: { x: number; y: number; w: number; h: number }, dx: number, dy: number): [number, number]
  /** Opciones actuales del pincel (para contornear trazados). */
  brushOptions(): BrushOptions
}

export interface Tool {
  id: string
  label: string
  /** Tecla (minúscula). Si varias herramientas comparten tecla, Mayús+tecla rota entre ellas. */
  shortcut: string
  /** Nombre del ícono en ui/icons.tsx. */
  icon: string
  cursor: string
  options: ToolOption[]
  defaults: Record<string, OptionValue>
  pointerDown(e: ToolPointer, ctx: ToolContext): void
  pointerMove(e: ToolPointer, ctx: ToolContext): void
  pointerUp(e: ToolPointer, ctx: ToolContext): void
  /** Escape o cambio de herramienta: descarta lo que esté en curso sin dejar historial. */
  cancel(ctx: ToolContext): void
  /** Teclas propias (Enter en recortar, flechas en mover). Devuelve true si la consumió. */
  key?(e: KeyboardEvent, ctx: ToolContext): boolean
  drawOverlay?(g: CanvasRenderingContext2D, ctx: ToolContext): void
  /** El puntero se ajusta a guías y bordes (ajuste magnético). */
  snaps?: boolean
}

/** Opciones comunes de las herramientas de selección. */
export const SELECTION_MODE_OPTION: ToolOption = {
  key: 'mode', label: 'Modo', type: 'select',
  choices: [
    { value: 'replace', label: 'Nueva' }, { value: 'add', label: 'Añadir' },
    { value: 'subtract', label: 'Restar' }, { value: 'intersect', label: 'Intersecar' },
  ],
}

/** Mayús = añadir, Alt = restar, ambos = intersecar; si no, el modo elegido en las opciones. */
export function selectionMode(e: ToolPointer, ctx: ToolContext) {
  if (e.shift && e.alt) return 'intersect'
  if (e.shift) return 'add'
  if (e.alt) return 'subtract'
  return ctx.options.mode as 'replace' | 'add' | 'subtract' | 'intersect'
}

/** Lo que editan las herramientas de píxeles (píxeles de la capa o su máscara); si no se puede, avisa. */
export function editTarget(ctx: ToolContext) {
  const l = ctx.doc.activeLayer
  if (!l) { ctx.status('No hay una capa activa.'); return undefined }
  if (l.locked) { ctx.status('La capa está bloqueada.'); return undefined }
  if (!l.visible) { ctx.status('La capa está oculta.'); return undefined }
  const t = ctx.doc.editSurface()
  if (!t) { ctx.status(l.kind === 'group' ? 'Es un grupo: agregale una máscara para pintarlo.' : 'No se puede pintar en esta capa.'); return undefined }
  if (l.kind === 'raster' && l.text && !t.isMask) { ctx.status('Es una capa de texto: editala con la herramienta Texto o rasterizala.'); return undefined }
  if (l.kind === 'raster' && l.shape && !t.isMask) { ctx.status('Es una capa de forma: cambiá su estilo en Propiedades o rasterizala.'); return undefined }
  return t
}

/** Dibuja un trazo de hormigas (blanco y negro) en el overlay. */
export function antsPath(g: CanvasRenderingContext2D, path: () => void) {
  g.lineWidth = 1
  g.setLineDash([4, 4])
  g.strokeStyle = '#000'
  g.beginPath(); path(); g.stroke()
  g.lineDashOffset = 4
  g.strokeStyle = '#fff'
  g.beginPath(); path(); g.stroke()
  g.setLineDash([])
  g.lineDashOffset = 0
}
