import path from "path"
import type { AcpAlert } from "@/lib/acp/types"
import { onAlert, type SessionAlert } from "@/server/acp/alerts"
import { findProject } from "@/server/config"
import { withErrors } from "@/server/http"
import { projectOf } from "@/server/plugins/mcp"

export const dynamic = "force-dynamic"

const HEARTBEAT_MS = 15_000

async function describe(alert: SessionAlert): Promise<AcpAlert> {
  const project = await projectOf(alert.repo)
  return { ...alert, project, projectName: findProject(project)?.name ?? path.basename(project) }
}

export const GET = withErrors("Failed to open alert stream", async req => {
  const encoder = new TextEncoder()
  let cleanup = () => {}

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true
      const write = (text: string) => {
        if (!open) return
        try {
          controller.enqueue(encoder.encode(text))
        } catch {
          cleanup()
        }
      }

      write("retry: 2000\n\n")
      const heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT_MS)
      const unsubscribe = onAlert(alert => {
        void describe(alert).then(a => write(`data: ${JSON.stringify(a)}\n\n`))
      })
      cleanup = () => {
        if (!open) return
        open = false
        clearInterval(heartbeat)
        unsubscribe()
        try {
          controller.close()
        } catch {}
      }
      req.signal.addEventListener("abort", () => cleanup())
    },
    cancel() {
      cleanup()
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
})
