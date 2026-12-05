import type { Editor } from '../app/editor'
import { ALL_ACTIONS, matches, type UiApi } from './actions'

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/** Engancha los atajos de teclado. Devuelve la limpieza. */
export function installShortcuts(ed: Editor, ui: UiApi, dialogOpen: () => boolean) {
  const down = (e: KeyboardEvent) => {
    if (dialogOpen()) return
    if (typing(e.target)) return
    if (e.key === ' ') { ed.setSpaceHand(true); e.preventDefault(); return }
    for (const act of ALL_ACTIONS) {
      if (act.keys?.some(k => matches(k, e))) {
        e.preventDefault()
        if (!act.enabled || act.enabled(ed)) act.run(ed, ui)
        return
      }
    }
    if (ed.toolKey(e)) { e.preventDefault(); return }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const k = e.key.toLowerCase()
    if (k === 'x') { ed.swapColors(); return }
    if (k === 'd') { ed.resetColors(); return }
    if (e.key === 'Backspace') { ed.clearSelected(); e.preventDefault(); return }
    const group = ed.tools.filter(t => t.shortcut === k)
    if (!group.length) return
    e.preventDefault()
    const cur = group.findIndex(t => t.id === ed.toolId)
    if (e.shiftKey) ed.setTool(group[(cur + 1) % group.length]!.id) // Mayús+tecla rota dentro del grupo
    else if (cur < 0) ed.setTool(group[0]!.id)
  }
  const up = (e: KeyboardEvent) => { if (e.key === ' ') ed.setSpaceHand(false) }
  const blur = () => ed.setSpaceHand(false)
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', blur)
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', blur)
  }
}
