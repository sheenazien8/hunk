"use client"

import { useCallback, useEffect, useState, type ReactNode } from "react"
import { ChevronDown, ChevronUp, Plus, Terminal as TerminalIcon, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { TerminalView } from "./terminal-view"
import type { TerminalPanelState } from "./use-terminal-panel"

// Desktop: a dock under the agent chat, so the terminal never eats the file
// viewer's width. Both breakpoints minimize to the title bar — minimizing
// keeps the pty mounted (and running), closing kills it.
export function TerminalFrame({ panel, repo }: { panel: TerminalPanelState; repo: string }) {
  const [tabs, setTabs] = useState<string[]>(["shell-1"])
  const [activeId, setActiveId] = useState("shell-1")
  const [seq, setSeq] = useState(2)
  // Once a shell has been opened it stays mounted, minimized or not.
  const [started, setStarted] = useState(false)

  useEffect(() => {
    if (!panel.visible) return
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- first open mounts the dock; it stays mounted so the pty survives minimizing */
    setStarted(true)
  }, [panel.visible])

  const addTab = useCallback(() => {
    const id = `shell-${seq}`
    setSeq(n => n + 1)
    setTabs(t => [...t, id])
    setActiveId(id)
  }, [seq])

  // Killing unmounts every view, which closes its pty; minimizing keeps them.
  const kill = useCallback(() => {
    setTabs(["shell-1"])
    setActiveId("shell-1")
    setSeq(2)
    setStarted(false)
    panel.close()
  }, [panel])

  const closeTab = useCallback((id: string) => {
    setTabs(previous => {
      if (previous.length === 1) return previous
      const next = previous.filter(t => t !== id)
      if (activeId === id) setActiveId(next[next.length - 1])
      return next
    })
  }, [activeId])

  function bar(action: ReactNode, leading?: ReactNode) {
    return (
      <div className="flex shrink-0 items-center gap-1 px-1.5 py-1">
        {leading}
        <TerminalIcon size={13} className="shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {tabs.map(id => (
            <div
              key={id}
              className={cn(
                "flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs",
                id === activeId ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60"
              )}
            >
              <button type="button" className="max-w-24 truncate" onClick={() => setActiveId(id)}>
                {id.replace("shell-", "Shell ")}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={`Close ${id}`}
                  className="rounded-sm text-muted-foreground hover:text-foreground"
                  onClick={() => closeTab(id)}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          ))}
          <Button variant="ghost" size="icon" className="h-5 w-5 shrink-0" aria-label="New terminal" onClick={addTab}>
            <Plus size={12} />
          </Button>
        </div>
        {action}
      </div>
    )
  }

  // Every shell stays mounted so switching tabs, minimizing or collapsing the
  // dock keeps its pty and scrollback.
  function views(visible: (id: string) => boolean, shown: boolean) {
    return (
      <div className={cn("relative min-h-0 flex-1", shown ? "block" : "hidden")}>
        {tabs.map(id => (
          <div key={id} className={cn("absolute inset-0", id === activeId ? "block" : "invisible")}>
            <TerminalView repo={repo} visible={visible(id)} />
          </div>
        ))}
      </div>
    )
  }

  const minimize = (
    <Button
      variant="ghost"
      size="icon"
      className="h-6 w-6 shrink-0"
      aria-label={panel.collapsed ? "Restore terminal" : "Minimize terminal"}
      aria-expanded={!panel.collapsed}
      onClick={() => (panel.collapsed ? panel.expand() : panel.collapse())}
    >
      {panel.collapsed ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
    </Button>
  )
  const killButton = (
    <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" aria-label="Kill terminal" onClick={kill}>
      <X size={13} />
    </Button>
  )

  if (!panel.isDesktop) {
    if (!started) return null
    return (
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-40 flex flex-col border-t border-border bg-card",
          panel.expanded ? "h-[70dvh]" : "h-9"
        )}
      >
        {bar(<>{minimize}{killButton}</>)}
        {views(id => panel.expanded && id === activeId, panel.expanded)}
      </div>
    )
  }

  if (!panel.open) return null
  return (
    <div
      className="mt-auto flex min-h-0 shrink-0 flex-col"
      style={panel.collapsed ? undefined : { height: panel.height }}
    >
      {!panel.collapsed && (
        // Drag the top edge to resize (double-click resets)
        <div
          onPointerDown={panel.startResize}
          onDoubleClick={panel.resetHeight}
          title="Drag to resize · double-click to reset"
          className={cn(
            "h-1 shrink-0 cursor-row-resize bg-border transition-colors hover:bg-ring",
            panel.isResizing && "bg-ring"
          )}
        />
      )}
      {bar(<>{minimize}{killButton}</>)}
      {views(id => id === activeId, panel.expanded)}
    </div>
  )
}
