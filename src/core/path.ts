// Trazados Bézier (pluma y formas). Puntos con manejadores absolutos de entrada y salida.

export interface PathPoint { x: number; y: number; inX: number; inY: number; outX: number; outY: number }
export interface SubPath { points: PathPoint[]; closed: boolean }
export type PathData = SubPath[]
type Pt = [number, number]

export const corner = (x: number, y: number): PathPoint => ({ x, y, inX: x, inY: y, outX: x, outY: y })

/** Aplana cada subtrazado en un polígono (subdivisión adaptativa por planitud, tolerancia en px). */
export function flattenPath(path: PathData, tol = 0.25): Pt[][] {
  const rings: Pt[][] = []
  for (const sp of path) {
    const n = sp.points.length
    if (n < 2) continue
    const ring: Pt[] = [[sp.points[0]!.x, sp.points[0]!.y]]
    const segs = sp.closed ? n : n - 1
    for (let i = 0; i < segs; i++) {
      const a = sp.points[i]!, b = sp.points[(i + 1) % n]!
      cubic(ring, [a.x, a.y], [a.outX, a.outY], [b.inX, b.inY], [b.x, b.y], tol, 0)
    }
    rings.push(ring)
  }
  return rings
}

function cubic(out: Pt[], p0: Pt, p1: Pt, p2: Pt, p3: Pt, tol: number, depth: number) {
  // Planitud: distancia de los controles a la cuerda
  const d1 = distToLine(p1, p0, p3), d2 = distToLine(p2, p0, p3)
  if (depth > 12 || Math.max(d1, d2) <= tol) { out.push(p3); return }
  const m = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const p01 = m(p0, p1), p12 = m(p1, p2), p23 = m(p2, p3), p012 = m(p01, p12), p123 = m(p12, p23), mid = m(p012, p123)
  cubic(out, p0, p01, p012, mid, tol, depth + 1)
  cubic(out, mid, p123, p23, p3, tol, depth + 1)
}

function distToLine(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy)
  if (l < 1e-9) return Math.hypot(p[0] - a[0], p[1] - a[1])
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / l
}

export function rectPath(x0: number, y0: number, x1: number, y1: number): PathData {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1)
  return [{ closed: true, points: [corner(ax, ay), corner(bx, ay), corner(bx, by), corner(ax, by)] }]
}

/** Elipse con 4 Béziers (κ = 0,5523). */
export function ellipsePath(x0: number, y0: number, x1: number, y1: number): PathData {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2, k = 0.5523
  const p = (x: number, y: number, ix: number, iy: number, ox: number, oy: number): PathPoint => ({ x, y, inX: ix, inY: iy, outX: ox, outY: oy })
  return [{
    closed: true, points: [
      p(cx, cy - ry, cx - rx * k, cy - ry, cx + rx * k, cy - ry),
      p(cx + rx, cy, cx + rx, cy - ry * k, cx + rx, cy + ry * k),
      p(cx, cy + ry, cx + rx * k, cy + ry, cx - rx * k, cy + ry),
      p(cx - rx, cy, cx - rx, cy + ry * k, cx - rx, cy - ry * k),
    ],
  }]
}

export function pathBounds(path: PathData) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const sp of path) for (const p of sp.points) for (const [x, y] of [[p.x, p.y], [p.inX, p.inY], [p.outX, p.outY]] as const) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
  }
  return x0 === Infinity ? null : { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1) - Math.floor(x0), h: Math.ceil(y1) - Math.floor(y0) }
}

/** Valida datos de trazado que vienen de un archivo. */
export function isPathData(v: unknown): v is PathData {
  if (!Array.isArray(v) || v.length > 1000) return false
  return v.every(sp => sp && typeof sp === 'object' && typeof sp.closed === 'boolean' && Array.isArray(sp.points) && sp.points.length <= 100_000 &&
    sp.points.every((p: Record<string, unknown>) => ['x', 'y', 'inX', 'inY', 'outX', 'outY'].every(k => typeof p[k] === 'number' && Number.isFinite(p[k]) && Math.abs(p[k] as number) < 1e6)))
}
