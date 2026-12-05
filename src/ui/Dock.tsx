import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

/** Disposición de los paneles: orden, ocultos, plegados y ancho. Se guarda en localStorage. */
export interface DockLayout { order: string[]; hidden: string[]; collapsed: string[]; width: number }
const KEY = 'pixora:paneles'
export const DEFAULT_LAYOUT: DockLayout = { order: ['properties', 'brush', 'layers', 'history', 'actions'], hidden: ['actions'], collapsed: [], width: 272 }

export function loadLayout(): DockLayout {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as DockLayout | null
    if (v && Array.isArray(v.order) && Array.isArray(v.hidden) && Array.isArray(v.collapsed) && typeof v.width === 'number') {
      // Paneles nuevos que no estaban en la disposición guardada
      for (const id of DEFAULT_LAYOUT.order) if (!v.order.includes(id)) v.order.push(id)
      return v
    }
  } catch { /* disposición dañada: se usa la de fábrica */ }
  return structuredClone(DEFAULT_LAYOUT)
}

interface DockCtx {
  id: string
  collapsed: boolean
  toggle(): void
  close(): void
  onDragStart(): void
  onDrop(): void
}
export const DockContext = createContext<DockCtx | null>(null)
export const useDock = () => useContext(DockContext)

export interface DockApi { layout: DockLayout; set(l: DockLayout): void }

/** Hook con la disposición, persistida. */
export function useDockLayout(): DockApi {
  const [layout, setLayout] = useState<DockLayout>(loadLayout)
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(layout)) } catch { /* sin almacenamiento: la disposición dura esta sesión */ } }, [layout])
  return { layout, set: setLayout }
}

/** Columna de paneles con orden arrastrable y ancho ajustable. */
export function Dock({ api, panels }: { api: DockApi; panels: Record<string, () => ReactNode> }) {
  const { layout, set } = api
  const [dragging, setDragging] = useState<string | null>(null)
  const update = (f: (l: DockLayout) => void) => { const n = structuredClone(layout); f(n); set(n) }
  return (
    <aside className="relative flex flex-col overflow-y-auto border-l border-black/40 bg-[#25272d]" style={{ width: layout.width }} aria-label="Paneles">
      <div role="separator" aria-orientation="vertical" aria-label="Ancho de los paneles" title="Arrastrar para cambiar el ancho"
        className="absolute inset-y-0 left-0 z-10 w-1 cursor-col-resize hover:bg-[#e0533d]/60"
        onPointerDown={e => {
          const x0 = e.clientX, w0 = layout.width
          const move = (ev: PointerEvent) => update(l => { l.width = Math.min(520, Math.max(200, w0 - (ev.clientX - x0))) })
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }} />
      {layout.order.filter(id => !layout.hidden.includes(id) && panels[id]).map(id => (
        <DockContext.Provider key={id} value={{
          id, collapsed: layout.collapsed.includes(id),
          toggle: () => update(l => { l.collapsed = l.collapsed.includes(id) ? l.collapsed.filter(x => x !== id) : [...l.collapsed, id] }),
          close: () => update(l => { l.hidden.push(id) }),
          onDragStart: () => setDragging(id),
          onDrop: () => {
            if (dragging && dragging !== id) update(l => { l.order.splice(l.order.indexOf(dragging), 1); l.order.splice(l.order.indexOf(id), 0, dragging) })
            setDragging(null)
          },
        }}>
          {panels[id]!()}
        </DockContext.Provider>
      ))}
    </aside>
  )
}
