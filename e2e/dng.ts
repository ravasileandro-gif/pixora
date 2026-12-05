// DNG mínimo para pruebas: mosaico Bayer RGGB de 16 bits sin compresión. Mitad izquierda roja, derecha azul.
export function makeDng(w = 64, h = 48): Buffer {
  const pix = Buffer.alloc(w * h * 2)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const site = (y % 2) * 2 + (x % 2) // 0 R, 1 G, 2 G, 3 B
    const red = x < w / 2
    const v = site === 0 ? (red ? 60000 : 4000) : site === 3 ? (red ? 4000 : 60000) : 8000
    pix.writeUInt16LE(v, (y * w + x) * 2)
  }
  type Tag = [number, number, number, number | Buffer]
  const ascii = (s: string) => Buffer.from(s + '\0', 'latin1')
  const srat = (vals: number[]) => { const b = Buffer.alloc(vals.length * 8); vals.forEach((v, i) => { b.writeInt32LE(Math.round(v * 10000), i * 8); b.writeInt32LE(10000, i * 8 + 4) }); return b }
  const rat = (vals: number[]) => { const b = Buffer.alloc(vals.length * 8); vals.forEach((v, i) => { b.writeUInt32LE(Math.round(v * 10000), i * 8); b.writeUInt32LE(10000, i * 8 + 4) }); return b }
  const tags: Tag[] = [
    [254, 4, 1, 0], [256, 4, 1, w], [257, 4, 1, h], [258, 3, 1, 16], [259, 3, 1, 1], [262, 3, 1, 32803],
    [271, 2, 9, ascii('Pigmento')], [272, 2, 7, ascii('Prueba')], [273, 4, 1, 0], [274, 3, 1, 1], [277, 3, 1, 1], [278, 4, 1, h],
    [279, 4, 1, pix.length], [284, 3, 1, 1], [33421, 3, 2, Buffer.from([2, 0, 2, 0])], [33422, 1, 4, Buffer.from([0, 1, 1, 2])],
    [50706, 1, 4, Buffer.from([1, 4, 0, 0])], [50707, 1, 4, Buffer.from([1, 1, 0, 0])], [50708, 2, 16, ascii('Pigmento Prueba')],
    [50714, 4, 1, 0], [50717, 4, 1, 65535],
    // Matriz XYZ→cámara de sRGB (D65): los colores salen razonables
    [50721, 10, 9, srat([3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057])],
    [50728, 5, 3, rat([1, 1, 1])], [50778, 3, 1, 21],
  ]
  tags.sort((a, b) => a[0] - b[0])
  const ifdOff = 8, ifdSize = 2 + tags.length * 12 + 4
  let extra = ifdOff + ifdSize
  const blobs: { at: number; b: Buffer }[] = []
  const entries = tags.map(([tag, type, count, val]) => {
    if (Buffer.isBuffer(val) && val.length > 4) { const at = extra; blobs.push({ at, b: val }); extra += val.length + (val.length & 1); return [tag, type, count, at] as const }
    return [tag, type, count, val] as const
  })
  const pixAt = extra
  const out = Buffer.alloc(pixAt + pix.length)
  out.write('II', 0, 'latin1'); out.writeUInt16LE(42, 2); out.writeUInt32LE(ifdOff, 4)
  out.writeUInt16LE(tags.length, ifdOff)
  entries.forEach(([tag, type, count, val], i) => {
    const o = ifdOff + 2 + i * 12
    out.writeUInt16LE(tag, o); out.writeUInt16LE(type, o + 2); out.writeUInt32LE(count, o + 4)
    if (tag === 273) out.writeUInt32LE(pixAt, o + 8)
    else if (Buffer.isBuffer(val)) val.copy(out, o + 8)
    else if (type === 3 && count === 1) out.writeUInt16LE(val, o + 8)
    else out.writeUInt32LE(val, o + 8)
  })
  out.writeUInt32LE(0, ifdOff + ifdSize - 4)
  for (const { at, b } of blobs) b.copy(out, at)
  pix.copy(out, pixAt)
  return out
}
