import { describe, expect, it, vi } from "vitest"
import { DEFAULT_SETTINGS } from "@/lib/settings/types"
import { buildCommands, type CommandContext, filterCommands } from "./commands"

const noop = vi.fn()

const base: CommandContext = {
  repoPath: "/repo",
  projectDir: "/repo",
  busy: false,
  branch: "main",
  upstream: true,
  hasTrackedChanges: true,
  sessions: { list: [], loading: false, load: noop, open: noop, create: noop },
  agents: { list: [], current: "", load: noop, pick: noop },
  projects: [],
  switchProject: noop,
  worktrees: [],
  loadWorktrees: noop,
  switchWorktree: noop,
  newWorktree: noop,
  branches: [],
  loadBranches: noop,
  switchBranch: noop,
  runAction: noop,
  pull: noop,
  push: noop,
  stashes: [],
  loadStashes: noop,
  activeFile: null,
  newFile: noop,
  toggleEdit: noop,
  deleteFile: noop,
  plugins: [],
  openPlugin: noop,
  settings: DEFAULT_SETTINGS,
  updateSettings: noop,
  openSettings: noop,
  openHelp: noop,
}

const ids = (patch: Partial<CommandContext> = {}) => buildCommands({ ...base, ...patch }).map(c => c.id)

describe("buildCommands", () => {
  it("hides what cannot run", () => {
    const list = ids()
    for (const id of ["file.edit", "file.delete", "plugins.open", "git.stashPop"]) expect(list).not.toContain(id)
  })

  it("shows them once they can run", () => {
    const list = ids({
      activeFile: { path: "a.ts", canEdit: true, editing: false, deleted: false },
      plugins: [{ id: "p", name: "P" }],
      stashes: [{ index: 0, sha: "abc", message: "wip", date: new Date().toISOString() }],
    })
    for (const id of ["file.edit", "file.delete", "plugins.open", "git.stashPop"]) expect(list).toContain(id)
  })

  it("hides git actions while busy and repo commands without a repo", () => {
    expect(ids({ busy: true })).not.toContain("git.push")
    expect(ids({ repoPath: "" })).not.toContain("git.fetch")
  })

  it("offers agent switching unless only one is configured", () => {
    const agents = (n: number) => ({ ...base.agents, list: [{ id: "a", name: "A" }, { id: "b", name: "B" }].slice(0, n) })
    expect(ids({ agents: agents(2) })).toContain("sessions.agent")
    expect(ids({ agents: agents(1) })).not.toContain("sessions.agent")
  })
})

describe("filterCommands", () => {
  it("keeps order without text and ranks by label with it", () => {
    const commands = buildCommands(base)
    expect(filterCommands(commands, " ").map(m => m.command)).toEqual(commands)
    expect(filterCommands(commands, "git push")[0].command.id).toBe("git.push")
    expect(filterCommands(commands, "zzzz")).toEqual([])
  })
})
