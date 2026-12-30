export type Pane = "sidebar" | "viewer" | "agent"
export type Scope = "global" | "pane" | Pane

export const PANES: readonly Pane[] = ["sidebar", "viewer", "agent"]
export const SCOPES: readonly [Scope, string][] = [["global", "Everywhere"], ["pane", "Any pane"], ["sidebar", "Sidebar"], ["viewer", "Preview"], ["agent", "Agent"]]

export interface KeyboardSettings {
  enabled: boolean
  vim: boolean
  bindings: Record<string, string[]>
}

interface ActionDef {
  scope: Scope
  label: string
  keys: readonly string[]
  vim?: readonly string[]
  always?: boolean
  terminal?: boolean
}

export const ACTIONS = {
  "quickOpen": { scope: "global", label: "Quick Open", keys: ["Mod+P"], always: true },
  "commands": { scope: "global", label: "Command palette", keys: ["Mod+Shift+P", "F1"], always: true },
  "search": { scope: "global", label: "Search in files", keys: ["Mod+Shift+F"], always: true },
  "find": { scope: "global", label: "Find in file", keys: ["Mod+F"], always: true },
  "find.close": { scope: "global", label: "Close find", keys: ["Escape"], always: true },
  "sidebar.toggle": { scope: "global", label: "Toggle sidebar", keys: ["Mod+B"], always: true },
  "agent.toggle": { scope: "global", label: "Toggle agent panel", keys: ["Mod+I"], always: true },
  "terminal.toggle": { scope: "global", label: "Jump to terminal and back", keys: ["Mod+`"], always: true, terminal: true },
  "file.new": { scope: "global", label: "New file", keys: ["Mod+Alt+N"], always: true },
  "settings.open": { scope: "global", label: "Settings", keys: ["Mod+,"], always: true },
  "help": { scope: "global", label: "Keyboard help", keys: ["?"], always: true },
  "save": { scope: "global", label: "Save", keys: ["Mod+S"], always: true },
  "tab.close": { scope: "global", label: "Close tab", keys: ["Mod+W"], always: true },
  "tab.next": { scope: "global", label: "Next tab", keys: ["Mod+Tab", "Mod+PageDown"], always: true },
  "tab.prev": { scope: "global", label: "Previous tab", keys: ["Mod+Shift+Tab", "Mod+PageUp"], always: true },
  "focus.left": { scope: "global", label: "Focus pane to the left", keys: ["Alt+H"], terminal: true },
  "focus.right": { scope: "global", label: "Focus pane to the right", keys: ["Alt+L"], terminal: true },

  "move.down": { scope: "pane", label: "Down", keys: ["ArrowDown"], vim: ["j"] },
  "move.up": { scope: "pane", label: "Up", keys: ["ArrowUp"], vim: ["k"] },
  "move.left": { scope: "pane", label: "Left / collapse", keys: ["ArrowLeft"], vim: ["h"] },
  "move.right": { scope: "pane", label: "Right / expand", keys: ["ArrowRight"], vim: ["l"] },
  "move.pageDown": { scope: "pane", label: "Half page down", keys: ["PageDown"], vim: ["Mod+D"] },
  "move.pageUp": { scope: "pane", label: "Half page up", keys: ["PageUp"], vim: ["Mod+U"] },
  "move.top": { scope: "pane", label: "Top", keys: ["Home"], vim: ["g g"] },
  "move.bottom": { scope: "pane", label: "Bottom", keys: ["End"], vim: ["G"] },
  "commit.focus": { scope: "pane", label: "Write commit message", keys: ["C"] },

  "sidebar.open": { scope: "sidebar", label: "Open and focus preview", keys: ["o"] },
  "sidebar.select": { scope: "sidebar", label: "Select / unselect", keys: ["v"] },
  "sidebar.stage": { scope: "sidebar", label: "Stage / unstage", keys: ["s"] },
  "sidebar.newFile": { scope: "sidebar", label: "New file here", keys: ["a"] },
  "sidebar.newFolder": { scope: "sidebar", label: "New folder here", keys: ["A"] },
  "sidebar.collapseAll": { scope: "sidebar", label: "Collapse all folders", keys: ["z M"] },
  "sidebar.refresh": { scope: "sidebar", label: "Refresh", keys: ["R"] },
  "sidebar.discard": { scope: "sidebar", label: "Discard changes", keys: ["D"] },
  "sidebar.nextTab": { scope: "sidebar", label: "Next sidebar tab", keys: ["] t"] },
  "sidebar.prevTab": { scope: "sidebar", label: "Previous sidebar tab", keys: ["[ t"] },
  "sidebar.search": { scope: "sidebar", label: "Filter box", keys: ["/"] },

  "viewer.nextChange": { scope: "viewer", label: "Next change", keys: ["] c"] },
  "viewer.prevChange": { scope: "viewer", label: "Previous change", keys: ["[ c"] },
  "viewer.find": { scope: "viewer", label: "Find", keys: ["/"] },
  "viewer.findNext": { scope: "viewer", label: "Next match", keys: ["Enter"], vim: ["n"] },
  "viewer.findPrev": { scope: "viewer", label: "Previous match", keys: ["Shift+Enter"], vim: ["N"] },
  "viewer.nextTab": { scope: "viewer", label: "Next tab", keys: [], vim: ["g t"] },
  "viewer.prevTab": { scope: "viewer", label: "Previous tab", keys: [], vim: ["g T"] },
  "viewer.close": { scope: "viewer", label: "Close tab", keys: ["x"] },
  "viewer.stage": { scope: "viewer", label: "Stage / unstage file", keys: ["s"] },
  "viewer.edit": { scope: "viewer", label: "Edit / stop editing", keys: ["e"] },
  "viewer.view": { scope: "viewer", label: "Split / unified", keys: ["v"] },
  "viewer.blame": { scope: "viewer", label: "Blame", keys: ["b"] },

  "agent.prompt": { scope: "agent", label: "Focus prompt", keys: ["i"] },
  "agent.nextSession": { scope: "agent", label: "Next open session", keys: ["] s"] },
  "agent.prevSession": { scope: "agent", label: "Previous open session", keys: ["[ s"] },
  "agent.sessions": { scope: "agent", label: "Session list", keys: ["S"] },
  "agent.agents": { scope: "agent", label: "Choose agent", keys: ["a"] },
  "agent.new": { scope: "agent", label: "New session", keys: ["c"] },
  "agent.resume": { scope: "agent", label: "Resume session", keys: ["r"] },
  "agent.closeSession": { scope: "agent", label: "Close session", keys: ["X"] },
  "agent.stop": { scope: "agent", label: "Stop the running turn", keys: ["q"] },
  "agent.pending": { scope: "agent", label: "Focus pending permission or question", keys: ["p"] },
} satisfies Record<string, ActionDef>

