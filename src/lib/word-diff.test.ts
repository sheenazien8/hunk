import { describe, expect, it } from "vitest"
import { pairedWordRanges, wordDiff } from "./word-diff"

describe("wordDiff", () => {
  it("marks only the changed words of paired lines", () => {
    expect(wordDiff("const a = old(1)", "const a = fresh(1)")).toEqual({ before: [[10, 13]], after: [[10, 15]] })
    expect(wordDiff("apple", "banana")).toEqual({ before: [], after: [] })
    const ranges = pairedWordRanges([
      { type: "context", content: "x" },
      { type: "remove", content: "a 1" },
      { type: "add", content: "a 2" },
      { type: "add", content: "a 3" },
    ])
    expect([...ranges]).toEqual([[1, [[2, 3]]], [2, [[2, 3]]]])
  })
})
