import { useCallback, useEffect, useRef, useState } from "react"

// Copies text, falling back to a hidden textarea + execCommand in
// contexts where the async Clipboard API is unavailable (non-secure origin).
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement("textarea")
    ta.value = text
    ta.style.position = "fixed"
    ta.style.opacity = "0"
    document.body.appendChild(ta)
    ta.select()
    try {
      document.execCommand("copy")
    } catch {
      // nothing else we can do
    }
    document.body.removeChild(ta)
  }
}

// Tracks which line was just copied ("view-row" key) so the UI can flash a
// checkmark on it for a moment. Shared by every view type.
function useCopied() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const markCopied = useCallback((key: string) => {
    setCopiedKey(key)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopiedKey(null), 1500)
  }, [])
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  return { copiedKey, markCopied }
}

export interface LineSelection {
  fullPath: string
  start: number
  end: number
  // Row key of the click that opened the menu, so the gutter can flash it.
  key: string
  at: { x: number; y: number }
}

const MENU_WIDTH = 224
const MENU_HEIGHT = 200
const EDGE = 6

// Keeps the line menu inside the viewport when it is opened near an edge.
export function clampMenuPoint(x: number, y: number, width: number, height: number) {
  return {
    x: Math.max(EDGE, Math.min(x, width - MENU_WIDTH - EDGE)),
    y: Math.max(EDGE, Math.min(y, height - MENU_HEIGHT - EDGE)),
  }
}

// Tooltip text describing what the next click will select.
export function copyTitleFor(fullPath: string, anchor: number | null, lineNo: number) {
  if (!fullPath) return undefined
  if (anchor === null) return `Select ${fullPath}:${lineNo} (click another line for a range)`
  if (anchor === lineNo) return `Select ${fullPath}:${lineNo}`
  return `Select ${fullPath}:${Math.min(anchor, lineNo)}-${Math.max(anchor, lineNo)}`
}

// Shared "click twice to select lines" behavior, used by every view type. The
// first click anchors a line; a second click opens the action menu
// (`LineMenu`) for the range between them — or for the anchored line when it
// is clicked again. Escape cancels, and hovering after the first click
// previews the range. The selected range stays highlighted while the menu is
// open.
export function useCopyRange(fullPath: string) {
  const { copiedKey, markCopied } = useCopied()
  // The anchor carries the path it was set on, so switching files (or repos)
  // simply invalidates a stale anchor during render — no effect needed.
  const [anchorState, setAnchorState] = useState<{ path: string; line: number } | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [menuState, setMenuState] = useState<LineSelection | null>(null)
  const anchor = anchorState && anchorState.path === fullPath ? anchorState.line : null
  const menu = menuState && menuState.fullPath === fullPath ? menuState : null

  useEffect(() => {
    if (anchor === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAnchorState(null)
        setHover(null)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [anchor])

  const cancel = useCallback(() => {
    setMenuState(null)
    setAnchorState(null)
    setHover(null)
  }, [])

  const click = useCallback((lineNo: number | undefined, key: string, point: { x: number; y: number }) => {
    // Clicks that are part of a text selection are ignored so this behaves
    // like an editor gutter action.
    if (window.getSelection()?.toString()) return
    if (!fullPath || lineNo == null) return
    if (anchor === null) {
      setAnchorState({ path: fullPath, line: lineNo })
      setMenuState(null)
      return
    }
    setMenuState({
      fullPath,
      start: Math.min(anchor, lineNo),
      end: Math.max(anchor, lineNo),
      key,
      at: clampMenuPoint(point.x, point.y, window.innerWidth, window.innerHeight),
    })
  }, [fullPath, anchor])

  const rangePreview = menu
    ? ([menu.start, menu.end] as const)
    : anchor != null && hover != null && hover !== anchor
      ? ([Math.min(anchor, hover), Math.max(anchor, hover)] as const)
      : null

  return { copiedKey, markCopied, anchor, click, rangePreview, setHover, menu, cancel }
}
