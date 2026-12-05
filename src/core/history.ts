import type { PigmentoDocument } from './document'

export interface Command {
  label: string
  apply(doc: PigmentoDocument): void
  revert(doc: PigmentoDocument): void
  /** Memoria que retiene el comando (para el presupuesto del historial). */
  bytes: number
}

export function command(label: string, apply: (d: PigmentoDocument) => void, revert: (d: PigmentoDocument) => void, bytes = 0): Command {
  return { label, apply, revert, bytes }
}

export class History {
  readonly stack: Command[] = []
  /** Cantidad de comandos aplicados (posición actual). */
  index = 0
  maxBytes = 512 * 2 ** 20
  maxSteps = 100
  /** Cuántos pasos se descartaron por presupuesto (el panel lo muestra). */
  dropped = 0
  private readonly doc: PigmentoDocument
  constructor(doc: PigmentoDocument) { this.doc = doc }

  /** Aplica y registra. */
  run(cmd: Command) {
    cmd.apply(this.doc)
    this.record(cmd)
  }

  /** Registra un comando que ya está aplicado (p. ej. un trazo de pincel). */
  record(cmd: Command) {
    this.stack.splice(this.index)
    this.stack.push(cmd)
    this.index++
    this.trim()
    this.doc.emit({ history: true })
  }

  undo() {
    if (this.index === 0) return false
    this.stack[--this.index]!.revert(this.doc)
    this.doc.emit({ history: true })
    return true
  }

  redo() {
    if (this.index >= this.stack.length) return false
    this.stack[this.index++]!.apply(this.doc)
    this.doc.emit({ history: true })
    return true
  }

  /** Salta a una posición (0 = estado inicial). */
  goto(i: number) {
    while (this.index > i && this.undo());
    while (this.index < i && this.redo());
  }

  get canUndo() { return this.index > 0 }
  get canRedo() { return this.index < this.stack.length }
  get bytes() { return this.stack.reduce((n, c) => n + c.bytes, 0) }

  clear() { this.stack.length = 0; this.index = 0; this.dropped = 0; this.doc.emit({ history: true }) }

  private trim() {
    let bytes = this.bytes
    while (this.index > 1 && (this.stack.length > this.maxSteps || bytes > this.maxBytes)) {
      bytes -= this.stack.shift()!.bytes
      this.index--
      this.dropped++
    }
  }
}
