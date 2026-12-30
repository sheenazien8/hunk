import type { Pane } from "@/lib/keyboard/keymap"

const LINE_PX = 40
const PAGE_ROWS = 10
const STICKY_PX = 40

let last: Pane | undefined
let lastRow = 0

export const lastPane = () => last

export function paneElement(pane: Pane): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>(`[data-pane="${pane}"]`)).find(el => el.getClientRects().length > 0)
}

export function inPane<T extends HTMLElement = HTMLElement>(pane: Pane, selector: string): T | undefined {
  return Array.from(paneElement(pane)?.querySelectorAll<T>(selector) ?? []).find(el => el.getClientRects().length > 0)
}

export const sidebarRows = () => Array.from(paneElement("sidebar")?.querySelectorAll<HTMLElement>("[data-file-row]") ?? [])

export function focusedRow(): HTMLElement | undefined {
  return sidebarRows().find(row => row === document.activeElement)
}

export function rememberFocus(target: HTMLElement) {
  const pane = target.closest<HTMLElement>("[data-pane]")?.dataset.pane as Pane | undefined
  if (!pane) return
  last = pane
  if (target.matches("[data-file-row]")) lastRow = sidebarRows().indexOf(target)
}

export function focusPane(pane: Pane) {
  const el = paneElement(pane)
  if (!el) return
  last = pane
  el.tabIndex = -1
  const rows = pane === "sidebar" ? sidebarRows() : []
  const target = rows[Math.min(lastRow, rows.length - 1)]
    ?? (pane === "viewer" ? inPane("viewer", ".xterm-helper-textarea") : undefined)
    ?? el
  target.focus()
}

export function moveRow(to: "up" | "down" | "pageUp" | "pageDown" | "top" | "bottom") {
  const rows = sidebarRows()
  if (rows.length === 0) return
  const current = rows.indexOf(document.activeElement as HTMLElement)
  const steps = { up: -1, down: 1, pageUp: -PAGE_ROWS, pageDown: PAGE_ROWS, top: -rows.length, bottom: rows.length }
  const from = current === -1 && to !== "top" && to !== "bottom" ? lastRow : current + steps[to]
  const index = to === "top" ? 0 : to === "bottom" ? rows.length - 1 : from
  rows[Math.max(0, Math.min(rows.length - 1, index))].focus()
}

export function focusParentRow(row: HTMLElement) {
  const rows = sidebarRows()
  let path = row.dataset.path ?? ""
  while (path.includes("/")) {
    path = path.slice(0, path.lastIndexOf("/"))
    const parent = rows.find(r => r.dataset.path === path)
    if (parent) {
      parent.focus()
      return
    }
  }
}

export function scrollPane(pane: Pane, to: "up" | "down" | "left" | "right" | "pageUp" | "pageDown" | "top" | "bottom"): boolean {
  const el = inPane(pane, "[data-scroll]")
  if (!el) return false
  const half = el.clientHeight / 2
  if (to === "top" || to === "bottom") el.scrollTo({ top: to === "top" ? 0 : el.scrollHeight })
  else if (to === "left" || to === "right") el.scrollBy({ left: to === "left" ? -LINE_PX : LINE_PX })
  else el.scrollBy({ top: { up: -LINE_PX, down: LINE_PX, pageUp: -half, pageDown: half }[to] })
  return true
}

export function jumpToChange(direction: 1 | -1): boolean {
  const el = inPane("viewer", "[data-scroll]")
  if (!el) return false
  const top = el.getBoundingClientRect().top + STICKY_PX
  const offsets = Array.from(el.querySelectorAll("[data-change]"))
    .filter(row => !row.previousElementSibling?.hasAttribute("data-change"))
    .map(row => row.getBoundingClientRect().top - top)
  const next = direction === 1 ? offsets.find(o => o > 1) : offsets.filter(o => o < -1).at(-1)
  if (next === undefined) return false
  el.scrollBy({ top: next })
  return true
}
