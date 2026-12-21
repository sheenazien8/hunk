import type { SessionUpdate } from "@agentclientprotocol/sdk"
import type { SubagentInfo } from "./types"

export type SubagentUpdate = Extract<SessionUpdate, { sessionUpdate: "subagent_update" }>

const UNKNOWN: SubagentInfo = {
  subagentId: "",
  title: "",
  description: null,
  state: "unknown",
  stopReason: null,
  error: null,
  canCancel: false,
}

export function foldSubagentUpdate(prev: SubagentInfo | null, u: SubagentUpdate): SubagentInfo {
  const base = prev ?? { ...UNKNOWN, subagentId: u.sessionId, title: u.title ?? u.sessionId.slice(0, 8) }
  const next: SubagentInfo = { ...base }
  if (u.title !== undefined) next.title = u.title ?? base.title
  if (u.description !== undefined) next.description = u.description
  if (u.capabilities !== undefined) next.canCancel = !!u.capabilities && "cancel" in u.capabilities && !!u.capabilities.cancel
  if (u.state !== undefined) {
    if (u.state === null) {
      next.state = "unknown"
      next.stopReason = null
      next.error = null
    } else {
      next.state = (u.state.state as SubagentInfo["state"]) ?? "unknown"
      if (next.state === "idle") {
        next.stopReason = (u.state as { stopReason?: string | null }).stopReason ?? null
        next.error = (u.state as { error?: { message?: string } | null }).error?.message ?? null
      } else {
        next.stopReason = null
        next.error = null
      }
    }
  }
  return next
}

export interface SubagentOp {
  subagentId: string
  patch: Partial<SubagentInfo>
}

export interface SubagentProgressUpdate {
  rawOutput?: unknown
}

export interface SubagentToolAdapter {
  titles: string[]
  announce(u: { title?: string | null; rawInput?: unknown }): SubagentOp[]
  progress(u: SubagentProgressUpdate, childIds: string[]): SubagentOp[]
}

interface OmpTask { name?: string; agent?: string; task?: string }
interface OmpProgress { id?: string; agent?: string; status?: string }

const omp: SubagentToolAdapter = {
  titles: ["task"],
  announce(u) {
    const input = u.rawInput as { tasks?: OmpTask[] } | null | undefined
    const tasks = Array.isArray(input?.tasks) ? input.tasks : []
    return tasks.flatMap(task => {
      if (!task?.name) return []
      return [{ subagentId: `omp:${task.name}`, patch: {
        subagentId: `omp:${task.name}`,
        title: task.name,
        description: task.agent ?? null,
        state: "running" as const,
        stopReason: null,
        error: null,
        canCancel: false,
      } }]
    })
  },
  progress(u, childIds) {
    const out = u.rawOutput as { details?: { progress?: OmpProgress[]; results?: unknown[] } } | null | undefined
    const progress = Array.isArray(out?.details?.progress) ? out!.details!.progress! : []
    const done = Array.isArray(out?.details?.results) && out!.details!.results!.length > 0
    return progress.flatMap(p => {
      if (!p?.id || !childIds.includes(`omp:${p.id}`)) return []
      const failed = p.status === "failed" || p.status === "error"
      const finished = done || p.status === "completed" || failed
      return [{ subagentId: `omp:${p.id}`, patch: finished
        ? { state: "idle" as const, stopReason: failed ? "error" : "end_turn", error: failed ? "failed" : null }
        : { state: "running" as const } }]
    })
  },
}

export const SUBAGENT_TOOL_ADAPTERS: SubagentToolAdapter[] = [omp]

export function adapterForTitle(title: string | null | undefined): SubagentToolAdapter | undefined {
  const name = (title ?? "").trim().toLowerCase()
  return SUBAGENT_TOOL_ADAPTERS.find(a => a.titles.includes(name))
}

export function childIdsOf(ops: SubagentOp[]): string[] {
  return ops.map(op => op.subagentId)
}
