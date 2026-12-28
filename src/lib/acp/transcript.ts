import type { ContentBlock, PermissionOption, PlanEntry, SessionUpdate, StopReason, ToolCallContent, ToolCallLocation, ToolCallStatus, ToolKind } from "@agentclientprotocol/sdk"
import type { ChatImage } from "./images"
import type { AcpEvent, SeqEvent, SessionConfig, SessionState, ShellResult, SubagentInfo, TerminalSnapshot } from "./types"
import { adapterForTitle, childIdsOf, foldSubagentUpdate } from "./subagents"
import { parseElicitationSchema, type QuestionItem } from "./elicitation"

export * from "./elicitation"

// Folds a session's event log into the chat items the panel renders.

export type ChatItem =
  // `images` render after the text. An image starts a new item, so text
  // that follows it stays below it.
  | { kind: "user" | "agent" | "thought"; id: string; text: string; messageId?: string; images?: ChatImage[]; steer?: boolean }
  | {
      kind: "tool"
      id: string
      toolCallId: string
      title: string
      toolKind?: ToolKind
      status: ToolCallStatus
      content: ToolCallContent[]
      locations: ToolCallLocation[]
      rawInput?: unknown
      rawOutput?: unknown
      // Latest output of the terminal(s) this tool call references, keyed by
      // the terminalId of its `terminal` content; only set when the agent
      // reported output for them.
      terminals?: Record<string, TerminalSnapshot>
    }
  | { kind: "plan"; id: string; entries: PlanEntry[]; markdown?: string }
  | {
      kind: "permission"
      id: string
      requestId: string
      title: string
      options: PermissionOption[]
      status: "pending" | "answered" | "auto" | "cancelled"
      optionId: string | null
    }
  | QuestionItem
  | { kind: "turn_end"; id: string; stopReason: StopReason | "error" }
  | { kind: "error"; id: string; message: string }
  | { kind: "notice"; id: string; severity: string; title: string; description?: string }
  | {
      kind: "shell"
      id: string
      shellId: string
      command: string
      // false = `!!`: not sent to the agent
      share: boolean
      lines: string[]
      dropped: number
      // Set once the command has finished
      result: ShellResult | null
    }
  | {
      kind: "subagent"
      id: string
      subagentId: string
      title: string
      description: string | null
      state: SubagentInfo["state"]
      stopReason: string | null
      error: string | null
      canCancel: boolean
      child: Transcript
    }

export interface Transcript {
  items: ChatItem[]
  state: SessionState
  // Latest agent settings (model, thinking, mode…) and context usage
  config: SessionConfig
  lastSeq: number
  // Latest known agent terminal output, by terminalId. Snapshots land here
  // even before their tool call does; tool items carry the current copy.
  terminals: Map<string, TerminalSnapshot>
  // terminalId → the tool call whose `terminal` content references it, so
  // snapshots know which item to attach to.
  terminalTools: Map<string, string>
  subagentTools: Map<string, string[]>
}

export function emptyTranscript(): Transcript {
  return {
    items: [],
    state: { title: "", busy: false, autoApprove: false, connected: true, images: false, steering: false },
    config: { configOptions: [], modes: null, usage: null },
    lastSeq: 0,
    terminals: new Map(),
    terminalTools: new Map(),
    subagentTools: new Map(),
  }
}

