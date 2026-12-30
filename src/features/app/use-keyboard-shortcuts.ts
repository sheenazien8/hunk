import { useEffect, useRef } from "react"
import {
  type ActionId,
  type Binding,
  chordOf,
  type KeyboardSettings,
  keymap,
  matchKeys,
  type Pane,
  type Scope,
} from "@/lib/keyboard/keymap"
import { focusPane, lastPane, rememberFocus } from "./pane-nav"

export type KeyHandlers = Partial<Record<ActionId, (pane: Pane | undefined) => boolean | void>>

const SEQUENCE_MS = 1000
const TYPING = "input, textarea, select, [contenteditable=true]"
const PRESSABLE = "button, a, [role=button], [role=tab], [role=menuitem]"

let bindings: Binding[] = []

export function claimsTerminalKey(e: KeyboardEvent) {
  const chord = chordOf(e)
  return bindings.some(b => b.terminal && b.keys.includes(chord))
}

export function useKeyboardShortcuts({ settings, handlers, paletteOpen }: {
  settings: KeyboardSettings
  handlers: KeyHandlers
  paletteOpen: boolean
}) {
  const ref = useRef({ settings, handlers, paletteOpen })
  useEffect(() => {
    ref.current = { settings, handlers, paletteOpen }
  })

  useEffect(() => {
    bindings = keymap(settings)
  }, [settings])

  useEffect(() => {
    let pending: { sequence: string; at: number } | null = null

    const onKey = (e: KeyboardEvent) => {
      const { settings, handlers, paletteOpen } = ref.current
      if (paletteOpen || e.defaultPrevented || e.isComposing) return
      const chord = chordOf(e)
      if (!chord) return

      const target = e.target instanceof HTMLElement ? e.target : document.body
      const paneEl = target.closest<HTMLElement>("[data-pane]")
      const pane = (paneEl?.dataset.pane as Pane | undefined) ?? (target === document.body ? lastPane() : undefined)
      const typing = target.matches(TYPING)
      const overlay = !!target.closest("[role=listbox], [role=menu]") || (!paneEl && !!target.closest("[role=dialog]"))
      const pressing = /^(Shift\+)?(Enter|Space)$/.test(chord) && !!target.closest(PRESSABLE)

      const map = overlay ? bindings.filter(b => b.always) : bindings
      let scopes: Scope[] = pane && !overlay && !pressing ? [pane, "pane", "global"] : ["global"]
      if (typing) scopes = /^(Mod|Alt)\+|^F\d|^Escape$/.test(chord) ? ["global"] : []

      let sequence = pending && Date.now() - pending.at < SEQUENCE_MS ? `${pending.sequence} ${chord}` : chord
      let match = matchKeys(map, sequence, scopes)
      if (match.ids.length === 0 && !match.pending && sequence !== chord) {
        sequence = chord
        match = matchKeys(map, sequence, scopes)
      }
      pending = null
      if (match.ids.length === 0 && match.pending) {
        pending = { sequence, at: Date.now() }
        e.preventDefault()
        return
      }
      for (const id of match.ids) {
        const handler = handlers[id]
        if (handler && handler(pane) !== false) {
          e.preventDefault()
          return
        }
      }
      if (settings.enabled && typing && !overlay && chord === "Escape" && pane) {
        e.preventDefault()
        focusPane(pane)
      }
    }

    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement) rememberFocus(e.target)
    }

    const onPointer = (e: PointerEvent) => {
      const pane = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-pane]") : null
      if (!pane) return
      if (ref.current.settings.enabled) pane.tabIndex = -1
      else pane.removeAttribute("tabindex")
    }

    window.addEventListener("keydown", onKey)
    window.addEventListener("focusin", onFocus)
    window.addEventListener("pointerdown", onPointer, true)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("focusin", onFocus)
      window.removeEventListener("pointerdown", onPointer, true)
    }
  }, [])
}
