import { describe, expect, it } from "vitest"
import { clampMenuPoint } from "./use-copy-range"

describe("clampMenuPoint", () => {
  it("opens at the pointer when there is room", () => {
    expect(clampMenuPoint(100, 100, 1200, 800)).toEqual({ x: 100, y: 100 })
  })

  it("keeps the menu inside the viewport near an edge", () => {
    expect(clampMenuPoint(1190, 790, 1200, 800)).toEqual({ x: 906, y: 594 })
  })

  it("never goes negative on a tiny viewport", () => {
    expect(clampMenuPoint(0, 0, 100, 100)).toEqual({ x: 6, y: 6 })
  })
})
