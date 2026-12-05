// Pixora publicado como artefacto de Claude (`npm run build:artifact`). La página corre en un marco aislado: no puede
// descargar archivos por su cuenta (lo hace con la capacidad `downloads`) ni registrar un service worker, y se puede
// instalar como app de escritorio desde la app de Claude (capacidad `desktop`).

export const ARTIFACT = import.meta.env.MODE === 'artifact'

/** Lo que no se publica en el artefacto (modelos y WASM de terceros) y por eso no se muestra. */
export const ARTIFACT_HIDDEN = new Set(['remove-bg', 'subject', 'export-cmyk', 'proof', 'icc', 'batch'])

type Use = (name: string) => Promise<unknown>
const cap = <T>(name: string): Promise<T | null> =>
  ((globalThis as { claude?: { use?: Use } }).claude?.use?.(name) ?? Promise.resolve(null)) as Promise<T | null>

type Downloads = { save(r: { filename: string; data: Blob }): Promise<unknown> }

/** Guarda un archivo con la confirmación de Claude. Devuelve false si el usuario lo canceló. */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  const dl = await cap<Downloads>('downloads')
  if (!dl) throw new Error('Guardar archivos no está disponible en esta vista de Claude.')
  try {
    await dl.save({ filename: name, data: blob })
    return true
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'declined') return false
    if (code === 'rate_limited') throw new Error('Ya hay un guardado esperando confirmación.', { cause: e })
    throw new Error(`No se pudo guardar (${code ?? (e as Error).message}).`, { cause: e })
  }
}

type Desktop = {
  app?: { dock: { setIcon(png: string): Promise<unknown> } }
  install: { state(): Promise<string>; request(): Promise<string>; open?(): Promise<string> }
}

/** Ícono de la app (el logo en 256 px) dentro de la app instalada, o un botón para instalarla fuera de ella. */
export async function initDesktop() {
  const desktop = await cap<Desktop>('desktop')
  if (!desktop) return
  if (desktop.app) {
    const svg = await (await fetch('./logo.svg')).blob()
    const img = new Image()
    img.src = URL.createObjectURL(svg)
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 256
    c.getContext('2d')!.drawImage(img, 0, 0, 256, 256)
    await desktop.app.dock.setIcon(c.toDataURL('image/png')).catch(console.error)
    return
  }
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'fixed right-3 top-1 z-50 rounded bg-[#20c4e8] px-3 py-1 text-xs font-medium text-[#0b1418] hover:bg-[#5ad6f0]'
  const offer = (state: string) => {
    if (state === 'opened' || state === 'cancelled') return
    const open = state === 'installed' && desktop.install.open
    if (!open && state !== 'available') { btn.remove(); return }
    btn.textContent = open ? 'Abrir la app' : 'Instalar como app'
    btn.onclick = () => (open ? desktop.install.open!() : desktop.install.request()).then(offer, console.error)
    document.body.append(btn)
  }
  offer(await desktop.install.state())
}
