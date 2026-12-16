import { describe, expect, it } from "vitest"
import { lineContextPrompt } from "./line-context"

describe("lineContextPrompt", () => {
  it("puts the question first and the selected lines as a path reference after it", () => {
    expect(lineContextPrompt("Why does this fail?", "src/a.ts", 3, 4)).toBe("Why does this fail?\n\nsrc/a.ts:3-4")
  })

  it("uses a single number for a one-line selection", () => {
    expect(lineContextPrompt("  what is this  ", "src/a.ts", 7, 7)).toBe("what is this\n\nsrc/a.ts:7")
  })

  it("does not paste the selected code", () => {
    expect(lineContextPrompt("explain", "a.ts", 1, 2)).not.toContain("```")
  })
})
