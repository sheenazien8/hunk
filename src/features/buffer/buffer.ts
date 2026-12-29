import { isMarkdownFile } from "@/features/files/file-types"
import { isUnder, remapPath } from "@/features/sidebar/file-ops"
import type { BlameResponse, CommitResponse } from "@/lib/git/types"
import type { DiffMode } from "@/lib/settings/types"

// The buffer is the list of open tabs. Each entry holds everything the viewer
// needs for one (file, staged side, source) combination — or, for a commit
// tab, for one commit.

export const TAB_CAP = 20
const TABS_STORAGE_PREFIX = "hunk-tabs-"

export type ViewMode = "unified" | "split" | "raw" | "blame"
export type { DiffMode }

// One open editor. The id is stable for the lifetime of the entry and is the
// only key used to look up / mutate / remove an entry from the buffer.
export interface BufferEntry {
  id: string
  // Repo-relative path; "" for commit tabs.
  file: string
  staged: boolean
  // Opened from the All Files tree: shows raw content instead of a diff.
  fromAll: boolean
  diff: string
  diffError: string
  diffMode: DiffMode
  ignoreWhitespace: boolean
  wordDiff: boolean
  syntaxHighlight: boolean
  // Ignoring whitespace left no hunks, but there are some without it.
  whitespaceOnly: boolean
  diffLoading: boolean
  raw: string
  rawError: string
  md: string
  mdRender: boolean
  viewMode: ViewMode
  editMode: boolean
  editContent: string
  // True when editContent has drifted away from the on-disk content.
  dirty: boolean
  // Optional rename hint from git status (oldPath → file).
  oldPath?: string
  // Blame view (viewMode "blame").
  blame: BlameResponse | null
  blameError: string
  // Commit tabs: the commit sha, its loaded metadata + files, and the file to
  // expand first (when opened from a file's history).
  commit?: string
  commitData: CommitResponse | null
  commitError: string
  commitFile?: string
  // Plugin tabs: the plugin id, and a counter bumped to reload its page.
  plugin?: string
  pluginNonce: number
  // Terminal tabs: the shell's number.
  terminal?: string
  // In-file find state, scoped to this tab.
  findOpen: boolean
  findQuery: string
  findCaseSensitive: boolean
  findMatchIndex: number
  // Line to scroll to and highlight (Quick Open "path:line"). A new object
  // per request, so jumping to the same line again scrolls again. Not persisted.
  gotoLine?: { line: number }
}

export interface TabKey {
  file: string
  staged: boolean
  fromAll: boolean
  oldPath?: string
  commit?: string
  commitFile?: string
  plugin?: string
  terminal?: string
}

// Key for a commit tab.
export function commitTabKey(sha: string, commitFile?: string): TabKey {
  return { file: "", staged: false, fromAll: false, commit: sha, commitFile }
}

// The repo path is part of the id so a stale id from another repo never
// resolves to a live entry. A commit gets one tab whatever file it was opened for.
export function pluginTabKey(plugin: string): TabKey {
  return { file: "", staged: false, fromAll: false, plugin }
}

// The lowest free shell number.
export function nextTerminalKey(entries: BufferEntry[]): TabKey {
  const used = new Set(entries.map(e => e.terminal))
  let n = 1
  while (used.has(String(n))) n++
  return { file: "", staged: false, fromAll: false, terminal: String(n) }
}

export function isFileTab(entry: BufferEntry) {
  return !entry.commit && !entry.plugin && !entry.terminal
}

export function makeTabId(repo: string, { file, staged, fromAll, commit, plugin, terminal }: TabKey) {
  if (terminal) return `${repo}::terminal::${terminal}`
  if (plugin) return `${repo}::plugin::${plugin}`
  if (commit) return `${repo}::commit::${commit}`
  return `${repo}::${file}::${staged ? "s" : "u"}::${fromAll ? "a" : "d"}`
}

export interface EntryDefaults {
  viewMode: "split" | "unified"
  renderMarkdown: boolean
  diffMode: DiffMode
  ignoreWhitespace: boolean
  wordDiff: boolean
  syntaxHighlight: boolean
}

