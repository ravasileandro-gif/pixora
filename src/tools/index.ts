import { brushTool, eraserTool, pencilTool } from './brush'
import { cropTool } from './crop'
import { gradientTool } from './gradient'
import { moveTool } from './move'
import { ellipseShapeTool, penTool, rectangleTool } from './pen'
import { blurTool, burnTool, cloneTool, dodgeTool, healTool, patchTool, sharpenTool, smudgeTool, spongeTool } from './retouch'
import { magicWandTool, polygonLassoTool, quickSelectionTool } from './selection-more'
import { lassoTool, marqueeEllipseTool, marqueeRectTool } from './selection-tools'
import { bucketTool, eyedropperTool, handTool, zoomTool } from './simple-tools'
import { textTool } from './text'
import { transformTool } from './transform'
import type { Tool } from './types'

/** Orden de la barra de herramientas. Agregar una herramienta = sumarla acá. */
export const TOOLS: Tool[] = [
  moveTool, transformTool, marqueeRectTool, marqueeEllipseTool, lassoTool, polygonLassoTool, quickSelectionTool, magicWandTool,
  cropTool, eyedropperTool, healTool, patchTool, brushTool, pencilTool, cloneTool, eraserTool, gradientTool, bucketTool,
  blurTool, sharpenTool, smudgeTool, dodgeTool, burnTool, spongeTool, penTool, textTool, rectangleTool, ellipseShapeTool, handTool, zoomTool,
]
