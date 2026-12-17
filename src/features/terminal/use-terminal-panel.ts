"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

const OPEN_KEY = "hunk-terminal-open"
const HEIGHT_KEY = "hunk-terminal-height"
const DESKTOP_QUERY = "(min-width: 768px)"
const MIN_HEIGHT = 120
const MAX_HEIGHT = 900
const DEFAULT_HEIGHT = 240
const MAX_VIEWPORT_SHARE = 0.5

export function clampTerminalHeight(h: number, viewport = Infinity) {
  const max = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.floor(viewport * MAX_VIEWPORT_SHARE)))
  return Math.min(max, Math.max(MIN_HEIGHT, Math.round(h)))
}

function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}

// Bottom dock below the viewer. Desktop persists both open state and height;
// mobile is a full-height sheet that always starts closed.
export function useTerminalPanel() {
  const isDesktop = useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP_QUERY).matches, () => true)
  const [open, setOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [height, setHeight] = useState(DEFAULT_HEIGHT)
  const [isResizing, setIsResizing] = useState(false)

  useEffect(() => {
    try {
      /* eslint-disable react-hooks/set-state-in-effect -- restoring persisted UI state after hydration; SSR renders the defaults */
      if (localStorage.getItem(OPEN_KEY) === "true") setOpen(true)
      const stored = parseInt(localStorage.getItem(HEIGHT_KEY) ?? "", 10)
      if (!Number.isNaN(stored)) setHeight(clampTerminalHeight(stored, window.innerHeight))
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch {}
  }, [])

  const mountedRef = useRef(false)
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    try {
      localStorage.setItem(OPEN_KEY, String(open))
    } catch {}
  }, [open])

  const toggle = useCallback(() => {
    if (window.matchMedia(DESKTOP_QUERY).matches) setOpen(o => !o)
    else setMobileOpen(o => !o)
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    setMobileOpen(false)
  }, [])

  const startResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const startY = e.clientY
    const startHeight = height
    let current = startHeight
    setIsResizing(true)
    document.body.style.userSelect = "none"
    document.body.style.cursor = "row-resize"
    const onMove = (ev: PointerEvent) => {
      current = clampTerminalHeight(startHeight + startY - ev.clientY, window.innerHeight)
      setHeight(current)
    }
    const onUp = () => {
      document.removeEventListener("pointermove", onMove)
      document.removeEventListener("pointerup", onUp)
      document.body.style.userSelect = ""
      document.body.style.cursor = ""
      setIsResizing(false)
      try {
        localStorage.setItem(HEIGHT_KEY, String(current))
      } catch {}
    }
    document.addEventListener("pointermove", onMove)
    document.addEventListener("pointerup", onUp)
  }, [height])

  const resetHeight = useCallback(() => {
    setHeight(DEFAULT_HEIGHT)
    try {
      localStorage.removeItem(HEIGHT_KEY)
    } catch {}
  }, [])

  return {
    isDesktop, open, mobileOpen, setMobileOpen, visible: isDesktop ? open : mobileOpen,
    toggle, close, height, isResizing, startResize, resetHeight,
  }
}

export type TerminalPanelState = ReturnType<typeof useTerminalPanel>