export type ActionId = keyof typeof ACTIONS

export const ACTION_IDS = Object.keys(ACTIONS) as ActionId[]

export interface Binding {
  id: ActionId
  scope: Scope
  keys: readonly string[]
  always: boolean
  terminal: boolean
}

export function keymap({ enabled, vim, bindings }: KeyboardSettings): Binding[] {
  return ACTION_IDS.flatMap(id => {
    const def: ActionDef = ACTIONS[id]
    if (!enabled && !def.always) return []
    const defaults = vim && enabled ? [...def.keys, ...(def.vim ?? [])] : def.keys
    const keys = enabled && Object.hasOwn(bindings, id) ? bindings[id] : defaults
    return [{ id, scope: def.scope, keys, always: !!def.always, terminal: enabled && !!def.terminal }]
  })
}

export interface KeyLike {
  key: string
  code: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
  getModifierState?: (key: "AltGraph") => boolean
}

export function chordOf(e: KeyLike): string {
  if (["Control", "Shift", "Alt", "Meta", "AltGraph"].includes(e.key)) return ""
  const altGraph = e.getModifierState?.("AltGraph")
  const mod = !altGraph && (e.ctrlKey || e.metaKey)
  const alt = !altGraph && e.altKey
  let key = e.key === " " ? "Space" : e.key
  if ((mod || alt) && e.code === "Backquote") key = "`"
  else if (alt) {
    const physical = /^(?:Key|Digit)(.)$/.exec(e.code)
    if (physical) key = physical[1]
  }
  const printable = key.length === 1
  if (printable && (mod || alt)) key = key.toUpperCase()
  const shift = e.shiftKey && (!printable || mod || alt)
  return `${mod ? "Mod+" : ""}${alt ? "Alt+" : ""}${shift ? "Shift+" : ""}${key}`
}

export function matchKeys(map: Binding[], sequence: string, scopes: readonly Scope[]) {
  const ids: ActionId[] = []
  let pending = false
  for (const scope of scopes) {
    for (const b of map) {
      if (b.scope !== scope) continue
      if (b.keys.includes(sequence)) ids.push(b.id)
      else if (b.keys.some(k => k.startsWith(`${sequence} `))) pending = true
    }
  }
  return { ids, pending }
}

export function findConflicts(map: Binding[]): Map<ActionId, ActionId[]> {
  const out = new Map<ActionId, ActionId[]>()
  const isPane = (scope: Scope) => (PANES as readonly Scope[]).includes(scope)
  for (const a of map) {
    const others = map.filter(b =>
      b.id !== a.id
      && (a.scope === b.scope || !isPane(a.scope) || !isPane(b.scope))
      && a.keys.some(k => b.keys.some(o => k === o || k.startsWith(`${o} `) || o.startsWith(`${k} `))),
    )
    if (others.length > 0) out.set(a.id, others.map(b => b.id))
  }
  return out
}
