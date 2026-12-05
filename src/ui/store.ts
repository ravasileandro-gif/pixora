import { createContext, useContext, useSyncExternalStore } from 'react'
import { ARTIFACT, saveFile } from '../app/artifact'
import type { Editor } from '../app/editor'

export const EditorContext = createContext<Editor | null>(null)

/** Devuelve el editor y re-renderiza el componente cuando cambia algo visible. */
export function useEditor(): Editor {
  const ed = useContext(EditorContext)
  if (!ed) throw new Error('Falta EditorContext')
  useSyncExternalStore(ed.subscribe, ed.getVersion)
  return ed
}

export const toHex = (c: readonly number[]) => '#' + c.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('')
export const fromHex = (h: string): [number, number, number] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]

/** Entrega un archivo al usuario. Devuelve false si canceló (solo pasa en el artefacto de Claude). */
export async function downloadBlob(blob: Blob, name: string): Promise<boolean> {
  if (ARTIFACT) return saveFile(blob, name)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return true
}