export const DEFAULT_ENTRY: EntryDefaults = { viewMode: "split", renderMarkdown: false, diffMode: "compact", ignoreWhitespace: false, wordDiff: false, syntaxHighlight: true }

export function newEntry(repo: string, key: TabKey, defaults: EntryDefaults = DEFAULT_ENTRY): BufferEntry {
  const { file, staged, fromAll, oldPath, commit, commitFile, plugin, terminal } = key
  return {
    id: makeTabId(repo, key),
    file,
    staged,
    fromAll,
    diff: "",
    diffError: "",
    diffMode: defaults.diffMode,
    ignoreWhitespace: defaults.ignoreWhitespace,
    wordDiff: defaults.wordDiff,
    syntaxHighlight: defaults.syntaxHighlight,
    whitespaceOnly: false,
    diffLoading: false,
    raw: "",
    rawError: "",
    md: "",
    mdRender: defaults.renderMarkdown && !commit && !plugin && isMarkdownFile(file),
    viewMode: defaults.viewMode,
    editMode: false,
    editContent: "",
    dirty: false,
    oldPath,
    blame: null,
    blameError: "",
    commit,
    commitData: null,
    commitError: "",
    commitFile,
    plugin,
    pluginNonce: 0,
    terminal,
    findOpen: false,
    findQuery: "",
    findCaseSensitive: false,
    findMatchIndex: 0,
  }
}

// --- Reducer --------------------------------------------------------------

export interface BufferState {
  entries: BufferEntry[]
  activeId: string | null
}

export type BufferAction =
  | { type: "open"; entry: BufferEntry }
  | { type: "activate"; id: string }
  | { type: "close"; id: string }
  // Close several tabs at once (Close All / Others / to the Right).
  | { type: "closeMany"; ids: string[] }
  | { type: "update"; id: string; patch: Partial<BufferEntry> }
  | { type: "reset"; state: BufferState }
  // A file/dir moved from `from` to `to`: tabs on or under it follow, with
  // the key `keyFor` picks for the new path (its staged side may differ).
  | { type: "remap"; repo: string; from: string; to: string; keyFor: (file: string, entry: BufferEntry) => TabKey }
  // A file/dir was deleted: close every tab on or under it.
  | { type: "closeUnder"; path: string }

export const emptyBuffer: BufferState = { entries: [], activeId: null }

export function bufferReducer(state: BufferState, action: BufferAction): BufferState {
  switch (action.type) {
    case "open": {
      const { entry } = action
      if (state.entries.some(b => b.id === entry.id)) return { ...state, activeId: entry.id }
      let entries = [...state.entries, entry]
      // Soft cap: evict the oldest tab that isn't dirty, active, or the one
      // being opened. If every other tab is dirty, drop the oldest anyway to
      // keep the strip usable. Terminals stay: evicting one kills its shell.
      if (entries.length > TAB_CAP) {
        const evictIdx = entries.findIndex(b => !b.dirty && !b.terminal && b.id !== state.activeId && b.id !== entry.id)
        const dropAt = evictIdx === -1 ? entries.findIndex(b => !b.terminal && b.id !== entry.id) : evictIdx
        entries = entries.filter((_, i) => i !== dropAt)
      }
      return { entries, activeId: entry.id }
    }

    case "activate":
      return state.activeId === action.id ? state : { ...state, activeId: action.id }

    case "close": {
      const removedIdx = state.entries.findIndex(b => b.id === action.id)
      const entries = state.entries.filter(b => b.id !== action.id)
      let activeId = state.activeId
      // Closing the active tab activates its right neighbour (or the new last tab).
      if (activeId === action.id) {
        activeId = removedIdx === -1 || entries.length === 0
          ? null
          : entries[Math.min(removedIdx, entries.length - 1)].id
      }
      return { entries, activeId }
    }

    case "closeMany": {
      const drop = new Set(action.ids)
      const entries = state.entries.filter(b => !drop.has(b.id))
      if (entries.length === state.entries.length) return state
      let activeId = state.activeId
      // The active tab went too: activate the first survivor to its right,
      // else the last one left.
      if (activeId && drop.has(activeId)) {
        const from = state.entries.findIndex(b => b.id === activeId)
        const right = state.entries.slice(from + 1).find(b => !drop.has(b.id))
        activeId = right?.id ?? entries.at(-1)?.id ?? null
      }
      return { entries, activeId }
    }

    case "update":
      return {
        ...state,
        entries: state.entries.map(b => (b.id === action.id ? { ...b, ...action.patch } : b)),
      }

    case "reset":
      return action.state

    case "remap": {
      const ids = new Map<string, string>()
      const seen = new Set<string>()
      const entries: BufferEntry[] = []
      for (const b of state.entries) {
        const file = !isFileTab(b) ? null : remapPath(b.file, action.from, action.to)
        let next = b
        if (file !== null) {
          const key = action.keyFor(file, b)
          next = {
            ...b,
            id: makeTabId(action.repo, key),
            file: key.file,
            staged: key.staged,
            fromAll: key.fromAll,
            oldPath: key.oldPath,
            // Content is re-fetched for the new path.
            diff: "",
            blame: null,
          }
          ids.set(b.id, next.id)
        }
        // Two tabs can collapse into one (diff + raw of the same file).
        if (seen.has(next.id)) continue
        seen.add(next.id)
        entries.push(next)
      }
      if (ids.size === 0) return state
      const activeId = state.activeId ? ids.get(state.activeId) ?? state.activeId : null
      return { entries, activeId }
    }

    case "closeUnder":
      return state.entries
        .filter(b => isFileTab(b) && isUnder(b.file, action.path))
        .reduce((s, b) => bufferReducer(s, { type: "close", id: b.id }), state)
  }
}

