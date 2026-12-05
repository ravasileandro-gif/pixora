import { useEffect, useRef } from 'react'
import { useEditor } from './store'

const SIZE = 20
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000]

/** Regla horizontal o vertical en píxeles del documento. Arrastrar desde la regla crea una guía. */
function Ruler({ axis }: { axis: 'x' | 'y' }) {
  const ed = useEditor()
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current, v = ed.renderer?.view, host = ed.hostElement
    if (!c || !v || !host) return
    const dpr = devicePixelRatio || 1, rect = c.getBoundingClientRect(), hostRect = host.getBoundingClientRect()
    c.width = Math.round(rect.width * dpr); c.height = Math.round(rect.height * dpr)
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    g.fillStyle = '#25272d'; g.fillRect(0, 0, rect.width, rect.height)
    g.strokeStyle = '#6b6f78'; g.fillStyle = '#9a9ea8'; g.font = '9px system-ui'; g.lineWidth = 1
    const vdpr = v.width / Math.max(1, hostRect.width)
    const zoomCss = v.zoom / vdpr // píxeles CSS por píxel del documento
    const step = STEPS.find(s => s * zoomCss >= 50) ?? 10000
    // Posición CSS del origen del documento, relativa a la regla
    const origin = axis === 'x' ? v.panX / vdpr + (hostRect.left - rect.left) : v.panY / vdpr + (hostRect.top - rect.top)
    const len = axis === 'x' ? rect.width : rect.height
    const first = Math.floor(-origin / zoomCss / step) * step
    g.beginPath()
    for (let d = first; origin + d * zoomCss < len; d += step / 5) {
      const p = Math.round(origin + d * zoomCss) + 0.5
      const major = Math.abs(d % step) < 1e-6
      const t = major ? SIZE : SIZE * 0.3
      if (axis === 'x') { g.moveTo(p, SIZE); g.lineTo(p, SIZE - t) } else { g.moveTo(SIZE, p); g.lineTo(SIZE - t, p) }
      if (major) {
        if (axis === 'x') g.fillText(String(Math.round(d)), p + 2, 9)
        else { g.save(); g.translate(9, p + 2); g.rotate(-Math.PI / 2); g.textAlign = 'right'; g.fillText(String(Math.round(d)), 0, 0); g.restore() }
      }
    }
    g.stroke()
  })
  return (
    <canvas ref={ref} aria-label={axis === 'x' ? 'Regla horizontal (arrastrar para crear una guía)' : 'Regla vertical (arrastrar para crear una guía)'}
      className={axis === 'x' ? 'h-5 w-full cursor-row-resize' : 'h-full w-5 cursor-col-resize'}
      onPointerDown={e => { e.preventDefault(); ed.beginGuideDrag(axis === 'x' ? 'y' : 'x', null, e.clientX, e.clientY) }} />
  )
}

/** Marco con reglas. La estructura no cambia al ocultarlas: el lienzo no se vuelve a montar. */
export function RulerFrame({ children }: { children: React.ReactNode }) {
  const ed = useEditor()
  const show = ed.showRulers
  return (
    <div className="grid min-w-0 flex-1" style={{ gridTemplateColumns: `${show ? SIZE : 0}px 1fr`, gridTemplateRows: `${show ? SIZE : 0}px 1fr` }}>
      <div className="bg-[#25272d]" />
      {show ? <Ruler axis="x" /> : <div />}
      {show ? <Ruler axis="y" /> : <div />}
      <div className="relative flex min-h-0 min-w-0">{children}</div>
    </div>
  )
}
