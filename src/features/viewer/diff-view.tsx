import { useMemo, type MouseEvent } from "react"
import { Check } from "lucide-react"
import { LineMenu } from "@/features/clipboard/line-menu"
import type { DiffMode } from "@/features/buffer/buffer"
import { useCopyRange } from "@/features/clipboard/use-copy-range"
import { findMatches, highlightChunks, cutSegments, type HighlightSegment } from "@/features/find/find"
import { HighlightSegments, ScrollToActiveMatch } from "@/features/find/highlight-segments"
import { parseDiff } from "@/lib/git/parse-diff"
import { cn } from "@/lib/utils"
import { pairedWordRanges } from "@/lib/word-diff"
import { diffTokens } from "./diff-syntax"
import type { FindProps } from "./types"

const addBg = "bg-green-50 dark:bg-green-950"
const removeBg = "bg-red-50 dark:bg-red-950"
const addText = "text-green-800 dark:text-green-300"
const removeText = "text-red-800 dark:text-red-300"
const addWord = "rounded-sm bg-green-200 dark:bg-green-800"
const removeWord = "rounded-sm bg-red-200 dark:bg-red-800"
const addMarker = "text-green-700 dark:text-green-400"
const removeMarker = "text-red-700 dark:text-red-400"
const ctxText = "text-neutral-700 dark:text-neutral-300"
const hunkBg = "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300"

