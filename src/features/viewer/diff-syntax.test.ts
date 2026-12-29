import { describe, expect, it } from "vitest"
import { diffTokens } from "./diff-syntax"

describe("diffTokens", () => {
  it("maps tokens to raw text offsets on both sides", () => {
    const lines = [
      { type: "context" as const, content: "/* a" },
      { type: "remove" as const, content: "b */ const x = '<&'" },
      { type: "add" as const, content: "c" },
    ]
    const tokens = diffTokens(lines, "a.ts")!
    const texts = (i: number) => tokens[i].map(([start, end, name]) => [lines[i].content.slice(start, end), name])
    expect(texts(1)).toContainEqual(["b */", "hljs-comment"])
    expect(texts(1)).toContainEqual(["const", "hljs-keyword"])
    expect(texts(1).filter(t => t[1] === "hljs-string").map(t => t[0]).join("")).toBe("'<&'")
    expect(texts(2)).toEqual([["c", "hljs-comment"]])
    expect(diffTokens(lines, "a.unknown")).toBeNull()
  })
})
