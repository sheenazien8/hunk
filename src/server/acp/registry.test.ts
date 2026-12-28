import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs"
import os from "os"
import path from "path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { AcpEvent } from "@/lib/acp/types"
import { loadAgents } from "./config"
import { getSession, listLiveSessions, listPastSessions, openSession, promptBlocks, promptImages, runAction, stopAll } from "./registry"
import type { AgentSession } from "./session"

const fakeAgent = path.resolve(__dirname, "../../../test/fake-acp-agent.mjs")
let tmp: string

beforeAll(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), "hunk-acp-"))
  const config = path.join(tmp, "acp.config.json")
  writeFileSync(config, JSON.stringify({ agents: [{ id: "fake", name: "Fake", command: [process.execPath, fakeAgent] }] }))
  process.env.HUNK_ACP_CONFIG = config
})

afterAll(async () => {
  await stopAll()
  rmSync(tmp, { recursive: true, force: true })
})

function repoDir(name: string) {
  const dir = path.join(tmp, name)
  mkdirSync(dir, { recursive: true })
  return dir
}

// Resolves with every event up to (and including) the first that matches.
function waitFor(session: AgentSession, match: (e: AcpEvent) => boolean, timeout = 5000): Promise<AcpEvent[]> {
  const seen: AcpEvent[] = []
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe()
      reject(new Error(`timed out; saw ${JSON.stringify(seen.map(e => e.type))}`))
    }, timeout)
    const unsubscribe = session.subscribe(({ event }) => {
      seen.push(event)
      if (match(event)) {
        clearTimeout(timer)
        unsubscribe()
        resolve(seen)
      }
    }, () => {})
  })
}

const isTurnEnd = (e: AcpEvent) => e.type === "turn_end"

// 1x1 PNG / the start of a JPEG
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString("base64")

