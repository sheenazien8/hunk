import { useEffect, useRef } from "react"
import { api } from "@/lib/api-client"
import type { AcpAlert, AlertKind } from "@/lib/acp/types"
import type { Settings } from "@/lib/settings/types"
import { handlesAlert } from "./handles-alert"
import { notificationsEnabled } from "./permission"

const PROJECT_LOCK = "hunk-project:"

const plainTitle = () => document.title.replace(/^\(\d+\) ?/, "") || "Hunk"

async function openProjects() {
  const { held = [] } = await navigator.locks.query()
  return held.flatMap(lock => (lock.name?.startsWith(PROJECT_LOCK) ? [lock.name.slice(PROJECT_LOCK.length)] : []))
}

const TITLES: Record<AlertKind, string> = {
  done: "Agent finished",
  waiting: "Agent is waiting for you",
  error: "Agent error",
}

export function useAlerts(
  project: string,
  prefs: Settings["notifications"],
  onOpen: (alert: AcpAlert) => void,
  onFallback: (ok: boolean, message: string) => void,
) {
  const latest = useRef({ project, prefs, onOpen, onFallback })
  useEffect(() => {
    latest.current = { project, prefs, onOpen, onFallback }
  })

  useEffect(() => {
    if (!navigator.locks || !project) return
    let release = () => {}
    let stopped = false
    void navigator.locks.request(PROJECT_LOCK + project, { mode: "shared" }, () =>
      new Promise<void>(resolve => {
        release = resolve
        if (stopped) resolve()
      }),
    )
    return () => {
      stopped = true
      release()
    }
  }, [project])

  useEffect(() => {
    let source: EventSource | null = null
    let release = () => {}
    let stopped = false
    let isListener = false
    const channel = new BroadcastChannel("hunk-alerts")
    let unseen = 0

    const seen = () => {
      unseen = 0
      document.title = plainTitle()
    }

    const show = (alert: AcpAlert) => {
      const { prefs, onFallback } = latest.current
      if (!prefs[alert.kind] || (!document.hidden && document.hasFocus())) return
      document.title = `(${++unseen}) ${plainTitle()}`
      const title = `${alert.projectName} · ${TITLES[alert.kind]}`
      const body = alert.title
      if (notificationsEnabled()) {
        try {
          const notification = new Notification(title, { body, tag: `${alert.sessionId}-${alert.kind}`, silent: !prefs.sound })
          notification.onclick = () => {
            window.focus()
            notification.close()
            latest.current.onOpen(alert)
          }
          return
        } catch {}
      }
      onFallback(alert.kind !== "error", `${title}: ${body}`)
    }

    const receive = async (alert: AcpAlert) => {
      if (!navigator.locks || handlesAlert(alert.project, latest.current.project, await openProjects(), isListener)) show(alert)
    }
    channel.onmessage = msg => void receive(msg.data as AcpAlert)

    const listen = () => {
      if (stopped) return
      source = new EventSource(api.acp.alertsUrl())
      isListener = true
      source.onmessage = msg => {
        const alert = JSON.parse(msg.data) as AcpAlert
        channel.postMessage(alert)
        void receive(alert)
      }
    }

    if (navigator.locks) {
      void navigator.locks.request("hunk-alerts", () => {
        listen()
        return new Promise<void>(resolve => {
          release = resolve
          if (stopped) resolve()
        })
      })
    } else {
      listen()
    }
    window.addEventListener("focus", seen)
    return () => {
      stopped = true
      source?.close()
      channel.close()
      release()
      window.removeEventListener("focus", seen)
      seen()
    }
  }, [])
}
