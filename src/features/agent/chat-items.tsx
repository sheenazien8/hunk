import { memo, useMemo, useState, type ReactNode } from "react"
import Markdown from "react-markdown"
import rehypeHighlight from "rehype-highlight"
import remarkGfm from "remark-gfm"
import type { ElicitationContentValue, ToolCallContent, ToolKind } from "@agentclientprotocol/sdk"
import {
  AlertTriangle, Bot, Brain, Check, ChevronRight, Circle, CircleDot, Copy, EyeOff, FileEdit, FileSearch, Globe, HelpCircle, Info,
  Loader2, ShieldQuestion, Square, SquareTerminal, Trash2, Wrench, X, Zap, CornerDownRight
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { DiffView } from "@/features/viewer/diff-view"
import { imagePlaceholder, isImageType, type ChatImage } from "@/lib/acp/images"
import { unifiedDiff } from "@/lib/acp/line-diff"
import { repoRelative, summarizeAnswer, type ChatItem, type QuestionField, type QuestionItem } from "@/lib/acp/transcript"
import type { TerminalSnapshot } from "@/lib/acp/types"
import { cn } from "@/lib/utils"

const MAX_RAW = 4000

const proseCls = "prose prose-sm dark:prose-invert max-w-none break-words prose-pre:my-2 prose-pre:p-0 prose-pre:bg-transparent prose-code:before:content-none prose-code:after:content-none prose-p:my-1.5 prose-table:my-2"

const mdComponents = {
  table: ({ children }: { children?: ReactNode }) => (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full table-auto">{children}</table>
    </div>
  ),
  td: ({ children }: { children?: ReactNode }) => (
    <td className="min-w-32 break-words align-top">{children}</td>
  ),
  th: ({ children }: { children?: ReactNode }) => (
    <th className="min-w-32 break-words align-top">{children}</th>
  ),
}

function AgentMarkdown({ text }: { text: string }) {
  return (
    <div className={proseCls}>
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={mdComponents}>{text}</Markdown>
    </div>
  )
}

function Bubble({ side, label, children }: { side: "user" | "agent"; label: ReactNode; children: ReactNode }) {
  const user = side === "user"
  return (
    <div className={cn("flex flex-col gap-0.5", user ? "items-end" : "items-start")}>
      <div className="px-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn(
        "min-w-0 rounded-lg border px-3 py-2",
        user ? "max-w-[85%] rounded-br-sm border-primary/40 bg-primary/10" : "w-full rounded-bl-sm border-border bg-card",
      )}>
        {children}
      </div>
    </div>
  )
}

