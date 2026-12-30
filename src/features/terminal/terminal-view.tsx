"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import { Loader2, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import "@xterm/xterm/css/xterm.css"
import { claimsTerminalKey } from "@/features/app/use-keyboard-shortcuts"

type State = { status: "connecting" } | { status: "ready" } | { status: "closed" } | { status: "error"; message: string }

// xterm wants literal colours, so the theme is read off the app's own tokens
// instead of being duplicated per mode.
function readTheme() {
  const css = getComputedStyle(document.documentElement)
  const token = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
  const background = token("--background", "#ffffff")
  const foreground = token("--foreground", "#171717")
  return {
    background,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    selectionBackground: token("--accent", "#e5e5e5"),
    black: token("--foreground", "#171717"),
    red: token("--destructive", "#ef4444"),
    green: "#22c55e",
    yellow: "#eab308",
    blue: "#3b82f6",
    magenta: "#a855f7",
    cyan: "#06b6d4",
    white: token("--muted-foreground", "#737373"),
  }
}

function readFont() {
  const css = getComputedStyle(document.documentElement)
  const code = css.getPropertyValue("--code-font").trim()
  return {
    cursorStyle: (css.getPropertyValue("--term-cursor").trim() || "block") as "block" | "bar" | "underline",
    fontSize: parseInt(css.getPropertyValue("--code-size"), 10) || 12,
    fontFamily: [code, '"JetBrainsMono Nerd Font Mono", ui-monospace, SFMono-Regular, monospace'].filter(Boolean).join(", "),
  }
}

async function post(body: Record<string, unknown>, signal?: AbortSignal) {
  await fetch("/api/terminal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  })
}

export function TerminalView({ repo, visible, onExit }: { repo: string; visible: boolean; onExit?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const idRef = useRef("")
  const [state, setState] = useState<State>({ status: "connecting" })
  const [nonce, setNonce] = useState(0)

  const resize = useCallback(() => {
    const term = termRef.current
    if (!term || !fitRef.current || !hostRef.current?.clientWidth) return
    try {
      fitRef.current.fit()
    } catch {
      return
    }
    if (idRef.current) void post({ id: idRef.current, type: "resize", cols: term.cols, rows: term.rows })
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    setState({ status: "connecting" })
    const font = readFont()
    const term = new Terminal({
      cursorBlink: true,
      ...font,
      lineHeight: 1.25,
      scrollback: 5000,
      theme: readTheme(),
    })
    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.attachCustomKeyEventHandler(e => !claimsTerminalKey(e))
    void document.fonts
      .load(`${font.fontSize}px ${font.fontFamily}`)
      .then(() => term.open(host))
      .catch(() => term.open(host))
    termRef.current = term
    fitRef.current = fitAddon

    const controller = new AbortController()
    const disposal = new AbortController()

    // One request at a time: parallel ones can arrive out of order. Keys typed
    // meanwhile go together in the next one.
    let queued = ""
    let sending = false
    term.onData(async data => {
      if (!idRef.current) return
      queued += data
      if (sending) return
      sending = true
      try {
        while (queued && idRef.current) {
          // The server refuses input over 64K characters.
          const chunk = queued.slice(0, 60_000)
          queued = queued.slice(chunk.length)
          await post({ id: idRef.current, type: "input", data: chunk }, disposal.signal)
        }
      } catch {
        queued = ""
      } finally {
        sending = false
      }
    })

    void (async () => {
      const response = await fetch(`/api/terminal?repo=${encodeURIComponent(repo)}`, { signal: controller.signal })
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null)
        setState({ status: "error", message: body?.error ?? `Terminal failed (${response.status})` })
        return
      }
      idRef.current = response.headers.get("X-Terminal-Id") ?? ""
      setState({ status: "ready" })
      // The pty starts at 80x24; size it to the panel once it is attached.
      requestAnimationFrame(() => {
        resize()
        term.focus()
      })

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        term.write(value)
      }
      setState({ status: "closed" })
      onExit?.()
    })().catch(error => {
      if ((error as Error)?.name === "AbortError") return
      setState({ status: "error", message: (error as Error)?.message ?? "Terminal failed" })
    })

    const look = new MutationObserver(() => {
      const next = readFont()
      const apply = () => {
        term.options = { ...next, theme: readTheme() }
        resize()
      }
      void document.fonts.load(`${next.fontSize}px ${next.fontFamily}`).then(apply, apply)
    })
    look.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] })

    const observer = new ResizeObserver(() => resize())
    observer.observe(host)

    return () => {
      observer.disconnect()
      look.disconnect()
      const id = idRef.current
      idRef.current = ""
      controller.abort()
      disposal.abort()
      if (id) void post({ id, type: "close" })
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [repo, nonce, resize, onExit])

  useEffect(() => {
    if (!visible) return
    const frame = requestAnimationFrame(() => {
      resize()
      termRef.current?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [visible, resize])

  return (
    <div className="relative h-full min-h-0 w-full bg-background px-1.5">
      <div ref={hostRef} className="h-full w-full" />
      {state.status === "connecting" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 size={13} className="animate-spin" />
          Starting shell…
        </div>
      )}
      {(state.status === "error" || state.status === "closed") && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/85 text-xs text-muted-foreground">
          <span>{state.status === "error" ? state.message : "Shell exited"}</span>
          <Button variant="outline" size="sm" className="h-7 gap-1" onClick={() => setNonce(n => n + 1)}>
            <RotateCcw size={13} />
            Restart
          </Button>
        </div>
      )}
    </div>
  )
}
