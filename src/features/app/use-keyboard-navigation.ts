import type { AgentPanelState } from "@/features/agent/agent-frame"
import type { Agent } from "@/features/agent/use-agent"
import { type BufferEntry, isFileTab } from "@/features/buffer/buffer"
import type { SidebarTab } from "@/features/sidebar/sidebar-content"
import { isUnder, type NewItemKind, parentDir } from "@/features/sidebar/file-ops"
import type { ViewerHandlers } from "@/features/viewer/viewer-panel"
import type { Find } from "@/features/find/use-find"
import { api } from "@/lib/api-client"
import type { ActionName, ActionPayload, GitFile } from "@/lib/git/types"
import { type KeyboardSettings, type Pane, PANES } from "@/lib/keyboard/keymap"
import {
  focusedRow,
  focusPane,
  focusParentRow,
  inPane,
  jumpToChange,
  moveRow,
  paneElement,
  scrollPane,
  sidebarRows,
} from "./pane-nav"
import { type KeyHandlers, useKeyboardShortcuts } from "./use-keyboard-shortcuts"

const SIDEBAR_TABS: SidebarTab[] = ["changes", "staged", "all", "history"]
const RENDER_MS = 60

const later = (run: () => void) => void setTimeout(run, RENDER_MS)

interface Context {
  settings: KeyboardSettings
  paletteOpen: boolean
  openQuickOpen: () => void
  openCommands: () => void
  openSearch: () => void
  openSettings: () => void
  openHelp: () => void
  newFile: () => void
  toggleSidebar: () => void
  toggleTerminal: () => void
  agentPanel: Pick<AgentPanelState, "toggle" | "show">
  agent: Agent
  repoPath: string
  sidebarTab: SidebarTab
  setSidebarTab: (tab: SidebarTab) => void
  revealSidebar: (tab: SidebarTab) => void
  files: GitFile[]
  runAction: (action: ActionName, payload?: ActionPayload) => unknown
  requestDiscard: (files: string[], staged: boolean) => void
  active: BufferEntry | null
  entries: BufferEntry[]
  activate: (id: string) => void
  requestClose: (entry: BufferEntry) => void
  find: Find
  openFind: () => void
  viewer: ViewerHandlers
  canEdit: boolean
  conflicted: boolean
  notify: (message: string) => void
  busy: boolean
  toggleEdit: () => Promise<void>
  startCreate: (kind: NewItemKind, dir?: string) => void
  collapseAll: () => void
  refresh: () => unknown
}

