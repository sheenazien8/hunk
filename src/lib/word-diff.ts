import { diffLines, type Op } from "./acp/line-diff"

export type Range = [start: number, end: number]

const MAX_LINE = 2000

function tokenize(line: string) {
  return line.match(/\w+|\s+|[^\w\s]/g) ?? []
}

function changedRanges(ops: Op[], side: "-" | "+"): Range[] {
  const ranges: Range[] = []
  let at = 0
  for (const { type, line } of ops) {
    if (type !== " " && type !== side) continue
    if (type === side) {
      const last = ranges.at(-1)
      if (last?.[1] === at) last[1] += line.length
      else ranges.push([at, at + line.length])
    }
    at += line.length
  }
  return ranges
}

/** Changed character ranges of a removed/added line pair; empty when the lines have nothing in common. */
export function wordDiff(before: string, after: string): { before: Range[]; after: Range[] } {
  const none = { before: [], after: [] }
  if (before.length > MAX_LINE || after.length > MAX_LINE) return none
  const ops = diffLines(tokenize(before), tokenize(after))
  if (!ops.some(op => op.type === " " && op.line.trim())) return none
  return { before: changedRanges(ops, "-"), after: changedRanges(ops, "+") }
}

/** Word diff per line index, pairing each run of removed lines with the added run that follows it. */
export function pairedWordRanges(lines: { type: string; content: string }[]): Map<number, Range[]> {
  const result = new Map<number, Range[]>()
  let i = 0
  while (i < lines.length) {
    const removeStart = i
    while (lines[i]?.type === "remove") i++
    const addStart = i
    while (lines[i]?.type === "add") i++
    const pairs = Math.min(addStart - removeStart, i - addStart)
    for (let p = 0; p < pairs; p++) {
      const { before, after } = wordDiff(lines[removeStart + p].content, lines[addStart + p].content)
      result.set(removeStart + p, before)
      result.set(addStart + p, after)
    }
    if (i === removeStart) i++
  }
  return result
}
