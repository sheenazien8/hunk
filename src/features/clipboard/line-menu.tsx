import { useEffect, useRef, useState } from "react"
import { ClipboardCopy, MessageSquare, TextQuote, X } from "lucide-react"
import { basename } from "@/features/files/file-types"
import { cn } from "@/lib/utils"
import { useLineActions } from "./line-actions"
import { copyText, type LineSelection } from "./use-copy-range"

const itemCls = "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs outline-hidden select-none hover:bg-accent hover:text-accent-foreground"

// Action menu for a selected run of lines: copies the `path:line` reference,
// copies the selected text, or asks the open agent about it. Positioned at the
// click that closed the selection (`at` is already clamped to the viewport).
export function LineMenu({ selection, content, onCopied, onClose }: {
  selection: LineSelection
  content: string
  onCopied: (key: string) => void
  onClose: () => void
}) {
  const { askAgent } = useLineActions()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [asking, setAsking] = useState(false)
  const [question, setQuestion] = useState("")
  const range = selection.start === selection.end ? `${selection.start}` : `${selection.start}-${selection.end}`

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      onClose()
    }
    document.addEventListener("pointerdown", onPointer)
    document.addEventListener("keydown", onKey, true)
    return () => {
      document.removeEventListener("pointerdown", onPointer)
      document.removeEventListener("keydown", onKey, true)
    }
  }, [onClose])

  useEffect(() => {
    if (asking) inputRef.current?.focus()
  }, [asking])

  // Grows with the text up to a cap, so a long prompt stays readable.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [question, asking])

  const copy = (text: string) => {
    void copyText(text)
    onCopied(selection.key)
    onClose()
  }

  const ask = () => {
    const text = question.trim()
    if (!text) return
    askAgent({ text, fullPath: selection.fullPath, start: selection.start, end: selection.end })
    onClose()
  }

  return (
    <div
      ref={rootRef}
      style={{ left: selection.at.x, top: selection.at.y }}
      className={cn("fixed z-50 rounded-md border bg-popover p-1 text-popover-foreground shadow-md", asking ? "w-72" : "w-56")}
    >
      <div className="flex items-center gap-1 py-1 pr-0.5 pl-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={selection.fullPath}>
          {basename(selection.fullPath)}:{range}
        </span>
        <button
          type="button"
          title="Close"
          aria-label="Close"
          onClick={onClose}
          className="shrink-0 rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        >
          <X size={12} />
        </button>
      </div>
      <button type="button" className={itemCls} onClick={() => copy(`${selection.fullPath}:${range}`)}>
        <ClipboardCopy size={13} className="shrink-0 text-muted-foreground" />
        Copy path + line
      </button>
      <button type="button" className={itemCls} onClick={() => copy(content)}>
        <TextQuote size={13} className="shrink-0 text-muted-foreground" />
        Copy content
      </button>
      <button type="button" className={cn(itemCls, "gap-2")} onClick={() => setAsking(true)}>
        <MessageSquare size={13} className="shrink-0 text-muted-foreground" />
        Ask agent
      </button>
      {asking && (
        <div className="p-1">
          <textarea
            ref={inputRef}
            value={question}
            rows={3}
            onChange={e => setQuestion(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation()
              if (e.key !== "Enter" || e.shiftKey) return
              e.preventDefault()
              ask()
            }}
            placeholder="What should the agent do?"
            className="max-h-40 min-h-16 w-full resize-none overflow-auto rounded-sm border border-border bg-background px-2 py-1 text-xs outline-none placeholder:text-muted-foreground focus:border-ring"
          />
          <p className="px-1 pt-1 text-[10px] text-muted-foreground">Enter to send · Shift+Enter for a new line</p>
        </div>
      )}
    </div>
  )
}