export function DiffView({ raw, view, mode = "compact", wordDiff, syntaxFile, fullPath, findQuery, findCaseSensitive, findMatchIndex }: FindProps & {
  raw: string
  view: "unified" | "split"
  mode?: DiffMode
  wordDiff?: boolean
  // Highlight syntax using this file's language.
  syntaxFile?: string
  fullPath: string
}) {
  const hunks = useMemo(() => parseDiff(raw), [raw])
  const { copiedKey, markCopied, anchor, click, rangePreview, setHover, menu, cancel } = useCopyRange(fullPath)
  const findActive = !!(findQuery && findMatchIndex !== undefined)
  const showHeader = mode === "compact"
  const gutter = mode === "gutter"

  // Find runs over the diff as displayed: each hunk header followed by its
  // lines, joined with "\n". Segments are mapped back per header/line.
  const highlighted = useMemo(() => {
    if (!findActive) return null
    const texts = hunks.flatMap(hunk => [...(showHeader ? [hunk.header] : []), ...hunk.lines.map(line => line.content)])
    const segments = highlightChunks(texts, findMatches(texts.join("\n"), findQuery ?? "", findCaseSensitive ?? false), findMatchIndex ?? -1)
    let i = 0
    return hunks.map(hunk => ({
      header: showHeader ? segments[i++] : [],
      lines: hunk.lines.map(() => segments[i++]) as HighlightSegment[][],
    }))
  }, [hunks, showHeader, findActive, findQuery, findCaseSensitive, findMatchIndex])

  const words = useMemo(() => (wordDiff ? hunks.map(hunk => pairedWordRanges(hunk.lines)) : null), [hunks, wordDiff])

  const syntax = useMemo(() => (syntaxFile ? hunks.map(hunk => diffTokens(hunk.lines, syntaxFile)) : null), [hunks, syntaxFile])

  if (hunks.length === 0) {
    const rename = raw.match(/^rename from (.+)\nrename to (.+)$/m)
    if (rename) {
      return (
        <div className="p-4 text-sm">
          <div className="rounded border bg-muted/40 p-3 font-mono text-xs">
            <div className="text-muted-foreground">similarity index 100%</div>
            <div>rename from <span className="font-semibold">{rename[1]}</span></div>
            <div>rename to <span className="font-semibold">{rename[2]}</span></div>
          </div>
        </div>
      )
    }
    return <div className="p-4 text-center text-sm text-muted-foreground">No diff output</div>
  }

  // While a line is anchored, hovering another line previews the range that
  // the second click would copy.
  const inRange = (lineNo: number | undefined) =>
    rangePreview != null && lineNo != null && lineNo >= rangePreview[0] && lineNo <= rangePreview[1]

  return (
    <div className="code-text" onMouseLeave={() => setHover(null)}>
      {hunks.map((hunk, hi) => (
        <table key={hi} className="min-w-full border-collapse">
          {showHeader && (
            <thead>
              <tr>
                <td colSpan={view === "split" ? 2 : 3} className={cn(hunkBg, "px-2 py-1 sticky top-0 z-10")}>
                  {highlighted ? <HighlightSegments segments={highlighted[hi].header} /> : hunk.header}
                </td>
              </tr>
            </thead>
          )}
          <tbody>
            {hunk.lines.map((line, li) => {
              const key = `${view === "split" ? "s" : "u"}-${hi}-${li}`
              const lineNo = line.type === "remove" ? line.oldLineNo : line.newLineNo
              const copied = copiedKey === key
              const isAnchor = anchor === lineNo
              const numCls = isAnchor
                ? "bg-primary! text-primary-foreground!"
                : inRange(lineNo)
                  ? "bg-primary/15!"
                  : ""
              const ranges = words?.[hi].get(li)
              const tokens = syntax?.[hi]?.[li]
              let segments = highlighted?.[hi].lines[li]
              if (ranges || tokens) {
                segments ??= [{ kind: "text", text: line.content, active: false }]
                if (ranges) segments = cutSegments(segments, ranges, i => ({ changed: i >= 0 }))
                if (tokens) segments = cutSegments(segments, tokens, i => ({ className: tokens[i]?.[2] }))
              }
              const content = segments ? (
                <HighlightSegments segments={segments} changedClass={line.type === "add" ? addWord : removeWord} />
              ) : line.content
              const rowProps = {
                onClick: (e: MouseEvent) => click(lineNo, key, { x: e.clientX, y: e.clientY }),
                onMouseEnter: () => setHover(lineNo ?? null),
                "data-change": line.type === "add" || line.type === "remove" || undefined,
              }
              const check = <Check size={12} className="inline-block align-middle" />
              const prefix = line.type === "add" ? "+" : line.type === "remove" ? "-" : " "
              const changeBg = line.type === "add" ? addBg : line.type === "remove" ? removeBg : undefined
              const changeText = line.type === "add" ? addText : line.type === "remove" ? removeText : ctxText
              const bg = cn(!gutter && changeBg, gutter || tokens ? ctxText : changeText)
              const marker = gutter ? (line.type === "add" ? addMarker : line.type === "remove" ? removeMarker : undefined) : undefined

              if (view === "split") {
                const shown = line.type === "add" ? undefined : line.oldLineNo
                return (
                  <tr key={li} {...rowProps} className="cursor-pointer">
                    <td className={cn("w-10 select-none border-r border-border bg-muted text-right text-muted-foreground pr-1", numCls)}>
                      {copied ? check : isAnchor ? lineNo : shown ?? ""}
                    </td>
                    <td className={cn("code-diff-line pl-1", bg)}><span className={marker}>{prefix}</span>{content}</td>
                  </tr>
                )
              }

              return (
                <tr key={li} {...rowProps} className={cn("cursor-pointer", bg)}>
                  <td className={cn("w-12 select-none border-r border-border text-right pr-2", numCls || "text-muted-foreground")}>
                    {copied ? check : lineNo ?? ""}
                  </td>
                  <td className={cn("w-5 select-none text-center", marker)}>{prefix}</td>
                  <td className="code-diff-line pl-2">{content}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ))}
      {findActive && <ScrollToActiveMatch index={findMatchIndex} />}
      {menu && (
        <LineMenu
          selection={menu}
          // Old and new numbering overlap in a diff, so the rows themselves
          // decide the content: every displayed line numbered in the range.
          content={hunks
            .flatMap(hunk => hunk.lines)
            .filter(line => {
              const n = line.type === "remove" ? line.oldLineNo : line.newLineNo
              return n != null && n >= menu.start && n <= menu.end
            })
            .map(line => line.content)
            .join("\n")}
          onCopied={markCopied}
          onClose={cancel}
        />
      )}
    </div>
  )
}