function Collapsible({ open, onToggle, header, children }: { open: boolean; onToggle: () => void; header: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-card">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full min-w-0 items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-accent">
        <ChevronRight size={14} className={cn("shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
        {header}
      </button>
      {open && <div className="space-y-2 border-t border-border p-2">{children}</div>}
    </div>
  )
}

function ToolIcon({ kind }: { kind?: ToolKind }) {
  const props = { size: 14, className: "shrink-0 text-muted-foreground" }
  switch (kind) {
    case "read":
    case "search":
      return <FileSearch {...props} />
    case "edit":
    case "move":
      return <FileEdit {...props} />
    case "delete":
      return <Trash2 {...props} />
    case "execute":
      return <SquareTerminal {...props} />
    case "fetch":
      return <Globe {...props} />
    case "think":
      return <Brain {...props} />
    default:
      return <Wrench {...props} />
  }
}

function ToolStatus({ status }: { status: string }) {
  if (status === "completed") return <Check size={14} className="shrink-0 text-green-600 dark:text-green-400" aria-label="done" />
  if (status === "failed") return <X size={14} className="shrink-0 text-destructive" aria-label="failed" />
  if (status === "in_progress") return <Loader2 size={14} className="shrink-0 animate-spin text-muted-foreground" aria-label="running" />
  return <Circle size={12} className="shrink-0 text-muted-foreground" aria-label="pending" />
}

function FilePath({ path, repo, onOpenFile }: { path: string; repo: string; onOpenFile: (file: string) => void }) {
  const rel = repoRelative(repo, path)
  if (!rel) return <span className="break-all font-mono text-xs text-muted-foreground">{path}</span>
  return (
    <button type="button" onClick={() => onOpenFile(rel)} className="break-all text-left font-mono text-xs text-primary hover:underline" title={`Open ${rel}`}>
      {rel}
    </button>
  )
}

function DiffBlock({ content, repo, onOpenFile }: { content: Extract<ToolCallContent, { type: "diff" }>; repo: string; onOpenFile: (file: string) => void }) {
  const raw = useMemo(() => unifiedDiff(content.oldText, content.newText), [content.oldText, content.newText])
  return (
    <div className="overflow-hidden rounded border border-border">
      <div className="border-b border-border bg-muted px-2 py-1">
        <FilePath path={content.path} repo={repo} onOpenFile={onOpenFile} />
        {content.oldText == null && <span className="ml-2 text-[10px] text-muted-foreground">new file</span>}
      </div>
      <div className="max-h-96 overflow-auto">
        <DiffView raw={raw} view="unified" fullPath={content.path} />
      </div>
    </div>
  )
}

// An image from the chat (agent output or an attachment), shown from its
// own base64 bytes — never from a URL. Click to see it full size.
function ImageBlock({ image, alt }: { image: ChatImage; alt: string }) {
  const [open, setOpen] = useState(false)
  const [broken, setBroken] = useState(false)
  if (image.placeholder) {
    return <div className="font-mono text-xs text-muted-foreground">{image.placeholder}</div>
  }
  if (broken || !isImageType(image.mimeType) || !image.data) {
    return <div className="font-mono text-xs text-muted-foreground">{imagePlaceholder(image.mimeType, image.data, broken ? "can't be shown" : undefined)}</div>
  }
  const src = `data:${image.mimeType};base64,${image.data}`
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Show full size" className="block max-w-full overflow-hidden rounded border border-border hover:border-ring">
        {/* eslint-disable-next-line @next/next/no-img-element -- inline data: URL, nothing for next/image to optimize */}
        <img src={src} alt={alt} onError={() => setBroken(true)} className="max-h-64 max-w-full object-contain" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[95vh] max-w-[95vw] overflow-auto p-2 sm:max-w-[95vw]">
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element -- inline data: URL */}
          <img src={src} alt={alt} className="mx-auto h-auto max-w-full" />
        </DialogContent>
      </Dialog>
    </>
  )
}

function ImageList({ images, alt }: { images?: ChatImage[]; alt: string }) {
  if (!images?.length) return null
  return (
    <div className="mt-1 flex flex-wrap gap-2">
      {images.map((image, i) => <ImageBlock key={i} image={image} alt={images.length > 1 ? `${alt} ${i + 1}` : alt} />)}
    </div>
  )
}

function ToolContent({ content, terminal, repo, onOpenFile }: { content: ToolCallContent; terminal?: TerminalSnapshot; repo: string; onOpenFile: (file: string) => void }) {
  if (content.type === "diff") return <DiffBlock content={content} repo={repo} onOpenFile={onOpenFile} />
  if (content.type === "terminal") {
    // The output lives in the snapshot attached to the tool item (keyed by
    // terminalId); the ref alone has nothing to show.
    return terminal ? <TerminalBlock terminal={terminal} /> : <div className="text-xs text-muted-foreground">Terminal {content.terminalId}</div>
  }
  const block = content.content
  if (block.type === "image") return <ImageBlock image={block} alt="Tool output image" />
  const text = block.type === "text" ? block.text : block.type === "resource_link" ? block.uri : `[${block.type}]`
  return <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 font-mono text-xs">{text}</pre>
}

function rawText(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2)
  return text.length > MAX_RAW ? text.slice(0, MAX_RAW) + "\n…" : text
}

function ToolBlock({ item, repo, onOpenFile }: { item: Extract<ChatItem, { kind: "tool" }>; repo: string; onOpenFile: (file: string) => void }) {
  const hasDiff = item.content.some(c => c.type === "diff")
  // Starts expanded once it carries a diff (often only in a later update),
  // until the user toggles it.
  const [toggled, setToggled] = useState<boolean | null>(null)
  const open = toggled ?? hasDiff
  return (
    <Collapsible
      open={open}
      onToggle={() => setToggled(!open)}
      header={
        <>
          <ToolIcon kind={item.toolKind} />
          <span className="min-w-0 flex-1 truncate font-mono" title={item.title}>{item.title}</span>
          <ToolStatus status={item.status} />
        </>
      }
    >
      {item.locations.length > 0 && !hasDiff && (
        <div className="flex flex-col gap-0.5">
          {item.locations.map((loc, i) => (
            <span key={i} className="text-xs">
              <FilePath path={loc.path} repo={repo} onOpenFile={onOpenFile} />
              {loc.line != null && <span className="font-mono text-xs text-muted-foreground">:{loc.line}</span>}
            </span>
          ))}
        </div>
      )}
      {item.content.map((c, i) => (
        <ToolContent key={i} content={c} terminal={c.type === "terminal" ? item.terminals?.[c.terminalId] : undefined} repo={repo} onOpenFile={onOpenFile} />
      ))}
      {item.content.length === 0 && item.rawInput !== undefined && (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 font-mono text-xs">{rawText(item.rawInput)}</pre>
      )}
    </Collapsible>
  )
}