// Applies a batch of events. Items are replaced, never mutated, so memoized
// rows only re-render when their own item changed.
export function applyEvents(t: Transcript, events: SeqEvent[]): Transcript {
  if (events.length === 0) return t
  let items = t.items.slice()
  let state = t.state
  let config = t.config
  let lastSeq = t.lastSeq
  const terminalTools = new Map(t.terminalTools)
  const terminals = new Map(t.terminals)
  const subagentTools = new Map(t.subagentTools)

  const last = () => items[items.length - 1]
  const replaceLast = (item: ChatItem) => {
    items[items.length - 1] = item
  }
  const indexWhere = (pred: (item: ChatItem) => boolean) => {
    for (let i = items.length - 1; i >= 0; i--) if (pred(items[i])) return i
    return -1
  }

  // Same kind (and message) as the last item: text joins it unless it ends
  // in images; images join it.
  const appendChunk = (kind: "user" | "agent" | "thought", chunk: { text: string } | { image: ChatImage }, messageId: string | undefined, id: string) => {
    const prev = last()
    const same = prev && prev.kind === kind && (!messageId || !prev.messageId || prev.messageId === messageId)
    if ("image" in chunk) {
      if (same) replaceLast({ ...prev, images: [...(prev.images ?? []), chunk.image], messageId: prev.messageId ?? messageId })
      else items.push({ kind, id, text: "", messageId, images: [chunk.image] })
    } else if (same && !prev.images?.length) {
      replaceLast({ ...prev, text: prev.text + chunk.text, messageId: prev.messageId ?? messageId })
    } else {
      items.push({ kind, id, text: chunk.text, messageId })
    }
  }

  const setPlan = (entries: PlanEntry[], markdown: string | undefined, id: string) => {
    items = items.filter(item => item.kind !== "plan")
    items.push({ kind: "plan", id, entries, markdown })
  }

  const subagentIndex = (subagentId: string) =>
    indexWhere(item => item.kind === "subagent" && item.subagentId === subagentId)

  const upsertSubagent = (subagentId: string, patch: Partial<Extract<ChatItem, { kind: "subagent" }>>, id: string) => {
    const i = subagentIndex(subagentId)
    const prev = i >= 0 ? (items[i] as Extract<ChatItem, { kind: "subagent" }>) : undefined
    const next: Extract<ChatItem, { kind: "subagent" }> = {
      kind: "subagent",
      id: prev?.id ?? id,
      subagentId,
      title: prev?.title ?? subagentId.slice(0, 8),
      description: prev?.description ?? null,
      state: prev?.state ?? "unknown",
      stopReason: prev?.stopReason ?? null,
      error: prev?.error ?? null,
      canCancel: prev?.canCancel ?? false,
      child: prev?.child ?? emptyTranscript(),
      ...patch,
    }
    for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
      if (patch[key] !== undefined) continue
      if (prev && prev[key] !== undefined) (next as Record<string, unknown>)[key] = prev[key]
      else delete (next as Record<string, unknown>)[key]
    }
    if (i >= 0) items[i] = next
    else items.push(next)
  }

  const appendToChild = (card: Extract<ChatItem, { kind: "subagent" }>, side: "user" | "agent", text: string) => {
    const child = applyEvents(card.child, [
      { seq: 0, event: side === "user" ? { type: "user_prompt", text } : { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } as SessionUpdate } },
    ])
    const i = subagentIndex(card.subagentId)
    if (i >= 0) items[i] = { ...card, child }
  }

  const messageText = (content: ContentBlock[] | null | undefined) =>
    (content ?? []).map(c => (c.type === "text" ? c.text : c.type === "resource_link" ? c.name : "")).filter(Boolean).join("\n")

  const toInfo = (card: Extract<ChatItem, { kind: "subagent" }>): SubagentInfo => ({
    subagentId: card.subagentId,
    title: card.title,
    description: card.description,
    state: card.state,
    stopReason: card.stopReason,
    error: card.error,
    canCancel: card.canCancel,
  })

  for (const { seq, event } of events) {
    if (event.type !== "reset") lastSeq = Math.max(lastSeq, seq)
    const id = `e${seq}`
    switch (event.type) {
      case "reset":
        items = []
        state = emptyTranscript().state
        config = emptyTranscript().config
        lastSeq = 0
        terminals.clear()
        terminalTools.clear()
        break
      case "state":
        state = event.state
        break
      case "config":
        config = event.config
        break
      case "user_prompt":
        items.push({ kind: "user", id, text: event.text, ...(event.images?.length && { images: event.images }), ...(event.steer && { steer: true }) })
        break
      case "terminal_snapshot": {
        const { terminalId } = event.terminal
        terminals.set(terminalId, event.terminal)
        const toolCallId = terminalTools.get(terminalId)
        const i = toolCallId === undefined ? -1 : indexWhere(item => item.kind === "tool" && item.toolCallId === toolCallId)
        const item = items[i]
        if (item?.kind !== "tool") break
        items[i] = { ...item, terminals: { ...(item.terminals ?? {}), [terminalId]: event.terminal } }
        break
      }
      case "turn_end":
        items.push({ kind: "turn_end", id, stopReason: event.stopReason })
        break
      case "error":
        items.push({ kind: "error", id, message: event.message })
        break
      case "shell_start":
        items.push({ kind: "shell", id, shellId: event.shellId, command: event.command, share: event.share, lines: [], dropped: 0, result: null })
        break
      case "shell_output":
      case "shell_end": {
        const i = indexWhere(item => item.kind === "shell" && item.shellId === event.shellId)
        const item = items[i]
        if (item?.kind !== "shell" || item.result) break
        items[i] = event.type === "shell_end"
          ? { ...item, lines: event.result.lines, dropped: event.result.dropped, result: event.result }
          : { ...item, lines: event.lines, dropped: event.dropped }
        break
      }
      case "permission_request":
        items.push({
          kind: "permission",
          id,
          requestId: event.requestId,
          title: event.toolCall.title ?? "Permission requested",
          options: event.options,
          status: "pending",
          optionId: null,
        })
        break
      case "permission_resolved": {
        const i = indexWhere(item => item.kind === "permission" && item.requestId === event.requestId)
        const item = items[i]
        if (item?.kind === "permission") {
          items[i] = {
            ...item,
            optionId: event.optionId,
            status: event.optionId === null ? "cancelled" : event.auto ? "auto" : "answered",
          }
        }
        break
      }
      case "elicitation_request":
        items.push({
          kind: "question",
          id,
          elicitId: event.elicitId,
          message: event.message,
          fields: parseElicitationSchema(event.requestedSchema),
          status: "pending",
          content: null,
        })
        break
      case "elicitation_resolved": {
        const i = indexWhere(item => item.kind === "question" && item.elicitId === event.elicitId)
        const item = items[i]
        if (item?.kind === "question") {
          items[i] = {
            ...item,
            status: event.action === "accept" ? "answered" : event.action === "decline" ? "skipped" : "cancelled",
            content: event.action === "accept" ? (event.content ?? {}) : null,
          }
        }
        break
      }
      case "subagent_event": {
        const i = subagentIndex(event.subagentId)
        if (i < 0) break
        const card = items[i] as Extract<ChatItem, { kind: "subagent" }>
        items[i] = { ...card, child: applyEvents(card.child, [{ seq: event.event.type === "reset" ? 0 : seq, event: event.event }]) }
        break
      }
      case "update": {
        const u = event.update
        switch (u.sessionUpdate) {
          case "user_message_chunk":
          case "agent_message_chunk":
          case "agent_thought_chunk": {
            const kind = u.sessionUpdate === "user_message_chunk" ? "user" : u.sessionUpdate === "agent_message_chunk" ? "agent" : "thought"
            const c = u.content
            const chunk = c.type === "image"
              ? { image: { data: c.data, mimeType: c.mimeType } }
              : { text: c.type === "text" ? c.text : c.type === "resource_link" ? `[${c.name}](${c.uri})` : `[${c.type}]` }
            appendChunk(kind, chunk, u.messageId ?? undefined, id)
            break
          }
          case "tool_call": {
            const terminalIds = terminalRefs(u.content)
            // Refs and output arrive in either order (ACP v2 terminals RFD);
            // neither side clears the other here. A genuinely new command
            // restarts the buffer server-side, which pushes a fresh snapshot.
            for (const t of terminalIds) terminalTools.set(t, u.toolCallId)
            const i = indexWhere(item => item.kind === "tool" && item.toolCallId === u.toolCallId)
            const prev = i >= 0 ? items[i] : undefined
            const prevTerminals = prev?.kind === "tool" ? prev.terminals : undefined
            // A repeat tool_call without terminal content (a retry on the
            // same id) keeps the previous output; one with refs re-attaches
            // whatever the folded buffer already has for them.
            let itemTerminals: Record<string, TerminalSnapshot> | undefined
            if (terminalIds.length === 0) itemTerminals = prevTerminals
            else {
              const attached = terminalIds.filter(tid => terminals.has(tid))
              if (attached.length > 0 || prevTerminals) itemTerminals = { ...prevTerminals, ...Object.fromEntries(attached.map(tid => [tid, terminals.get(tid)!])) }
            }
            const item: ChatItem = {
              kind: "tool",
              id: i >= 0 ? items[i].id : id,
              toolCallId: u.toolCallId,
              title: u.title,
              toolKind: u.kind,
              status: u.status ?? "pending",
              content: u.content ?? [],
              locations: u.locations ?? [],
              rawInput: u.rawInput,
              ...(itemTerminals && { terminals: itemTerminals }),
            }
            if (i >= 0) items[i] = item
            else items.push(item)
            const adapter = adapterForTitle(u.title)
            if (adapter) {
              const ops = adapter.announce(u)
              if (ops.length > 0) {
                subagentTools.set(u.toolCallId, childIdsOf(ops))
                for (const op of ops) upsertSubagent(op.subagentId, op.patch, `${id}-${op.subagentId}`)
              }
            }
            break
          }
          case "tool_call_update": {
            const terminalIds = terminalRefs(u.content)
            for (const t of terminalIds) terminalTools.set(t, u.toolCallId)
            const i = indexWhere(item => item.kind === "tool" && item.toolCallId === u.toolCallId)
            const prev = items[i]
            if (prev?.kind !== "tool") {
              items.push({
                kind: "tool",
                id,
                toolCallId: u.toolCallId,
                title: u.title ?? "Tool call",
                toolKind: u.kind ?? undefined,
                status: u.status ?? "pending",
                content: u.content ?? [],
                locations: u.locations ?? [],
                rawInput: u.rawInput,
              })
              break
            }
            items[i] = {
              ...prev,
              title: u.title ?? prev.title,
              toolKind: u.kind ?? prev.toolKind,
              status: u.status ?? prev.status,
              content: u.content ?? prev.content,
              locations: u.locations ?? prev.locations,
              rawInput: u.rawInput ?? prev.rawInput,
              ...(u.rawOutput !== undefined && { rawOutput: u.rawOutput }),
            }
            const known = subagentTools.get(u.toolCallId)
            const progressAdapter = adapterForTitle(prev.title)
            if (known?.length && progressAdapter) {
              for (const op of progressAdapter.progress({ rawOutput: u.rawOutput }, known)) upsertSubagent(op.subagentId, op.patch, `${id}-${op.subagentId}`)
            }
            break
          }
          case "plan":
            setPlan(u.entries, undefined, id)
            break
          case "plan_update":
            if (u.plan.type === "items") setPlan(u.plan.entries, undefined, id)
            else if (u.plan.type === "markdown") setPlan([], u.plan.content, id)
            break
          case "plan_removed":
            items = items.filter(item => item.kind !== "plan")
            break
          case "config_option_update":
            config = { ...config, configOptions: u.configOptions }
            break
          case "current_mode_update":
            if (config.modes) config = { ...config, modes: { ...config.modes, currentModeId: u.currentModeId } }
            break
          case "usage_update":
            config = { ...config, usage: { used: u.used, size: u.size } }
            break
          case "notice":
            items.push({ kind: "notice", id, severity: u.severity, title: u.title, description: u.description ?? undefined })
            break
          case "subagent_update": {
            upsertSubagent(u.sessionId, foldSubagentUpdate(items[subagentIndex(u.sessionId)]
              ? toInfo(items[subagentIndex(u.sessionId)] as Extract<ChatItem, { kind: "subagent" }>)
              : null, u), id)
            break
          }
          case "session_message": {
            const childId = u.recipientSessionId ?? u.senderSessionId ?? null
            const text = messageText(u.content)
            if (!text) break
            if (childId && subagentIndex(childId) >= 0) {
              const card = items[subagentIndex(childId)] as Extract<ChatItem, { kind: "subagent" }>
              appendToChild(card, u.recipientSessionId ? "user" : "agent", text)
            } else {
              items.push({ kind: u.senderSessionId ? "agent" : "user", id, text, messageId: u.messageId })
            }
            break
          }
          case "session_message_chunk": {
            const c = u.content
            const text = c.type === "text" ? c.text : c.type === "resource_link" ? c.name : ""
            if (text) appendChunk("agent", { text }, u.messageId ?? undefined, id)
            break
          }
          default:
            break
        }
        break
      }
    }
  }
  return { items, state, config, lastSeq, terminals, terminalTools, subagentTools }
}

