import type { AgentSessionSummary } from "@/lib/acp/types"
import type { ActionName, ActionPayload, Branch, Project, StashEntry, Worktree } from "@/lib/git/types"
import type { Settings, SettingsPatch } from "@/lib/settings/types"
import { timeAgo } from "@/lib/time-ago"
import { fuzzyMatch, queryTerms } from "./fuzzy"

export interface Command {
  id: string
  label: string
  detail?: string
  run?: () => void
  children?: Command[]
  loading?: boolean
  input?: (text: string) => void
  placeholder?: string
  inputOptional?: boolean
  onEnter?: () => void
}

export interface CommandContext {
  repoPath: string
  projectDir: string
  busy: boolean
  branch: string
  upstream: boolean
  hasTrackedChanges: boolean
  sessions: { list: AgentSessionSummary[]; loading: boolean; load: () => void; open: (id: string) => void; create: () => void }
  agents: { list: { id: string; name: string }[]; current: string; load: () => void; pick: (id: string) => void }
  projects: Project[]
  switchProject: (dir: string) => void
  worktrees: Worktree[]
  loadWorktrees: () => void
  switchWorktree: (path: string) => void
  newWorktree: () => void
  branches: Branch[]
  loadBranches: () => void
  switchBranch: (name: string) => void
  runAction: (action: ActionName, payload?: ActionPayload) => void
  pull: (rebase: boolean) => void
  push: () => void
  stashes: StashEntry[]
  loadStashes: () => void
  activeFile: { path: string; canEdit: boolean; editing: boolean; deleted: boolean } | null
  newFile: () => void
  toggleEdit: () => void
  deleteFile: (path: string) => void
  plugins: { id: string; name: string }[]
  openPlugin: (id: string) => void
  settings: Settings
  updateSettings: (patch: SettingsPatch) => void
  openSettings: () => void
  openHelp: () => void
}

const onOff = (on: boolean) => (on ? "On" : "Off")

const trimSlash = (path: string) => path.replace(/\/+$/, "")

function choices<T extends string>(id: string, label: string, current: T, values: readonly T[], pick: (value: T) => void): Command {
  return {
    id,
    label,
    detail: current,
    children: values.map(value => ({ id: `${id}.${value}`, label: value, detail: value === current ? "current" : undefined, run: () => pick(value) })),
  }
}

function toggle(id: string, label: string, on: boolean, set: (on: boolean) => void): Command {
  return { id, label, detail: onOff(on), run: () => set(!on) }
}

function repoCommands(c: CommandContext): Command[] {
  const elsewhere = (path: string) => trimSlash(path) !== trimSlash(c.repoPath)
  const list: (Command | false)[] = [
    {
      id: "sessions.open",
      label: "Sessions: Open…",
      onEnter: c.sessions.load,
      loading: c.sessions.loading,
      children: c.sessions.list.map(s => ({
        id: `sessions.open.${s.sessionId}`,
        label: s.title,
        detail: [s.live && "open", s.updatedAt && timeAgo(s.updatedAt)].filter(Boolean).join(" · "),
        run: () => c.sessions.open(s.sessionId),
      })),
    },
    { id: "sessions.new", label: "Sessions: New", run: c.sessions.create },
    c.agents.list.length !== 1 && {
      id: "sessions.agent",
      label: "Sessions: Switch Agent…",
      onEnter: c.agents.load,
      children: c.agents.list.map(a => ({
        id: `sessions.agent.${a.id}`,
        label: a.name,
        detail: a.id === c.agents.current ? "current" : undefined,
        run: () => c.agents.pick(a.id),
      })),
    },
    {
      id: "worktree.switch",
      label: "Worktree: Switch…",
      onEnter: c.loadWorktrees,
      children: c.worktrees.filter(w => !w.bare && !w.prunable && elsewhere(w.path)).map(w => ({
        id: `worktree.switch.${w.path}`,
        label: w.branch ?? w.head.slice(0, 7),
        detail: w.path,
        run: () => c.switchWorktree(w.path),
      })),
    },
    { id: "worktree.new", label: "Worktree: New…", run: c.newWorktree },
    !c.busy && {
      id: "branch.switch",
      label: "Branch: Switch…",
      onEnter: c.loadBranches,
      children: c.branches.filter(b => !b.current).map(b => {
        const other = b.worktree && elsewhere(b.worktree) ? b.worktree : undefined
        return {
          id: `branch.switch.${b.name}`,
          label: b.name,
          detail: other ? `open worktree ${other}` : b.subject,
          run: () => (other ? c.switchWorktree(other) : c.switchBranch(b.name)),
        }
      }),
    },
    !c.busy && {
      id: "branch.new",
      label: "Branch: New…",
      placeholder: "Branch name",
      input: (branch: string) => c.runAction("createBranch", { branch, checkout: true }),
    },
    !c.busy && { id: "git.fetch", label: "Git: Fetch", run: () => c.runAction("fetch") },
    !c.busy && c.upstream && { id: "git.pull", label: "Git: Pull", run: () => c.pull(false) },
    !c.busy && c.upstream && { id: "git.pullRebase", label: "Git: Pull (rebase)", run: () => c.pull(true) },
    !c.busy && !!c.branch && { id: "git.push", label: "Git: Push", run: c.push },
    !c.busy && c.hasTrackedChanges && {
      id: "git.stash",
      label: "Git: Stash…",
      placeholder: "Stash message (optional)",
      inputOptional: true,
      input: (message: string) => c.runAction("stash", { message, includeUntracked: false }),
    },
    !c.busy && c.stashes.length > 0 && {
      id: "git.stashPop",
      label: "Git: Pop Stash…",
      onEnter: c.loadStashes,
      children: c.stashes.map(s => ({
        id: `git.stashPop.${s.sha}`,
        label: `${s.index}: ${s.message}`,
        detail: timeAgo(s.date),
        run: () => c.runAction("stashPop", { index: s.index }),
      })),
    },
    { id: "file.new", label: "File: New…", run: c.newFile },
  ]
  return list.filter((command): command is Command => !!command)
}