// The agent's own command output arrives as terminal snapshots attached to
// the tool call at fold time; the terminal content ref only anchors it.
function TerminalBlock({ terminal }: { terminal: TerminalSnapshot }) {
  const [copied, setCopied] = useState(false)
  const status = terminal.exit && shellStatus({ exitCode: terminal.exit.exitCode, signal: terminal.exit.signal, timedOut: false })
  const copy = () => {
    void navigator.clipboard?.writeText(terminal.text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }, () => {})
  }
  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex min-w-0 items-center gap-2 px-2 py-1.5 text-xs">
        <SquareTerminal size={14} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono" title={terminal.command ?? terminal.terminalId}>
          $ {terminal.command ?? terminal.terminalId}
        </span>
        {terminal.cwd && <span className="hidden shrink-0 truncate font-mono text-[10px] text-muted-foreground" title={terminal.cwd}>{terminal.cwd}</span>}
        {status && <span className={cn("shrink-0 font-mono text-[10px]", status.ok ? "text-green-600 dark:text-green-400" : "text-destructive")}>{status.label}</span>}
        {!terminal.exit && <Loader2 size={14} className="shrink-0 animate-spin text-muted-foreground" aria-label="running" />}
        {terminal.text && (
          <button type="button" title="Copy output" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={copy}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        )}
      </div>
      {terminal.text && (
        <div className="border-t border-border">
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words p-2 font-mono text-xs">{terminal.text}</pre>
        </div>
      )}
    </div>
  )
}

type ShellStatus = { exitCode: number | null; signal: string | null; timedOut?: boolean }

function shellStatus(result: ShellStatus): { label: string; ok: boolean } {
  if (result.timedOut) return { label: "timed out", ok: false }
  if (result.signal) return { label: `stopped (${result.signal})`, ok: false }
  if (result.exitCode === null) return { label: "failed", ok: false }
  return { label: `exit ${result.exitCode}`, ok: result.exitCode === 0 }
}

function duration(ms: number) {
  return ms < 1000 ? `${ms}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60_000)}m${Math.round((ms % 60_000) / 1000)}s`
}

// A `!` / `!!` command and its real output (the last lines of it).
function ShellBlock({ item, onStop }: { item: Extract<ChatItem, { kind: "shell" }>; onStop: (shellId: string) => void }) {
  const [copied, setCopied] = useState(false)
  const status = item.result && shellStatus(item.result)
  const copy = () => {
    void navigator.clipboard?.writeText(item.lines.join("\n")).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }, () => {})
  }
  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex min-w-0 items-center gap-2 px-2 py-1.5 text-xs">
        <SquareTerminal size={14} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono" title={item.command}>$ {item.command}</span>
        {!item.share && (
          <span title="Not shared with the agent (!!)" className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
            <EyeOff size={12} />
            private
          </span>
        )}
        {item.result && <span className="shrink-0 text-[10px] text-muted-foreground">{duration(item.result.durationMs)}</span>}
        {status ? (
          <span className={cn("shrink-0 font-mono text-[10px]", status.ok ? "text-green-600 dark:text-green-400" : "text-destructive")}>{status.label}</span>
        ) : (
          <>
            <Loader2 size={14} className="shrink-0 animate-spin text-muted-foreground" aria-label="running" />
            <button type="button" title="Stop" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => onStop(item.shellId)}>
              <Square size={12} />
            </button>
          </>
        )}
        {item.lines.length > 0 && (
          <button type="button" title="Copy output" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={copy}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        )}
      </div>
      {(item.lines.length > 0 || item.dropped > 0) && (
        <div className="border-t border-border">
          {item.dropped > 0 && <div className="px-2 pt-1 text-[10px] text-muted-foreground">… {item.dropped} earlier {item.dropped === 1 ? "line" : "lines"} hidden</div>}
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words p-2 font-mono text-xs">{item.lines.join("\n")}</pre>
        </div>
      )}
    </div>
  )
}

