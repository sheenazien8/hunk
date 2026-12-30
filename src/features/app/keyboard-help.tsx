import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ACTIONS, type KeyboardSettings, keymap, SCOPES } from "@/lib/keyboard/keymap"

const TREE_KEYS: [string, string[]][] = [
  ["Open / toggle folder", ["Enter", "Space"]],
  ["Extend selection", ["Shift+ArrowUp", "Shift+ArrowDown"]],
  ["Select all", ["Mod+A"]],
  ["Rename (Files tab)", ["F2"]],
  ["Delete (Files tab)", ["Delete"]],
]

function Group({ title, rows }: { title: string; rows: [string, readonly string[]][] }) {
  return (
    <section className="mb-4 break-inside-avoid">
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {rows.map(([label, keys]) => (
        <div key={label} className="flex items-center justify-between gap-3 py-0.5 text-xs">
          <span>{label}</span>
          <span className="flex flex-wrap justify-end gap-1">
            {keys.map(k => <kbd key={k} className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px]">{k.replace("Mod+", "Ctrl/Cmd+")}</kbd>)}
          </span>
        </div>
      ))}
    </section>
  )
}

export function KeyboardHelp({ open, onOpenChange, keyboard }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  keyboard: KeyboardSettings
}) {
  const bound = keymap(keyboard).filter(b => b.keys.length > 0)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 sm:max-w-3xl">
        <DialogHeader className="text-left">
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            {keyboard.enabled
              ? "Pane keys apply to the focused pane. Esc leaves a text field. Change them in Settings → Keyboard."
              : "Keyboard navigation is off. Turn it on in Settings → Keyboard for pane and vim keys."}
          </DialogDescription>
        </DialogHeader>
        <div
          tabIndex={0}
          className="min-h-0 overflow-y-auto outline-none sm:columns-2 sm:gap-8"
          onKeyDown={e => {
            if (!keyboard.vim || e.ctrlKey || e.metaKey || e.altKey) return
            if (e.key === "j" || e.key === "k") e.currentTarget.scrollBy({ top: e.key === "j" ? 40 : -40 })
          }}
        >
          {SCOPES.map(([scope, title]) => {
            const rows = bound.filter(b => b.scope === scope).map((b): [string, readonly string[]] => [ACTIONS[b.id].label, b.keys])
            return rows.length > 0 && <Group key={scope} title={title} rows={rows} />
          })}
          {keyboard.enabled && <Group title="File tree" rows={TREE_KEYS} />}
        </div>
      </DialogContent>
    </Dialog>
  )
}