// --- Persistence ----------------------------------------------------------
// Only the *list* of open tabs and the active one are persisted per repo;
// content is always re-fetched after a reload. Terminals are left out:
// their shells end with the page.

type PersistedTab = { file: string; staged: boolean; fromAll: boolean; commit?: string; commitFile?: string; plugin?: string }
type PersistedBuffer = { tabs: PersistedTab[]; activeId: string | null }

function tabsStorageKey(repo: string) {
  // base64 of the repo path keeps weird characters out of the key.
  let b64 = ""
  try {
    b64 = btoa(repo)
  } catch {
    b64 = repo.replace(/[^a-zA-Z0-9_-]/g, "_")
  }
  return `${TABS_STORAGE_PREFIX}${b64}`
}

export function readPersistedBuffer(repo: string, defaults?: EntryDefaults): BufferState {
  try {
    const raw = localStorage.getItem(tabsStorageKey(repo))
    if (!raw) return emptyBuffer
    const parsed = JSON.parse(raw) as PersistedBuffer
    if (!parsed || !Array.isArray(parsed.tabs)) return emptyBuffer
    const entries = parsed.tabs.map(t => newEntry(repo, t, defaults))
    const activeId = parsed.activeId && entries.some(b => b.id === parsed.activeId)
      ? parsed.activeId
      : entries[0]?.id ?? null
    return { entries, activeId }
  } catch {
    return emptyBuffer
  }
}

export function writePersistedBuffer(repo: string, { entries, activeId }: BufferState) {
  try {
    const payload: PersistedBuffer = {
      tabs: entries.filter(b => !b.terminal).map(b => ({ file: b.file, staged: b.staged, fromAll: b.fromAll, commit: b.commit, commitFile: b.commitFile, plugin: b.plugin })),
      activeId,
    }
    localStorage.setItem(tabsStorageKey(repo), JSON.stringify(payload))
  } catch {
    // localStorage may be unavailable / full — best-effort.
  }
}

// Staged-side tabs left with nothing to show once their changes are committed
// (commit / amend): the file has no staged entry in the fresh status any more.
// Commit tabs and tabs with unsaved edits are kept.
export function committedStagedTabs(entries: BufferEntry[], fresh: { path: string; staged: boolean }[]) {
  const staged = new Set(fresh.filter(f => f.staged).map(f => f.path))
  return entries.filter(e => e.staged && !e.commit && !e.dirty && !staged.has(e.file))
}