export function useKeyboardNavigation(c: Context) {
  const { active, entries, sidebarTab, agent } = c
  const file = active && isFileTab(active) && !active.commit ? active : null

  const cycleTab = (direction: 1 | -1) => {
    if (entries.length < 2) return false
    const index = entries.findIndex(b => b.id === active?.id)
    c.activate(entries[(index + direction + entries.length) % entries.length].id)
  }

  const switchPane = (current: Pane | undefined, direction: 1 | -1) => {
    const from = current ?? "viewer"
    const next = PANES[PANES.indexOf(from) + direction]
    if (!next) return
    if (next !== "viewer" && !paneElement(next)) {
      if (next === "sidebar") c.revealSidebar(sidebarTab)
      else c.agentPanel.show()
      later(() => focusPane(next))
    } else focusPane(next)
  }

  const motion = (to: "up" | "down" | "pageUp" | "pageDown" | "top" | "bottom") => (pane: Pane | undefined) => {
    if (!pane) return false
    if (pane === "sidebar") moveRow(to)
    else return scrollPane(pane, to)
  }

  const openRow = (row: HTMLElement) => {
    row.click()
    if (!row.hasAttribute("aria-expanded")) later(() => focusPane("viewer"))
  }

  const sideways = (direction: "left" | "right") => (pane: Pane | undefined) => {
    if (!pane) return false
    if (pane !== "sidebar") return scrollPane(pane, direction)
    const row = focusedRow()
    if (!row) return false
    const expanded = row.getAttribute("aria-expanded")
    if (direction === "left") {
      if (expanded === "true") row.click()
      else focusParentRow(row)
    } else if (expanded === "true") moveRow("down")
    else openRow(row)
  }

  const changesAtCursor = () => {
    const row = focusedRow()
    const path = row?.dataset.path
    if (!row || !path) return null
    const paths = row.dataset.selected
      ? sidebarRows().filter(r => r.dataset.selected).map(r => r.dataset.path ?? "")
      : [path]
    const staged = sidebarTab === "staged"
    const files = c.files
      .filter(f => f.staged === staged && f.status !== "conflicted" && paths.some(p => isUnder(f.path, p)))
      .map(f => f.path)
    return files.length > 0 ? { files, staged } : null
  }

  const createAtCursor = (kind: NewItemKind) => {
    if (sidebarTab !== "all") return false
    const row = focusedRow()
    const path = row?.dataset.path
    c.startCreate(kind, path === undefined ? undefined : row?.hasAttribute("aria-expanded") ? path : parentDir(path))
  }

  const switchSidebarTab = (direction: 1 | -1) => {
    const index = SIDEBAR_TABS.indexOf(sidebarTab)
    c.setSidebarTab(SIDEBAR_TABS[(index + direction + SIDEBAR_TABS.length) % SIDEBAR_TABS.length])
    later(() => focusPane("sidebar"))
  }

  const switchSession = async (direction: 1 | -1) => {
    try {
      const live = (await api.acp.liveSessions(c.repoPath, agent.agentId)).sort((a, b) => a.sessionId.localeCompare(b.sessionId))
      const index = live.findIndex(s => s.sessionId === agent.sessionId)
      const start = index === -1 && direction === -1 ? 0 : index
      const next = live[(start + direction + live.length) % live.length]
      if (next && next.sessionId !== agent.sessionId) {
        focusPane("agent")
        const pane = paneElement("agent")
        if (pane) pane.dataset.keepFocus = "true"
        agent.resume(next.sessionId)
      }
      else c.notify("No other open session")
    } catch (e) {
      c.notify(e instanceof Error ? e.message : "Couldn't list sessions")
    }
  }

  const press = (selector: string) => () => {
    const button = inPane<HTMLButtonElement>("agent", selector)
    if (!button || button.disabled) return false
    button.click()
  }

  const handlers: KeyHandlers = {
    "quickOpen": c.openQuickOpen,
    "commands": c.openCommands,
    "search": c.openSearch,
    "find": () => {
      if (!file || file.editMode) return false
      c.openFind()
    },
    "find.close": () => {
      if (!active?.findOpen) return false
      c.find.close()
    },
    "sidebar.toggle": c.toggleSidebar,
    "agent.toggle": c.agentPanel.toggle,
    "terminal.toggle": c.toggleTerminal,
    "file.new": c.newFile,
    "settings.open": c.openSettings,
    "help": c.openHelp,
    "save": () => {
      if (!active?.editMode && !active?.dirty) return false
      c.viewer.save()
    },
    "tab.close": () => {
      if (!active) return false
      c.requestClose(active)
    },
    "tab.next": () => cycleTab(1),
    "tab.prev": () => cycleTab(-1),
    "focus.left": pane => switchPane(pane, -1),
    "focus.right": pane => switchPane(pane, 1),

    "move.down": motion("down"),
    "move.up": motion("up"),
    "move.left": sideways("left"),
    "move.right": sideways("right"),
    "move.pageDown": motion("pageDown"),
    "move.pageUp": motion("pageUp"),
    "move.top": motion("top"),
    "move.bottom": motion("bottom"),
    "commit.focus": () => {
      const input = inPane("viewer", "[data-commit-message]")
      if (!input) return false
      input.focus()
    },

    "sidebar.newFile": () => createAtCursor("file"),
    "sidebar.newFolder": () => createAtCursor("dir"),
    "sidebar.collapseAll": () => {
      c.collapseAll()
      later(() => { if (document.activeElement === document.body) focusPane("sidebar") })
    },
    "sidebar.refresh": () => void c.refresh(),
    "sidebar.select": () => {
      const row = focusedRow()
      if (!row?.dataset.path) return false
      row.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }))
    },
    "sidebar.open": () => {
      const row = focusedRow()
      if (!row) return false
      openRow(row)
    },
    "sidebar.stage": () => {
      const change = changesAtCursor()
      if (!change || c.busy) return false
      void Promise.resolve(c.runAction(change.staged ? "unstage" : "add", { files: change.files }))
        .then(() => later(() => { if (document.activeElement === document.body) focusPane("sidebar") }))
    },
    "sidebar.discard": () => {
      const change = sidebarTab === "all" ? null : changesAtCursor()
      if (!change) return false
      c.requestDiscard(change.files, change.staged)
    },
    "sidebar.nextTab": () => switchSidebarTab(1),
    "sidebar.prevTab": () => switchSidebarTab(-1),
    "sidebar.search": () => inPane("sidebar", "input[type=search]")?.focus(),

    "viewer.nextChange": () => jumpToChange(1),
    "viewer.prevChange": () => jumpToChange(-1),
    "viewer.find": () => {
      if (!file) return false
      c.openFind()
    },
    "viewer.findNext": () => {
      if (!active?.findOpen) return false
      c.find.next()
    },
    "viewer.findPrev": () => {
      if (!active?.findOpen) return false
      c.find.prev()
    },
    "viewer.nextTab": () => cycleTab(1),
    "viewer.prevTab": () => cycleTab(-1),
    "viewer.close": () => {
      if (!active) return false
      c.requestClose(active)
    },
    "viewer.stage": () => {
      if (!file || file.fromAll || c.conflicted || c.busy) return false
      c.viewer.toggleStaged(file)
    },
    "viewer.edit": () => {
      if (!file || !c.canEdit) return false
      if (file.editMode && file.dirty) c.notify("Unsaved changes: save them first")
      else void c.toggleEdit().then(() => { if (!file.editMode) later(() => inPane("viewer", "textarea")?.focus()) })
    },
    "viewer.view": () => {
      if (!file || file.fromAll) return false
      c.viewer.setViewMode(file, file.viewMode === "split" ? "unified" : "split")
    },
    "viewer.blame": () => {
      if (!file) return false
      c.viewer.toggleBlame(file)
    },

    "agent.prompt": () => inPane("agent", "[data-prompt]")?.focus(),
    "agent.nextSession": () => void switchSession(1),
    "agent.prevSession": () => void switchSession(-1),
    "agent.sessions": press("[data-session-picker]"),
    "agent.agents": () => {
      const select = inPane<HTMLSelectElement>("agent", "[data-agent-select]")
      if (!select || select.disabled) return false
      select.focus()
      try {
        select.showPicker()
      } catch {}
    },
    "agent.new": press("[data-action=new-session]"),
    "agent.resume": press("[data-action=resume-session]"),
    "agent.closeSession": press("[data-action=close-session]"),
    "agent.stop": () => {
      if (!agent.transcript.state.busy) return false
      void agent.cancel()
    },
    "agent.pending": () => {
      const control = inPane("agent", "[data-pending] button, [data-pending] input, [data-pending] textarea")
      if (!control) return false
      control.scrollIntoView({ block: "nearest" })
      control.focus()
    },
  }

  useKeyboardShortcuts({ settings: c.settings, handlers, paletteOpen: c.paletteOpen })
}
