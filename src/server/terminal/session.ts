import "server-only"
import { randomUUID } from "crypto"
import { spawn, type IPty } from "node-pty"
import type { NextRequest } from "next/server"
import { getSessionUser } from "@/lib/auth"
import { loadSettings } from "../settings"
import { resolveRepo } from "../repo"
import { HttpError } from "../http"

const MAX_SESSIONS = 6
const INPUT_MAX = 64 * 1024
const SIZE_MIN = 2
const SIZE_MAX = 1000

// `exit` is delivered as a flag so the stream ends cleanly instead of parsing
// a sentinel out of the byte flow.
type Client = (chunk: { data?: string; exit?: boolean }) => void

export interface TerminalSession {
  id: string
  repo: string
  pty: IPty
  clients: Set<Client>
  exited: boolean
}

type Store = { sessions: Map<string, TerminalSession>; groups: Set<number> }

// globalThis so dev HMR re-evaluating this module doesn't orphan ptys.
const g = globalThis as typeof globalThis & { __hunkTerm?: Store }
const store: Store = (g.__hunkTerm ??= {
  sessions: new Map(),
  groups: (() => {
    const set = new Set<number>()
    process.once("exit", () => {
      for (const pid of set) killGroup(pid, "SIGKILL")
    })
    return set
  })(),
})

function killGroup(pid: number, signal: NodeJS.Signals) {
  try {
    process.kill(-pid, signal)
  } catch {}
}

function clampSize(value: unknown): number {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) ? Math.min(SIZE_MAX, Math.max(SIZE_MIN, n)) : SIZE_MIN
}

export function terminalDisabled(): boolean {
  return process.env.HUNK_TERMINAL_DISABLED === "1"
}

// Only absolute shell paths: the value comes from the environment, never a
// request.
function shellPath(): string {
  const configured = process.env.HUNK_TERMINAL_SHELL ?? process.env.SHELL ?? ""
  return configured.startsWith("/") ? configured : "/bin/sh"
}

function discard(id: string) {
  const session = store.sessions.get(id)
  if (!session) return
  store.sessions.delete(id)
  store.groups.delete(session.pty.pid)
  if (!session.exited) {
    session.exited = true
    session.pty.kill()
  }
}

export async function openSession(repo: string, request: NextRequest): Promise<{ id: string; scrollback: string; session: TerminalSession }> {
  if (terminalDisabled()) throw new HttpError(403, "Terminal is disabled on this server")
  if (!(await getSessionUser(request))) throw new HttpError(401, "Unauthorized")

  const cwd = await resolveRepo(repo)
  const live = [...store.sessions.values()].filter(s => s.repo === cwd && !s.exited)
  if (live.length >= MAX_SESSIONS) throw new HttpError(409, `Too many terminal sessions here (max ${MAX_SESSIONS})`)

  const { agent } = await loadSettings()
  const pty = spawn(shellPath(), [], {
    name: "xterm-256color",
    cols: 80,
    rows: 24,
    cwd,
    env: { ...process.env, TERM: "xterm-256color", HUNK_REPO: cwd, HUNK_PROJECT: cwd } as Record<string, string>,
  })

  const session: TerminalSession = { id: randomUUID(), repo: cwd, pty, clients: new Set(), exited: false }
  store.sessions.set(session.id, session)
  store.groups.add(pty.pid)

  // Kept so output printed before the stream attached isn't lost.
  const cap = Math.max(4_000, agent.shellMaxLines * 80)
  let scrollback = ""
  pty.onData(data => {
    if (!session.exited && scrollback.length < cap) scrollback += data
    for (const client of session.clients) client({ data })
  })
  pty.onExit(() => {
    session.exited = true
    for (const client of session.clients) client({ exit: true })
    session.clients.clear()
    discard(session.id)
  })

  return { id: session.id, scrollback, session }
}

export function attach(id: string, client: Client): boolean {
  const session = store.sessions.get(id)
  if (!session || session.exited) return false
  session.clients.add(client)
  return true
}

export function detach(id: string, client: Client) {
  store.sessions.get(id)?.clients.delete(client)
}

export function closeSession(id: string) {
  discard(id)
}

export function writeInput(id: string, data: string): boolean {
  const session = store.sessions.get(id)
  if (!session || session.exited || typeof data !== "string" || data.length > INPUT_MAX) return false
  session.pty.write(data)
  return true
}

export function resizeSession(id: string, cols: unknown, rows: unknown): boolean {
  const session = store.sessions.get(id)
  if (!session || session.exited) return false
  try {
    session.pty.resize(clampSize(cols), clampSize(rows))
  } catch {
    return false
  }
  return true
}
