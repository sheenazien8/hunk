import { useRef } from "react"
import { Bot, FilePlus, Plus, Puzzle, Terminal } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { PluginInfo } from "@/lib/plugins/types"

export interface NewTabActions {
  plugins: PluginInfo[]
  onNewTerminal: () => void
  onNewFile: () => void
  onNewSession: () => void
  onOpenPlugin: (id: string) => void
}

export function NewTabMenu({ plugins, onNewTerminal, onNewFile, onNewSession, onOpenPlugin }: NewTabActions) {
  // What was picked takes focus (terminal, dialog); only a dismissed menu
  // gives it back to the button.
  const pickedRef = useRef(false)
  const pick = (action: () => void) => () => {
    pickedRef.current = true
    action()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="New tab"
          title="New tab"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent"
        >
          <Plus size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-44"
        onCloseAutoFocus={e => {
          if (pickedRef.current) e.preventDefault()
          pickedRef.current = false
        }}
      >
        <DropdownMenuItem onSelect={pick(onNewTerminal)}>
          <Terminal size={14} />
          Terminal
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={pick(onNewFile)}>
          <FilePlus size={14} />
          New file…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={pick(onNewSession)}>
          <Bot size={14} />
          New session
        </DropdownMenuItem>
        {plugins.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Puzzle size={14} />
              Plugins
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-w-60">
              {plugins.map(p => (
                <DropdownMenuItem key={p.id} onSelect={pick(() => onOpenPlugin(p.id))}>
                  <Puzzle size={14} />
                  <span className="truncate">{p.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
