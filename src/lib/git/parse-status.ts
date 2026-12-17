import { parseTrack } from "./parse-branches"
import type { FileStatus, GitFile } from "./types"

// Status of a change that only exists in the index (staged)
function indexStatus(c: string): FileStatus {
  switch (c) {
    case "A": return "added"
    case "D": return "deleted"
    case "R": return "renamed"
    case "C": return "added"
    default: return "modified"
  }
}

// Status of a change between the index and the worktree (unstaged)
function worktreeStatus(c: string): FileStatus {
  return c === "D" ? "deleted" : "modified"
}

// XY codes of unmerged paths (both sides changed, or one side deleted).
const UNMERGED = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"])

export interface BranchHeader {
  upstream?: string
  ahead: number
  behind: number
  gone?: boolean
}

// The "## …" line `git status --porcelain --branch` starts with:
//   ## main                               no upstream
//   ## main...origin/main [ahead 1, behind 2]
//   ## main...origin/main [gone]          upstream deleted on the remote
//   ## No commits yet on main             unborn ("Initial commit on" in old git)
//   ## HEAD (no branch)                   detached
// Branch names can't contain "..", so "..." always separates the upstream.
// Records are newline-separated, or NUL-separated with `git status -z`.
export function parseBranchHeader(output: string): BranchHeader {
  const line = output.split(/[\n\0]/).find(l => l.startsWith("## ")) ?? ""
  const m = /^## (?:.*?)\.\.\.(\S+)(?: \[(.*)\])?$/.exec(line)
  if (!m) return { ahead: 0, behind: 0 }
  const track = m[2] ?? ""
  return { upstream: m[1], ...parseTrack(track), ...(track === "gone" ? { gone: true } : {}) }
}

function isRename(c: string): boolean {
  return c === "R" || c === "C"
}

// Parses `git status --porcelain -z` (v1) output, with or without the --branch
// header record. -z is required: the line-oriented format C-quotes any path
// containing a space ("docs/a b.pdf"), and those quotes then leak into every
// path we hand to git and the file system.
export function parseStatus(output: string): GitFile[] {
  const files: GitFile[] = []
  const records = output.split("\0").filter(Boolean)

  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    if (record.startsWith("## ")) continue
    const index = record[0]
    const worktree = record[1]
    const path = record.slice(3)
    // A rename/copy record is followed by the path it came from.
    const from = isRename(index) || isRename(worktree) ? records[++i] : undefined

    if (index === "?" && worktree === "?") {
      files.push({ path, status: "untracked", staged: false })
      continue
    }
    // Nothing is staged for an unmerged path until it's resolved (`git add`).
    if (UNMERGED.has(index + worktree)) {
      files.push({ path, status: "conflicted", staged: false })
      continue
    }

    // A file can have both staged and unstaged changes ("MM", "AM", …) —
    // emit one entry per side so the UI can show them in separate sections.
    if (index !== " ") {
      files.push({ path, status: indexStatus(index), staged: true, oldPath: from })
    }
    if (worktree !== " ") {
      files.push({
        path,
        status: worktreeStatus(worktree),
        staged: false,
        oldPath: index === " " ? from : undefined,
      })
    }
  }

  return files
}
