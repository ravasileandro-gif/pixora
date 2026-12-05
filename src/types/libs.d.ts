// Declaraciones mínimas de librerías sin tipos propios (solo lo que usa Pigmento).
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
