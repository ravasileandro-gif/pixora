/** Transformación documento ↔ pantalla. Todo en píxeles de dispositivo del canvas. */
export class Viewport {
  zoom = 1
  panX = 0
  panY = 0
  width = 1
  height = 1
  static readonly MIN = 1 / 64
  static readonly MAX = 64

  toDoc(sx: number, sy: number): [number, number] { return [(sx - this.panX) / this.zoom, (sy - this.panY) / this.zoom] }
  toScreen(dx: number, dy: number): [number, number] { return [dx * this.zoom + this.panX, dy * this.zoom + this.panY] }

  fit(docW: number, docH: number, margin = 0.9) {
    this.zoom = Math.min(Viewport.MAX, (Math.min(this.width / docW, this.height / docH) * margin))
    this.panX = (this.width - docW * this.zoom) / 2
    this.panY = (this.height - docH * this.zoom) / 2
  }

  /** Centra el documento a un zoom dado. */
  center(docW: number, docH: number, zoom: number) {
    this.zoom = zoom
    this.panX = (this.width - docW * zoom) / 2
    this.panY = (this.height - docH * zoom) / 2
  }

  /** Cambia el zoom manteniendo fijo el punto de pantalla (ax, ay). */
  zoomAt(zoom: number, ax: number, ay: number) {
    zoom = Math.min(Viewport.MAX, Math.max(Viewport.MIN, zoom))
    const [dx, dy] = this.toDoc(ax, ay)
    this.zoom = zoom
    this.panX = ax - dx * zoom
    this.panY = ay - dy * zoom
  }

  /** Paso siguiente/anterior en la escala habitual de zoom. */
  static step(zoom: number, dir: 1 | -1) {
    const steps = [1 / 64, 1 / 32, 1 / 16, 1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64]
    if (dir > 0) return steps.find(s => s > zoom * 1.001) ?? Viewport.MAX
    return [...steps].reverse().find(s => s < zoom / 1.001) ?? Viewport.MIN
  }
}
