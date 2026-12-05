// Declaraciones mínimas de librerías sin tipos propios (solo lo que usa Pixora).
declare module 'lcms-wasm' {
  export interface Lcms {
    cmsOpenProfileFromMem(data: Uint8Array, size: number): number
    cmsCreate_sRGBProfile(): number
    cmsCloseProfile(p: number): void
    cmsGetColorSpaceASCII(p: number): string
    cmsGetProfileInfoASCII(p: number, info: number, lang: string, country: string): string
    cmsCreateTransform(inP: number, inFmt: number, outP: number, outFmt: number, intent: number, flags: number): number
    cmsDeleteTransform(t: number): void
    cmsDoTransform(t: number, input: ArrayLike<number>, size: number): Uint8Array
  }
  export function instantiate(opts?: { locateFile?: (name: string) => string }): Promise<Lcms>
  export const TYPE_RGB_8: number
  export const TYPE_CMYK_8: number
  export const INTENT_PERCEPTUAL: number
  export const INTENT_RELATIVE_COLORIMETRIC: number
  export const cmsFLAGS_BLACKPOINTCOMPENSATION: number
  export const cmsInfoDescription: number
}

// Puente de la app de escritorio (electron/preload.cjs). No existe en la versión web.
interface PixoraMcpStatus { enabled: boolean; autostart: boolean; port: number; url: string; token: string; error: string | null }
interface Window {
  pixoraDesktop?: {
    isDesktop: true
    mcpStatus(): Promise<PixoraMcpStatus>
    mcpSet(o: { enabled?: boolean; autostart?: boolean; port?: number; regenerate?: boolean }): Promise<PixoraMcpStatus>
    onMcpCall(cb: (name: string, args: Record<string, unknown>, file?: { name: string; bytes: Uint8Array }) => Promise<unknown>): void
    onOpenFile(cb: (f: { name: string; bytes: Uint8Array }) => void): void
  }
}
