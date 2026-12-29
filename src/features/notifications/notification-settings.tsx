import { useState } from "react"
import { Button } from "@/components/ui/button"
import { notificationState, setNotifications, type NotificationState } from "./permission"

const HINTS: Record<NotificationState, string> = {
  on: "Shown when this tab is hidden or unfocused.",
  off: "Off in this browser.",
  blocked: "Blocked. Allow notifications for this site in the browser settings.",
  unavailable: "Needs HTTPS with a trusted certificate.",
}

export function NotificationToggle() {
  const [state, setState] = useState(notificationState)
  const toggle = async () => setState(await setNotifications(state !== "on"))

  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <span className="block text-sm font-medium">Desktop notifications</span>
        <p className="text-xs text-muted-foreground">{HINTS[state]}</p>
      </div>
      {(state === "on" || state === "off") && (
        <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={() => void toggle()}>
          {state === "on" ? "Disable" : "Enable"}
        </Button>
      )}
    </div>
  )
}
