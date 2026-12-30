"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ConfirmDialog, useConfirm } from "@/components/ui/confirm-dialog"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AgentFrame, useAgentPanel } from "@/features/agent/agent-frame"
import { TerminalFrames } from "@/features/terminal/terminal-frames"
import { AgentPanel } from "@/features/agent/agent-panel"
import { useAgent } from "@/features/agent/use-agent"
import { useAlerts } from "@/features/notifications/use-alerts"
import { DeleteBranchDialog } from "@/features/branches/branch-dialogs"
import { BranchPicker } from "@/features/branches/branch-picker"
import { localNameOf, useBranches } from "@/features/branches/use-branches"
import { type BufferEntry, type TabKey, commitTabKey, committedStagedTabs, isFileTab, makeTabId, nextTerminalKey, pluginTabKey } from "@/features/buffer/buffer"
import { CommitBar } from "@/features/buffer/commit-bar"
import { TabBar } from "@/features/buffer/tab-bar"
import { useBuffer } from "@/features/buffer/use-buffer"
import { useEditing } from "@/features/buffer/use-editing"
import { DeletePathDialog, type DeleteRequest, DiscardDialog, type DiscardRequest, useDialog } from "@/features/changes/dialogs"
import { isDiscardAction, useGitActions } from "@/features/changes/use-git-actions"
import { useGitStatus } from "@/features/changes/use-git-status"
import { copyText } from "@/features/clipboard/use-copy-range"
import { type LineAskRequest, LineActionsProvider } from "@/features/clipboard/line-actions"
import { isBinaryFile, isImageFile } from "@/features/files/file-types"
import { focusFindInput } from "@/features/find/highlight-segments"
import { useFind } from "@/features/find/use-find"
import type { CommitActionKind, CommitActions } from "@/features/history/commit-menu"
import { useHistory } from "@/features/history/use-history"
import { type HostContext, PluginFrames } from "@/features/plugins/plugin-frames"
import { usePlugins } from "@/features/plugins/use-plugins"
import { buildCommands } from "@/features/quick-open/commands"
import { QuickOpen } from "@/features/quick-open/quick-open"
import { usePaletteSessions } from "@/features/quick-open/use-palette-sessions"
import { useQuickOpen } from "@/features/quick-open/use-quick-open"
import { SearchDialog } from "@/features/search/search-dialog"
import { useSearch } from "@/features/search/use-search"
import { defaultRepo, parentDir, selectionFromUrl, syncRepoToUrl } from "@/features/projects/projects"
import { ProjectDialog, RemoveProjectDialog } from "@/features/projects/project-dialogs"
import { useProjects } from "@/features/projects/use-projects"
import { countFilesUnder, isUnder, moveTargets, topLevelPaths } from "@/features/sidebar/file-ops"
import { MoveDialog } from "@/features/sidebar/move-dialog"
import { NewFileDialog } from "@/features/sidebar/new-file-dialog"
import { SidebarContent, type SidebarTab } from "@/features/sidebar/sidebar-content"
import { SidebarFrame } from "@/features/sidebar/sidebar-frame"
import { useFileManager } from "@/features/sidebar/use-file-manager"
import { useExpandedDirs, useSidebar } from "@/features/sidebar/use-sidebar"
import { StashMenu } from "@/features/stash/stash-menu"
import { useStash } from "@/features/stash/use-stash"
import { ForcePushDialog } from "@/features/sync/sync-dialogs"
import { SyncMenu } from "@/features/sync/sync-menu"
import { AUTO_MODE_WARNING, SettingsDialog } from "@/features/settings/settings-dialog"
import { useSettings } from "@/features/settings/use-settings"
import { applyAppearance, applyTheme, useTheme } from "@/features/theme/theme"
import { ViewerPanel, type ViewerHandlers } from "@/features/viewer/viewer-panel"
import { RepoSwitcher } from "@/features/projects/repo-switcher"
import { useWorktrees } from "@/features/worktrees/use-worktrees"
import { AddWorktreeDialog, type NewWorktree, type NewWorktreeSeed, RemoveWorktreeDialog } from "@/features/worktrees/worktree-dialogs"
import { samePath } from "@/features/worktrees/worktrees"
import { mentionableFiles } from "@/lib/acp/mentions"
import { lineContextPrompt } from "@/lib/acp/line-context"
import { countConflicts, parseConflicts, resolveConflict } from "@/lib/git/parse-conflict"
import { type ActionName, type ActionPayload, type Commit, type GitFile, type Project, type ProjectInput, PUSH_REJECTED, type Worktree } from "@/lib/git/types"
import type { PluginMessage } from "@/lib/plugins/types"
import type { SettingsPatch } from "@/lib/settings/types"
import { ActionToast } from "./action-toast"
import { AppHeader } from "./app-header"
import { KeyboardHelp } from "./keyboard-help"
import { useKeyboardNavigation } from "./use-keyboard-navigation"

// Actions that move HEAD (and usually change files with it).
const COMMIT_ACTIONS: ActionName[] = ["pull", "amend", "undoCommit", "revert", "cherryPick", "continueOperation", "abortOperation"]
// Actions that rewrite the working tree: open tabs show stale content after them.
const TREE_ACTIONS = new Set<ActionName>(["switchBranch", "createBranch", "stash", "stashPop", "stashApply", ...COMMIT_ACTIONS])
// Actions after which the branch list / stash list / history may differ.
const BRANCH_ACTIONS = new Set<ActionName>(["commit", "push", "fetch", "switchBranch", "createBranch", "deleteBranch", "addWorktree", "removeWorktree", ...COMMIT_ACTIONS])
const STASH_ACTIONS = new Set<ActionName>(["switchBranch", "stash", "stashPop", "stashApply", "stashDrop", "pull"])
const HISTORY_ACTIONS = new Set<ActionName>(["commit", "fetch", "switchBranch", "createBranch", ...COMMIT_ACTIONS])
// Actions that can fail half-way and leave the repo changed (stopped on
// conflicts): the UI must catch up even though they "failed".
const PARTIAL_ACTIONS = new Set<ActionName>(["pull", "revert", "cherryPick", "continueOperation", "abortOperation"])

// The tab key for a file a tab followed to a new path: the side git status
// now shows it on (a `git mv` stages the rename), else its raw content.
function movedTabKey(file: string, entry: BufferEntry, fresh: GitFile[] | null): TabKey {
  const raw = { file, staged: false, fromAll: true }
  if (entry.fromAll || !fresh) return raw
  const match = fresh.find(f => f.path === file && f.staged === entry.staged) ?? fresh.find(f => f.path === file)
  return match ? { file, staged: match.staged, fromAll: false, oldPath: match.oldPath } : raw
}

