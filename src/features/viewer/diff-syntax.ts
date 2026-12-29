import hljs from "highlight.js/lib/common"
import { langForFile } from "@/features/files/file-types"
import type { DiffLine } from "@/lib/git/parse-diff"
import { highlightCode } from "./highlight-code"

export type SyntaxToken = [start: number, end: number, className: string]

const MAX_CHARS = 500_000

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" }

function tokenLines(html: string): SyntaxToken[][] {
  const lines: SyntaxToken[][] = [[]]
  const classes: string[] = []
  let at = 0
  for (const [part, className] of html.matchAll(/<span class="([^"]*)">|<\/span>|\n|&[#\w]+;|[^<&\n]+|./g)) {
    if (className !== undefined) classes.push(className)
    else if (part === "</span>") classes.pop()
    else if (part === "\n") {
      lines.push([])
      at = 0
    } else {
      const length = (ENTITIES[part] ?? part).length
      const current = classes.at(-1)
      if (current) lines[lines.length - 1].push([at, at + length, current])
      at += length
    }
  }
  return lines
}

/** Syntax tokens per diff line; the old and new sides of a hunk are highlighted separately. */
export function diffTokens(lines: DiffLine[], file: string): SyntaxToken[][] | null {
  const lang = langForFile(file)
  if (!lang || !hljs.getLanguage(lang)) return null
  if (lines.reduce((sum, line) => sum + line.content.length, 0) > MAX_CHARS) return null
  const result: SyntaxToken[][] = []
  for (const skip of ["add", "remove"]) {
    const side = lines.flatMap((line, i) => (line.type === skip ? [] : [{ line, i }]))
    const tokens = tokenLines(highlightCode(side.map(s => s.line.content).join("\n"), file))
    side.forEach(({ i }, n) => (result[i] = tokens[n] ?? []))
  }
  return result
}
