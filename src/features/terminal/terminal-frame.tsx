"use client"

import { useCallback, useState } from "react"
import { Plus, Terminal as TerminalIcon, X } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { TerminalView } from "./terminal-view"
import type { TerminalPanelState } from "./use-terminal-panel"

// Lives in the agent column (under the chat) on desktop, so the terminal never
// eats the file viewer's width. On phones it is a bottom sheet.
export function TerminalFrame({ panel, repo }: { panel: TerminalPanelState; repo: string }) {
  const [tabs, setTabs] = useState<string[]>(["shell-1"])
  const [activeId, setActiveId] = useState("shell-1")
  const [seq, setSeq] = useState(2)

  const addTab = useCallback(() => {
    const id = `shell-${seq}`
    setSeq(n => n + 1)
    setTabs(t => [...t, id])
    setActiveId(id)
  }, [seq])

  const closeTab = useCallback((id: string) => {
    setTabs(previous => {
      if (previous.length === 1) return previous
      const next = previous.filter(t => t !== id)
      if (activeId === id) setActiveId(next[next.length - 1])
      return next
    })
  }, [activeId])

  const tabsBar = (
    <div className="flex shrink-0 items-center gap-1 px-1.5 py-1">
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
      <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" aria-label="Close terminal" onClick={panel.close}>
        <X size={13} />
      </Button>
    </div>
  )

  // Every shell stays mounted so switching tabs keeps its pty and scrollback.
  const views = (
    <div className="relative min-h-0 flex-1">
      {tabs.map(id => (
        <div key={id} className={cn("absolute inset-0", id === activeId ? "block" : "invisible")}>
          <TerminalView repo={repo} visible={id === activeId && (panel.open || panel.mobileOpen)} />
        </div>
      ))}
    </div>
  )

  if (!panel.isDesktop) {
    return (
      <Sheet open={panel.mobileOpen} onOpenChange={panel.setMobileOpen}>
        <SheetContent side="bottom" showCloseButton={false} className="flex h-[80dvh] flex-col gap-0 p-0">
          <SheetTitle className="sr-only">Terminal</SheetTitle>
          <SheetDescription className="sr-only">Shell in the current repository</SheetDescription>
          {tabsBar}
          {views}
        </SheetContent>
      </Sheet>
    )
  }

  if (!panel.open) return null
  return (
    <div className="mt-auto flex min-h-0 shrink-0 flex-col" style={{ height: panel.height }}>
      {/* Drag the top edge to resize (double-click resets) */}
      <div
        onPointerDown={panel.startResize}
        onDoubleClick={panel.resetHeight}
        title="Drag to resize · double-click to reset"
        className={cn(
          "h-1 shrink-0 cursor-row-resize bg-border transition-colors hover:bg-ring",
          panel.isResizing && "bg-ring"
        )}
      />
      {tabsBar}
      {views}
    </div>
  )
}