function ThoughtBlock({ text, images }: { text: string; images?: ChatImage[] }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible
      open={open}
      onToggle={() => setOpen(o => !o)}
      header={
        <>
          <Brain size={14} className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate italic text-muted-foreground">{text.trim().split("\n")[0] || "Thinking"}</span>
        </>
      }
    >
      {text && <div className="whitespace-pre-wrap break-words text-xs italic text-muted-foreground">{text}</div>}
      <ImageList images={images} alt="Agent thought image" />
    </Collapsible>
  )
}

function PlanBlock({ item }: { item: Extract<ChatItem, { kind: "plan" }> }) {
  return (
    <div className="rounded-md border border-border bg-card p-2">
      <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Plan</div>
      {item.markdown ? <AgentMarkdown text={item.markdown} /> : (
        <ul className="space-y-0.5 text-xs">
          {item.entries.map((entry, i) => (
            <li key={i} className="flex items-start gap-2">
              {entry.status === "completed"
                ? <Check size={14} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" />
                : entry.status === "in_progress"
                  ? <CircleDot size={14} className="mt-0.5 shrink-0 text-primary" />
                  : <Circle size={14} className="mt-0.5 shrink-0 text-muted-foreground" />}
              <span className={cn(entry.status === "completed" && "text-muted-foreground line-through")}>{entry.content}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PermissionBlock({ item, onAnswer }: { item: Extract<ChatItem, { kind: "permission" }>; onAnswer: (requestId: string, optionId: string | null) => void }) {
  const chosen = item.options.find(o => o.optionId === item.optionId)?.name ?? item.optionId
  return (
    <div data-pending={item.status === "pending" || undefined} className={cn("rounded-md border p-2", item.status === "pending" ? "border-primary bg-primary/5" : "border-border bg-card")}>
      <div className="flex items-start gap-2 text-xs">
        <ShieldQuestion size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 break-words font-mono">{item.title}</span>
      </div>
      {item.status === "pending" ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.options.map(o => (
            <Button
              key={o.optionId}
              size="sm"
              variant={o.kind.startsWith("allow") ? (o.kind === "allow_once" ? "default" : "outline") : "destructive"}
              className="h-7 px-2 text-xs"
              onClick={() => onAnswer(item.requestId, o.optionId)}
            >
              {o.name}
            </Button>
          ))}
        </div>
      ) : (
        <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          {item.status === "auto" && <Zap size={12} />}
          {item.status === "cancelled" ? "Cancelled" : `${item.status === "auto" ? "Auto-approved" : "Answered"}: ${chosen}`}
        </div>
      )}
    </div>
  )
}

function QuestionBlock({ item, onAnswer }: { item: QuestionItem; onAnswer: (elicitId: string, response: "accept" | "decline" | "cancel", answers?: Record<string, ElicitationContentValue>) => void }) {
  const [draft, setDraft] = useState<Record<string, ElicitationContentValue>>(item.content ?? {})
  const isMulti = (type: QuestionField["type"]) => type === "multi"
  const isSingle = (type: QuestionField["type"]) => type === "single"

  const setField = (key: string | undefined, value: ElicitationContentValue) => {
    if (!key) return
    setDraft(prev => ({ ...prev, [key]: value }))
  }

  const toggleMulti = (key: string, value: string) => {
    setDraft(prev => {
      const current = Array.isArray(prev[key]) ? (prev[key] as string[]) : []
      const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
      return { ...prev, [key]: next }
    })
  }

  const summary = useMemo(() => {
    if (item.status === "pending") return null
    const parts = item.fields.map(f => {
      const v = summarizeAnswer(f, draft)
      return v ? `${f.title || f.key}: ${v}` : null
    }).filter(Boolean)
    return parts.join("; ") || (item.status === "skipped" ? "Skipped" : "Cancelled")
  }, [item, draft])

  return (
    <div data-pending={item.status === "pending" || undefined} className={cn("rounded-md border p-2", item.status === "pending" ? "border-primary bg-primary/5" : "border-border bg-card")}>
      <div className="flex items-start gap-2 text-xs">
        <HelpCircle size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 break-words font-medium">{item.message}</span>
        {item.status !== "pending" && (
          <button type="button" onClick={() => onAnswer(item.elicitId, "cancel")} className="shrink-0 text-muted-foreground hover:text-foreground" title="Cancel">
            <X size={14} />
          </button>
        )}
      </div>
      {item.status === "pending" ? (
        <div className="mt-2 space-y-3">
          {item.fields.map(field => (
            <div key={field.key} className="space-y-1">
              {field.title && <div className="text-xs font-medium">{field.title}</div>}
              {field.description && <div className="text-[11px] text-muted-foreground">{field.description}</div>}
              {isSingle(field.type) && (
                <div className="space-y-1">
                  {field.options.map(o => (
                    <label key={o.value} className="flex items-start gap-2 rounded px-1.5 py-1 text-xs hover:bg-accent has-[:checked]:bg-accent">
                      <input
                        type="radio"
                        name={field.key}
                        value={o.value}
                        checked={draft[field.key] === o.value}
                        onChange={() => setField(field.key, o.value)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block">{o.title}</span>
                        {o.description && <span className="block text-[10px] text-muted-foreground">{o.description}</span>}
                      </span>
                    </label>
                  ))}
                  {field.customKey && (
                    <input
                      type="text"
                      placeholder="Other…"
                      value={String(draft[field.customKey] ?? "")}
                      onChange={e => field.customKey && setField(field.customKey, e.target.value)}
                      className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
                    />
                  )}
                </div>
              )}
              {isMulti(field.type) && (
                <div className="space-y-1">
                  {field.options.map(o => (
                    <label key={o.value} className="flex items-start gap-2 rounded px-1.5 py-1 text-xs hover:bg-accent has-[:checked]:bg-accent">
                      <input
                        type="checkbox"
                        value={o.value}
                        checked={Array.isArray(draft[field.key]) && (draft[field.key] as string[]).includes(o.value)}
                        onChange={() => toggleMulti(field.key, o.value)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block">{o.title}</span>
                        {o.description && <span className="block text-[10px] text-muted-foreground">{o.description}</span>}
                      </span>
                    </label>
                  ))}
                  {field.customKey && (
                    <input
                      type="text"
                      placeholder="Other…"
                      value={String(draft[field.customKey] ?? "")}
                      onChange={e => field.customKey && setField(field.customKey, e.target.value)}
                      className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
                    />
                  )}
                </div>
              )}
              {field.type === "boolean" && (
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={!!draft[field.key]}
                    onChange={e => setField(field.key, e.target.checked)}
                  />
                  {field.title || field.key}
                </label>
              )}
              {(field.type === "text") && (
                <input
                  type="text"
                  value={String(draft[field.key] ?? "")}
                  onChange={e => setField(field.key, e.target.value)}
                  className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
                />
              )}
              {(field.type === "number" || field.type === "integer") && (
                <input
                  type="number"
                  value={String(draft[field.key] ?? "")}
                  min={field.min}
                  max={field.max}
                  step={field.type === "integer" ? 1 : undefined}
                  onChange={e => {
                    const v = e.target.value === "" ? "" : field.type === "integer" ? Number.parseInt(e.target.value, 10) : Number.parseFloat(e.target.value)
                    setField(field.key, Number.isNaN(v) ? "" : v)
                  }}
                  className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
                />
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" className="h-7 px-2 text-xs" onClick={() => onAnswer(item.elicitId, "accept", draft)}>Answer</Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onAnswer(item.elicitId, "decline")}>Skip</Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => onAnswer(item.elicitId, "cancel")}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="mt-1 text-xs text-muted-foreground">{summary}</div>
      )}
    </div>
  )
}

function SubagentBlock({ item, repo, onOpenFile, onAnswer, onAnswerElicitation, onStopShell, onCancel }: {
  item: Extract<ChatItem, { kind: "subagent" }>
  repo: string
  onOpenFile: (file: string) => void
  onAnswer: (requestId: string, optionId: string | null) => void
  onAnswerElicitation: (elicitId: string, response: "accept" | "decline" | "cancel", answers?: Record<string, ElicitationContentValue>) => void
  onStopShell: (shellId: string) => void
  onCancel?: (subagentId: string) => void
}) {
  const child = item.child
  const pending = child.items.some(i => (i.kind === "permission" || i.kind === "question") && i.status === "pending")
  const [toggled, setToggled] = useState<boolean | null>(null)
  const active = item.state === "running" || item.state === "requires_action" || pending
  const open = toggled ?? active
  const tools = child.items.filter(i => i.kind === "tool").length

  const status = item.state === "running"
    ? <><Loader2 size={14} className="shrink-0 animate-spin text-primary" aria-label="running" /><span className="shrink-0 text-[10px] text-muted-foreground">working{tools > 0 ? ` · ${tools} ${tools === 1 ? "tool" : "tools"}` : ""}</span></>
    : item.state === "requires_action" || pending
      ? <><HelpCircle size={14} className="shrink-0 text-primary" aria-label="needs input" /><span className="shrink-0 text-[10px] text-primary">needs input</span></>
      : item.state === "idle"
        ? item.error
          ? <><X size={14} className="shrink-0 text-destructive" aria-label="failed" /><span className="shrink-0 text-[10px] text-destructive">failed</span></>
          : <><Check size={14} className="shrink-0 text-green-600 dark:text-green-400" aria-label="done" /><span className="shrink-0 text-[10px] text-muted-foreground">{item.stopReason === "end_turn" || !item.stopReason ? "done" : item.stopReason.replace(/_/g, " ")}</span></>
        : <><Circle size={12} className="shrink-0 text-muted-foreground" aria-label="unknown" /><span className="shrink-0 text-[10px] text-muted-foreground">unknown</span></>

  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex min-w-0 items-center gap-2 px-2 py-1.5 text-xs">
        <button type="button" onClick={() => setToggled(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronRight size={14} className={cn("shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          <Bot size={14} className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-medium" title={item.description ?? item.title}>{item.title}</span>
        </button>
        {status}
        {active && item.canCancel && onCancel && (
          <button type="button" title="Stop this subagent" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => onCancel(item.subagentId)}>
            <Square size={12} />
          </button>
        )}
      </div>
      {item.description && <div className="px-2 pb-1 text-[11px] text-muted-foreground">{item.description}</div>}
      {item.error && <div className="mx-2 mb-1 rounded bg-destructive/10 px-2 py-1 text-[11px] text-destructive">{item.error}</div>}
      {open && (
        <div className="space-y-3 border-t border-border p-2">
          {child.items.length === 0 ? (
            <div className="text-xs text-muted-foreground">{active ? "Waiting for output…" : "No output."}</div>
          ) : (
            child.items.map(it => (
              <ChatItemView
                key={it.id}
                item={it}
                repo={repo}
                onOpenFile={onOpenFile}
                onAnswer={onAnswer}
                onAnswerElicitation={onAnswerElicitation}
                onStopShell={onStopShell}
                onCancelSubagent={onCancel}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

export const ChatItemView = memo(function ChatItemView({ item, repo, onOpenFile, onAnswer, onAnswerElicitation, onStopShell, onCancelSubagent }: {
  item: ChatItem
  repo: string
  onOpenFile: (file: string) => void
  onAnswer: (requestId: string, optionId: string | null) => void
  onAnswerElicitation: (elicitId: string, response: "accept" | "decline" | "cancel", answers?: Record<string, ElicitationContentValue>) => void
  onStopShell: (shellId: string) => void
  onCancelSubagent?: (subagentId: string) => void
}) {
  switch (item.kind) {
    case "user":
      return (
        <Bubble side="user" label={item.steer ? <span className="flex items-center gap-1"><CornerDownRight size={10} />You (steer)</span> : "You"}>
          {item.text && <div className="whitespace-pre-wrap break-words text-sm">{item.text}</div>}
          <ImageList images={item.images} alt="Attached image" />
        </Bubble>
      )
    case "agent":
      return (
        <Bubble side="agent" label="Agent">
          {item.text && <AgentMarkdown text={item.text} />}
          <ImageList images={item.images} alt="Agent image" />
        </Bubble>
      )
    case "thought":
      return <ThoughtBlock text={item.text} images={item.images} />
    case "tool":
      return <ToolBlock item={item} repo={repo} onOpenFile={onOpenFile} />
    case "subagent":
      return <SubagentBlock item={item} repo={repo} onOpenFile={onOpenFile} onAnswer={onAnswer} onAnswerElicitation={onAnswerElicitation} onStopShell={onStopShell} onCancel={onCancelSubagent} />
    case "plan":
      return <PlanBlock item={item} />
    case "shell":
      return <ShellBlock item={item} onStop={onStopShell} />
    case "permission":
      return <PermissionBlock item={item} onAnswer={onAnswer} />
    case "question":
      return <QuestionBlock item={item} onAnswer={onAnswerElicitation} />
    case "turn_end":
      if (item.stopReason === "end_turn") return <div className="border-t border-dashed border-border" />
      return <div className="text-center text-xs text-muted-foreground">Stopped: {item.stopReason.replace(/_/g, " ")}</div>
    case "error":
      return (
        <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{item.message}</span>
        </div>
      )
    case "notice":
      return (
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info size={14} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words"><span className="font-medium">{item.title}</span>{item.description && ` — ${item.description}`}</span>
        </div>
      )
  }
})
