import { useEffect, type ReactNode } from 'react'

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onPointerDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-96 rounded-lg border border-black/50 bg-[#2b2d33] p-4 shadow-2xl" onPointerDown={e => e.stopPropagation()}>
        <h2 className="mb-3 text-sm font-semibold text-white">{title}</h2>
        {children}
      </div>
    </div>
  )
}

export const field = 'w-full rounded bg-black/30 px-2 py-1'
export const primary = 'rounded bg-[#e0533d] px-4 py-1.5 font-medium text-white hover:bg-[#ea6550]'
export const secondary = 'rounded px-4 py-1.5 text-neutral-300 hover:bg-white/10'