async function withSettings(settings: unknown, fn: () => Promise<void>) {
  const prev = process.env.HUNK_SETTINGS_PATH
  const file = path.join(tmp, `settings-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(settings))
  process.env.HUNK_SETTINGS_PATH = file
  try {
    await fn()
  } finally {
    process.env.HUNK_SETTINGS_PATH = prev
  }
}

describe("config", () => {
  it("falls back to claude-agent-acp for a missing file", async () => {
    expect(await loadAgents(path.join(tmp, "nope.json"))).toEqual([{ id: "claude", name: "Claude", command: ["claude-agent-acp"] }])
  })

  it("drops malformed entries", async () => {
    const file = path.join(tmp, "bad.json")
    writeFileSync(file, JSON.stringify({ agents: [{ id: "x", name: "X", command: [] }, { id: "ok", name: "OK", command: ["a"] }] }))
    expect((await loadAgents(file)).map(a => a.id)).toEqual(["ok"])
  })
})

describe("promptBlocks", () => {
  it("adds one resource link per mentioned file", () => {
    expect(promptBlocks("/r/repo", "fix @a.ts", ["a.ts", "src/b.ts", "a.ts"])).toEqual([
      { type: "text", text: "fix @a.ts" },
      { type: "resource_link", name: "a.ts", uri: "file:///r/repo/a.ts" },
      { type: "resource_link", name: "src/b.ts", uri: "file:///r/repo/src/b.ts" },
    ])
  })

  it("rejects paths outside the repo", () => {
    expect(() => promptBlocks("/r/repo", "x", ["../etc/passwd"])).toThrow(/Invalid file path/)
  })

  it("adds one image block per attached image, and no empty text", () => {
    const image = { data: PNG, mimeType: "image/png" }
    expect(promptBlocks("/r/repo", "look", [], [image])).toEqual([{ type: "text", text: "look" }, { type: "image", ...image }])
    expect(promptBlocks("/r/repo", "  ", [], [image])).toEqual([{ type: "image", ...image }])
  })
})

describe("promptImages", () => {
  it("accepts allowlisted types whose bytes match", () => {
    expect(promptImages(undefined)).toEqual([])
    expect(promptImages([{ data: PNG, mimeType: "image/png" }, { data: JPEG, mimeType: "image/jpeg" }])).toHaveLength(2)
  })

  it("rejects anything else", () => {
    expect(() => promptImages("x")).toThrow(/Invalid images/)
    expect(() => promptImages([{ data: PNG }])).toThrow(/invalid/)
    expect(() => promptImages([{ data: PNG, mimeType: "image/svg+xml" }])).toThrow(/isn't supported/)
    expect(() => promptImages([{ data: PNG, mimeType: "image/jpeg" }])).toThrow(/isn't really image\/jpeg/)
    expect(() => promptImages([{ data: "not base64!", mimeType: "image/png" }])).toThrow(/base64/)
    expect(() => promptImages([{ data: "A".repeat(8 * 1024 * 1024), mimeType: "image/png" }])).toThrow(/max 5\.0 MB/)
    expect(() => promptImages(Array(5).fill({ data: PNG, mimeType: "image/png" }))).toThrow(/At most 4/)
  })
})

describe("registry with a fake agent", () => {
  it("streams a prompt turn in order", async () => {
    const repo = repoDir("stream")
    const session = getSession(await openSession(repo, "fake"))
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "hello" })
    const events = await done
    const texts = events.flatMap(e => (e.type === "update" && e.update.sessionUpdate === "agent_message_chunk" && e.update.content.type === "text" ? [e.update.content.text] : []))
    expect(events[0]).toEqual({ type: "user_prompt", text: "hello" })
    expect(texts).toEqual(["Hel", "lo"])
    expect(events.at(-1)).toEqual({ type: "turn_end", stopReason: "end_turn" })
    expect(session.title).toBe("hello")
    await waitFor(session, e => e.type === "state" && !e.state.busy).catch(() => {})
    expect(session.busy).toBe(false)
  })

  it("rejects a second prompt while busy", async () => {
    const session = getSession(await openSession(repoDir("busy"), "fake"))
    await runAction(session, { action: "prompt", text: "wait" })
    await expect(runAction(session, { action: "prompt", text: "hello" })).rejects.toThrow(/still working/)
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "cancel" })
    expect((await done).at(-1)).toEqual({ type: "turn_end", stopReason: "cancelled" })
  })

  it("waits for a permission answer", async () => {
    const session = getSession(await openSession(repoDir("perm"), "fake"))
    const asked = waitFor(session, e => e.type === "permission_request")
    await runAction(session, { action: "prompt", text: "edit" })
    const request = (await asked).at(-1) as Extract<AcpEvent, { type: "permission_request" }>
    expect(session.pendingCount).toBe(1)
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "permission", requestId: request.requestId, optionId: "yes" })
    const events = await done
    expect(events).toContainEqual({ type: "permission_resolved", requestId: request.requestId, optionId: "yes", auto: false })
    expect(events.some(e => e.type === "update" && e.update.sessionUpdate === "tool_call_update" && e.update.status === "completed")).toBe(true)
    await expect(runAction(session, { action: "permission", requestId: request.requestId, optionId: "yes" })).rejects.toThrow(/already answered/)
  })

  it("auto mode answers without a pending request", async () => {
    const session = getSession(await openSession(repoDir("auto"), "fake"))
    await runAction(session, { action: "autoApprove", enabled: true })
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "edit" })
    const events = await done
    expect(events.some(e => e.type === "permission_resolved" && e.auto && e.optionId === "yes")).toBe(true)
    expect(session.pendingCount).toBe(0)
  })

  it("starts in auto mode when settings say so", async () => {
    await withSettings({ agent: { autoApproveDefault: true } }, async () => {
      const session = getSession(await openSession(repoDir("auto-default"), "fake"))
      // No off → on in the log: the first state already has it.
      const states = session.since(0).events.flatMap(e => (e.event.type === "state" ? [e.event.state.autoApprove] : []))
      expect(states).toEqual([true])
      const done = waitFor(session, isTurnEnd)
      await runAction(session, { action: "prompt", text: "edit" })
      const events = await done
      expect(events.some(e => e.type === "permission_resolved" && e.auto && e.optionId === "yes")).toBe(true)
      expect(session.pendingCount).toBe(0)
    })
  })

  it("replays the log after a Last-Event-ID", async () => {
    const session = getSession(await openSession(repoDir("replay"), "fake"))
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "hello" })
    await done
    const all = session.since(0)
    expect(all.reset).toBe(true)
    const tail = session.since(all.events[2].seq)
    expect(tail.reset).toBe(false)
    expect(tail.events).toEqual(all.events.slice(3))
  })

  it("lists and resumes sessions the agent knows", async () => {
    const repo = repoDir("resume")
    expect(await listLiveSessions(repo, "fake")).toEqual([])
    const listed = await listPastSessions(repo, "fake")
    expect(listed.sessions).toContainEqual(expect.objectContaining({ sessionId: "old-1", live: false, title: "Old session" }))
    expect(listed.nextCursor).toBeNull()
    const session = getSession(await openSession(repo, "fake", "old-1"))
    expect(session.title).toBe("Old session")
    const replayed = session.since(0).events.flatMap(({ event }) => (event.type === "update" ? [event.update.sessionUpdate] : []))
    expect(replayed).toEqual(["user_message_chunk", "agent_message_chunk"])
    expect((await listLiveSessions(repo, "fake")).map(s => s.sessionId)).toEqual(["old-1"])
    expect((await listPastSessions(repo, "fake")).sessions.some(s => s.sessionId === "old-1")).toBe(false)
  })

  it("pages past sessions across the agent's own pages", async () => {
    const repo = repoDir("many")
    const ids: string[] = []
    let cursor: string | null | undefined
    let pages = 0
    do {
      const page = await listPastSessions(repo, "fake", cursor)
      ids.push(...page.sessions.map(s => s.sessionId))
      cursor = page.nextCursor
      pages++
    } while (cursor)
    expect(pages).toBe(2)
    expect(ids).toEqual(Array.from({ length: 45 }, (_, i) => `m${i}`))
  })

  it("disconnects sessions when the agent exits", async () => {
    const session = getSession(await openSession(repoDir("crash"), "fake"))
    const gone = waitFor(session, e => e.type === "state" && !e.state.connected)
    await runAction(session, { action: "prompt", text: "crash" })
    const events = await gone
    expect(events.some(e => e.type === "error" && /exited/.test(e.message))).toBe(true)
    expect(() => getSession(session.id)).toThrow(/not found/)
  })

  it("tracks and changes the agent's settings", async () => {
    const session = getSession(await openSession(repoDir("config"), "fake"))
    expect(session.config.configOptions.map(o => o.id)).toEqual(["model", "fast"])
    expect(session.config.modes?.currentModeId).toBe("ask")
    expect(session.since(0).events.some(e => e.event.type === "config")).toBe(true)

    await runAction(session, { action: "setConfig", configId: "model", value: "big" })
    await runAction(session, { action: "setConfig", configId: "fast", value: true })
    await runAction(session, { action: "setMode", modeId: "code" })
    expect(session.config.configOptions.find(o => o.id === "model")?.currentValue).toBe("big")
    expect(session.config.configOptions.find(o => o.id === "fast")?.currentValue).toBe(true)
    expect(session.config.modes?.currentModeId).toBe("code")
    const last = session.since(0).events.at(-1)?.event
    expect(last).toMatchObject({ type: "config", config: { modes: { currentModeId: "code" } } })

    await expect(runAction(session, { action: "setConfig", configId: "nope", value: "x" })).rejects.toThrow(/Unknown setting/)
    await expect(runAction(session, { action: "setConfig", configId: "fast", value: "yes" })).rejects.toThrow(/Wrong value type/)
    await expect(runAction(session, { action: "setMode", modeId: "nope" })).rejects.toThrow(/Unknown mode/)
  })

  it("sends attached images to the agent and logs them with the prompt", async () => {
    const session = getSession(await openSession(repoDir("images"), "fake"))
    expect(session.state.images).toBe(true)
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "image", images: [{ data: PNG, mimeType: "image/png" }] })
    const events = await done
    expect(events[0]).toEqual({ type: "user_prompt", text: "image", images: [{ data: PNG, mimeType: "image/png" }] })
    const contents = events.flatMap(e => (e.type === "update" && e.update.sessionUpdate === "agent_message_chunk" ? [e.update.content] : []))
    expect(contents).toEqual([
      { type: "text", text: `got image/png ${PNG.length}` },
      { type: "image", mimeType: "image/png", data: expect.any(String) },
    ])
  })

  it("replaces an oversized agent image with a placeholder", async () => {
    const session = getSession(await openSession(repoDir("huge"), "fake"))
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "huge" })
    const chunk = (await done).find(e => e.type === "update" && e.update.sessionUpdate === "agent_message_chunk")
    expect(chunk).toMatchObject({ update: { content: { type: "text", text: expect.stringMatching(/^\[image: image\/png, 6\.0 MB — too large to show\]$/) } } })
  })

  it("refuses images for an agent without image prompts", async () => {
    const session = getSession(await openSession(repoDir("noimg"), "fake"))
    expect(session.state.images).toBe(false)
    await expect(runAction(session, { action: "prompt", text: "x", images: [{ data: PNG, mimeType: "image/png" }] })).rejects.toThrow(/Fake doesn't accept images/)
    expect(session.busy).toBe(false)
  })

  it("close removes the session", async () => {
    const session = getSession(await openSession(repoDir("close"), "fake"))
    await runAction(session, { action: "close" })
    expect(() => getSession(session.id)).toThrow(/not found/)
  })

  it("answers an elicitation", async () => {
    const session = getSession(await openSession(repoDir("elicitation"), "fake"))
    const asked = waitFor(session, e => e.type === "elicitation_request")
    await runAction(session, { action: "prompt", text: "question" })
    const request = (await asked).at(-1) as Extract<AcpEvent, { type: "elicitation_request" }>
    expect(session.pendingCount).toBe(1)
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "elicitation", elicitId: request.elicitId, response: "accept", answers: { question_0: "Red" } })
    const events = await done
    expect(events).toContainEqual(expect.objectContaining({ type: "elicitation_resolved", elicitId: request.elicitId, action: "accept", content: { question_0: "Red" } }))
    expect(events.some(e => e.type === "update" && e.update.sessionUpdate === "tool_call_update" && e.update.status === "completed")).toBe(true)
  })

  it("declines and cancels elicitations", async () => {
    const session = getSession(await openSession(repoDir("elicitation-decline"), "fake"))
    const asked = waitFor(session, e => e.type === "elicitation_request")
    await runAction(session, { action: "prompt", text: "question" })
    const request = (await asked).at(-1) as Extract<AcpEvent, { type: "elicitation_request" }>
    const done = waitFor(session, e => e.type === "turn_end" || e.type === "elicitation_resolved")
    await runAction(session, { action: "elicitation", elicitId: request.elicitId, response: "decline" })
    expect((await done).some(e => e.type === "elicitation_resolved" && e.elicitId === request.elicitId && e.action === "decline")).toBe(true)
  })

  it("refuses to answer an unknown or already-answered elicitation", async () => {
    await expect(runAction(getSession(await openSession(repoDir("elicitation-unknown"), "fake")), { action: "elicitation", elicitId: "nope", response: "accept" })).rejects.toThrow(/already answered/)
    const session = getSession(await openSession(repoDir("elicitation-twice"), "fake"))
    const asked = waitFor(session, e => e.type === "elicitation_request")
    await runAction(session, { action: "prompt", text: "question" })
    const request = (await asked).at(-1) as Extract<AcpEvent, { type: "elicitation_request" }>
    await runAction(session, { action: "elicitation", elicitId: request.elicitId, response: "accept", answers: { question_0: "Blue" } })
    await expect(runAction(session, { action: "elicitation", elicitId: request.elicitId, response: "accept" })).rejects.toThrow(/already answered/)
  })

  it("cancels pending elicitations when the turn is cancelled", async () => {
    const session = getSession(await openSession(repoDir("elicitation-cancel"), "fake"))
    const asked = waitFor(session, e => e.type === "elicitation_request")
    await runAction(session, { action: "prompt", text: "question" })
    const request = (await asked).at(-1) as Extract<AcpEvent, { type: "elicitation_request" }>
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "cancel" })
    expect((await done).some(e => e.type === "elicitation_resolved" && e.elicitId === request.elicitId && e.action === "cancel")).toBe(true)
  })

  it("auto mode does not auto-answer questions", async () => {
    const session = getSession(await openSession(repoDir("elicitation-auto"), "fake"))
    await runAction(session, { action: "autoApprove", enabled: true })
    const asked = waitFor(session, e => e.type === "elicitation_request")
    await runAction(session, { action: "prompt", text: "question" })
    const request = (await asked).at(-1) as Extract<AcpEvent, { type: "elicitation_request" }>
    expect(session.pendingCount).toBe(1)
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "elicitation", elicitId: request.elicitId, response: "cancel" })
    await done
  })

  it("shows a bash tool call's terminal output as snapshots (pi-style metas)", async () => {
    const session = getSession(await openSession(repoDir("terminal"), "fake"))
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "bash" })
    const events = await done
    const snapshots = events.filter((e): e is Extract<AcpEvent, { type: "terminal_snapshot" }> => e.type === "terminal_snapshot")
    // tool_call meta, output delta, then output + exit in the completion
    expect(snapshots.map(s => [s.terminal.command, s.terminal.text])).toEqual([
      ["echo hello", ""],
      ["echo hello", "hello\n"],
      ["echo hello", "hello\nworld\n"],
    ])
    expect(snapshots.at(-1)?.terminal.exit).toEqual({ exitCode: 0, signal: null })
    expect(snapshots[0].terminal.cwd).toBe(session.repo)
    // The tool call still streams so the UI has something to attach to
    expect(events.some(e => e.type === "update" && e.update.sessionUpdate === "tool_call" && e.update.content?.some(c => c.type === "terminal"))).toBe(true)
    // The buffer survives for later subscribers (resumed clients)
    expect(session.terminals.get("bash-1")).toMatchObject({ text: "hello\nworld\n", command: "echo hello" })
  })

  it("parses v2 terminal_update/terminal_output_chunk notifications", async () => {
    // SDK 1.5's zod validation drops unknown update kinds in transport, so
    // end-to-end v2 arrivals cannot happen with this SDK; the parsing is
    // exercised in terminal-updates.test.ts instead. Here only the fake
    // agent's typed tool call goes through, proving the ref path.
    const session = getSession(await openSession(repoDir("v2terminal"), "fake"))
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "v2terminal" })
    const events = await done
    expect(events.some(e => e.type === "update" && e.update.sessionUpdate === "tool_call" && e.update.content?.some(c => c.type === "terminal" && c.terminalId === "v2-1"))).toBe(true)
  })
})

describe("shell commands", () => {
  const ended = (e: AcpEvent) => e.type === "shell_end"
  const resultOf = (events: AcpEvent[]) => (events.at(-1) as Extract<AcpEvent, { type: "shell_end" }>).result

  async function shell(session: AgentSession, command: string, share?: boolean) {
    const done = waitFor(session, ended)
    await runAction(session, { action: "shell", command, share })
    return done
  }

  it("runs in the repo and reports the real output", async () => {
    const repo = repoDir("shell-run")
    const session = getSession(await openSession(repo, "fake"))
    const events = await shell(session, "pwd; echo err >&2; exit 3", true)
    expect(events[0]).toMatchObject({ type: "shell_start", command: "pwd; echo err >&2; exit 3", share: true })
    expect(resultOf(events)).toMatchObject({ lines: [repo, "err"], dropped: 0, exitCode: 3, signal: null, timedOut: false })
    expect(session.shell).toBeNull()
  })

  it("keeps the last 150 lines", async () => {
    const session = getSession(await openSession(repoDir("shell-tail"), "fake"))
    const result = resultOf(await shell(session, "seq 1 1000"))
    expect(result.lines).toHaveLength(150)
    expect(result.lines[0]).toBe("851")
    expect(result.dropped).toBe(850)
  })

  it("runs while the agent is busy, one command at a time", async () => {
    const session = getSession(await openSession(repoDir("shell-busy"), "fake"))
    await runAction(session, { action: "prompt", text: "wait" })
    const started = waitFor(session, e => e.type === "shell_start")
    await runAction(session, { action: "shell", command: "sleep 30", share: true })
    const start = (await started).at(-1) as Extract<AcpEvent, { type: "shell_start" }>
    await expect(runAction(session, { action: "shell", command: "ls" })).rejects.toThrow(/still running/)
    const done = waitFor(session, ended)
    await runAction(session, { action: "shellStop", shellId: start.shellId })
    expect(resultOf(await done)).toMatchObject({ signal: "SIGTERM", exitCode: null })
    await expect(runAction(session, { action: "shellStop", shellId: start.shellId })).rejects.toThrow(/not running/)
    const turn = waitFor(session, isTurnEnd)
    await runAction(session, { action: "cancel" })
    await turn
  })

  it("sends ! output with the next prompt only, never !! output", async () => {
    const session = getSession(await openSession(repoDir("shell-share"), "fake"))
    await shell(session, "echo shared-a", true)
    await shell(session, "echo private-b", false)
    await shell(session, "echo default-private")
    await shell(session, "echo shared-c", true)

    const reply = async () => {
      const done = waitFor(session, e => e.type === "state" && !e.state.busy)
      await runAction(session, { action: "prompt", text: "echo" })
      const events = await done
      return events.flatMap(e => (e.type === "update" && e.update.sessionUpdate === "agent_message_chunk" && e.update.content.type === "text" ? [e.update.content.text] : [])).join("")
    }
    const first = await reply()
    expect(first).toContain("$ echo shared-a\nshared-a")
    expect(first).toContain("$ echo shared-c\nshared-c")
    expect(first).not.toContain("private-b")
    expect(first).not.toContain("default-private")
    expect(await reply()).toBe("")
  })

  it("close kills a running command", async () => {
    const session = getSession(await openSession(repoDir("shell-close"), "fake"))
    const pidFile = path.join(tmp, "shell-close.pid")
    const started = waitFor(session, e => e.type === "shell_start")
    await runAction(session, { action: "shell", command: `sleep 30 & echo $! > ${pidFile}; wait` })
    await started
    await new Promise(r => setTimeout(r, 200))
    const pid = Number(readFileSync(pidFile, "utf-8"))
    await runAction(session, { action: "close" })
    await new Promise(r => setTimeout(r, 200))
    expect(() => process.kill(pid, 0)).toThrow()
    expect(session.since(0).events.some(e => e.event.type === "shell_end")).toBe(true)
  })

  it("takes its line limit and timeout from the env", async () => {
    const session = getSession(await openSession(repoDir("shell-env"), "fake"))
    process.env.HUNK_SHELL_MAX_LINES = "10"
    process.env.HUNK_SHELL_TIMEOUT = "1"
    try {
      const lines = resultOf(await shell(session, "seq 1 100"))
      expect(lines.lines).toEqual(Array.from({ length: 10 }, (_, i) => String(91 + i)))
      expect(lines.dropped).toBe(90)
      expect(resultOf(await shell(session, "sleep 30"))).toMatchObject({ timedOut: true, signal: "SIGTERM" })
      process.env.HUNK_SHELL_MAX_LINES = "nope"
      expect(resultOf(await shell(session, "seq 1 200")).lines).toHaveLength(150)
    } finally {
      delete process.env.HUNK_SHELL_MAX_LINES
      delete process.env.HUNK_SHELL_TIMEOUT
    }
  })

  it("takes its limits from settings, with env overriding them", async () => {
    const session = getSession(await openSession(repoDir("shell-settings"), "fake"))
    await withSettings({ agent: { shellMaxLines: 5 } }, async () => {
      try {
        expect(resultOf(await shell(session, "seq 1 100")).lines).toEqual(["96", "97", "98", "99", "100"])
        process.env.HUNK_SHELL_MAX_LINES = "7"
        expect(resultOf(await shell(session, "seq 1 100")).lines).toHaveLength(7)
      } finally {
        delete process.env.HUNK_SHELL_MAX_LINES
      }
    })
  })

  it("can be turned off", async () => {
    const session = getSession(await openSession(repoDir("shell-off"), "fake"))
    process.env.HUNK_SHELL_DISABLED = "1"
    try {
      await expect(runAction(session, { action: "shell", command: "ls", share: true })).rejects.toThrow(/disabled/)
    } finally {
      delete process.env.HUNK_SHELL_DISABLED
    }
  })
})

describe("subagent sessions", () => {
  it("announces children, routes their traffic and their permissions", async () => {
    const repo = repoDir("subagents")
    const parent = getSession(await openSession(repo, "fake"))
    const done = waitFor(parent, isTurnEnd)
    await runAction(parent, { action: "prompt", text: "subagent" })
    const events = await done

    const announces = events.flatMap(e => (e.type === "update" && e.update.sessionUpdate === "subagent_update" ? [e.update] : []))
    expect(announces.map(a => a.sessionId).slice(0, 2)).toEqual(["kid-a", "kid-b"])
    expect(announces.map(a => a.title).slice(0, 2)).toEqual(["Explore", "Review"])
    expect(parent.children.get("kid-a")?.state).toBe("idle")
    expect(parent.children.get("kid-a")?.stopReason).toBe("end_turn")
    expect(parent.children.get("kid-b")?.state).toBe("running")
    expect(parent.children.get("kid-b")?.canCancel).toBe(true)

    const mirrored = events.flatMap(e => (e.type === "subagent_event" ? [e] : []))
    expect(mirrored.some(e => e.subagentId === "kid-a" && e.event.type === "update")).toBe(true)
    expect(mirrored.some(e => e.subagentId === "kid-b" && e.event.type === "permission_request")).toBe(true)

    expect((await listLiveSessions(repo, "fake")).map(s => s.sessionId)).toEqual([parent.id])

    const request = mirrored.flatMap(e => (e.event.type === "permission_request" ? [e.event] : []))[0]
    expect(request).toBeDefined()
    const answered = waitFor(parent, e => e.type === "subagent_event" && e.subagentId === "kid-b" && e.event.type === "permission_resolved")
    await runAction(parent, { action: "permission", subagentId: "kid-b", requestId: request.requestId, optionId: "yes" })
    expect((await answered).at(-1)).toMatchObject({ subagentId: "kid-b", event: { optionId: "yes" } })
  })

  it("cancels one child only, and refuses unknown ones", async () => {
    const repo = repoDir("subagents-cancel")
    const parent = getSession(await openSession(repo, "fake"))
    await runAction(parent, { action: "prompt", text: "subagent" })
    await waitFor(parent, e => e.type === "turn_end")
    const childSession = getSession("kid-b")
    expect(childSession.parentId).toBe(parent.id)
    await runAction(parent, { action: "cancel", subagentId: "kid-b" })
    await expect(runAction(parent, { action: "cancel", subagentId: "nope" })).rejects.toThrow(/No such subagent/)
    expect(parent.children.get("kid-a")?.title).toBe("Explore")
  })
})

describe("unknown session updates", () => {
  it("keeps the session alive when the agent sends an update this SDK doesn't know", async () => {
    const session = getSession(await openSession(repoDir("unknown-update"), "fake"))
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "prompt", text: "unknown-update" })
    await done
    expect(session.connected).toBe(true)
  })
})

describe("steer", () => {
  async function busySession(name: string) {
    const session = getSession(await openSession(repoDir(name), "fake"))
    await runAction(session, { action: "prompt", text: "wait" })
    return session
  }
  const events = (session: AgentSession) => session.since(0).events.map(e => e.event)

  it("injects into the running turn", async () => {
    const session = await busySession("steer")
    await runAction(session, { action: "steer", text: "go left" })
    expect(events(session)).toContainEqual({ type: "user_prompt", text: "go left", steer: true })
    expect(session.busy).toBe(true)
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "cancel" })
    await done
    expect(events(session).filter(isTurnEnd)).toHaveLength(1)
  })

  it("prompts when idle", async () => {
    const session = getSession(await openSession(repoDir("steer-idle"), "fake"))
    const done = waitFor(session, isTurnEnd)
    await runAction(session, { action: "steer", text: "hello" })
    await done
    expect(events(session)).toContainEqual({ type: "user_prompt", text: "hello" })
  })

  it("prompts when the turn ended under it", async () => {
    const session = await busySession("steer-late")
    await runAction(session, { action: "steer", text: "hello" })
    await waitFor(session, isTurnEnd)
    expect(events(session)).toContainEqual({ type: "user_prompt", text: "hello" })
    expect(events(session).filter(isTurnEnd)).toHaveLength(2)
  })

  it("refuses without the capability", async () => {
    const session = await busySession("nosteer")
    expect(session.state.steering).toBe(false)
    await expect(runAction(session, { action: "steer", text: "x" })).rejects.toMatchObject({ status: 409 })
    await runAction(session, { action: "cancel" })
  })
})
