import { describe, expect, it } from "vitest"
import { chordOf, findConflicts, type KeyboardSettings, keymap, matchKeys } from "./keymap"

const press = (key: string, mods: Partial<Parameters<typeof chordOf>[0]> = {}) =>
  chordOf({ key, code: "", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods })

const on: KeyboardSettings = { enabled: true, vim: true, bindings: {} }
const PANE = ["viewer", "pane", "global"] as const

describe("chordOf", () => {
  it("names chords", () => {
    expect(press("j")).toBe("j")
    expect(press("G", { shiftKey: true })).toBe("G")
    expect(press("p", { ctrlKey: true })).toBe("Mod+P")
    expect(press("P", { metaKey: true, shiftKey: true })).toBe("Mod+Shift+P")
    expect(press("Tab", { ctrlKey: true, shiftKey: true })).toBe("Mod+Shift+Tab")
    expect(press("Shift", { shiftKey: true })).toBe("")
  })

  it("reads the physical key for Alt chords and ignores AltGr", () => {
    expect(press("˙", { altKey: true, code: "KeyH" })).toBe("Alt+H")
    expect(press("[", { ctrlKey: true, altKey: true, getModifierState: () => true })).toBe("[")
  })
})

describe("keymap", () => {
  it("keeps only the old shortcuts, with their defaults, when off", () => {
    const map = keymap({ enabled: false, vim: true, bindings: { quickOpen: ["x"] } })
    expect(matchKeys(map, "Mod+P", ["global"]).ids).toEqual(["quickOpen"])
    expect(matchKeys(map, "j", PANE).ids).toEqual([])
    expect(matchKeys(map, "Alt+H", ["global"]).ids).toEqual([])
    expect(map.some(b => b.terminal)).toBe(false)
  })

  it("opens the help with ? whether navigation is on or off", () => {
    for (const enabled of [true, false]) {
      expect(matchKeys(keymap({ ...on, enabled }), press("?", { shiftKey: true }), ["global"]).ids).toEqual(["help"])
    }
  })

  it("drops letter motions without vim", () => {
    const map = keymap({ ...on, vim: false })
    expect(matchKeys(map, "j", PANE).ids).toEqual([])
    expect(matchKeys(map, "ArrowDown", PANE).ids).toEqual(["move.down"])
  })

  it("applies overrides and unbinding", () => {
    const map = keymap({ ...on, bindings: { "move.down": ["n"], "move.up": [] } })
    expect(matchKeys(map, "j", PANE).ids).toEqual([])
    expect(matchKeys(map, "n", PANE).ids).toEqual(["viewer.findNext", "move.down"])
    expect(matchKeys(map, "k", PANE).ids).toEqual([])
  })

  it("waits for the rest of a sequence", () => {
    const map = keymap(on)
    expect(matchKeys(map, "g", PANE)).toEqual({ ids: [], pending: true })
    expect(matchKeys(map, "g g", PANE).ids).toEqual(["move.top"])
    expect(matchKeys(map, "g t", PANE).ids).toEqual(["viewer.nextTab"])
  })

  it("scopes a key to the focused pane", () => {
    const map = keymap(on)
    expect(matchKeys(map, "s", ["sidebar", "pane", "global"]).ids).toEqual(["sidebar.stage"])
    expect(matchKeys(map, "s", PANE).ids).toEqual(["viewer.stage"])
    expect(matchKeys(map, "s", ["global"]).ids).toEqual([])
  })

  it("has no conflicts by default and reports overlapping overrides", () => {
    expect([...findConflicts(keymap(on))]).toEqual([])
    const clash = findConflicts(keymap({ ...on, bindings: { "agent.new": ["j"], "viewer.close": ["g"] } }))
    expect(clash.get("agent.new")).toEqual(["move.down"])
    expect(clash.get("viewer.close")).toEqual(["move.top", "viewer.nextTab", "viewer.prevTab"])
  })
})
