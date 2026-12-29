import { describe, expect, it } from "vitest"
import { handlesAlert } from "./handles-alert"

describe("handlesAlert", () => {
  it("leaves an alert to the tab showing its project", () => {
    expect(handlesAlert("/hunk", "/hunk", ["/hunk", "/lakasir"], false)).toBe(true)
    expect(handlesAlert("/hunk", "/lakasir", ["/hunk", "/lakasir"], true)).toBe(false)
  })

  it("falls back to the listening tab when no tab shows the project", () => {
    expect(handlesAlert("/other", "/lakasir", ["/lakasir"], true)).toBe(true)
    expect(handlesAlert("/other", "/hunk", ["/lakasir"], false)).toBe(false)
  })
})
