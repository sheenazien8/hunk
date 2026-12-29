import "server-only"
import type { AlertKind } from "@/lib/acp/types"

export interface SessionAlert {
  kind: AlertKind
  sessionId: string
  agentId: string
  repo: string
  title: string
}

type Listener = (alert: SessionAlert) => void

const g = globalThis as typeof globalThis & { __hunkAcpAlerts?: Set<Listener> }
const listeners = (g.__hunkAcpAlerts ??= new Set())

export function emitAlert(alert: SessionAlert) {
  for (const listener of listeners) listener(alert)
}

export function onAlert(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