export function applyEvent(t: Transcript, event: AcpEvent, seq: number): Transcript {
  return applyEvents(t, [{ seq, event }])
}

// The terminalIds a tool call's content references (its `terminal` items).
// These are display anchors: output arrives separately and is attached to
// the tool call keyed by them.
function terminalRefs(content: ToolCallContent[] | null | undefined): string[] {
  if (!content) return []
  return content.filter(c => c.type === "terminal").map(c => c.terminalId)
}

// Tool kinds that change files in the working tree.
export function touchesFiles(kind: ToolKind | null | undefined): boolean {
  return kind === "edit" || kind === "delete" || kind === "move"
}

export interface AgentEdit {
  path: string
  change: "added" | "edited" | "deleted" | "moved"
  // Folded across repeats: the first old text → the last new text.
  oldText: string | null
  newText: string
}

// Files the agent changed in this session, in the order it touched them.
// Paths come from the tool calls' diff content and locations; a diff with no
// old text is a new file.
export function agentEdits(items: ChatItem[], repo: string): AgentEdit[] {
  const flat: ChatItem[] = []
  const walk = (list: ChatItem[]) => {
    for (const item of list) {
      flat.push(item)
      if (item.kind === "subagent") walk(item.child.items)
    }
  }
  walk(items)
  const at = new Map<string, number>()
  const edits: AgentEdit[] = []
  for (const item of flat) {
    if (item.kind !== "tool" || !touchesFiles(item.toolKind)) continue
    const paths: string[] = []
    let added = false
    const diffs: Extract<ToolCallContent, { type: "diff" }>[] = []
    for (const c of item.content) {
      if (c.type !== "diff") continue
      diffs.push(c)
      if (c.oldText == null) added = true
    }
    for (const c of diffs) {
      const rel = repoRelative(repo, c.path)
      if (rel) paths.push(rel)
    }
    for (const loc of item.locations) {
      const rel = repoRelative(repo, loc.path)
      if (rel) paths.push(rel)
    }
    const change: AgentEdit["change"] = item.toolKind === "delete" ? "deleted" : item.toolKind === "move" ? "moved" : added ? "added" : "edited"
    for (const rel of paths) {
      const diff = diffs.find(c => repoRelative(repo, c.path) === rel)
      const i = at.get(rel)
      if (i === undefined) {
        at.set(rel, edits.length)
        edits.push({ path: rel, change, oldText: diff?.oldText ?? null, newText: diff?.newText ?? "" })
      } else if (diff) {
        edits[i] = { ...edits[i], newText: diff.newText }
      }
    }
  }
  return edits
}

// An agent path (absolute, or relative to the repo) as a repo-relative
// path, or null when it's outside the repo.
export function repoRelative(repo: string, filePath: string): string | null {
  const root = repo.replace(/\/+$/, "")
  let rel: string
  if (filePath.startsWith("/")) {
    if (!filePath.startsWith(root + "/")) return null
    rel = filePath.slice(root.length + 1)
  } else {
    rel = filePath.replace(/^\.\//, "")
  }
  if (!rel || rel.split("/").includes("..")) return null
  return rel
}
