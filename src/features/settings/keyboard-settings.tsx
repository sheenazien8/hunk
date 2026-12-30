import { useEffect, useRef, useState } from "react"
import { Plus, RotateCcw, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  ACTION_IDS,
  ACTIONS,
  type ActionId,
  chordOf,
  findConflicts,
  type KeyboardSettings as Keyboard,
  keymap,
  SCOPES,
} from "@/lib/keyboard/keymap"
import type { SettingsPatch } from "@/lib/settings/types"
import { Row, Section, Switch } from "./controls"

const RESERVED = ["Mod+W", "Mod+T", "Mod+N", "Mod+Tab", "Mod+Shift+Tab", "Mod+Shift+N", "Mod+Shift+T", "Mod+Shift+W"]
const SEQUENCE_MS = 800

function Recorder({ onDone }: { onDone: (keys: string | null) => void }) {
  const [first, setFirst] = useState("")
  const doneRef = useRef(onDone)
  useEffect(() => {
    doneRef.current = onDone
  })

  useEffect(() => {
    let timer: number | undefined
    let recorded = ""
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const chord = chordOf(e)
      if (!chord) return
      clearTimeout(timer)
      if (chord === "Escape") return doneRef.current(null)
      if (recorded) return doneRef.current(`${recorded} ${chord}`)
      if (/^(Mod|Alt)\+/.test(chord)) return doneRef.current(chord)
      recorded = chord
      setFirst(chord)
      timer = window.setTimeout(() => doneRef.current(recorded), SEQUENCE_MS)
    }
    window.addEventListener("keydown", onKey, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [])

  return (
    <span role="status" className="rounded border border-primary px-1.5 py-0.5 text-[11px] text-primary">
      {first ? `${first} …` : "Press keys (Esc cancels)"}
    </span>
  )
}

export function KeyboardSettings({ keyboard, update }: {
  keyboard: Keyboard
  update: (patch: SettingsPatch) => Promise<boolean>
}) {
  const [recording, setRecording] = useState<ActionId | null>(null)
  const map = keymap({ ...keyboard, enabled: true })
  const conflicts = findConflicts(map)

  const setBindings = (bindings: Keyboard["bindings"]) => void update({ keyboard: { bindings } })
  const reset = (id: ActionId) => setBindings(Object.fromEntries(Object.entries(keyboard.bindings).filter(([key]) => key !== id)))

  return (
    <>
      <Section title="Keyboard">
        <Row label="Keyboard navigation" hint="Move between panes and act on them without a mouse. Off keeps only the Ctrl/Cmd shortcuts." htmlFor="settings-keyboard">
          <Switch id="settings-keyboard" checked={keyboard.enabled} onChange={enabled => void update({ keyboard: { enabled } })} />
        </Row>
        <Row label="Vim keys" hint="h j k l, gg, G, Ctrl+D, Ctrl+U, n, gt." htmlFor="settings-vim">
          <Switch id="settings-vim" checked={keyboard.vim} onChange={vim => void update({ keyboard: { vim } })} />
        </Row>
        {Object.keys(keyboard.bindings).length > 0 && (
          <Row label="Custom keys">
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setBindings({})}>Reset all</Button>
          </Row>
        )}
      </Section>

      {SCOPES.map(([scope, title]) => (
        <Section key={scope} title={title}>
          {ACTION_IDS.filter(id => ACTIONS[id].scope === scope).map(id => {
            const keys = map.find(b => b.id === id)?.keys ?? []
            const clash = conflicts.get(id)
            const reserved = keys.filter(k => RESERVED.includes(k))
            return (
              <div key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="min-w-0 flex-1 text-sm">{ACTIONS[id].label}</span>
                <div className="flex flex-wrap items-center gap-1">
                  {keys.map(k => (
                    <span key={k} className="flex items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                      {k}
                      <button type="button" aria-label={`Remove ${k} from ${ACTIONS[id].label}`} className="text-muted-foreground hover:text-destructive" onClick={() => setBindings({ ...keyboard.bindings, [id]: keys.filter(other => other !== k) })}>
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                  {recording === id ? (
                    <Recorder onDone={added => {
                      setRecording(null)
                      if (added && !keys.includes(added)) setBindings({ ...keyboard.bindings, [id]: [...keys, added] })
                    }} />
                  ) : (
                    <Button variant="ghost" size="icon" className="h-6 w-6" title="Add key" aria-label={`Add key for ${ACTIONS[id].label}`} onClick={() => setRecording(id)}>
                      <Plus size={12} />
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" className="h-6 w-6" title="Reset to default" aria-label={`Reset ${ACTIONS[id].label}`} disabled={!Object.hasOwn(keyboard.bindings, id)} onClick={() => reset(id)}>
                    <RotateCcw size={12} />
                  </Button>
                </div>
                {clash && <p className="w-full text-xs text-destructive">Conflicts with {clash.map(other => ACTIONS[other].label).join(", ")}</p>}
                {reserved.length > 0 && <p className="w-full text-xs text-muted-foreground">The browser may keep {reserved.join(", ")} for itself.</p>}
              </div>
            )
          })}
        </Section>
      ))}
    </>
  )
}
