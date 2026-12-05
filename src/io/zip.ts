// ZIP mínimo de un archivo. Lo usa el artefacto de Claude: su guardado solo acepta ciertas extensiones (.zip sí,
// .pixora no), así que el proyecto viaja dentro de un .zip. Escribe sin comprimir (el .pixora ya está comprimido)
// y lee entradas guardadas o con deflate, por si el usuario lo vuelve a comprimir con otra herramienta.

const T = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (b: Uint8Array) => {
  let c = ~0
  for (const x of b) c = T[(c ^ x) & 255]! ^ (c >>> 8)
  return ~c >>> 0
}

/** Un .zip con una sola entrada sin comprimir. */
export function zipOne(name: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const n = new TextEncoder().encode(name)
  const crc = crc32(data)
  const out = new Uint8Array(30 + n.length + data.length + 46 + n.length + 22)
  const v = new DataView(out.buffer)
  const common = (o: number) => { // versión, flags (UTF-8), método 0, hora 0, fecha 1980-01-01, crc, tamaños, largo del nombre
    v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 6, 0, true); v.setUint16(o + 8, 0x21, true)
    v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, n.length, true)
  }
  v.setUint32(0, 0x04034b50, true); common(4); out.set(n, 30); out.set(data, 30 + n.length)
  const cd = 30 + n.length + data.length
  v.setUint32(cd, 0x02014b50, true); v.setUint16(cd + 4, 20, true); common(cd + 6); out.set(n, cd + 46)
  const end = cd + 46 + n.length
  v.setUint32(end, 0x06054b50, true); v.setUint16(end + 8, 1, true); v.setUint16(end + 10, 1, true)
  v.setUint32(end + 12, 46 + n.length, true); v.setUint32(end + 16, cd, true)
  return out
}

/** Primera entrada cuyo nombre cumple `match` (o null). */
export async function unzipFind(buf: ArrayBuffer, match: (name: string) => boolean): Promise<{ name: string; data: ArrayBuffer } | null> {
  const b = new Uint8Array(buf)
  const v = new DataView(buf)
  let end = b.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('No es un archivo ZIP válido.')
  let p = v.getUint32(end + 16, true)
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP dañado.')
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true)
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true)
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl))
    const local = v.getUint32(p + 42, true)
    p += 46 + nl + xl + cl
    if (!match(name)) continue
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = buf.slice(start, start + size)
    if (method === 0) return { name, data: raw }
    if (method === 8) return { name, data: await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() }
    throw new Error('El ZIP usa una compresión que Pixora no lee.')
  }
  return null
}
