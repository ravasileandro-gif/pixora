import { brushTool, eraserTool, pencilTool } from './brush'
import { cropTool } from './crop'
import { moveTool } from './move'
import { lassoTool, marqueeEllipseTool, marqueeRectTool } from './selection-tools'
import { bucketTool, eyedropperTool, handTool, zoomTool } from './simple-tools'
import type { Tool } from './types'

/** Orden de la barra de herramientas. Agregar una herramienta = sumarla acá. */
export const TOOLS: Tool[] = [
  moveTool, marqueeRectTool, marqueeEllipseTool, lassoTool, cropTool,
  eyedropperTool, brushTool, pencilTool, eraserTool, bucketTool, handTool, zoomTool,
]
