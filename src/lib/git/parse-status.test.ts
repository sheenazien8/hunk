import { describe, expect, it } from "vitest"
import { parseBranchHeader, parseStatus } from "./parse-status"

describe("parseStatus", () => {
  it("splits files with staged and unstaged changes into two entries", () => {
    expect(parseStatus("MM src/a.ts\0")).toEqual([
      { path: "src/a.ts", status: "modified", staged: true, oldPath: undefined },
      { path: "src/a.ts", status: "modified", staged: false, oldPath: undefined },
    ])
  })

  it("maps index and worktree codes", () => {
    const files = parseStatus("A  new.ts\0D  gone.ts\0 D wt-gone.ts\0 M wt.ts\0C  copy.ts\0orig.ts\0?? untracked.ts\0")
    expect(files.map(f => [f.path, f.status, f.staged])).toEqual([
      ["new.ts", "added", true],
      ["gone.ts", "deleted", true],
      ["wt-gone.ts", "deleted", false],
      ["wt.ts", "modified", false],
      ["copy.ts", "added", true],
      ["untracked.ts", "untracked", false],
    ])
  })

  it("keeps the rename source only on the side that carries the rename", () => {
    expect(parseStatus("RM new.ts\0old.ts\0")).toEqual([
      { path: "new.ts", status: "renamed", staged: true, oldPath: "old.ts" },
      { path: "new.ts", status: "modified", staged: false, oldPath: undefined },
    ])
  })

  it("keeps a worktree-only rename source on the unstaged entry", () => {
    expect(parseStatus(" R new.ts\0old.ts\0")).toEqual([
      { path: "new.ts", status: "modified", staged: false, oldPath: "old.ts" },
    ])
  })

  it("keeps paths with spaces and arrows intact", () => {
    expect(parseStatus("?? docs/a b/c -> d.pdf\0")).toEqual([
      { path: "docs/a b/c -> d.pdf", status: "untracked", staged: false },
    ])
    expect(parseStatus("R  new name.pdf\0old name.pdf\0")).toEqual([
      { path: "new name.pdf", status: "renamed", staged: true, oldPath: "old name.pdf" },
    ])
  })

  it("ignores blank records", () => {
    expect(parseStatus("")).toEqual([])
    expect(parseStatus("\0")).toEqual([])
  })
})

describe("parseStatus conflicts", () => {
  it("reports unmerged paths once, as conflicted and unstaged", () => {
    expect(parseStatus("UU both.txt\0AA added.txt\0DU deleted-by-us.txt\0M  staged.txt\0")).toEqual([
      { path: "both.txt", status: "conflicted", staged: false },
      { path: "added.txt", status: "conflicted", staged: false },
      { path: "deleted-by-us.txt", status: "conflicted", staged: false },
      { path: "staged.txt", status: "modified", staged: true, oldPath: undefined },
    ])
  })
})

describe("parseBranchHeader", () => {
  it("reads upstream and ahead/behind counts", () => {
    expect(parseBranchHeader("## main...origin/main [ahead 1, behind 2]\n M a.ts\n")).toEqual({ upstream: "origin/main", ahead: 1, behind: 2 })
    expect(parseBranchHeader("## feat/x...origin/feat/x [behind 3]\n")).toEqual({ upstream: "origin/feat/x", ahead: 0, behind: 3 })
    expect(parseBranchHeader("## main...origin/main\n")).toEqual({ upstream: "origin/main", ahead: 0, behind: 0 })
  })

  it("reads the -z header record", () => {
    expect(parseBranchHeader("## main...origin/main [ahead 1]\0?? a b.pdf\0")).toEqual({ upstream: "origin/main", ahead: 1, behind: 0 })
  })

  it("flags an upstream deleted on the remote", () => {
    expect(parseBranchHeader("## main...origin/main [gone]\n")).toEqual({ upstream: "origin/main", ahead: 0, behind: 0, gone: true })
  })

  it("has no upstream for local-only, unborn and detached HEADs", () => {
    for (const line of ["## main", "## No commits yet on main", "## HEAD (no branch)", ""]) {
      expect(parseBranchHeader(line)).toEqual({ ahead: 0, behind: 0 })
    }
  })

  it("is skipped by parseStatus", () => {
    expect(parseStatus("## main...origin/main [ahead 1]\0?? a.ts\0")).toEqual([{ path: "a.ts", status: "untracked", staged: false }])
  })
})