export function HunkApp({ appName }: { appName: string }) {
  const { isDark } = useTheme()
  const settingsErrorRef = useRef<(message: string) => void>(() => {})
  const settings = useSettings(message => settingsErrorRef.current(message))
  const projectsErrorRef = useRef<(message: string) => void>(() => {})
  const projectState = useProjects(message => projectsErrorRef.current(message))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const { defaultDiffView, renderMarkdown, diffMode, ignoreWhitespace, wordDiff, syntaxHighlight } = settings.settings.viewer
  const entryDefaults = useMemo(
    () => ({ viewMode: defaultDiffView, renderMarkdown, diffMode, ignoreWhitespace, wordDiff, syntaxHighlight }),
    [defaultDiffView, renderMarkdown, diffMode, ignoreWhitespace, wordDiff, syntaxHighlight]
  )
  // Seeded once the project list arrives (see the initial-load effect): the
  // first project, unless the URL picks another. `projectDir` is the
  // projects.json entry; `repoPath` is the worktree of it every git call runs
  // in (the project dir itself unless one is picked).
  const [projectDir, setProjectDir] = useState("")
  const [repoPath, setRepoPath] = useState("")
  const worktrees = useWorktrees(projectDir)
  const status = useGitStatus(repoPath)
  const buffer = useBuffer(repoPath, status.loading, entryDefaults)
  const { active } = buffer
  const sidebar = useSidebar()
  const dirs = useExpandedDirs()
  const find = useFind(active, buffer.update)
  const [fileSearch, setFileSearch] = useState("")
  const deleteDialog = useDialog<DeleteRequest>()
  const confirm = useConfirm()
  const askConfirm = confirm.ask
  const moveDialog = useDialog<string[]>()
  const [newFileOpen, setNewFileOpen] = useState(false)
  const discardDialog = useDialog<DiscardRequest>()
  // Add-worktree dialog: open flag, prefill, and a key so each opening
  // remounts it with that prefill.
  const [addWorktree, setAddWorktree] = useState<{ open: boolean; seed?: NewWorktreeSeed; key: number }>({ open: false, key: 0 })
  const showAddWorktree = (seed?: NewWorktreeSeed) => setAddWorktree(prev => ({ open: true, seed, key: prev.key + 1 }))
  const removeWorktreeDialog = useDialog<Worktree>()
  // Add/edit dialog: `project` set = edit; a key so each opening remounts it.
  const [projectDialog, setProjectDialog] = useState<{ open: boolean; project?: Project; key: number }>({ open: false, key: 0 })
  const [projectBusy, setProjectBusy] = useState(false)
  const removeProjectDialog = useDialog<Project>()
  const history = useHistory(repoPath)
  const branches = useBranches(repoPath)
  const stash = useStash(repoPath)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("changes")
  const deleteBranchDialog = useDialog<string>()
  const [forcePushOpen, setForcePushOpen] = useState(false)
  const repoState = status.state
  const currentBranch = status.branch || branches.current
  // HEAD is already on the upstream: amending or undoing it rewrites
  // published history.
  const headPushed = !!repoState.head && !!repoState.upstream && !repoState.gone && repoState.ahead === 0

  // The active tab is an unmerged file: the viewer shows conflict resolution.
  const conflicted = !!active && isFileTab(active) && !active.fromAll && !active.staged
    && status.files.some(f => f.path === active.file && f.status === "conflicted")

  // --- Opening files --------------------------------------------------------

  // From the All Files tree: files with uncommitted changes open their diff so
  // the view matches the Changes/Staged sections; others open raw content.
  const openFromTree = useCallback((file: string) => {
    dirs.expandAncestors(file)
    if (isImageFile(file)) {
      buffer.open({ file, staged: false, fromAll: true })
      return
    }
    const matched = status.files.find(f => f.path === file)
    buffer.open(matched
      ? { file, staged: matched.staged, fromAll: false, oldPath: matched.oldPath }
      : { file, staged: false, fromAll: true })
  }, [status.files, buffer, dirs])

  // From the Changes/Staged trees.
  const openChange = useCallback((file: string, staged: boolean) => {
    dirs.expandAncestors(file)
    if (isImageFile(file)) {
      buffer.open({ file, staged: false, fromAll: true })
      return
    }
    const matched = status.files.find(f => f.path === file && f.staged === staged)
    buffer.open({ file, staged, fromAll: false, oldPath: matched?.oldPath })
  }, [status.files, buffer, dirs])

  // From Quick Open and Search in files. With a line, open the file itself
  // (not its diff) so the line can be scrolled to, like an editor would.
  const openFromQuickOpen = useCallback((file: string, line?: number) => {
    if (line === undefined) {
      openFromTree(file)
      return
    }
    dirs.expandAncestors(file)
    const key = { file, staged: false, fromAll: true }
    const existing = buffer.entries.find(b => b.id === makeTabId(repoPath, key))
    buffer.open(key)
    buffer.update(makeTabId(repoPath, key), {
      gotoLine: { line },
      mdRender: false,
      ...(existing?.viewMode === "blame" ? { viewMode: defaultDiffView } : {}),
    })
  }, [openFromTree, dirs, buffer, repoPath, defaultDiffView])

  const openCommit = useCallback((sha: string, file?: string) => {
    buffer.open(commitTabKey(sha, file))
  }, [buffer])

  // Switches the sidebar to `tab` and makes sure it's on screen.
  const revealSidebar = useCallback((tab: SidebarTab) => {
    setSidebarTab(tab)
    if (window.matchMedia("(min-width: 768px)").matches) {
      if (!sidebar.open) sidebar.toggle()
    } else {
      sidebar.setMobileOpen(true)
    }
  }, [sidebar])
  const revealHistory = useCallback(() => revealSidebar("history"), [revealSidebar])

  // A file just created from the sidebar: open it straight in the editor.
  const openNewFile = useCallback((file: string) => {
    dirs.expandAncestors(file)
    const key = { file, staged: false, fromAll: true }
    buffer.open(key)
    if (!isBinaryFile(file) && !isImageFile(file)) {
      buffer.update(makeTabId(repoPath, key), { editMode: true, editContent: "", dirty: false, viewMode: "split", mdRender: false })
    }
    sidebar.setMobileOpen(false)
  }, [dirs, buffer, repoPath, sidebar])

  // Scopes the History tab to one file and brings it into view.
  const showHistory = useCallback((file: string) => {
    history.showFile(file)
    revealHistory()
  }, [history, revealHistory])

  // Lists another branch's commits (to cherry-pick from) in the History tab.
  const showBranchHistory = (branch: string) => {
    history.showFile(null)
    history.showRef(branch === currentBranch ? null : branch)
    revealHistory()
  }

  // --- Git actions ----------------------------------------------------------

  // Reconciles the open tabs with the repo after a successful action.
  const afterAction = useCallback(async (action: ActionName, payload?: ActionPayload) => {
    // Worktree add/remove don't touch this worktree's files; the caller
    // switches repos itself, which reloads status.
    if (BRANCH_ACTIONS.has(action)) void branches.load()
    if (STASH_ACTIONS.has(action)) void stash.load()
    if (HISTORY_ACTIONS.has(action)) history.reload()
    if (action === "addWorktree" || action === "removeWorktree") {
      await worktrees.load()
      return
    }
    const fresh = await status.loadStatus()
    // A commit / amend took the staged changes: their staged tabs would keep
    // showing the old diff, so close them (the unstaged side stays open).
    const committed = fresh && (action === "commit" || action === "amend") ? committedStagedTabs(buffer.entries, fresh) : []
    for (const e of committed) buffer.close(e.id)
    const activeClosed = !!active && committed.some(e => e.id === active.id)
    // Switching branches / stashing changed files under every open tab.
    if (TREE_ACTIONS.has(action) && active && !activeClosed && !active.commit && !active.dirty && !active.editMode) {
      void buffer.fetchEntry(active)
    }
    if (action === "switchBranch" || (action === "createBranch" && payload?.checkout)) void worktrees.load()
    const discard = isDiscardAction(action)
    const touchesActive = !!active && (payload?.files?.includes(active.file) ?? false)
    if (fresh && active && isFileTab(active) && discard) {
      const gone = !fresh.some(f => f.path === active.file)
      if (action === "discardAll" || touchesActive || gone) buffer.close(active.id)
    }
    // Staging/unstaging the active file flips which side of it we're looking
    // at — keep the tab and update its staged flag in place.
    if (fresh && active && isFileTab(active) && !discard && action !== "delete" && action !== "move" && (action === "addAll" || action === "unstageAll" || touchesActive)) {
      const staged = fresh.some(f => f.path === active.file && f.staged)
      const oldPath = fresh.find(f => f.path === active.file && f.staged === staged)?.oldPath
      buffer.update(active.id, { staged, oldPath })
      void buffer.fetchEntry({ ...active, staged, oldPath })
    }
    // (loadStatus above also reloaded All Files.)
    if (action === "create" && payload?.path) openNewFile(payload.path)
    // Open tabs follow moved files; the tree shows where they went.
    const moved: [string, string][] = action === "rename" && payload?.path && payload.to
      ? [[payload.path, payload.to]]
      : action === "move" && payload?.files ? moveTargets(payload.files, payload.to ?? "") : []
    for (const [from, to] of moved) {
      buffer.remap(from, to, (file, entry) => movedTabKey(file, entry, fresh))
      dirs.expandAncestors(to)
      if (dirs.expanded.has(from)) dirs.expandAncestors(`${to}/-`)
    }
  }, [status, active, buffer, openNewFile, worktrees, branches, stash, history, dirs])

  // A failed action may still have changed the repo (conflicts); a rejected
  // push offers to force it.
  const afterFailure = useCallback((action: ActionName, payload: ActionPayload | undefined, message: string) => {
    if (PARTIAL_ACTIONS.has(action)) {
      void branches.load()
      history.reload()
      void status.loadStatus().then(() => {
        if (active && !active.commit && !active.dirty && !active.editMode) void buffer.fetchEntry(active)
      })
    }
    if (action === "push" && !payload?.force && message.startsWith(PUSH_REJECTED)) setForcePushOpen(true)
  }, [branches, history, status, active, buffer])

  const { busyAction, actionResult, setActionResult, runAction } = useGitActions(repoPath, afterAction, afterFailure)
  const dismissResult = useCallback(() => setActionResult(null), [setActionResult])

  // --- Settings ---------------------------------------------------------------

  useEffect(() => {
    settingsErrorRef.current = message => setActionResult({ ok: false, message })
    projectsErrorRef.current = message => setActionResult({ ok: false, message })
  }, [setActionResult])

  // The server's theme wins over this browser's copy (the pre-hydration
  // script reads that copy on the next load).
  const settingsLoaded = settings.loaded
  const theme = settings.settings.theme
  useEffect(() => {
    if (settingsLoaded) applyTheme(theme)
  }, [settingsLoaded, theme])

  const appearance = settings.settings.appearance
  useEffect(() => {
    if (settingsLoaded) applyAppearance(appearance)
  }, [settingsLoaded, appearance])

  const updateSettings = async (patch: SettingsPatch) => {
    const ok = await settings.update(patch)
    if (ok && patch.files) void status.loadStatus()
    return ok
  }

  // --- File manager (sidebar Files tab) ---------------------------------------

  const expandDir = useCallback((dir: string) => {
    if (dir) dirs.expandAncestors(`${dir}/-`)
  }, [dirs])
  const fileManager = useFileManager({
    entries: status.allFiles,
    activeFile: active && isFileTab(active) ? active.file : undefined,
    runAction,
    expandDir,
  })

  const requestDelete = (paths: string[]) => {
    const top = topLevelPaths(paths)
    const dirs = new Set(status.allFiles.filter(e => e.type === "dir").map(e => e.path))
    const dirCount = top.filter(p => dirs.has(p)).length
    const fileCount = top.reduce((n, p) => n + (dirs.has(p) ? countFilesUnder(status.allFiles, p) : 1), 0)
    const changed = new Set(status.files.filter(f => top.some(p => isUnder(f.path, p))).map(f => f.path))
    deleteDialog.show({ paths: top, dirCount, fileCount, changedCount: changed.size })
  }

  const confirmDelete = async () => {
    const request = deleteDialog.value
    if (!request) return
    deleteDialog.setOpen(false)
    if (!(await runAction("delete", { files: request.paths }))) return
    for (const p of request.paths) {
      buffer.closeUnder(p)
      fileManager.forget(p)
    }
  }

  const moveFolders = useMemo(() => status.allFiles.filter(e => e.type === "dir").map(e => e.path), [status.allFiles])

  const confirmMove = async (paths: string[], dest: string) => {
    moveDialog.setOpen(false)
    await fileManager.moveInto(paths, dest)
  }

  // Shows a file in the Files tab, scrolled into view.
  const revealInFiles = (path: string) => {
    revealSidebar("all")
    dirs.expandAncestors(path)
    setTimeout(() => {
      const row = document.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)
      row?.scrollIntoView({ block: "nearest" })
      row?.focus()
    }, 50)
  }

  const newFile = () => {
    revealSidebar("all")
    fileManager.startCreate("file")
  }

  const createFile = async (path: string) => {
    if (await runAction("create", { path })) setNewFileOpen(false)
  }

  // --- Terminal --------------------------------------------------------------

  // The tab Ctrl+` goes back to from a terminal.
  const [terminalReturn, setTerminalReturn] = useState<string | null>(null)
  const newTerminal = () => {
    if (!repoPath) return
    if (!active?.terminal) setTerminalReturn(buffer.activeId)
    buffer.open(nextTerminalKey(buffer.entries))
  }
  const toggleTerminal = () => {
    if (active?.terminal) {
      const others = buffer.entries.filter(e => !e.terminal)
      const back = others.find(e => e.id === terminalReturn) ?? others.at(-1)
      if (back) buffer.activate(back.id)
      return
    }
    const last = buffer.entries.filter(e => e.terminal).at(-1)
    if (!last) {
      newTerminal()
      return
    }
    setTerminalReturn(buffer.activeId)
    buffer.activate(last.id)
  }

  // --- Agent -----------------------------------------------------------------

  // The agent edited files: refresh the change lists and the open tab (unless
  // the user is editing it).
  const agentChangedFiles = useCallback(async () => {
    const fresh = await status.loadStatus()
    if (fresh && active && !active.dirty && !active.editMode) void buffer.fetchEntry(active)
  }, [status, active, buffer])

  // --- Plugins ---------------------------------------------------------------

  const plugins = usePlugins()
  const pluginName = useCallback((id: string) => plugins?.find(p => p.id === id)?.name ?? id, [plugins])
  const { entries: bufferEntries, closeMany: closeTabs } = buffer
  useEffect(() => {
    if (!plugins) return
    const removed = bufferEntries.filter(e => e.plugin && !plugins.some(p => p.id === e.plugin))
    if (removed.length > 0) closeTabs(removed.map(e => e.id))
  }, [plugins, bufferEntries, closeTabs])
  const openPlugin = (id: string) => buffer.open(pluginTabKey(id))
  const pluginContext = useMemo<HostContext>(() => ({
    repo: repoPath,
    project: projectDir,
    theme: isDark ? "dark" : "light",
  }), [repoPath, projectDir, isDark])

  const agentPanel = useAgentPanel()
  const repoFiles = useMemo(() => mentionableFiles(status.allFiles), [status.allFiles])
  const changedFiles = useMemo(() => [...new Set(status.files.map(f => f.path))], [status.files])
  const quickOpen = useQuickOpen()
  const search = useSearch(repoPath)
  // Open file tabs, most recent first, the active one left out.
  const recentFiles = useMemo(
    () => [...new Set(buffer.entries.filter(b => isFileTab(b) && b.id !== buffer.activeId).map(b => b.file).reverse())],
    [buffer.entries, buffer.activeId],
  )
  const agent = useAgent(repoPath, agentPanel.visible, agentChangedFiles)
  const paletteSessions = usePaletteSessions(repoPath, agent.agentId, agent.resolveAgent, quickOpen.open)

  const askAgentAboutLines = useCallback(async (request: LineAskRequest) => {
    const file = repoPath && request.fullPath.startsWith(`${repoPath}/`) ? request.fullPath.slice(repoPath.length + 1) : request.fullPath
    const prompt = lineContextPrompt(request.text, file, request.start, request.end)
    const files = repoFiles.includes(file) ? [file] : []
    agentPanel.show()
    // The panel's session survives reloads; when it is gone (server restart) a
    // fresh one takes the prompt instead of losing it.
    if (agent.sessionId && (await agent.send(prompt, files))) return
    await agent.startTask(prompt, files)
  }, [repoPath, repoFiles, agent, agentPanel])

  const newAgentSession = () => {
    agentPanel.show()
    if (agent.pending !== "open") void agent.newSession()
  }

  const startPluginTask = async (plugin: string, text: string, files: string[]) => {
    const preview = text.length > 600 ? `${text.slice(0, 600)}…` : text
    if (!(await askConfirm({
      title: `Start an agent task from ${pluginName(plugin)}?`,
      description: (
        <>
          A new agent session will start in {repoPath.split("/").pop()} with this prompt:
          <span className="mt-2 block max-h-60 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted p-2 font-mono text-xs text-foreground">{preview}</span>
        </>
      ),
      confirmLabel: "Start agent",
    }))) return
    const known = new Set(repoFiles)
    agentPanel.show()
    await agent.startTask(text, files.filter(f => known.has(f)))
  }

  const onPluginMessage = (message: PluginMessage, plugin: string) => {
    if (message.type === "hunk:agentTask") {
      void startPluginTask(plugin, message.text, message.files)
    } else if (message.type === "hunk:openFile") {
      if (message.line) openFromQuickOpen(message.path, message.line)
      else openFromTree(message.path)
    } else if (message.type === "hunk:toast") {
      setActionResult({ ok: message.ok !== false, message: message.message })
    } else if (message.type === "hunk:refresh") {
      void status.loadStatus()
    }
  }

  const editing = useEditing({ repoPath, buffer, files: status.files, loadStatus: status.loadStatus, setActionResult })

  const requestDiscard = (files: string[], staged: boolean) =>
    discardDialog.show({ action: staged ? "discardStaged" : "discard", files })

  const confirmDiscard = async () => {
    const request = discardDialog.value
    if (!request) return
    discardDialog.setOpen(false)
    await runAction(request.action, request.files ? { files: request.files } : undefined)
  }

  // --- Branches & stash ---------------------------------------------------

  // A remote branch with a local counterpart switches to the local one.
  const requestSwitchBranch = async (name: string) => {
    let target = name
    if (branches.branches.find(b => b.name === name)?.remote) {
      const local = localNameOf(name)
      if (branches.branches.some(b => !b.remote && b.name === local)) target = local
    }
    const dirty = buffer.entries.some(b => b.dirty)
    if (dirty && !(await confirm.ask({
      title: "Switch branch?",
      description: "Open tabs have unsaved changes. Switching branches will discard them.",
      confirmLabel: "Switch anyway",
      destructive: true,
    }))) return
    // git would carry tracked changes over (or refuse) — offer to stash them.
    if (status.files.some(f => f.status !== "untracked")) {
      if (await confirm.ask({
        title: `Uncommitted changes`,
        description: `${status.files.filter(f => f.status !== "untracked").length} tracked file(s) have uncommitted changes. Stash them and switch to ${target}?`,
        confirmLabel: "Stash & switch",
      })) await runAction("switchBranch", { branch: target, stash: true })
    } else void runAction("switchBranch", { branch: target })
  }

  const confirmDeleteBranch = async (force: boolean) => {
    const branch = deleteBranchDialog.value
    if (!branch) return
    deleteBranchDialog.setOpen(false)
    await runAction("deleteBranch", { branch, force })
  }

  // --- Sync & commit tools ---------------------------------------------------

  const requestPull = async (rebase: boolean) => {
    setForcePushOpen(false)
    if (buffer.entries.some(b => b.dirty) && !(await confirm.ask({
      title: "Pull?",
      description: "Open tabs have unsaved changes. They'll be lost when the working tree updates.",
      confirmLabel: "Pull anyway",
      destructive: true,
    }))) return
    // git refuses to pull over tracked changes — offer to stash them.
    if (status.files.some(f => f.status !== "untracked")) {
      if (await confirm.ask({
        title: "Uncommitted changes",
        description: `Stash your changes and ${rebase ? "rebase onto" : "fast-forward to"} the upstream?`,
        confirmLabel: "Stash & pull",
      })) await runAction("pull", { rebase, stash: true })
    } else void runAction("pull", { rebase })
  }

  const push = async () => {
    if (settings.settings.git.confirmPush && !(await confirm.ask({
      title: "Push?",
      description: repoState.upstream && !repoState.gone
        ? `Send ${currentBranch}'s commits to ${repoState.upstream}?`
        : `Publish ${currentBranch} to origin?`,
      confirmLabel: "Push",
    }))) return
    void runAction("push")
  }

  const forcePush = async () => {
    setForcePushOpen(false)
    await runAction("push", { force: true })
  }

  const amend = async (message: string) => {
    if (headPushed && !(await confirm.ask({
      title: "Amend a pushed commit?",
      description: `"${repoState.headSubject}" is already pushed to ${repoState.upstream}. Amending rewrites it, so you'd have to force push.`,
      confirmLabel: "Amend anyway",
      destructive: true,
    }))) return false
    return runAction("amend", { message })
  }

  const runCommitAction = async (kind: CommitActionKind, commit: Commit) => {
    const label = `${commit.shortSha} "${commit.subject}"`
    if (kind === "undoCommit") {
      const pushed = headPushed ? ` It's already pushed to ${repoState.upstream} — undoing it rewrites published history.` : ""
      if (!(await confirm.ask({
        title: "Undo the last commit?",
        description: `Undo ${label}? Its changes stay staged.${pushed}`,
        confirmLabel: "Undo commit",
        destructive: headPushed,
      }))) return
      void runAction("undoCommit", { sha: commit.sha })
    } else if (kind === "revert") {
      if (!(await confirm.ask({
        title: "Revert this commit?",
        description: `Revert ${label}? This adds a new commit that undoes its changes.`,
        confirmLabel: "Revert",
      }))) return
      void runAction("revert", { sha: commit.sha })
    } else {
      if (!(await confirm.ask({
        title: "Cherry-pick this commit?",
        description: `Cherry-pick ${label} onto ${currentBranch}?`,
        confirmLabel: "Cherry-pick",
      }))) return
      void runAction("cherryPick", { sha: commit.sha })
    }
  }

  const commitActions: CommitActions = {
    head: repoState.head,
    branch: currentBranch,
    busy: !!busyAction,
    run: runCommitAction,
    isOnBranch: sha => sha === repoState.head || (!history.ref && history.commits.some(c => c.sha === sha)),
  }

  const abortOperation = async () => {
    const op = repoState.operation
    if (!op) return
    if (!(await confirm.ask({
      title: `Abort the ${op}?`,
      description: "Your branch and files go back to how they were before it started — conflict resolutions are lost.",
      confirmLabel: "Abort",
      destructive: true,
    }))) return
    void runAction("abortOperation")
  }

  // --- Tabs, find, repo switching ------------------------------------------

  const requestClose = useCallback(async (entry: BufferEntry) => {
    if (entry.dirty && !(await askConfirm({
      title: "Discard unsaved changes?",
      description: `Close ${entry.commit ? `commit ${entry.commit.slice(0, 7)}` : entry.plugin ?? entry.file} without saving?`,
      confirmLabel: "Discard & close",
      destructive: true,
    }))) return
    buffer.close(entry.id)
  }, [buffer, askConfirm])

  // Close All / Others / to the Right: one confirmation for all unsaved tabs.
  const requestCloseMany = useCallback(async (entries: BufferEntry[]) => {
    const dirty = entries.filter(e => e.dirty).length
    if (dirty > 0 && !(await askConfirm({
      title: "Discard unsaved changes?",
      description: `${dirty} of the tabs being closed ${dirty === 1 ? "has" : "have"} unsaved changes. Close without saving?`,
      confirmLabel: "Discard & close",
      destructive: true,
    }))) return
    buffer.closeMany(entries.map(e => e.id))
  }, [buffer, askConfirm])

  const openFind = useCallback(() => {
    if (!active || !isFileTab(active) || conflicted || isBinaryFile(active.file) || isImageFile(active.file)) return
    find.open()
    focusFindInput()
  }, [find, active, conflicted])

  // Points the app at another worktree (of the current project by default).
  // Resolves to false when the user kept their unsaved tabs instead.
  const switchRepo = async (next: string, project = projectDir): Promise<boolean> => {
    if (next === repoPath && project === projectDir) return true
    if (buffer.entries.some(b => b.dirty) && !(await confirm.ask({
      title: "Switch repository?",
      description: "Open tabs have unsaved changes. They'll be lost.",
      confirmLabel: "Discard & switch",
      destructive: true,
    }))) return false
    setProjectDir(project)
    setRepoPath(next)
    // Branch names belong to the old repo.
    history.showRef(null)
    status.clear()
    dirs.reset()
    buffer.restore(next)
    syncRepoToUrl({ project, repo: next }, projectState.projects)
    void status.loadStatus(next)
    return true
  }

  useAlerts(
    projectDir,
    settings.settings.notifications,
    async alert => {
      agent.show(alert.repo, alert.agentId, alert.sessionId)
      if (await switchRepo(alert.repo, alert.project)) agentPanel.show()
    },
    (ok, message) => setActionResult({ ok, message }),
  )

  const createWorktree = async (w: NewWorktree) => {
    if (!(await runAction("addWorktree", { ...w }))) return false
    switchRepo(w.path)
    return true
  }

  // Step out of the worktree before it disappears.
  const confirmRemoveWorktree = async (force: boolean) => {
    const target = removeWorktreeDialog.value
    const main = worktrees.worktrees.find(w => w.main)
    if (!target || !main) return
    if (samePath(target.path, repoPath) && !(await switchRepo(main.path))) return
    removeWorktreeDialog.setOpen(false)
    await runAction("removeWorktree", { path: target.path, force })
  }

  // --- Projects ---------------------------------------------------------------

  const showAddProject = () => setProjectDialog(prev => ({ open: true, key: prev.key + 1 }))
  const showEditProject = (project: Project) => setProjectDialog(prev => ({ open: true, project, key: prev.key + 1 }))

  // Add or edit, then point the app at the new dir when the open project moved.
  const saveProject = async (input: ProjectInput): Promise<boolean> => {
    const editing = projectDialog.project
    // updateProject keeps the entry's position, so the edited row is the one
    // still at its old index (the server's resolved dir may differ from what
    // the user typed).
    const index = editing ? projectState.projects.findIndex(p => samePath(p.dir, editing.dir)) : -1
    setProjectBusy(true)
    try {
      const list = editing
        ? await projectState.update(editing.dir, input)
        : await projectState.add(input)
      const next = index >= 0 ? list[index] : list[list.length - 1]
      if (next && editing && samePath(editing.dir, projectDir)) {
        await switchRepo(next.dir, next.dir)
      }
      return true
    } catch (e) {
      setActionResult({ ok: false, message: e instanceof Error ? e.message : "Failed to save project" })
      return false
    } finally {
      setProjectBusy(false)
    }
  }

  // Remove, falling back to the first remaining project when the open one goes.
  const confirmRemoveProject = async () => {
    const target = removeProjectDialog.value
    if (!target) return
    removeProjectDialog.setOpen(false)
    setProjectBusy(true)
    try {
      const list = await projectState.remove(target.dir)
      if (samePath(target.dir, projectDir)) {
        const fallback = list[0]?.dir ?? ""
        if (fallback) await switchRepo(fallback, fallback)
        else {
          setProjectDir("")
          setRepoPath("")
          status.clear()
          dirs.reset()
          buffer.restore("")
        }
      }
    } catch (e) {
      setActionResult({ ok: false, message: e instanceof Error ? e.message : "Failed to remove project" })
    } finally {
      setProjectBusy(false)
    }
  }

  // First load: once projects.json has arrived, apply
  // ?project=<name>&worktree=<path>, restore that repo's tabs, load status.
  const didInitialLoadRef = useRef(false)
  useEffect(() => {
    if (didInitialLoadRef.current || !projectState.loaded || !settings.ready) return
    didInitialLoadRef.current = true
    const first = defaultRepo(projectState.projects)
    const selection = selectionFromUrl(projectState.projects) ?? { project: first, repo: first }
    if (!selection.project && !selection.repo) return
    /* eslint-disable react-hooks/set-state-in-effect -- one-shot URL → state hydration on mount */
    if (selection.project !== projectDir) setProjectDir(selection.project)
    if (selection.repo !== repoPath) setRepoPath(selection.repo)
    /* eslint-enable react-hooks/set-state-in-effect */
    buffer.restore(selection.repo)
    void status.loadStatus(selection.repo)
  }, [projectState.loaded, projectState.projects, settings.ready, projectDir, repoPath, buffer, status])

  const viewerHandlers: ViewerHandlers = {
    save: editing.saveFile,
    toggleEdit: editing.toggleEditMode,
    editChange: content => {
      if (active) buffer.update(active.id, { editContent: content, dirty: content !== active.raw })
    },
    discard: entry => requestDiscard([entry.file], entry.staged),
    toggleStaged: entry => runAction(entry.staged ? "unstage" : "add", { files: [entry.file] }),
    toggleMarkdown: entry => {
      if (!entry.mdRender) void buffer.loadMarkdown(entry)
      buffer.update(entry.id, { mdRender: !entry.mdRender })
    },
    setViewMode: (entry, mode) => {
      if (isImageFile(entry.file)) return
      buffer.update(entry.id, { viewMode: mode })
      if (mode === "raw" && (!entry.raw || entry.rawError)) void buffer.fetchRaw(entry)
    },
    setDiffOptions: (entry, options) => {
      buffer.update(entry.id, options)
      const next = { ...entry, ...options }
      const refetch = next.ignoreWhitespace !== entry.ignoreWhitespace
        || (next.diffMode === "compact") !== (entry.diffMode === "compact")
      if (refetch) void buffer.fetchEntry(next)
    },
    delete: file => requestDelete([file]),
    toggleFind: () => (active?.findOpen ? find.close() : openFind()),
    toggleBlame: entry => {
      if (isImageFile(entry.file)) return
      const blame = entry.viewMode !== "blame"
      buffer.update(entry.id, { viewMode: blame ? "blame" : "split" })
      if (blame && (!entry.blame || entry.blameError)) void buffer.fetchBlame(entry)
      if (!blame && entry.fromAll && !entry.raw) void buffer.fetchRaw(entry)
    },
    showHistory,
    openCommit,
    openFile: openFromTree,
    resolveConflict: (index, choice) => {
      if (!active) return
      const next = resolveConflict(active.dirty ? active.editContent : active.raw, index, choice)
      buffer.update(active.id, { editContent: next, dirty: next !== active.raw })
    },
    revertResolutions: entry => buffer.update(entry.id, { editContent: "", dirty: false }),
    markResolved: async entry => {
      const left = countConflicts(parseConflicts(entry.raw))
      if (left > 0 && !(await confirm.ask({
        title: "Mark as resolved?",
        description: `This file still has ${left} conflict${left > 1 ? "s" : ""}. Mark it as resolved anyway?`,
        confirmLabel: "Mark resolved",
      }))) return
      void runAction("add", { files: [entry.file] })
    },
  }

  useKeyboardNavigation({
    settings: settings.settings.keyboard,
    paletteOpen: quickOpen.open || search.open,
    openQuickOpen: quickOpen.show,
    openCommands: quickOpen.showCommands,
    openSearch: search.show,
    openSettings: () => setSettingsOpen(true),
    openHelp: () => setHelpOpen(open => !open),
    newFile,
    toggleSidebar: sidebar.toggle,
    toggleTerminal,
    agentPanel,
    agent,
    repoPath,
    sidebarTab,
    setSidebarTab,
    revealSidebar,
    files: status.files,
    runAction,
    requestDiscard,
    active,
    entries: buffer.entries,
    activate: buffer.activate,
    requestClose,
    find,
    openFind,
    viewer: viewerHandlers,
    canEdit: !!active && !active.commit && editing.canEdit(active.file),
    conflicted,
    notify: message => setActionResult({ ok: false, message }),
    busy: !!busyAction,
    toggleEdit: editing.toggleEditMode,
    startCreate: fileManager.startCreate,
    collapseAll: dirs.reset,
    refresh: () => (sidebarTab === "history" ? history.reload() : status.loadStatus()),
  })

  const renderSidebar = (onNavigate: () => void) => (
    <SidebarContent
      tab={sidebarTab}
      onTabChange={setSidebarTab}
      history={history}
      activeCommit={active?.commit}
      commitActions={commitActions}
      onOpenCommit={openCommit}
      files={status.files}
      allFiles={status.allFiles}
      loading={status.loading}
      search={fileSearch}
      onSearchChange={setFileSearch}
      onOpenChange={openChange}
      onOpenTreeFile={openFromTree}
      onNavigate={onNavigate}
      fileManager={fileManager}
      onDiscardAll={() => discardDialog.show({ action: "discardAll" })}
      menu={{
        newItem: fileManager.startCreate,
        rename: fileManager.startRename,
        delete: requestDelete,
        move: moveDialog.show,
        copyPath: (paths, absolute) => void copyText(paths.map(p => (absolute ? `${repoPath}/${p}` : p)).join("\n")),
        showHistory,
        reveal: revealInFiles,
        stage: (files, staged) => void runAction(staged ? "unstage" : "add", { files }),
        discard: requestDiscard,
        toggleDir: dirs.toggle,
        collapseAll: dirs.reset,
        refresh: () => void status.loadStatus(),
      }}
      tree={{
        activeFile: active?.file,
        expanded: dirs.expanded,
        busy: !!busyAction,
        onToggleDir: dirs.toggle,
        onStage: (files, staged) => runAction(staged ? "unstage" : "add", { files }),
        onDiscard: requestDiscard,
        onDelete: requestDelete,
      }}
    />
  )

  const activeFile = active && isFileTab(active) && !active.commit ? active : null
  const changed = activeFile && !activeFile.fromAll && !conflicted && !busyAction ? activeFile : null
  const textFile = activeFile && !isImageFile(activeFile.file) && !isBinaryFile(activeFile.file) ? activeFile : null
  const stageable = busyAction ? [] : status.files.filter(f => !f.staged && f.status !== "conflicted").map(f => f.path)
  const staged = busyAction ? [] : status.files.filter(f => f.staged).map(f => f.path)
  const session = agent.sessionId
  const moreCommands: [id: string, label: string, run: (() => void) | false][] = [
    ["view.sidebar", "View: Toggle Sidebar", sidebar.toggle],
    ["view.agent", "View: Toggle Agent Panel", agentPanel.toggle],
    ["view.search", "View: Search in Files", search.show],
    ["view.terminal", "View: Jump to Terminal", !!repoPath && toggleTerminal],
    ["view.newTerminal", "View: New Terminal", !!repoPath && newTerminal],
    ["files.newFolder", "File: New Folder…", !!repoPath && (() => {
      revealSidebar("all")
      setTimeout(() => fileManager.startCreate("dir"), 100)
    })],
    ["files.collapseAll", "Files: Collapse All Folders", !!repoPath && dirs.reset],
    ["files.refresh", "Files: Refresh", !!repoPath && (() => void status.loadStatus())],
    ["git.stageAll", "Git: Stage All", stageable.length > 0 && (() => void runAction("add", { files: stageable }))],
    ["git.unstageAll", "Git: Unstage All", staged.length > 0 && (() => void runAction("unstage", { files: staged }))],
    ["git.discardAll", "Git: Discard All Changes…", stageable.length > 0 && (() => discardDialog.show({ action: "discardAll" }))],
    ["file.stage", changed?.staged ? "File: Unstage Active" : "File: Stage Active", !!changed && (() => viewerHandlers.toggleStaged(changed))],
    ["file.discard", "File: Discard Active Changes…", !!changed && (() => viewerHandlers.discard(changed))],
    ["file.history", "File: History of Active", !!activeFile && (() => showHistory(activeFile.file))],
    ["file.blame", "File: Toggle Blame", !!textFile && (() => viewerHandlers.toggleBlame(textFile))],
    ["file.view", "File: Toggle Split / Unified", !!textFile && !textFile.fromAll && (() => viewerHandlers.setViewMode(textFile, textFile.viewMode === "split" ? "unified" : "split"))],
    ["sessions.resume", "Sessions: Resume Current", !!session && agent.streamStatus === "closed" && (() => {
      agentPanel.show()
      agent.resume(session)
    })],
    ["sessions.stop", "Sessions: Stop Running Turn", agent.transcript.state.busy && (() => void agent.cancel())],
    ["sessions.auto", agent.transcript.state.autoApprove ? "Sessions: Turn Off Auto Mode" : "Sessions: Turn On Auto Mode…", !!session && agent.transcript.state.connected && (async () => {
      const on = !agent.transcript.state.autoApprove
      if (on && !(await confirm.ask({ title: "Turn on auto mode?", description: AUTO_MODE_WARNING, confirmLabel: "Turn on", destructive: true }))) return
      void agent.setAutoApprove(on)
    })],
    ["sessions.close", "Sessions: Close Current…", !!session && (async () => {
      if (await confirm.ask({ title: "Close this session?", description: "The agent stops working on it.", confirmLabel: "Close session", destructive: true })) void agent.closeSession()
    })],
  ]

  const commands = !quickOpen.open ? [] : [...buildCommands({
    repoPath,
    projectDir,
    busy: !!busyAction,
    branch: currentBranch,
    upstream: !!repoState.upstream && !repoState.gone,
    hasTrackedChanges: status.files.some(f => f.status !== "untracked"),
    sessions: {
      ...paletteSessions,
      open: id => {
        agentPanel.show()
        agent.resume(id)
      },
      create: newAgentSession,
    },
    agents: {
      list: agent.agents,
      current: agent.agentId,
      load: () => void agent.resolveAgent().catch(e => setActionResult({ ok: false, message: e instanceof Error ? e.message : "Couldn't list agents" })),
      pick: id => {
        agentPanel.show()
        if (id !== agent.agentId) agent.selectAgent(id)
      },
    },
    projects: projectState.projects,
    switchProject: dir => void switchRepo(dir, dir),
    worktrees: worktrees.worktrees,
    loadWorktrees: () => void worktrees.load(),
    switchWorktree: path => void switchRepo(path),
    newWorktree: () => showAddWorktree(),
    branches: branches.branches,
    loadBranches: () => void branches.load(),
    switchBranch: name => void requestSwitchBranch(name),
    runAction: (action, payload) => void runAction(action, payload),
    pull: rebase => void requestPull(rebase),
    push: () => void push(),
    stashes: stash.stashes,
    loadStashes: () => void stash.load(),
    activeFile: active && isFileTab(active) && !active.commit ? {
      path: active.file,
      canEdit: editing.canEdit(active.file) && !active.dirty,
      editing: active.editMode,
      deleted: status.files.some(f => f.path === active.file && f.status === "deleted"),
    } : null,
    newFile: () => setNewFileOpen(true),
    toggleEdit: () => void editing.toggleEditMode(),
    deleteFile: path => requestDelete([path]),
    plugins: plugins ?? [],
    openPlugin,
    settings: settings.settings,
    updateSettings: patch => void updateSettings(patch),
    openSettings: () => setSettingsOpen(true),
    openHelp: () => setHelpOpen(true),
  })]
  if (quickOpen.open) {
    for (const [id, label, run] of moreCommands) if (run) commands.push({ id, label, run })
  }

  return (
    <TooltipProvider delayDuration={0}>
      <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground" data-keyboard={settings.settings.keyboard.enabled || undefined}>
        <AppHeader
          appName={settingsLoaded ? appearance.appName : appName}
          contextControls={
            <>
              <RepoSwitcher
                projects={projectState.projects}
                projectDir={projectDir}
                repoPath={repoPath}
                worktrees={worktrees.worktrees}
                busy={!!busyAction || projectBusy}
                onSelectProject={dir => void switchRepo(dir, dir)}
                onSelectWorktree={path => void switchRepo(path)}
                onAddWorktree={() => showAddWorktree()}
                onRemoveWorktree={removeWorktreeDialog.show}
                onAddProject={showAddProject}
                onEditProject={showEditProject}
                onRemoveProject={removeProjectDialog.show}
              />
              <span aria-hidden className="hidden text-muted-foreground/50 sm:inline">/</span>
              <BranchPicker
                current={branches.current || status.branch}
                branches={branches.branches}
                repoPath={repoPath}
                busy={!!busyAction}
                onOpen={() => void branches.load()}
                onSwitch={requestSwitchBranch}
                onCreate={branch => void runAction("createBranch", { branch, checkout: true })}
                onDelete={deleteBranchDialog.show}
                onHistory={showBranchHistory}
                onOpenWorktree={path => void switchRepo(path)}
                onNewWorktree={showAddWorktree}
              />
              <SyncMenu
                branch={currentBranch}
                state={repoState}
                busyAction={busyAction}
                onFetch={() => void runAction("fetch")}
                onPull={requestPull}
                onPush={() => void push()}
              />
              <StashMenu
                stashes={stash.stashes}
                busy={!!busyAction}
                onOpen={() => void stash.load()}
                onStash={(message, includeUntracked) => runAction("stash", { message, includeUntracked })}
                onView={s => openCommit(s.sha)}
                onApply={s => void runAction("stashApply", { index: s.index })}
                onPop={s => void runAction("stashPop", { index: s.index })}
                onDrop={async s => {
                  if (await confirm.ask({
                    title: "Drop stash?",
                    description: `Drop stash@{${s.index}}? This can't be undone.`,
                    confirmLabel: "Drop stash",
                    destructive: true,
                  })) void runAction("stashDrop", { index: s.index })
                }}
              />
            </>
          }
          error={status.error}
          busyAction={busyAction}
          isDark={isDark}
          onToggleTheme={() => void updateSettings({ theme: isDark ? "light" : "dark" })}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleSidebar={sidebar.toggle}
          agentOpen={agentPanel.visible}
          onToggleAgent={agentPanel.toggle}
          onOpenMobileSidebar={() => sidebar.setMobileOpen(true)}
          onQuickOpen={quickOpen.show}
          onCommands={quickOpen.showCommands}
          onSearch={search.show}
          operation={repoState.operation}
          onContinueOperation={() => void runAction("continueOperation")}
          onAbortOperation={abortOperation}
        />

        <div className="flex min-h-0 flex-1">
          <SidebarFrame sidebar={sidebar} render={renderSidebar} />
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden p-2 outline-none sm:p-4" data-pane="viewer">
            <TabBar
              entries={buffer.entries}
              activeId={buffer.activeId}
              files={status.files}
              pluginName={pluginName}
              newTab={{
                plugins: plugins ?? [],
                onNewTerminal: newTerminal,
                onNewFile: () => setNewFileOpen(true),
                onNewSession: newAgentSession,
                onOpenPlugin: openPlugin,
              }}
              onActivate={buffer.activate}
              onRefresh={buffer.refresh}
              onClose={requestClose}
              onCloseMany={entries => void requestCloseMany(entries)}
            />
            <CommitBar
              stagedCount={status.files.filter(f => f.staged).length}
              headSubject={repoState.headSubject}
              busyAction={busyAction}
              onCommit={message => runAction("commit", { message })}
              onAmend={amend}
            />
            <PluginFrames entries={buffer.entries} activeId={buffer.activeId} context={pluginContext} onMessage={onPluginMessage} />
            <TerminalFrames entries={buffer.entries} activeId={buffer.activeId} repo={repoPath} />
            <LineActionsProvider askAgent={request => void askAgentAboutLines(request)}>
              {!active?.plugin && !active?.terminal && (
                <ViewerPanel
                  active={active}
                  repoPath={repoPath}
                  conflicted={conflicted}
                  fullPath={active ? (repoPath ? `${repoPath}/${active.file}` : active.file) : ""}
                  busyAction={busyAction}
                  isSaving={editing.isSaving}
                  canEdit={!!active && !active.commit && editing.canEdit(active.file)}
                  commitActions={commitActions}
                  find={find}
                  on={viewerHandlers}
                />
              )}
            </LineActionsProvider>
          </main>
          <AgentFrame
            panel={agentPanel}
            render={onNavigate => (
              <AgentPanel
                agent={agent}
                repo={repoPath}
                files={repoFiles}
                changedFiles={changedFiles}
                activeFile={active && isFileTab(active) ? active.file : null}
                onClose={agentPanel.close}
                onOpenFile={file => {
                  openFromTree(file)
                  onNavigate()
                }}
              />
            )}
          />
        </div>

        <ActionToast result={actionResult} onDismiss={dismissResult} />
        <QuickOpen
          open={quickOpen.open}
          onOpenChange={quickOpen.setOpen}
          files={repoFiles}
          recent={recentFiles}
          changed={status.files}
          onOpen={openFromQuickOpen}
          commands={commands}
          initialQuery={quickOpen.initialQuery}
        />
        <SearchDialog search={search} onOpen={openFromQuickOpen} />
        <NewFileDialog
          open={newFileOpen}
          onOpenChange={setNewFileOpen}
          dir={fileManager.target}
          folders={moveFolders}
          existing={fileManager.existing}
          busy={busyAction === "create"}
          onCreate={path => void createFile(path)}
        />
        <MoveDialog
          open={moveDialog.open}
          onOpenChange={moveDialog.setOpen}
          paths={moveDialog.value}
          folders={moveFolders}
          existing={fileManager.existing}
          busy={busyAction === "move"}
          onMove={confirmMove}
        />
        <DeletePathDialog
          open={deleteDialog.open}
          onOpenChange={deleteDialog.setOpen}
          request={deleteDialog.value}
          busy={busyAction === "delete"}
          onConfirm={confirmDelete}
        />
        <KeyboardHelp open={helpOpen} onOpenChange={setHelpOpen} keyboard={settings.settings.keyboard} />
        <SettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          state={{ ...settings, update: updateSettings }}
          confirm={askConfirm}
        />
        <ConfirmDialog open={confirm.open} request={confirm.request} onConfirm={confirm.confirm} onOpenChange={confirm.onOpenChange} />
        <DiscardDialog
          open={discardDialog.open}
          onOpenChange={discardDialog.setOpen}
          request={discardDialog.value}
          busyAction={busyAction}
          onConfirm={confirmDiscard}
        />
        <AddWorktreeDialog
          key={addWorktree.key}
          open={addWorktree.open}
          onOpenChange={open => setAddWorktree(prev => ({ ...prev, open }))}
          seed={addWorktree.seed}
          mainDir={worktrees.worktrees.find(w => w.main)?.path ?? projectDir}
          branches={worktrees.branches}
          busy={busyAction === "addWorktree"}
          onCreate={createWorktree}
        />
        <DeleteBranchDialog
          open={deleteBranchDialog.open}
          onOpenChange={deleteBranchDialog.setOpen}
          branch={deleteBranchDialog.value}
          busy={busyAction === "deleteBranch"}
          onConfirm={confirmDeleteBranch}
        />
        <ForcePushDialog
          open={forcePushOpen}
          onOpenChange={setForcePushOpen}
          branch={currentBranch}
          upstream={repoState.upstream}
          busy={busyAction === "push"}
          onPullRebase={() => requestPull(true)}
          onForcePush={forcePush}
        />
        <RemoveWorktreeDialog
          open={removeWorktreeDialog.open}
          onOpenChange={removeWorktreeDialog.setOpen}
          worktree={removeWorktreeDialog.value}
          busy={busyAction === "removeWorktree"}
          onConfirm={confirmRemoveWorktree}
        />
        <ProjectDialog
          key={projectDialog.key}
          open={projectDialog.open}
          onOpenChange={open => setProjectDialog(prev => ({ ...prev, open }))}
          project={projectDialog.project}
          defaultDir={parentDir(projectDir)}
          busy={projectBusy}
          onSave={saveProject}
        />
        <RemoveProjectDialog
          open={removeProjectDialog.open}
          onOpenChange={removeProjectDialog.setOpen}
          project={removeProjectDialog.value}
          busy={projectBusy}
          onConfirm={confirmRemoveProject}
        />
      </div>
    </TooltipProvider>
  )
}
