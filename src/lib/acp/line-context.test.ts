import { describe, expect, it } from "vitest"
import { lineContextPrompt } from "./line-context"

describe("lineContextPrompt", () => {
  it("puts the question first and the selected lines after it", () => {
    expect(lineContextPrompt("Why does this fail?", "src/a.ts", 3, 4, "const a = 1\nconst b = 2\n", "ts")).toBe(
      "Why does this fail?\n\nsrc/a.ts:3-4\n\n```ts\nconst a = 1\nconst b = 2\n```"
    )
  })

  it("uses a single number for a one-line selection", () => {
    expect(lineContextPrompt("  what is this  ", "src/a.ts", 7, 7, "x()", "ts")).toBe("what is this\n\nsrc/a.ts:7\n\n```ts\nx()\n```")
  })

  it("leaves the fence untagged when the language is unknown", () => {
    expect(lineContextPrompt("q", "Makefile", 1, 1, "$(MAKE)", undefined)).toBe("q\n\nMakefile:1\n\n```\n$(MAKE)\n```")
  })
})
