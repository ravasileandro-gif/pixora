import { newRasterLayer, PigmentoDocument } from '../core/document'
import { TileRecorder } from '../core/surface'

export interface RGBAImage { width: number; height: number; data: Uint8ClampedArray }

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const MAX_IMAGE_SIDE = 30000

/** Decodifica PNG/JPG/WebP con el decodificador del navegador. */
export async function decodeImage(file: Blob): Promise<RGBAImage> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'default' })
  } catch {
    throw new Error('No se pudo leer la imagen (formato no soportado o archivo dañado).')
  }
  if (bmp.width > MAX_IMAGE_SIDE || bmp.height > MAX_IMAGE_SIDE) throw new Error(`La imagen supera ${MAX_IMAGE_SIDE} px de lado.`)
  const c = new OffscreenCanvas(bmp.width, bmp.height)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bmp, 0, 0)
  const data = g.getImageData(0, 0, bmp.width, bmp.height).data
  bmp.close()
  return { width: c.width, height: c.height, data }
}

/** Documento nuevo con la imagen como única capa. */
export function docFromImage(img: RGBAImage, name: string): PigmentoDocument {
  const doc = new PigmentoDocument(img.width, img.height)
  const layer = newRasterLayer(name)
  layer.pixels.writeRect({ x: 0, y: 0, w: img.width, h: img.height }, img.data, new TileRecorder())
  doc.layers.push(layer)
  doc.activeLayerId = layer.id
  return doc
}

export type ExportType = 'image/png' | 'image/jpeg' | 'image/webp'

/** Codifica RGBA. JPEG no tiene alfa: se compone sobre blanco. */
export async function encodeImage(img: RGBAImage, type: ExportType, quality = 0.92): Promise<Blob> {
  let data = img.data
  if (type === 'image/jpeg') {
    data = new Uint8ClampedArray(img.data)
    for (let p = 0; p < data.length; p += 4) {
      const a = data[p + 3]! / 255
      for (let c = 0; c < 3; c++) data[p + c] = data[p + c]! * a + 255 * (1 - a)
      data[p + 3] = 255
    }
  }
  const c = new OffscreenCanvas(img.width, img.height)
  c.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0)
  return c.convertToBlob({ type, quality })
}
