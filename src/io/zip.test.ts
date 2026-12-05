import { describe, expect, it } from 'vitest'
import { unzipFind, zipOne } from './zip'

describe('zip', () => {
  it('ida y vuelta de una entrada', async () => {
    const data = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 255)
    const z = zipOne('foto ñ.pixora', data)
    const got = await unzipFind(z.buffer, n => n.endsWith('.pixora'))
    expect(got?.name).toBe('foto ñ.pixora')
    expect(new Uint8Array(got!.data)).toEqual(data)
    expect(await unzipFind(z.buffer, n => n.endsWith('.png'))).toBeNull()
  })

  it('lee una entrada con deflate', async () => {
    // Mismo zip, pero con la entrada comprimida a mano: método 8 y tamaño comprimido en el directorio central
    const data = new TextEncoder().encode('hola '.repeat(200))
    const comp = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
    const z = zipOne('a.pixora', comp)
    const v = new DataView(z.buffer)
    const cd = 30 + 8 + comp.length
    v.setUint16(8, 8, true); v.setUint16(cd + 10, 8, true)
    expect(new TextDecoder().decode((await unzipFind(z.buffer, () => true))!.data)).toBe('hola '.repeat(200))
  })
})
