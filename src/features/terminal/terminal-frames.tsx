import type { BufferEntry } from "@/features/buffer/buffer"
import { cn } from "@/lib/utils"
import { TerminalView } from "./terminal-view"

// Terminal tabs stay mounted while hidden: unmounting one kills its shell.
export function TerminalFrames({ entries, activeId, repo }: {
  entries: BufferEntry[]
  activeId: string | null
  repo: string
}) {
  const terminals = entries.filter(e => e.terminal)
  if (terminals.length === 0) return null
  return (
    <div className={cn("min-h-0 flex-1", !terminals.some(e => e.id === activeId) && "hidden")}>
      {terminals.map(e => (
        <div key={e.id} className={cn("h-full overflow-hidden rounded-md border border-border", e.id !== activeId && "hidden")}>
          <TerminalView repo={repo} visible={e.id === activeId} />
        </div>
      ))}
    </div>
  )
}