function fileCommands({ activeFile, toggleEdit, deleteFile }: CommandContext): Command[] {
  if (!activeFile || activeFile.deleted) return []
  const edit: Command[] = activeFile.canEdit
    ? [{ id: "file.edit", label: activeFile.editing ? "File: Stop Editing Active" : "File: Edit Active", detail: activeFile.path, run: toggleEdit }]
    : []
  return [...edit, { id: "file.delete", label: "File: Delete Active", detail: activeFile.path, run: () => deleteFile(activeFile.path) }]
}

export function buildCommands(c: CommandContext): Command[] {
  const { agent, viewer, git, notifications, theme, keyboard } = c.settings
  const others = c.projects.filter(p => p.dir !== c.projectDir)
  return [
    ...(c.repoPath ? repoCommands(c) : []),
    ...(c.repoPath ? fileCommands(c) : []),
    ...(others.length > 0
      ? [{
          id: "projects.switch",
          label: "Projects: Switch…",
          children: others.map(p => ({ id: `projects.switch.${p.dir}`, label: p.name, detail: p.dir, run: () => c.switchProject(p.dir) })),
        }]
      : []),
    ...(c.repoPath && c.plugins.length > 0
      ? [{
          id: "plugins.open",
          label: "Plugins: Open…",
          children: c.plugins.map(p => ({ id: `plugins.open.${p.id}`, label: p.name, run: () => c.openPlugin(p.id) })),
        }]
      : []),
    { id: "settings.open", label: "Settings: Open", run: c.openSettings },
    { id: "help.keyboard", label: "Help: Keyboard Shortcuts", detail: "?", run: c.openHelp },
    choices("settings.theme", "Settings: Theme…", theme, ["light", "dark", "system"], value => c.updateSettings({ theme: value })),
    choices("settings.diffView", "Settings: Default Diff View…", viewer.defaultDiffView, ["split", "unified"], value => c.updateSettings({ viewer: { defaultDiffView: value } })),
    choices("settings.diffMode", "Settings: Default Diff Display…", viewer.diffMode, ["compact", "full", "gutter"], value => c.updateSettings({ viewer: { diffMode: value } })),
    toggle("settings.ignoreWhitespace", "Settings: Ignore Whitespace", viewer.ignoreWhitespace, on => c.updateSettings({ viewer: { ignoreWhitespace: on } })),
    toggle("settings.wordDiff", "Settings: Word Diff", viewer.wordDiff, on => c.updateSettings({ viewer: { wordDiff: on } })),
    toggle("settings.syntaxHighlight", "Settings: Diff Syntax Highlighting", viewer.syntaxHighlight, on => c.updateSettings({ viewer: { syntaxHighlight: on } })),
    toggle("settings.renderMarkdown", "Settings: Render Markdown", viewer.renderMarkdown, on => c.updateSettings({ viewer: { renderMarkdown: on } })),
    toggle("settings.confirmPush", "Settings: Confirm Push", git.confirmPush, on => c.updateSettings({ git: { confirmPush: on } })),
    toggle("settings.keyboard", "Settings: Keyboard Navigation", keyboard.enabled, on => c.updateSettings({ keyboard: { enabled: on } })),
    toggle("settings.vimKeys", "Settings: Vim Keys", keyboard.vim, on => c.updateSettings({ keyboard: { vim: on } })),
    toggle("settings.autoApprove", "Settings: Auto Approve by Default", agent.autoApproveDefault, on => c.updateSettings({ agent: { autoApproveDefault: on } })),
    {
      id: "settings.notifications",
      label: "Settings: Notifications…",
      children: [
        toggle("settings.notifications.done", "Agent finished", notifications.done, on => c.updateSettings({ notifications: { done: on } })),
        toggle("settings.notifications.waiting", "Agent waiting", notifications.waiting, on => c.updateSettings({ notifications: { waiting: on } })),
        toggle("settings.notifications.error", "Agent error", notifications.error, on => c.updateSettings({ notifications: { error: on } })),
        toggle("settings.notifications.sound", "Sound", notifications.sound, on => c.updateSettings({ notifications: { sound: on } })),
      ],
    },
  ]
}

export interface MatchedCommand {
  command: Command
  positions: number[]
}

export function filterCommands(commands: Command[], text: string): MatchedCommand[] {
  const terms = queryTerms(text)
  if (terms.length === 0) return commands.map(command => ({ command, positions: [] }))
  return commands
    .flatMap(command => {
      const match = fuzzyMatch(terms, command.label)
      return match ? [{ command, ...match }] : []
    })
    .sort((a, b) => b.score - a.score)
}
