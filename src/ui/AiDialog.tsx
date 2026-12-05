import { useEffect, useState } from 'react'
import { Dialog, field, primary, secondary } from './Dialog'

/** Conectar una IA por MCP (solo en la app de escritorio). */
export function AiDialog({ onClose }: { onClose: () => void }) {
  const d = window.pixoraDesktop!
  const [s, setS] = useState<PixoraMcpStatus | null>(null)
  const [show, setShow] = useState(false)
  const [copied, setCopied] = useState('')
  useEffect(() => { d.mcpStatus().then(setS) }, [d])
  if (!s) return null
  const set = async (o: Parameters<typeof d.mcpSet>[0]) => setS(await d.mcpSet(o))
  const claudeCode = `claude mcp add --transport http pixora ${s.url} --header "Authorization: Bearer ${s.token}"`
  const json = JSON.stringify({ mcpServers: { pixora: { command: 'npx', args: ['-y', 'mcp-remote', s.url, '--header', `Authorization: Bearer ${s.token}`] } } }, null, 2)
  const copy = async (what: string, t: string) => { await navigator.clipboard.writeText(t); setCopied(what); setTimeout(() => setCopied(''), 1500) }
  const mask = (t: string) => (show ? t : t.replace(s.token, '•'.repeat(12)))
  return (
    <Dialog title="Conectar con una IA" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p>Permite que un asistente de IA (Claude Code, Claude Desktop, Codex, Cursor…) maneje Pixora por MCP: abrir y exportar archivos, capas, filtros, ajustes, selección, quitar fondo, texto y acciones. Todo queda en el historial.</p>
        <label className="flex items-center gap-2 font-medium text-white">
          <input type="checkbox" aria-label="Permitir que una IA maneje Pixora" checked={s.enabled} onChange={e => set({ enabled: e.target.checked })} className="accent-[#e0533d]" />
          Permitir que una IA maneje Pixora
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.autostart} onChange={e => set({ autostart: e.target.checked })} className="accent-[#e0533d]" />
          Activarlo al abrir Pixora
        </label>
        {s.error && <p className="text-[#ff8a75]">{s.error}</p>}
        <p className="text-neutral-400">Solo escucha en este equipo (127.0.0.1) y exige el token. La IA puede leer y escribir los archivos que le indiques: activalo solo con asistentes en los que confíes.</p>
        <label>Dirección<input readOnly value={s.url} className={field} /></label>
        <label>Puerto<input type="number" min={1024} max={65535} defaultValue={s.port} onBlur={e => { const p = Number(e.target.value); if (p !== s.port) void set({ port: p }) }} className={field} /></label>
        <div>
          <div className="mb-1 flex items-center justify-between"><span>Token</span>
            <span className="flex gap-1">
              <button type="button" className={secondary} onClick={() => setShow(!show)}>{show ? 'Ocultar' : 'Mostrar'}</button>
              <button type="button" className={secondary} onClick={() => set({ regenerate: true, enabled: s.enabled })}>Generar otro</button>
            </span>
          </div>
          <input readOnly aria-label="Token" value={show ? s.token : '•'.repeat(24)} className={field} />
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between"><span>Claude Code (terminal)</span><button type="button" className={secondary} onClick={() => copy('cc', claudeCode)}>{copied === 'cc' ? 'Copiado' : 'Copiar'}</button></div>
          <pre className="overflow-x-auto rounded bg-black/40 p-2 text-[11px]">{mask(claudeCode)}</pre>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between"><span>Claude Desktop y otros (JSON)</span><button type="button" className={secondary} onClick={() => copy('json', json)}>{copied === 'json' ? 'Copiado' : 'Copiar'}</button></div>
          <pre className="max-h-32 overflow-auto rounded bg-black/40 p-2 text-[11px]">{mask(json)}</pre>
        </div>
        <div className="flex justify-end"><button type="button" className={primary} onClick={onClose}>Listo</button></div>
      </div>
    </Dialog>
  )
}
