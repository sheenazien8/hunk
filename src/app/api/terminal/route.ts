import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { readJson, withErrors } from "@/server/http"
import { attach, closeSession, detach, openSession, resizeSession, writeInput } from "@/server/terminal/session"

export const dynamic = "force-dynamic"

// Terminal transport: `GET` streams the pty's output, `POST` sends keystrokes,
// a resize or a close. Not a websocket because the upgrade needs the http
// server's `upgrade` event, which a route handler cannot see — and reaching it
// means replacing Next's server, while `output: "standalone"` (what the
// Dockerfile and scripts/deploy-host.sh launch) cannot use a custom server.
export const GET = withErrors("Terminal failed", async (request: NextRequest) => {
  const { id, scrollback } = await openSession(request.nextUrl.searchParams.get("repo") ?? "", request)
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  let closed = false
  let wake = () => {}

  const client = (chunk: { data?: string; exit?: boolean }) => {
    if (closed) return
    if (chunk.data && !chunk.exit) chunks.push(encoder.encode(chunk.data))
    if (chunk.exit) closed = true
    wake()
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const flush = () => {
        while (chunks.length) controller.enqueue(chunks.shift()!)
      }
      wake = () => {
        flush()
        if (!closed) return
        detach(id, client)
        try {
          controller.close()
        } catch {}
      }
      if (scrollback) chunks.push(encoder.encode(scrollback))
      attach(id, client)
      flush()
    },
    cancel() {
      closed = true
      detach(id, client)
      closeSession(id)
    },
  })

  request.signal.addEventListener("abort", () => {
    closed = true
    detach(id, client)
    closeSession(id)
  })

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      "X-Terminal-Id": id,
    },
  })
})

export const POST = withErrors("Terminal failed", async (request: NextRequest) => {
  const body = await readJson<{ id?: string; type?: string; data?: string; cols?: number; rows?: number }>(request)
  const id = typeof body.id === "string" ? body.id : ""
  const ok =
    body.type === "input" ? writeInput(id, body.data ?? "")
      : body.type === "resize" ? resizeSession(id, body.cols, body.rows)
        : body.type === "close" ? (closeSession(id), true)
          : false
  return NextResponse.json({ ok })
})
